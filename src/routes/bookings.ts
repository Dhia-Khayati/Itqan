import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { getIO } from '../lib/socket';
import { requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

const VALID_STATUSES = [
  'REQUEST_SENT',
  'AWAITING_QUOTES',
  'QUOTE_RECEIVED',
  'QUOTE_ACCEPTED',
  'APPOINTMENT_CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
];

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.user!.userId;
  const role = req.user!.role;

  let where: any = { clientId: userId };
  if (role === 'PRO') {
    const pro = await prisma.professionalProfile.findUnique({ where: { userId } });
    if (pro) where = { proId: pro.id };
  }

  const bookings = await prisma.booking.findMany({
    where,
    include: {
      client: { select: { id: true, fullName: true, phone: true, city: true } },
      pro: {
        include: {
          user: { select: { id: true, fullName: true, phone: true, city: true } },
          primaryCategory: true,
        },
      },
      quoteRequest: { include: { category: true } },
      review: true,
      transaction: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  res.json({ bookings });
});

router.patch('/:id/status', requireAuth, async (req: AuthRequest, res) => {
  const { status } = z.object({ status: z.enum(VALID_STATUSES as [string, ...string[]]) }).parse(req.body);

  const booking = await prisma.booking.findUnique({
    where: { id: String(req.params.id) },
    include: { pro: true },
  });

  if (!booking) {
    res.status(404).json({ error: 'Réservation introuvable' });
    return;
  }

  const updated = await prisma.booking.update({
    where: { id: booking.id },
    data: { status },
  });

  if (status === 'COMPLETED') {
    await prisma.transaction.updateMany({
      where: { bookingId: booking.id },
      data: { status: 'PAID' },
    });
  }

  const notifyUserId = req.user!.userId === booking.clientId ? booking.pro.userId : booking.clientId;
  const notif = await prisma.notification.create({
    data: {
      userId: notifyUserId,
      title: 'Mise à jour de réservation',
      body: `Statut changé vers : ${status}`,
      type: 'STATUS_CHANGE',
    },
  });
  getIO()?.to(`user:${notifyUserId}`).emit('notification:new', notif);

  res.json({ booking: updated });
});

// Client submits review strictly linked to a COMPLETED booking
router.post('/:id/review', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { rating, comment, photoUrl } = z
      .object({
        rating: z.number().int().min(1).max(5),
        comment: z.string().min(3),
        photoUrl: z.string().optional(),
      })
      .parse(req.body);

    const booking = await prisma.booking.findUnique({
      where: { id: String(req.params.id) },
      include: { review: true },
    });

    if (!booking) {
      res.status(404).json({ error: 'Réservation introuvable' });
      return;
    }
    if (booking.clientId !== req.user!.userId) {
      res.status(403).json({ error: 'Seul le client de cette réservation peut laisser un avis.' });
      return;
    }
    if (booking.status !== 'COMPLETED') {
      res.status(400).json({ error: 'Vous ne pouvez noter qu’une prestation terminée.' });
      return;
    }
    if (booking.review) {
      res.status(409).json({ error: 'Vous avez déjà évalué cette prestation.' });
      return;
    }

    const review = await prisma.review.create({
      data: {
        bookingId: booking.id,
        clientId: req.user!.userId,
        proId: booking.proId,
        rating,
        comment,
        photoUrl,
      },
    });

    const stats = await prisma.review.aggregate({
      where: { proId: booking.proId },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await prisma.professionalProfile.update({
      where: { id: booking.proId },
      data: {
        ratingAvg: Math.round((stats._avg.rating || 0) * 10) / 10,
        reviewCount: stats._count.rating,
      },
    });

    res.status(201).json({ review });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Impossible de publier l’avis' });
  }
});

export default router;
