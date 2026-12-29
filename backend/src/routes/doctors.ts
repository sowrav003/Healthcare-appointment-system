import { Router, Request, Response, NextFunction } from 'express';
import { AppointmentStatus, ScheduleStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { getDhakaToday, isSlotInPast } from '../utils/date';
import { BadRequestError, NotFoundError } from '../utils/errors';

const router = Router();

/**
 * @openapi
 * /api/doctors:
 *   get:
 *     tags: [Doctors]
 *     summary: List all active doctors with today's session & queue summary
 *     responses:
 *       200: { description: List of active doctors }
 */
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const today = getDhakaToday();
    const doctors = await prisma.doctorProfile.findMany({
      where: { isActive: true },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
          },
        },
        scheduleSessions: {
          where: {
            sessionDate: today,
            status: ScheduleStatus.ACTIVE,
          },
          orderBy: { startTime: 'asc' },
        },
      },
      orderBy: { user: { fullName: 'asc' } },
    });

    const enriched = await Promise.all(
      doctors.map(async (doc) => {
        const serving = await prisma.appointment.findFirst({
          where: {
            doctorId: doc.id,
            appointmentDate: today,
            status: AppointmentStatus.IN_CONSULTATION,
          },
          select: { serialNumber: true },
        });
        return {
          ...doc,
          isSittingToday: doc.scheduleSessions.length > 0,
          todaySessions: doc.scheduleSessions,
          currentServingSerial: serving?.serialNumber ?? null,
        };
      })
    );

    res.json({ doctors: enriched });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/doctors/{id}/availability:
 *   get:
 *     tags: [Doctors]
 *     summary: Get doctor details and sessions for the next 7 days (or specific date)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: date
 *         schema: { type: string, example: "2026-12-29" }
 *     responses:
 *       200: { description: Doctor availability and sessions }
 *       404: { description: Doctor not found }
 */
router.get('/:id/availability', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorId = String(req.params.id);
    const dateParam = req.query.date as string | undefined;
    const today = getDhakaToday();

    if (dateParam && !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      throw new BadRequestError('date must be in YYYY-MM-DD format');
    }

    const doctor = await prisma.doctorProfile.findUnique({
      where: { id: doctorId },
      include: {
        user: { select: { fullName: true, email: true } },
      },
    });

    if (!doctor) {
      throw new NotFoundError('Doctor not found');
    }

    const end7Days = new Date(new Date(`${today}T00:00:00Z`).getTime() + 6 * 86400000)
      .toISOString()
      .slice(0, 10);

    const sessions = await prisma.scheduleSession.findMany({
      where: {
        doctorId,
        status: ScheduleStatus.ACTIVE,
        ...(dateParam
          ? { sessionDate: dateParam }
          : { sessionDate: { gte: today, lte: end7Days } }),
      },
      orderBy: [{ sessionDate: 'asc' }, { startTime: 'asc' }],
    });

    const enrichedSessions = await Promise.all(
      sessions.map(async (session) => {
        const remainingSpots = Math.max(0, session.capacity - session.lastSerial);
        const isFull = session.lastSerial >= session.capacity;
        const isEnded = isSlotInPast(session.sessionDate, session.endTime);

        let currentServingSerial: number | null = null;
        if (session.sessionDate === today) {
          const serving = await prisma.appointment.findFirst({
            where: {
              scheduleSessionId: session.id,
              status: AppointmentStatus.IN_CONSULTATION,
            },
            select: { serialNumber: true },
          });
          currentServingSerial = serving?.serialNumber ?? null;
        }

        return {
          ...session,
          bookedCount: session.lastSerial,
          remainingSpots,
          isFull,
          isEnded,
          isBookable: !isFull && !isEnded,
          currentServingSerial,
        };
      })
    );

    res.json({
      doctor,
      date: dateParam || today,
      sessions: enrichedSessions,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
