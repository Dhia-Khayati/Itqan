"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
router.get('/', auth_1.requireAuth, async (req, res) => {
    const notifications = await prisma_1.prisma.notification.findMany({
        where: { userId: req.user.userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
    });
    res.json({ notifications });
});
router.patch('/:id/read', auth_1.requireAuth, async (req, res) => {
    await prisma_1.prisma.notification.updateMany({
        where: { id: String(req.params.id), userId: req.user.userId },
        data: { isRead: true },
    });
    res.json({ ok: true });
});
exports.default = router;
