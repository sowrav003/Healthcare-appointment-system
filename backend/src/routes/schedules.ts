import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AppointmentStatus, Role, ScheduleStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { generateSlots, timeToMinutes, timesOverlap } from '../utils/date';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/errors';

const router = Router();

const createScheduleSchema = z.object({
  doctorId: z.string().optional(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sessionName: z.string().min(2).max(40).default('Morning'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  slotDurationMinutes: z.number().int().min(5).max(120).default(15),
  capacity: z.number().int().min(1).max(200).default(30),
});

const updateScheduleSchema = z.object({
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  slotDurationMinutes: z.number().int().min(5).max(120).optional(),
  reason: z.string().min(3, 'Reason for schedule change is required').optional(),
  version: z.number().int().positive().optional(),
});

const cancelScheduleSchema = z.object({
  reason: z.string().min(3, 'Cancellation reason is required'),
});

/**
 * @openapi
 * /api/schedules:
 *   get:
 *     tags: [Schedules]
 *     summary: List schedule sessions (filtered by doctorId or current doctor)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: List of schedule sessions }
 */
router.get(
  '/',
  authenticate,
  requireRole(Role.DOCTOR, Role.ADMIN, Role.RECEPTIONIST),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      let doctorId = req.query.doctorId as string | undefined;

      if (req.user!.role === Role.DOCTOR) {
        const doc = await prisma.doctorProfile.findUnique({
          where: { userId: req.user!.userId },
          select: { id: true },
        });
        if (!doc) {
          throw new NotFoundError('Doctor profile not found');
        }
        doctorId = doc.id;
      }

      const sessions = await prisma.scheduleSession.findMany({
        where: doctorId ? { doctorId } : undefined,
        include: {
          doctor: {
            include: { user: { select: { fullName: true } } },
          },
          _count: { select: { appointments: true } },
        },
        orderBy: [{ sessionDate: 'asc' }, { startTime: 'asc' }],
      });

      res.json({ sessions });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /api/schedules:
 *   post:
 *     tags: [Schedules]
 *     summary: Create a new doctor schedule session
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201: { description: Schedule session created }
 *       409: { description: Overlapping schedule session }
 */
router.post(
  '/',
  authenticate,
  requireRole(Role.DOCTOR, Role.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = createScheduleSchema.parse(req.body);

      if (timeToMinutes(data.startTime) >= timeToMinutes(data.endTime)) {
        throw new BadRequestError('endTime must be after startTime');
      }

      let doctorId = data.doctorId;
      if (req.user!.role === Role.DOCTOR) {
        const doc = await prisma.doctorProfile.findUnique({
          where: { userId: req.user!.userId },
          select: { id: true },
        });
        if (!doc) throw new NotFoundError('Doctor profile not found');
        if (doctorId && doctorId !== doc.id) {
          throw new ForbiddenError('Doctors can only create schedules for themselves');
        }
        doctorId = doc.id;
      }

      if (!doctorId) {
        throw new BadRequestError('doctorId is required');
      }

      const existingSessions = await prisma.scheduleSession.findMany({
        where: {
          doctorId,
          sessionDate: data.sessionDate,
          status: ScheduleStatus.ACTIVE,
        },
      });

      const hasOverlap = existingSessions.some((s) =>
        timesOverlap(s.startTime, s.endTime, data.startTime, data.endTime)
      );

      if (hasOverlap) {
        throw new ConflictError(
          'This schedule overlaps with an existing active session for this doctor.'
        );
      }

      const session = await prisma.$transaction(async (tx) => {
        const created = await tx.scheduleSession.create({
          data: {
            doctorId: doctorId!,
            sessionDate: data.sessionDate,
            sessionName: data.sessionName,
            startTime: data.startTime,
            endTime: data.endTime,
            slotDurationMinutes: data.slotDurationMinutes,
            capacity: data.capacity,
            status: ScheduleStatus.ACTIVE,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: req.user!.userId,
            action: 'SCHEDULE_CREATED',
            entity: 'ScheduleSession',
            entityId: created.id,
            metadata: {
              doctorId: created.doctorId,
              sessionDate: created.sessionDate,
              startTime: created.startTime,
              endTime: created.endTime,
            },
          },
        });

        return created;
      });

      res.status(201).json({ session });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /api/schedules/{id}:
 *   patch:
 *     tags: [Schedules]
 *     summary: Edit a schedule session and notify affected patients atomically
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Schedule updated }
 *       409: { description: Optimistic concurrency conflict or overlap }
 */
router.patch(
  '/:id',
  authenticate,
  requireRole(Role.DOCTOR, Role.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const data = updateScheduleSchema.parse(req.body);

      const session = await prisma.scheduleSession.findUnique({
        where: { id },
        include: {
          doctor: { include: { user: { select: { fullName: true } } } },
        },
      });

      if (!session) {
        throw new NotFoundError('Schedule session not found');
      }

      if (req.user!.role === Role.DOCTOR) {
        const doc = await prisma.doctorProfile.findUnique({
          where: { userId: req.user!.userId },
          select: { id: true },
        });
        if (!doc || doc.id !== session.doctorId) {
          throw new ForbiddenError('Doctors can only edit their own schedule');
        }
      }

      if (session.status !== ScheduleStatus.ACTIVE) {
        throw new BadRequestError('Cannot edit a cancelled schedule session');
      }

      if (data.version !== undefined && data.version !== session.version) {
        throw new ConflictError(
          'This schedule was modified by someone else. Please refresh and try again.'
        );
      }

      const newStart = data.startTime ?? session.startTime;
      const newEnd = data.endTime ?? session.endTime;
      const newDuration = data.slotDurationMinutes ?? session.slotDurationMinutes;

      if (timeToMinutes(newStart) >= timeToMinutes(newEnd)) {
        throw new BadRequestError('endTime must be after startTime');
      }

      const otherSessions = await prisma.scheduleSession.findMany({
        where: {
          doctorId: session.doctorId,
          sessionDate: session.sessionDate,
          status: ScheduleStatus.ACTIVE,
          id: { not: session.id },
        },
      });

      if (otherSessions.some((s) => timesOverlap(s.startTime, s.endTime, newStart, newEnd))) {
        throw new ConflictError('Updated times overlap with another active session.');
      }

      const validNewSlots = new Set(
        generateSlots(newStart, newEnd, newDuration).map((s) => s.startTime)
      );

      const result = await prisma.$transaction(async (tx) => {
        const updateRes = await tx.scheduleSession.updateMany({
          where: { id: session.id, version: session.version },
          data: {
            startTime: newStart,
            endTime: newEnd,
            slotDurationMinutes: newDuration,
            version: { increment: 1 },
          },
        });

        if (updateRes.count === 0) {
          throw new ConflictError(
            'Schedule version conflict. Please refresh and try again.'
          );
        }

        const updatedSession = await tx.scheduleSession.findUnique({
          where: { id: session.id },
        });

        const bookedAppointments = await tx.appointment.findMany({
          where: {
            scheduleSessionId: session.id,
            status: AppointmentStatus.BOOKED,
          },
        });

        const timeChanged =
          newStart !== session.startTime || newEnd !== session.endTime;
        const affectedAppointments = timeChanged ? bookedAppointments : [];

        if (affectedAppointments.length > 0) {
          await tx.appointment.updateMany({
            where: { id: { in: affectedAppointments.map((a) => a.id) } },
            data: { status: AppointmentStatus.RESCHEDULE_REQUIRED },
          });

          const reasonText = data.reason
            ? ` Reason: ${data.reason}`
            : '';

          await tx.notification.createMany({
            data: affectedAppointments.map((appt) => ({
              userId: appt.patientId,
              title: 'Schedule Changed - Reschedule Required',
              message: `Your appointment with ${session.doctor.user.fullName} on ${appt.appointmentDate} at ${appt.startTime} (Serial #${appt.serialNumber}) is affected by a schedule change.${reasonText} Please book a new slot.`,
              type: 'SCHEDULE_CHANGE',
              relatedEntityId: appt.id,
            })),
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: req.user!.userId,
            action: 'SCHEDULE_UPDATED',
            entity: 'ScheduleSession',
            entityId: session.id,
            metadata: {
              newStart,
              newEnd,
              newDuration,
              reason: data.reason || null,
              affectedCount: affectedAppointments.length,
            },
          },
        });

        return {
          session: updatedSession,
          affectedCount: affectedAppointments.length,
        };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /api/schedules/{id}/cancel:
 *   post:
 *     tags: [Schedules]
 *     summary: Cancel a schedule session and notify all affected patients atomically
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reason]
 *             properties:
 *               reason: { type: string }
 *     responses:
 *       200: { description: Schedule cancelled and patients notified }
 */
router.post(
  '/:id/cancel',
  authenticate,
  requireRole(Role.DOCTOR, Role.ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const { reason } = cancelScheduleSchema.parse(req.body);

      const session = await prisma.scheduleSession.findUnique({
        where: { id },
        include: {
          doctor: { include: { user: { select: { fullName: true } } } },
        },
      });

      if (!session) {
        throw new NotFoundError('Schedule session not found');
      }

      if (req.user!.role === Role.DOCTOR) {
        const doc = await prisma.doctorProfile.findUnique({
          where: { userId: req.user!.userId },
          select: { id: true },
        });
        if (!doc || doc.id !== session.doctorId) {
          throw new ForbiddenError('Doctors can only cancel their own schedule');
        }
      }

      if (session.status === ScheduleStatus.CANCELLED) {
        throw new BadRequestError('Schedule session is already cancelled');
      }

      const result = await prisma.$transaction(async (tx) => {
        const updatedSession = await tx.scheduleSession.update({
          where: { id: session.id },
          data: {
            status: ScheduleStatus.CANCELLED,
            cancelReason: reason.trim(),
            version: { increment: 1 },
          },
        });

        const affectedAppointments = await tx.appointment.findMany({
          where: {
            scheduleSessionId: session.id,
            status: AppointmentStatus.BOOKED,
          },
        });

        if (affectedAppointments.length > 0) {
          await tx.appointment.updateMany({
            where: { id: { in: affectedAppointments.map((a) => a.id) } },
            data: { status: AppointmentStatus.RESCHEDULE_REQUIRED },
          });

          await tx.notification.createMany({
            data: affectedAppointments.map((appt) => ({
              userId: appt.patientId,
              title: 'Doctor Schedule Cancelled',
              message: `Your appointment with ${session.doctor.user.fullName} on ${appt.appointmentDate} at ${appt.startTime} (Serial #${appt.serialNumber}) has been marked as Reschedule Required. Reason: ${reason.trim()}`,
              type: 'SCHEDULE_CHANGE',
              relatedEntityId: appt.id,
            })),
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: req.user!.userId,
            action: 'SCHEDULE_CANCELLED',
            entity: 'ScheduleSession',
            entityId: session.id,
            metadata: {
              reason: reason.trim(),
              affectedCount: affectedAppointments.length,
            },
          },
        });

        return {
          session: updatedSession,
          affectedCount: affectedAppointments.length,
        };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
