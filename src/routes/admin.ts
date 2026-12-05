import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { getIO } from '../lib/socket';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

router.use(requireAuth, requireRole('ADMIN'));

router.get('/stats', async (_req, res) => {
  const [clientsCount, prosCount, verifiedProsCount, requestsCount, bookingsCount, transactions] =
    await Promise.all([
      prisma.user.count({ where: { role: 'CLIENT' } }),
      prisma.professionalProfile.count(),
      prisma.professionalProfile.count({ where: { verificationStatus: 'VERIFIED' } }),
      prisma.quoteRequest.count(),
      prisma.booking.count(),
      prisma.transaction.findMany(),
    ]);

  const grossVolumeTnd = transactions.reduce((s, t) => s + t.amountTnd, 0);
  const totalCommissionsTnd = transactions.reduce((s, t) => s + t.commissionTnd, 0);

  res.json({
    stats: {
      clientsCount,
      prosCount,
      verifiedProsCount,
      pendingProsCount: prosCount - verifiedProsCount,
      requestsCount,
      bookingsCount,
      grossVolumeTnd,
      totalCommissionsTnd,
    },
  });
});

router.get('/users', async (_req, res) => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      role: true,
      fullName: true,
      phone: true,
      email: true,
      city: true,
      isActive: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ users });
});

router.get('/professionals', async (_req, res) => {
  const professionals = await prisma.professionalProfile.findMany({
    include: {
      user: { select: { id: true, fullName: true, phone: true, email: true, city: true } },
      primaryCategory: true,
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ professionals });
});

router.patch('/professionals/:id/verify', async (req, res) => {
  const { status } = z.object({ status: z.enum(['VERIFIED', 'REJECTED', 'PENDING']) }).parse(req.body);
  const pro = await prisma.professionalProfile.update({
    where: { id: String(req.params.id) },
    data: { verificationStatus: status },
    include: { user: true },
  });

  const notif = await prisma.notification.create({
    data: {
      userId: pro.userId,
      title: status === 'VERIFIED' ? 'Profil vérifié !' : 'Mise à jour de vérification',
      body:
        status === 'VERIFIED'
          ? 'Félicitations, votre badge « Profil vérifié » ITQAN est désormais actif.'
          : `Statut de vérification : ${status}`,
      type: 'VERIFICATION',
    },
  });
  getIO()?.to(`user:${pro.userId}`).emit('notification:new', notif);

  res.json({ professional: pro });
});

router.get('/bookings', async (_req, res) => {
  const bookings = await prisma.booking.findMany({
    include: {
      client: { select: { fullName: true, city: true } },
      pro: { include: { user: { select: { fullName: true } }, primaryCategory: true } },
      transaction: true,
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ bookings });
});

router.get('/reviews', async (_req, res) => {
  const reviews = await prisma.review.findMany({
    include: {
      client: { select: { fullName: true } },
      pro: { include: { user: { select: { fullName: true } } } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ reviews });
});

router.patch('/reviews/:id/flag', async (req, res) => {
  const { isFlagged } = z.object({ isFlagged: z.boolean() }).parse(req.body);
  const review = await prisma.review.update({
    where: { id: String(req.params.id) },
    data: { isFlagged },
  });
  res.json({ review });
});

export default router;
