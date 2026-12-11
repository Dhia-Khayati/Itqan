import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { getIO } from '../lib/socket';
import { requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

// List message threads for the authenticated user
router.get('/threads', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.user!.userId;
  const role = req.user!.role;

  let requests;
  if (role === 'PRO') {
    const pro = await prisma.professionalProfile.findUnique({ where: { userId } });
    requests = await prisma.quoteRequest.findMany({
      where: {
        OR: [
          { targetProId: pro?.id },
          { quotes: { some: { proId: pro?.id } } },
          { booking: { proId: pro?.id } },
        ],
      },
      include: {
        client: { select: { id: true, fullName: true, city: true } },
        category: true,
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
    });
  } else {
    requests = await prisma.quoteRequest.findMany({
      where: { clientId: userId },
      include: {
        category: true,
        booking: { include: { pro: { include: { user: { select: { fullName: true } } } } } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  res.json({ threads: requests });
});

router.get('/:quoteRequestId', requireAuth, async (req: AuthRequest, res) => {
  const messages = await prisma.message.findMany({
    where: { quoteRequestId: String(req.params.quoteRequestId) },
    include: { sender: { select: { id: true, fullName: true, role: true } } },
    orderBy: { createdAt: 'asc' },
  });
  res.json({ messages });
});

router.post('/:quoteRequestId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { content, photoUrl } = z
      .object({ content: z.string().min(1), photoUrl: z.string().optional() })
      .parse(req.body);

    const message = await prisma.message.create({
      data: {
        quoteRequestId: String(req.params.quoteRequestId),
        senderId: req.user!.userId,
        content,
        photoUrl,
      },
      include: { sender: { select: { id: true, fullName: true, role: true } } },
    });

    getIO()?.to(`request:${req.params.quoteRequestId}`).emit('message:new', message);

    // Notify the other participant(s) in real time
    const qr = await prisma.quoteRequest.findUnique({
      where: { id: String(req.params.quoteRequestId) },
      include: {
        booking: { include: { pro: { select: { userId: true } } } },
        quotes: { include: { pro: { select: { userId: true } } } },
      },
    });
    if (qr) {
      const recipientIds = new Set<string>();
      recipientIds.add(qr.clientId);
      if (qr.booking?.pro?.userId) recipientIds.add(qr.booking.pro.userId);
      qr.quotes.forEach((q) => recipientIds.add(q.pro.userId));
      recipientIds.delete(req.user!.userId);

      for (const recipientId of recipientIds) {
        const notif = await prisma.notification.create({
          data: {
            userId: recipientId,
            title: `Message de ${message.sender.fullName}`,
            body: content.slice(0, 120),
            type: 'MESSAGE',
          },
        });
        getIO()?.to(`user:${recipientId}`).emit('notification:new', notif);
      }
    }

    res.status(201).json({ message });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Erreur lors de l’envoi du message' });
  }
});

export default router;
