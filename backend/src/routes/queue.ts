import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AppointmentStatus, Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { getDhakaToday } from '../utils/date';
import { ForbiddenError, NotFoundError } from '../utils/errors';
import { assertValidStatusTransition } from '../services/queueService';

const router = Router();

const updateStatusSchema = z.object({
  status: z.nativeEnum(AppointmentStatus),
});

/**
 * @openapi
 * /api/queue/today:
 *   get:
 *     tags: [Queue]
 *     summary: Get today's queue for a doctor
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: doctorId
 *         schema: { type: string }
 *     responses:
 *       200: { description: Today's queue list }
 */
router.get(
  '/today',
  authenticate,
  requireRole(Role.RECEPTIONIST, Role.DOCTOR, Role.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const today = getDhakaToday();
      let doctorId = req.query.doctorId as string | undefined;

      if (req.user!.role === Role.DOCTOR) {
        const doc = await prisma.doctorProfile.findUnique({
          where: { userId: req.user!.userId },
          select: { id: true },
        });
        if (!doc) {
          throw new ForbiddenError('Doctor profile not found');
        }
        if (doctorId && doctorId !== doc.id) {
          throw new ForbiddenError('Doctors can only view their own queue');
        }
        doctorId = doc.id;
      }

      const appointments = await prisma.appointment.findMany({
        where: {
          appointmentDate: today,
          ...(doctorId ? { doctorId } : {}),
        },
        include: {
          patient: {
            select: { id: true, fullName: true, phone: true, email: true },
          },
          doctor: {
            include: {
              user: { select: { fullName: true } },
            },
          },
        },
        orderBy: [{ doctorId: 'asc' }, { serialNumber: 'asc' }],
      });

      const currentServing = appointments.find(
        (a) => a.status === AppointmentStatus.IN_CONSULTATION
      );
      const nextEligible = appointments.find(
        (a) => a.status === AppointmentStatus.CHECKED_IN
      );

      res.json({
        date: today,
        currentServingSerial: currentServing ? currentServing.serialNumber : null,
        nextEligibleSerial: nextEligible ? nextEligible.serialNumber : null,
        appointments,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /api/queue/{appointmentId}/status:
 *   patch:
 *     tags: [Queue]
 *     summary: Update an appointment's queue status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: appointmentId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [BOOKED, CHECKED_IN, IN_CONSULTATION, COMPLETED, CANCELLED, NO_SHOW, RESCHEDULE_REQUIRED]
 *     responses:
 *       200: { description: Status updated }
 *       400: { description: Invalid status transition }
 */
router.patch(
  '/:appointmentId/status',
  authenticate,
  requireRole(Role.RECEPTIONIST, Role.DOCTOR, Role.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const appointmentId = String(req.params.appointmentId);
      const { status: nextStatus } = updateStatusSchema.parse(req.body);

      const appointment = await prisma.appointment.findUnique({
        where: { id: appointmentId },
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
            'Doctors can only update appointments in their own queue'
          );
        }
      }

      assertValidStatusTransition(appointment.status, nextStatus);

      const updated = await prisma.$transaction(async (tx) => {
        const appt = await tx.appointment.update({
          where: { id: appointmentId },
          data: { status: nextStatus },
          include: {
            patient: { select: { id: true, fullName: true, phone: true } },
            doctor: { include: { user: { select: { fullName: true } } } },
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: req.user!.userId,
            action: 'QUEUE_STATUS_CHANGED',
            entity: 'Appointment',
            entityId: appt.id,
            metadata: {
              from: appointment.status,
              to: nextStatus,
              serialNumber: appt.serialNumber,
            },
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
