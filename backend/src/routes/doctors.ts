import { Router, Request, Response, NextFunction } from 'express';
import { ScheduleStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { getDhakaToday, isSlotInPast } from '../utils/date';
import { BadRequestError, NotFoundError } from '../utils/errors';

const router = Router();

/**
 * @openapi
 * /api/doctors:
 *   get:
 *     tags: [Doctors]
 *     summary: List all active doctors
 *     responses:
 *       200: { description: List of active doctors }
 */
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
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
      },
      orderBy: { user: { fullName: 'asc' } },
    });

    res.json({ doctors });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/doctors/{id}/availability:
 *   get:
 *     tags: [Doctors]
 *     summary: Get available slots for a doctor on a given date
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: date
 *         schema: { type: string, example: "2026-12-28" }
 *     responses:
 *       200: { description: Doctor availability and slots }
 *       404: { description: Doctor not found }
 */
router.get('/:id/availability', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doctorId = String(req.params.id);
    const date = (req.query.date as string) || getDhakaToday();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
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

    const sessions = await prisma.scheduleSession.findMany({
      where: {
        doctorId,
        sessionDate: date,
        status: ScheduleStatus.ACTIVE,
      },
      orderBy: { startTime: 'asc' },
    });

    const enrichedSessions = sessions.map((session) => {
      const remainingSpots = Math.max(0, session.capacity - session.lastSerial);
      const isFull = session.lastSerial >= session.capacity;
      const isEnded = isSlotInPast(date, session.endTime);
      return {
        ...session,
        remainingSpots,
        isFull,
        isEnded,
        isBookable: !isFull && !isEnded,
      };
    });

    res.json({
      doctor,
      date,
      sessions: enrichedSessions,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
