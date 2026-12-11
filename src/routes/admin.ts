import { Router } from 'express';
import bcrypt from 'bcryptjs';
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

  const grossVolumeTnd = transactions.reduce((s: number, t: any) => s + t.amountTnd, 0);
  const totalCommissionsTnd = transactions.reduce((s: number, t: any) => s + t.commissionTnd, 0);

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

// --- USERS FULL CONTROL ---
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

router.post('/users', async (req, res) => {
  try {
    const data = z
      .object({
        fullName: z.string().min(2),
        phone: z.string().min(8),
        email: z.string().email().optional().or(z.literal('')),
        password: z.string().min(6),
        role: z.enum(['CLIENT', 'PRO', 'ADMIN']).default('CLIENT'),
        city: z.string().default('Tunis'),
      })
      .parse(req.body);

    const passwordHash = await bcrypt.hash(data.password, 10);
    const user = await prisma.user.create({
      data: {
        fullName: data.fullName,
        phone: data.phone,
        email: data.email || null,
        passwordHash,
        role: data.role,
        city: data.city,
      },
      select: { id: true, fullName: true, phone: true, role: true, city: true, isActive: true },
    });
    res.status(201).json({ user });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Impossible de créer l’utilisateur' });
  }
});

router.patch('/users/:id/status', async (req, res) => {
  const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
  const user = await prisma.user.update({
    where: { id: String(req.params.id) },
    data: { isActive },
    select: { id: true, isActive: true },
  });
  res.json({ user });
});

router.patch('/users/:id/role', async (req, res) => {
  const { role } = z.object({ role: z.enum(['CLIENT', 'PRO', 'ADMIN']) }).parse(req.body);
  const user = await prisma.user.update({
    where: { id: String(req.params.id) },
    data: { role },
    select: { id: true, role: true },
  });
  res.json({ user });
});

router.delete('/users/:id', async (req, res) => {
  await prisma.user.delete({ where: { id: String(req.params.id) } });
  res.json({ ok: true });
});

