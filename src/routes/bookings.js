"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../lib/socket");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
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
router.get('/', auth_1.requireAuth, async (req, res) => {
    const userId = req.user.userId;
    const role = req.user.role;
    let where = { clientId: userId };
    if (role === 'PRO') {
        const pro = await prisma_1.prisma.professionalProfile.findUnique({ where: { userId } });
        if (pro)
            where = { proId: pro.id };
    }
    const bookings = await prisma_1.prisma.booking.findMany({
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
router.patch('/:id/status', auth_1.requireAuth, async (req, res) => {
    const { status } = zod_1.z.object({ status: zod_1.z.enum(VALID_STATUSES) }).parse(req.body);
    const booking = await prisma_1.prisma.booking.findUnique({
        where: { id: String(req.params.id) },
        include: { pro: true },
    });
    if (!booking) {
        res.status(404).json({ error: 'Réservation introuvable' });
        return;
    }
    const updated = await prisma_1.prisma.booking.update({
        where: { id: booking.id },
        data: { status },
    });
    if (status === 'COMPLETED') {
        await prisma_1.prisma.transaction.updateMany({
            where: { bookingId: booking.id },
            data: { status: 'PAID' },
        });
    }
    const notifyUserId = req.user.userId === booking.clientId ? booking.pro.userId : booking.clientId;
    const notif = await prisma_1.prisma.notification.create({
        data: {
            userId: notifyUserId,
            title: 'Mise à jour de réservation',
            body: `Statut changé vers : ${status}`,
            type: 'STATUS_CHANGE',
        },
    });
    (0, socket_1.getIO)()?.to(`user:${notifyUserId}`).emit('notification:new', notif);
    res.json({ booking: updated });
});
// Client submits review strictly linked to a COMPLETED booking
router.post('/:id/review', auth_1.requireAuth, async (req, res) => {
    try {
        const { rating, comment, photoUrl } = zod_1.z
            .object({
            rating: zod_1.z.number().int().min(1).max(5),
            comment: zod_1.z.string().min(3),
            photoUrl: zod_1.z.string().optional(),
        })
            .parse(req.body);
        const booking = await prisma_1.prisma.booking.findUnique({
            where: { id: String(req.params.id) },
            include: { review: true },
        });
        if (!booking) {
            res.status(404).json({ error: 'Réservation introuvable' });
            return;
        }
        if (booking.clientId !== req.user.userId) {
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
        const review = await prisma_1.prisma.review.create({
            data: {
                bookingId: booking.id,
                clientId: req.user.userId,
                proId: booking.proId,
                rating,
                comment,
                photoUrl,
            },
        });
        const stats = await prisma_1.prisma.review.aggregate({
            where: { proId: booking.proId },
            _avg: { rating: true },
            _count: { rating: true },
        });
        await prisma_1.prisma.professionalProfile.update({
            where: { id: booking.proId },
            data: {
                ratingAvg: Math.round((stats._avg.rating || 0) * 10) / 10,
                reviewCount: stats._count.rating,
            },
        });
        res.status(201).json({ review });
    }
    catch (err) {
        res.status(400).json({ error: err?.message || 'Impossible de publier l’avis' });
    }
});
exports.default = router;
