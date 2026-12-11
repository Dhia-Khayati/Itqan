import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, requireRole, AuthRequest } from '../middleware/auth';

const router = Router();

router.get('/me', requireAuth, requireRole('PRO'), async (req: AuthRequest, res) => {
  const pro = await prisma.professionalProfile.findUnique({
    where: { userId: req.user!.userId },
  });
  if (!pro) {
    res.status(404).json({ error: 'Profil professionnel introuvable' });
    return;
  }
  const subscriptions = await prisma.subscription.findMany({
    where: { proId: pro.id },
    orderBy: { createdAt: 'desc' },
  });
  res.json({
    current: subscriptions[0] || null,
    subscriptions,
  });
});

router.post('/', requireAuth, requireRole('PRO'), async (req: AuthRequest, res) => {
  try {
    const data = z
      .object({
        paymentMethod: z.enum(['D17', 'MANDAT_MINUTE', 'VIREMENT_BANCAIRE', 'FLOUSSI', 'AUTRE']),
        amountTnd: z.number().positive().default(120),
        receiptImageUrl: z.string().min(5),
        referenceNote: z.string().optional(),
      })
      .parse(req.body);

    const pro = await prisma.professionalProfile.findUnique({
      where: { userId: req.user!.userId },
    });
    if (!pro) {
      res.status(404).json({ error: 'Profil professionnel introuvable' });
      return;
    }

    const subscription = await prisma.subscription.create({
      data: {
        proId: pro.id,
        paymentMethod: data.paymentMethod,
        amountTnd: data.amountTnd,
        receiptImageUrl: data.receiptImageUrl,
        referenceNote: data.referenceNote,
        status: 'PENDING',
      },
    });

    res.status(201).json({ subscription });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Données d’abonnement invalides' });
  }
});

export default router;