// --- PROFESSIONALS FULL CONTROL ---
router.get('/professionals', async (_req, res) => {
  const professionals = await prisma.professionalProfile.findMany({
    include: {
      user: { select: { id: true, fullName: true, phone: true, email: true, city: true, isActive: true } },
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

router.patch('/professionals/:id/premium', async (req, res) => {
  const { isPremium } = z.object({ isPremium: z.boolean() }).parse(req.body);
  const pro = await prisma.professionalProfile.update({
    where: { id: String(req.params.id) },
    data: { isPremium },
  });
  res.json({ professional: pro });
});

// --- CATEGORIES FULL CRUD ---
router.post('/categories', async (req, res) => {
  try {
    const data = z
      .object({
        slug: z.string().min(2),
        nameFr: z.string().min(2),
        nameAr: z.string().min(2),
        nameEn: z.string().min(2),
        icon: z.string().default('construct'),
        isPopular: z.boolean().default(false),
      })
      .parse(req.body);

    const category = await prisma.category.create({ data });
    res.status(201).json({ category });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Erreur création catégorie' });
  }
});

router.patch('/categories/:id', async (req, res) => {
  const { isPopular } = z.object({ isPopular: z.boolean() }).parse(req.body);
  const category = await prisma.category.update({
    where: { id: String(req.params.id) },
    data: { isPopular },
  });
  res.json({ category });
});

router.delete('/categories/:id', async (req, res) => {
  await prisma.category.delete({ where: { id: String(req.params.id) } });
  res.json({ ok: true });
});

// --- REQUESTS & BOOKINGS FULL CONTROL ---
router.get('/requests', async (_req, res) => {
  const requests = await prisma.quoteRequest.findMany({
    include: {
      client: { select: { fullName: true, phone: true } },
      category: true,
      quotes: true,
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ requests });
});

router.delete('/requests/:id', async (req, res) => {
  await prisma.quoteRequest.delete({ where: { id: String(req.params.id) } });
  res.json({ ok: true });
});

router.get('/bookings', async (_req, res) => {
  const bookings = await prisma.booking.findMany({
    include: {
      client: { select: { fullName: true, city: true, phone: true } },
      pro: { include: { user: { select: { fullName: true, phone: true } }, primaryCategory: true } },
      transaction: true,
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ bookings });
});

router.patch('/bookings/:id/status', async (req, res) => {
  const { status } = z
    .object({
      status: z.enum([
        'REQUEST_SENT',
        'AWAITING_QUOTES',
        'QUOTE_RECEIVED',
        'QUOTE_ACCEPTED',
        'APPOINTMENT_CONFIRMED',
        'IN_PROGRESS',
        'COMPLETED',
        'CANCELLED',
      ]),
    })
    .parse(req.body);

  const booking = await prisma.booking.update({
    where: { id: String(req.params.id) },
    data: { status },
  });
  if (status === 'COMPLETED') {
    await prisma.transaction.updateMany({
      where: { bookingId: booking.id },
      data: { status: 'PAID' },
    });
  }
  res.json({ booking });
});

// --- REVIEWS MODERATION ---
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

router.delete('/reviews/:id', async (req, res) => {
  const review = await prisma.review.delete({ where: { id: String(req.params.id) } });
  const stats = await prisma.review.aggregate({
    where: { proId: review.proId },
    _avg: { rating: true },
    _count: { rating: true },
  });
  await prisma.professionalProfile.update({
    where: { id: review.proId },
    data: {
      ratingAvg: Math.round((stats._avg.rating || 0) * 10) / 10,
      reviewCount: stats._count.rating,
    },
  });
  res.json({ ok: true });
});

// --- GLOBAL BROADCAST NOTIFICATION ---
router.post('/broadcast', async (req, res) => {
  const { targetRole, title, body } = z
    .object({
      targetRole: z.enum(['ALL', 'CLIENT', 'PRO']).default('ALL'),
      title: z.string().min(2),
      body: z.string().min(2),
    })
    .parse(req.body);

  const users = await prisma.user.findMany({
    where: targetRole === 'ALL' ? { isActive: true } : { role: targetRole, isActive: true },
    select: { id: true },
  });

  if (users.length > 0) {
    await prisma.notification.createMany({
      data: users.map((u) => ({
        userId: u.id,
        title,
        body,
        type: 'ANNOUNCEMENT',
      })),
    });
    users.forEach((u) => {
      getIO()?.to(`user:${u.id}`).emit('notification:new', { title, body, type: 'ANNOUNCEMENT' });
    });
  }

  res.status(201).json({ sentCount: users.length });
});

// --- SUBSCRIPTIONS & PAYMENTS MANAGEMENT ---
router.get('/subscriptions', async (_req, res) => {
  const subscriptions = await prisma.subscription.findMany({
    include: {
      pro: {
        include: {
          user: { select: { id: true, fullName: true, phone: true, city: true } },
          primaryCategory: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ subscriptions });
});

router.patch('/subscriptions/:id', async (req, res) => {
  const { status, renewYears } = z
    .object({
      status: z.enum(['ACTIVE', 'REJECTED', 'SUSPENDED', 'EXPIRED', 'PENDING']),
      renewYears: z.number().int().min(1).max(5).optional(),
    })
    .parse(req.body);

  const existing = await prisma.subscription.findUnique({
    where: { id: String(req.params.id) },
    include: { pro: true },
  });
  if (!existing) {
    res.status(404).json({ error: 'Abonnement introuvable' });
    return;
  }

  const now = new Date();
  let startsAt = existing.startsAt;
  let expiresAt = existing.expiresAt;

  if (status === 'ACTIVE') {
    const years = renewYears || 1;
    const base = existing.expiresAt && existing.expiresAt > now ? existing.expiresAt : now;
    startsAt = existing.startsAt || now;
    expiresAt = new Date(base.getTime() + years * 365 * 24 * 60 * 60 * 1000);
  }

  const subscription = await prisma.subscription.update({
    where: { id: existing.id },
    data: { status, startsAt, expiresAt },
  });

  if (status === 'ACTIVE') {
    await prisma.professionalProfile.update({
      where: { id: existing.proId },
      data: { isAvailable: true },
    });
  }

  const notif = await prisma.notification.create({
    data: {
      userId: existing.pro.userId,
      title: status === 'ACTIVE' ? 'Abonnement activé !' : 'Mise à jour de votre abonnement',
      body:
        status === 'ACTIVE'
          ? `Votre abonnement annuel ITQAN est actif jusqu’au ${expiresAt?.toISOString().slice(0, 10)}.`
          : `Statut de votre abonnement : ${status}`,
      type: 'VERIFICATION',
    },
  });
  getIO()?.to(`user:${existing.pro.userId}`).emit('notification:new', notif);

  res.json({ subscription });
});

export default router;
