"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../lib/socket");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
// List message threads for the authenticated user
router.get('/threads', auth_1.requireAuth, async (req, res) => {
    const userId = req.user.userId;
    const role = req.user.role;
    let requests;
    if (role === 'PRO') {
        const pro = await prisma_1.prisma.professionalProfile.findUnique({ where: { userId } });
        requests = await prisma_1.prisma.quoteRequest.findMany({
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
    }
    else {
        requests = await prisma_1.prisma.quoteRequest.findMany({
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
router.get('/:quoteRequestId', auth_1.requireAuth, async (req, res) => {
    const messages = await prisma_1.prisma.message.findMany({
        where: { quoteRequestId: String(req.params.quoteRequestId) },
        include: { sender: { select: { id: true, fullName: true, role: true } } },
        orderBy: { createdAt: 'asc' },
    });
    res.json({ messages });
});
router.post('/:quoteRequestId', auth_1.requireAuth, async (req, res) => {
    try {
        const { content, photoUrl } = zod_1.z
            .object({ content: zod_1.z.string().min(1), photoUrl: zod_1.z.string().optional() })
            .parse(req.body);
        const message = await prisma_1.prisma.message.create({
            data: {
                quoteRequestId: String(req.params.quoteRequestId),
                senderId: req.user.userId,
                content,
                photoUrl,
            },
            include: { sender: { select: { id: true, fullName: true, role: true } } },
        });
        (0, socket_1.getIO)()?.to(`request:${req.params.quoteRequestId}`).emit('message:new', message);
        // Notify the other participant(s) in real time
        const qr = await prisma_1.prisma.quoteRequest.findUnique({
            where: { id: String(req.params.quoteRequestId) },
            include: {
                booking: { include: { pro: { select: { userId: true } } } },
                quotes: { include: { pro: { select: { userId: true } } } },
            },
        });
        if (qr) {
            const recipientIds = new Set();
            recipientIds.add(qr.clientId);
            if (qr.booking?.pro?.userId)
                recipientIds.add(qr.booking.pro.userId);
            qr.quotes.forEach((q) => recipientIds.add(q.pro.userId));
            recipientIds.delete(req.user.userId);
            for (const recipientId of recipientIds) {
                const notif = await prisma_1.prisma.notification.create({
                    data: {
                        userId: recipientId,
                        title: `Message de ${message.sender.fullName}`,
                        body: content.slice(0, 120),
                        type: 'MESSAGE',
                    },
                });
                (0, socket_1.getIO)()?.to(`user:${recipientId}`).emit('notification:new', notif);
            }
        }
        res.status(201).json({ message });
    }
    catch (err) {
        res.status(400).json({ error: err?.message || 'Erreur lors de l’envoi du message' });
    }
});
exports.default = router;
