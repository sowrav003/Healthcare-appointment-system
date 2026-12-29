import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { AppointmentStatus, Prisma, Role, ScheduleStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { isSlotInPast } from '../utils/date';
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

const VISIT_TYPES = [
  'New Problem',
  'Report Discussion',
  'Follow-up / Progress',
] as const;

const PATIENT_TYPES = ['New Patient', 'Old Patient'] as const;

const bookSchema = z.object({
  scheduleSessionId: z.string().min(1, 'Session is required'),
  patientType: z.enum(PATIENT_TYPES).default('New Patient'),
  visitType: z.enum(VISIT_TYPES, {
    errorMap: () => ({
      message: 'Visit type must be New Problem, Report Discussion, or Follow-up / Progress',
    }),
  }),
  notes: z.string().max(500).optional(),
  patientName: z.string().min(2).max(120).optional(),
  patientPhone: z.string().max(30).optional(),
  patientAge: z.number().int().min(0).max(130).optional(),
  patientGender: z.string().max(20).optional(),
});

/**
 * @openapi
 * /api/appointments:
 *   post:
 *     tags: [Appointments]
 *     summary: Book a serial token in an active clinic session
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
 *             required: [scheduleSessionId, visitType]
 *             properties:
 *               scheduleSessionId: { type: string }
 *               visitType: { type: string, enum: ["New Problem", "Report Discussion", "Follow-up / Progress"] }
 *               notes: { type: string }
 *     responses:
 *       201: { description: Serial token assigned }
 *       400: { description: Past session or validation error }
 *       409: { description: Session full or duplicate booking by same patient }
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
            scheduleSession: {
              select: { sessionName: true, startTime: true, endTime: true },
            },
          },
        });
        if (existing) {
          res.status(200).json({ appointment: existing, idempotentReplay: true });
          return;
        }
      }

      const session = await prisma.scheduleSession.findUnique({
        where: { id: data.scheduleSessionId },
      });

      if (!session || session.status !== ScheduleStatus.ACTIVE) {
        throw new BadRequestError('Selected session is not active or does not exist.');
      }

      if (isSlotInPast(session.sessionDate, session.endTime)) {
        throw new BadRequestError(
          'Cannot book into a past date or a session that has already ended.'
        );
      }

      const appointment = await prisma.$transaction(async (tx) => {
        // Atomic serial assignment + capacity check
        const rows = await tx.$queryRaw<{ lastSerial: number }[]>(
          Prisma.sql`
            UPDATE "ScheduleSession"
            SET "lastSerial" = "lastSerial" + 1, "updatedAt" = NOW()
            WHERE "id" = ${session.id}
              AND "status" = 'ACTIVE'
              AND "lastSerial" < "capacity"
            RETURNING "lastSerial"
          `
        );

        if (rows.length === 0) {
          throw new ConflictError(
            'This session is full. Please choose another session.'
          );
        }

        const serialNumber = rows[0].lastSerial;
        const dateCompact = session.sessionDate.replace(/-/g, '');
        const randHex = crypto.randomBytes(2).toString('hex').toUpperCase();
        const referenceCode = `CQ-${dateCompact}-${randHex}`;

        const created = await tx.appointment.create({
          data: {
            patientId,
            doctorId: session.doctorId,
            scheduleSessionId: session.id,
            appointmentDate: session.sessionDate,
            startTime: session.startTime,
            endTime: session.endTime,
            serialNumber,
            referenceCode,
            patientType: data.patientType,
            visitType: data.visitType,
            patientName: data.patientName?.trim() || null,
            patientPhone: data.patientPhone?.trim() || null,
            patientAge: data.patientAge ?? null,
            patientGender: data.patientGender?.trim() || null,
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
            scheduleSession: {
              select: { sessionName: true, startTime: true, endTime: true },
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
              doctorId: session.doctorId,
              scheduleSessionId: session.id,
              appointmentDate: session.sessionDate,
              serialNumber,
              visitType: data.visitType,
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
          new ConflictError('You already have an active booking in this session.')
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
          scheduleSession: {
            select: { sessionName: true, startTime: true, endTime: true },
          },
        },
        orderBy: [{ appointmentDate: 'desc' }, { serialNumber: 'asc' }],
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
        select: { id: true, patientId: true, doctorId: true },
      });

      if (!appointment) {
        throw new NotFoundError('Appointment not found');
      }

      if (req.user!.role === Role.DOCTOR) {
        const doc = await prisma.doctorProfile.findUnique({
          where: { userId: req.user!.userId },
          select: { id: true },
        });
        if (!doc || appointment.doctorId !== doc.id) {
          throw new ForbiddenError(
            'Doctors can only view queue status for their own appointments'
          );
        }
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
