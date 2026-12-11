import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { getIO } from '../lib/socket';
import { requireAuth, requireRole, AuthRequest } from '../middleware/auth';

const router = Router();

const createRequestSchema = z.object({
  categoryId: z.string().min(1),
  targetProId: z.string().optional(),
  title: z.string().min(3),
  description: z.string().min(5),
  photos: z.array(z.string()).optional(),
  address: z.string().min(3),
  city: z.string().min(2),
  lat: z.number().optional(),
  lng: z.number().optional(),
  preferredDate: z.string().min(4),
  preferredSlot: z.string().optional(),
});

// Client creates a 6-step quote request
router.post('/requests', requireAuth, async (req: AuthRequest, res) => {
  try {
    const data = createRequestSchema.parse(req.body);
    const quoteRequest = await prisma.quoteRequest.create({
      data: {
        clientId: req.user!.userId,
        categoryId: data.categoryId,
        targetProId: data.targetProId,
        title: data.title,
        description: data.description,
        photos: JSON.stringify(data.photos || []),
        address: data.address,
        city: data.city,
        lat: data.lat,
        lng: data.lng,
        preferredDate: data.preferredDate,
        preferredSlot: data.preferredSlot || 'Matin (08h-12h)',
        status: 'AWAITING_QUOTES',
      },
      include: { category: true },
    });

    // Notify matching verified/available professionals
    const now = new Date();
    const matchingPros = await prisma.professionalProfile.findMany({
      where: data.targetProId
        ? {
            id: data.targetProId,
            subscriptions: { some: { status: 'ACTIVE', expiresAt: { gt: now } } },
          }
        : {
            primaryCategoryId: data.categoryId,
            isAvailable: true,
            subscriptions: { some: { status: 'ACTIVE', expiresAt: { gt: now } } },
          },
      select: { userId: true },
    });

    if (matchingPros.length > 0) {
      await prisma.notification.createMany({
        data: matchingPros.map((p) => ({
          userId: p.userId,
          title: 'Nouvelle demande de devis',
          body: `${quoteRequest.title} à ${quoteRequest.city}`,
          type: 'QUOTE_NEW',
        })),
      });
      matchingPros.forEach((p) => {
        getIO()?.to(`user:${p.userId}`).emit('notification:new', {
          title: 'Nouvelle demande de devis',
          body: `${quoteRequest.title} à ${quoteRequest.city}`,
          type: 'QUOTE_NEW',
        });
      });
    }

    res.status(201).json({ quoteRequest });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Impossible de créer la demande' });
  }
});

// Client gets their quote requests + received quotes
router.get('/requests/mine', requireAuth, async (req: AuthRequest, res) => {
  const requests = await prisma.quoteRequest.findMany({
    where: { clientId: req.user!.userId },
    include: {
      category: true,
      quotes: {
        include: {
          pro: {
            include: {
              user: { select: { fullName: true, avatarUrl: true, city: true } },
            },
          },
        },
        orderBy: { priceTnd: 'asc' },
      },
      booking: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  res.json({
    requests: requests.map((r) => ({ ...r, photos: JSON.parse(r.photos || '[]') })),
  });
});

// Pro submits a quote for a request
router.post('/requests/:id/offers', requireAuth, requireRole('PRO'), async (req: AuthRequest, res) => {
  try {
    const { priceTnd, estimatedDelay, message } = z
      .object({
        priceTnd: z.number().positive(),
        estimatedDelay: z.string().min(2),
        message: z.string().min(3),
      })
      .parse(req.body);

    const pro = await prisma.professionalProfile.findUnique({
      where: { userId: req.user!.userId },
      include: { user: true },
    });
    if (!pro) {
      res.status(404).json({ error: 'Profil professionnel requis' });
      return;
    }

    const activeSub = await prisma.subscription.findFirst({
      where: { proId: pro.id, status: 'ACTIVE', expiresAt: { gt: new Date() } },
    });
    if (!activeSub) {
      res.status(403).json({ error: 'Abonnement annuel actif requis pour envoyer un devis.' });
      return;
    }

    const request = await prisma.quoteRequest.findUnique({ where: { id: String(req.params.id) } });
    if (!request) {
      res.status(404).json({ error: 'Demande introuvable' });
      return;
    }

    const quote = await prisma.quote.create({
      data: {
        quoteRequestId: request.id,
        proId: pro.id,
        priceTnd,
        estimatedDelay,
        message,
      },
    });

    await prisma.quoteRequest.update({
      where: { id: request.id },
      data: { status: 'QUOTE_RECEIVED' },
    });

    const notif = await prisma.notification.create({
      data: {
        userId: request.clientId,
        title: 'Nouveau devis reçu',
        body: `${pro.user.fullName} propose ${priceTnd} TND (${estimatedDelay})`,
        type: 'QUOTE_NEW',
      },
    });
    getIO()?.to(`user:${request.clientId}`).emit('notification:new', notif);

    res.status(201).json({ quote });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Erreur lors de l’envoi du devis' });
  }
});

// Client accepts a quote -> creates Booking + Transaction stub
router.post('/offers/:quoteId/accept', requireAuth, async (req: AuthRequest, res) => {
  const quote = await prisma.quote.findUnique({
    where: { id: String(req.params.quoteId) },
    include: { quoteRequest: true, pro: true },
  });

  if (!quote || quote.quoteRequest.clientId !== req.user!.userId) {
    res.status(404).json({ error: 'Devis introuvable' });
    return;
  }

  await prisma.$transaction([
    prisma.quote.update({ where: { id: quote.id }, data: { status: 'ACCEPTED' } }),
    prisma.quote.updateMany({
      where: { quoteRequestId: quote.quoteRequestId, id: { not: quote.id } },
      data: { status: 'REJECTED' },
    }),
    prisma.quoteRequest.update({
      where: { id: quote.quoteRequestId },
      data: { status: 'QUOTE_ACCEPTED' },
    }),
  ]);

  const booking = await prisma.booking.create({
    data: {
      quoteRequestId: quote.quoteRequestId,
      clientId: req.user!.userId,
      proId: quote.proId,
      agreedPriceTnd: quote.priceTnd,
      scheduledDate: quote.quoteRequest.preferredDate,
      status: 'APPOINTMENT_CONFIRMED',
      paymentMethod: 'CASH',
    },
    include: {
      pro: { include: { user: { select: { fullName: true, phone: true } } } },
      quoteRequest: { include: { category: true } },
    },
  });

  const commissionTnd = Math.round(quote.priceTnd * 0.1 * 100) / 100;
  await prisma.transaction.create({
    data: {
      bookingId: booking.id,
      amountTnd: quote.priceTnd,
      commissionTnd,
      netProTnd: quote.priceTnd - commissionTnd,
      method: 'CASH',
      status: 'PENDING',
      receiptNumber: `ITQ-${Date.now().toString().slice(-6)}`,
    },
  });

  const notif = await prisma.notification.create({
    data: {
      userId: quote.pro.userId,
      title: 'Devis accepté !',
      body: `Votre devis de ${quote.priceTnd} TND a été accepté pour le ${quote.quoteRequest.preferredDate}.`,
      type: 'QUOTE_ACCEPTED',
    },
  });
  getIO()?.to(`user:${quote.pro.userId}`).emit('notification:new', notif);

  res.status(201).json({ booking });
});

export default router;
