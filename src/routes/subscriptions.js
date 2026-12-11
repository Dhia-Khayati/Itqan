"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
router.get('/me', auth_1.requireAuth, (0, auth_1.requireRole)('PRO'), async (req, res) => {
    const pro = await prisma_1.prisma.professionalProfile.findUnique({
        where: { userId: req.user.userId },
    });
    if (!pro) {
        res.status(404).json({ error: 'Profil professionnel introuvable' });
        return;
    }
    const subscriptions = await prisma_1.prisma.subscription.findMany({
        where: { proId: pro.id },
        orderBy: { createdAt: 'desc' },
    });
    res.json({
        current: subscriptions[0] || null,
        subscriptions,
    });
});
router.post('/', auth_1.requireAuth, (0, auth_1.requireRole)('PRO'), async (req, res) => {
    try {
        const data = zod_1.z
            .object({
            paymentMethod: zod_1.z.enum(['D17', 'MANDAT_MINUTE', 'VIREMENT_BANCAIRE', 'FLOUSSI', 'AUTRE']),
            amountTnd: zod_1.z.number().positive().default(120),
            receiptImageUrl: zod_1.z.string().min(5),
            referenceNote: zod_1.z.string().optional(),
        })
            .parse(req.body);
        const pro = await prisma_1.prisma.professionalProfile.findUnique({
            where: { userId: req.user.userId },
        });
        if (!pro) {
            res.status(404).json({ error: 'Profil professionnel introuvable' });
            return;
        }
        const subscription = await prisma_1.prisma.subscription.create({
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
    }
    catch (err) {
        res.status(400).json({ error: err?.message || 'Données d’abonnement invalides' });
    }
});
exports.default = router;
