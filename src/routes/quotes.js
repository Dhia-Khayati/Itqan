"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../lib/socket");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
const createRequestSchema = zod_1.z.object({
    categoryId: zod_1.z.string().min(1),
    targetProId: zod_1.z.string().optional(),
    title: zod_1.z.string().min(3),
    description: zod_1.z.string().min(5),
    photos: zod_1.z.array(zod_1.z.string()).optional(),
    address: zod_1.z.string().min(3),
    city: zod_1.z.string().min(2),
    lat: zod_1.z.number().optional(),
    lng: zod_1.z.number().optional(),
    preferredDate: zod_1.z.string().min(4),
    preferredSlot: zod_1.z.string().optional(),
});
// Client creates a 6-step quote request
router.post('/requests', auth_1.requireAuth, async (req, res) => {
    try {
        const data = createRequestSchema.parse(req.body);
        const quoteRequest = await prisma_1.prisma.quoteRequest.create({
            data: {
                clientId: req.user.userId,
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
        const matchingPros = await prisma_1.prisma.professionalProfile.findMany({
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
            await prisma_1.prisma.notification.createMany({
                data: matchingPros.map((p) => ({
                    userId: p.userId,
                    title: 'Nouvelle demande de devis',
                    body: `${quoteRequest.title} à ${quoteRequest.city}`,
                    type: 'QUOTE_NEW',
                })),
            });
            matchingPros.forEach((p) => {
                (0, socket_1.getIO)()?.to(`user:${p.userId}`).emit('notification:new', {
                    title: 'Nouvelle demande de devis',
                    body: `${quoteRequest.title} à ${quoteRequest.city}`,
                    type: 'QUOTE_NEW',
                });
            });
        }
        res.status(201).json({ quoteRequest });
    }
    catch (err) {
        res.status(400).json({ error: err?.message || 'Impossible de créer la demande' });
    }
});
// Client gets their quote requests + received quotes
router.get('/requests/mine', auth_1.requireAuth, async (req, res) => {
    const requests = await prisma_1.prisma.quoteRequest.findMany({
        where: { clientId: req.user.userId },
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
router.post('/requests/:id/offers', auth_1.requireAuth, (0, auth_1.requireRole)('PRO'), async (req, res) => {
    try {
        const { priceTnd, estimatedDelay, message } = zod_1.z
            .object({
            priceTnd: zod_1.z.number().positive(),
            estimatedDelay: zod_1.z.string().min(2),
            message: zod_1.z.string().min(3),
        })
            .parse(req.body);
        const pro = await prisma_1.prisma.professionalProfile.findUnique({
            where: { userId: req.user.userId },
            include: { user: true },
        });
        if (!pro) {
            res.status(404).json({ error: 'Profil professionnel requis' });
            return;
        }
        const activeSub = await prisma_1.prisma.subscription.findFirst({
            where: { proId: pro.id, status: 'ACTIVE', expiresAt: { gt: new Date() } },
        });
        if (!activeSub) {
            res.status(403).json({ error: 'Abonnement annuel actif requis pour envoyer un devis.' });
            return;
        }
        const request = await prisma_1.prisma.quoteRequest.findUnique({ where: { id: String(req.params.id) } });
        if (!request) {
            res.status(404).json({ error: 'Demande introuvable' });
            return;
        }
        const quote = await prisma_1.prisma.quote.create({
            data: {
                quoteRequestId: request.id,
                proId: pro.id,
                priceTnd,
                estimatedDelay,
                message,
            },
        });
        await prisma_1.prisma.quoteRequest.update({
            where: { id: request.id },
            data: { status: 'QUOTE_RECEIVED' },
        });
        const notif = await prisma_1.prisma.notification.create({
            data: {
                userId: request.clientId,
                title: 'Nouveau devis reçu',
                body: `${pro.user.fullName} propose ${priceTnd} TND (${estimatedDelay})`,
                type: 'QUOTE_NEW',
            },
        });
        (0, socket_1.getIO)()?.to(`user:${request.clientId}`).emit('notification:new', notif);
        res.status(201).json({ quote });
    }
    catch (err) {
        res.status(400).json({ error: err?.message || 'Erreur lors de l’envoi du devis' });
    }
});
// Client accepts a quote -> creates Booking + Transaction stub
router.post('/offers/:quoteId/accept', auth_1.requireAuth, async (req, res) => {
    const quote = await prisma_1.prisma.quote.findUnique({
        where: { id: String(req.params.quoteId) },
        include: { quoteRequest: true, pro: true },
    });
    if (!quote || quote.quoteRequest.clientId !== req.user.userId) {
        res.status(404).json({ error: 'Devis introuvable' });
        return;
    }
    await prisma_1.prisma.$transaction([
        prisma_1.prisma.quote.update({ where: { id: quote.id }, data: { status: 'ACCEPTED' } }),
        prisma_1.prisma.quote.updateMany({
            where: { quoteRequestId: quote.quoteRequestId, id: { not: quote.id } },
            data: { status: 'REJECTED' },
        }),
        prisma_1.prisma.quoteRequest.update({
            where: { id: quote.quoteRequestId },
            data: { status: 'QUOTE_ACCEPTED' },
        }),
    ]);
    const booking = await prisma_1.prisma.booking.create({
        data: {
            quoteRequestId: quote.quoteRequestId,
            clientId: req.user.userId,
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
    await prisma_1.prisma.transaction.create({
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
    const notif = await prisma_1.prisma.notification.create({
        data: {
            userId: quote.pro.userId,
            title: 'Devis accepté !',
            body: `Votre devis de ${quote.priceTnd} TND a été accepté pour le ${quote.quoteRequest.preferredDate}.`,
            type: 'QUOTE_ACCEPTED',
        },
    });
    (0, socket_1.getIO)()?.to(`user:${quote.pro.userId}`).emit('notification:new', notif);
    res.status(201).json({ booking });
});
exports.default = router;
