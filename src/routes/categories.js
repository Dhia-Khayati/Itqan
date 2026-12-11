"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const prisma_1 = require("../lib/prisma");
const router = (0, express_1.Router)();
router.get('/', async (req, res) => {
    const popularOnly = req.query.popular === 'true';
    const categories = await prisma_1.prisma.category.findMany({
        where: popularOnly ? { isPopular: true } : undefined,
        orderBy: { sortOrder: 'asc' },
    });
    res.json({ categories });
});
exports.default = router;
