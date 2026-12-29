import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { ForbiddenError, NotFoundError } from '../utils/errors';

const router = Router();

/**
 * @openapi
 * /api/notifications/my:
 *   get:
 *     tags: [Notifications]
 *     summary: Get current user's notifications
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: List of notifications }
 */
router.get('/my', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ notifications });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/notifications/my/unread-count:
 *   get:
 *     tags: [Notifications]
 *     summary: Get unread notification count for current user
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: Unread count }
 */
router.get(
  '/my/unread-count',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const count = await prisma.notification.count({
        where: { userId: req.user!.userId, isRead: false },
      });
      res.json({ unreadCount: count });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /api/notifications/{id}/read:
 *   patch:
 *     tags: [Notifications]
 *     summary: Mark a notification as read
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Notification marked as read }
 */
router.patch(
  '/:id/read',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = String(req.params.id);
      const notification = await prisma.notification.findUnique({ where: { id } });

      if (!notification) {
        throw new NotFoundError('Notification not found');
      }
      if (notification.userId !== req.user!.userId) {
        throw new ForbiddenError('You can only mark your own notifications as read');
      }

      const updated = await prisma.notification.update({
        where: { id },
        data: { isRead: true },
      });

      res.json({ notification: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
