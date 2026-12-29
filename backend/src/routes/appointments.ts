import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AppointmentStatus, Prisma, Role, ScheduleStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { generateSlots, isSlotInPast } from '../utils/date';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';
import {
  assertValidStatusTransition,
  getAppointmentQueueStatus,
} from '../services/queueService';

const router = Router();

const bookSchema = z.object({
  doctorId: z.string().min(1),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:mm format'),
  notes: z.string().max(500).optional(),
});

/**
 * @openapi
 * /api/appointments:
 *   post:
 *     tags: [Appointments]
 *     summary: Book an available appointment slot
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [doctorId, appointmentDate, startTime]
 *             properties:
 *               doctorId: { type: string }
 *               appointmentDate: { type: string, example: "2026-12-28" }
 *               startTime: { type: string, example: "09:00" }
 *               notes: { type: string }
 *     responses:
 *       201: { description: Appointment booked }
 *       409: { description: Slot already booked }
 */
router.post(
  '/',
  authenticate,
  requireRole(Role.PATIENT),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = bookSchema.parse(req.body);
      const patientId = req.user!.userId;
      const idempotencyKey = req.header('Idempotency-Key')?.trim() || null;

      if (idempotencyKey) {
        const existing = await prisma.appointment.findUnique({
          where: {
            patientId_idempotencyKey: {
              patientId,
              idempotencyKey,
            },
          },
          include: {
            doctor: { include: { user: { select: { fullName: true } } } },
          },
        });
        if (existing) {
          res.status(200).json({ appointment: existing, idempotentReplay: true });
          return;
        }
      }

      if (isSlotInPast(data.appointmentDate, data.startTime)) {
        throw new BadRequestError(
          'Cannot book a time slot that has already passed.'
        );
      }

      const sessions = await prisma.scheduleSession.findMany({
        where: {
          doctorId: data.doctorId,
          sessionDate: data.appointmentDate,
          status: ScheduleStatus.ACTIVE,
        },
      });

      let matchedSessionId: string | null = null;
      let matchedEndTime: string | null = null;

      for (const session of sessions) {
        const slots = generateSlots(
          session.startTime,
          session.endTime,
          session.slotDurationMinutes
        );
        const found = slots.find((s) => s.startTime === data.startTime);
        if (found) {
          matchedSessionId = session.id;
          matchedEndTime = found.endTime;
          break;
        }
      }

      if (!matchedSessionId || !matchedEndTime) {
        throw new BadRequestError(
          'Selected slot is not within an active doctor schedule session'
        );
      }

      const appointment = await prisma.$transaction(async (tx) => {
        // Atomic serial generation using DailyDoctorCounter upsert
        const counterRows = await tx.$queryRaw<{ lastSerial: number }[]>(
          Prisma.sql`
            INSERT INTO "DailyDoctorCounter" ("id", "doctorId", "appointmentDate", "lastSerial", "updatedAt")
            VALUES (gen_random_uuid()::text, ${data.doctorId}, ${data.appointmentDate}, 1, NOW())
            ON CONFLICT ("doctorId", "appointmentDate")
            DO UPDATE SET "lastSerial" = "DailyDoctorCounter"."lastSerial" + 1, "updatedAt" = NOW()
            RETURNING "lastSerial"
          `
        );

        const serialNumber = counterRows[0].lastSerial;

        const created = await tx.appointment.create({
          data: {
            patientId,
            doctorId: data.doctorId,
            scheduleSessionId: matchedSessionId!,
            appointmentDate: data.appointmentDate,
            startTime: data.startTime,
            endTime: matchedEndTime!,
            serialNumber,
            status: AppointmentStatus.BOOKED,
            idempotencyKey,
            notes: data.notes?.trim() || null,
          },
          include: {
            doctor: {
              include: {
                user: { select: { fullName: true } },
              },
            },
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: patientId,
            action: 'APPOINTMENT_BOOKED',
            entity: 'Appointment',
            entityId: created.id,
            metadata: {
              doctorId: data.doctorId,
              appointmentDate: data.appointmentDate,
              startTime: data.startTime,
              serialNumber,
            },
          },
        });

        return created;
      });

      res.status(201).json({ appointment });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return next(
          new ConflictError(
            'This slot has just been booked by another patient. Please choose another time.'
          )
        );
      }
      next(err);
    }
  }
);

/**
 * @openapi
 * /api/appointments/my:
 *   get:
 *     tags: [Appointments]
 *     summary: Get current patient's appointments with live queue status
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: List of patient appointments }
 */
router.get(
  '/my',
  authenticate,
  requireRole(Role.PATIENT),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const appointments = await prisma.appointment.findMany({
        where: { patientId: req.user!.userId },
        include: {
          doctor: {
            include: {
              user: { select: { fullName: true } },
            },
          },
        },
        orderBy: [{ appointmentDate: 'desc' }, { startTime: 'asc' }],
      });

      const enriched = await Promise.all(
        appointments.map(async (appt) => {
          const queue = await getAppointmentQueueStatus(appt.id);
          return {
            ...appt,
            queue,
          };
        })
      );

      res.json({ appointments: enriched });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /api/appointments/{id}/queue-status:
 *   get:
 *     tags: [Appointments]
 *     summary: Get live queue status for an appointment
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Live queue status }
 *       403: { description: Forbidden }
 *       404: { description: Not found }
 */
router.get(
  '/:id/queue-status',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const appointment = await prisma.appointment.findUnique({
        where: { id },
        select: { id: true, patientId: true },
      });

      if (!appointment) {
        throw new NotFoundError('Appointment not found');
      }

      if (
        req.user!.role === Role.PATIENT &&
        appointment.patientId !== req.user!.userId
      ) {
        throw new ForbiddenError('You can only view your own appointment queue status');
      }

      const queueStatus = await getAppointmentQueueStatus(id);
      res.json(queueStatus);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /api/appointments/{id}/cancel:
 *   patch:
 *     tags: [Appointments]
 *     summary: Cancel an appointment
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Appointment cancelled }
 *       403: { description: Forbidden }
 */
router.patch(
  '/:id/cancel',
  authenticate,
  requireRole(Role.PATIENT, Role.RECEPTIONIST, Role.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const appointment = await prisma.appointment.findUnique({
        where: { id },
      });

      if (!appointment) {
        throw new NotFoundError('Appointment not found');
      }

      if (
        req.user!.role === Role.PATIENT &&
        appointment.patientId !== req.user!.userId
      ) {
        throw new ForbiddenError('You can only cancel your own appointments');
      }

      assertValidStatusTransition(appointment.status, AppointmentStatus.CANCELLED);

      const updated = await prisma.$transaction(async (tx) => {
        const appt = await tx.appointment.update({
          where: { id },
          data: { status: AppointmentStatus.CANCELLED },
        });

        await tx.auditLog.create({
          data: {
            actorId: req.user!.userId,
            action: 'APPOINTMENT_CANCELLED',
            entity: 'Appointment',
            entityId: appt.id,
            metadata: { previousStatus: appointment.status },
          },
        });

        return appt;
      });

      res.json({ appointment: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
