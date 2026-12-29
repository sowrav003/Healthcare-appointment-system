import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { AppointmentStatus, Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate, requireRole } from '../middleware/auth';
import { getDhakaToday } from '../utils/date';
import { ConflictError, NotFoundError } from '../utils/errors';

const router = Router();

router.use(authenticate, requireRole(Role.ADMIN));

const createDoctorSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).default('Demo@1234'),
  fullName: z.string().min(2),
  phone: z.string().optional(),
  specialty: z.string().min(2),
  avgConsultMinutes: z.number().int().min(5).max(120).default(15),
  branch: z.string().default('Main Branch'),
});

const updateDoctorSchema = z.object({
  fullName: z.string().min(2).optional(),
  specialty: z.string().min(2).optional(),
  avgConsultMinutes: z.number().int().min(5).max(120).optional(),
  isActive: z.boolean().optional(),
});

/**
 * @openapi
 * /api/admin/summary:
 *   get:
 *     tags: [Admin]
 *     summary: Get real-time operational summary counts from database
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: Operational summary }
 */
router.get('/summary', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const today = getDhakaToday();

    const [
      todayAppointments,
      checkedInCount,
      completedCount,
      cancelledCount,
      scheduleChangesCount,
    ] = await Promise.all([
      prisma.appointment.count({ where: { appointmentDate: today } }),
      prisma.appointment.count({
        where: { appointmentDate: today, status: AppointmentStatus.CHECKED_IN },
      }),
      prisma.appointment.count({
        where: { appointmentDate: today, status: AppointmentStatus.COMPLETED },
      }),
      prisma.appointment.count({
        where: { appointmentDate: today, status: AppointmentStatus.CANCELLED },
      }),
      prisma.auditLog.count({
        where: {
          action: { in: ['SCHEDULE_UPDATED', 'SCHEDULE_CANCELLED'] },
        },
      }),
    ]);

    res.json({
      date: today,
      todayAppointments,
      checkedInCount,
      completedCount,
      cancelledCount,
      scheduleChangesCount,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/admin/doctors:
 *   get:
 *     tags: [Admin]
 *     summary: List all doctors (active and inactive)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: List of doctors }
 */
router.get('/doctors', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const doctors = await prisma.doctorProfile.findMany({
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ doctors });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/admin/doctors:
 *   post:
 *     tags: [Admin]
 *     summary: Create a new doctor account and profile
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201: { description: Doctor created }
 */
router.post('/doctors', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createDoctorSchema.parse(req.body);
    const email = data.email.toLowerCase().trim();

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictError('Email is already in use');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);

    const doctor = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          fullName: data.fullName.trim(),
          phone: data.phone?.trim() || null,
          role: Role.DOCTOR,
          branch: data.branch,
        },
      });

      return tx.doctorProfile.create({
        data: {
          userId: user.id,
          specialty: data.specialty.trim(),
          avgConsultMinutes: data.avgConsultMinutes,
          branch: data.branch,
          isActive: true,
        },
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true } },
        },
      });
    });

    res.status(201).json({ doctor });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/admin/doctors/{id}:
 *   patch:
 *     tags: [Admin]
 *     summary: Update a doctor profile
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Doctor updated }
 */
router.patch('/doctors/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = String(req.params.id);
    const data = updateDoctorSchema.parse(req.body);

    const existing = await prisma.doctorProfile.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError('Doctor not found');
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (data.fullName) {
        await tx.user.update({
          where: { id: existing.userId },
          data: { fullName: data.fullName.trim() },
        });
      }

      return tx.doctorProfile.update({
        where: { id },
        data: {
          ...(data.specialty !== undefined ? { specialty: data.specialty.trim() } : {}),
          ...(data.avgConsultMinutes !== undefined
            ? { avgConsultMinutes: data.avgConsultMinutes }
            : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        },
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true } },
        },
      });
    });

    res.json({ doctor: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
