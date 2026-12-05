import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const notifications = await prisma.notification.findMany({
    where: { userId: req.user!.userId },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
  res.json({ notifications });
});

router.patch('/:id/read', requireAuth, async (req: AuthRequest, res) => {
  await prisma.notification.updateMany({
    where: { id: String(req.params.id), userId: req.user!.userId },
    data: { isRead: true },
  });
  res.json({ ok: true });
});

export default router;
