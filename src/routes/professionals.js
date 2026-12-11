"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const prisma_1 = require("../lib/prisma");
const geo_1 = require("../lib/geo");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
// Search & filter professionals with geolocation distance calculation
router.get('/', async (req, res) => {
    const { q, categorySlug, city, lat, lng, maxDistanceKm, minRating, availableOnly, maxPrice, verifiedOnly, } = req.query;
    const clientLat = lat ? parseFloat(String(lat)) : null;
    const clientLng = lng ? parseFloat(String(lng)) : null;
    const pros = await prisma_1.prisma.professionalProfile.findMany({
        where: {
            ...(availableOnly === 'true' ? { isAvailable: true } : {}),
            ...(verifiedOnly === 'true' ? { verificationStatus: 'VERIFIED' } : {}),
            ...(minRating ? { ratingAvg: { gte: parseFloat(String(minRating)) } } : {}),
            ...(maxPrice ? { indicativeRateMin: { lte: parseFloat(String(maxPrice)) } } : {}),
            ...(categorySlug
                ? {
                    primaryCategory: {
                        slug: String(categorySlug),
                    },
                }
                : {}),
            ...(city
                ? {
                    OR: [
                        { serviceZone: { contains: String(city) } },
                        { user: { city: { contains: String(city) } } },
                    ],
                }
                : {}),
        },
        include: {
            user: {
                select: {
                    id: true,
                    fullName: true,
                    avatarUrl: true,
                    city: true,
                    lat: true,
                    lng: true,
                },
            },
            primaryCategory: true,
        },
        orderBy: [{ isPremium: 'desc' }, { ratingAvg: 'desc' }],
    });
    const searchLower = q ? String(q).toLowerCase() : null;
    const enriched = pros
        .map((pro) => {
        const distanceKm = (0, geo_1.haversineDistanceKm)(clientLat, clientLng, pro.user.lat, pro.user.lng);
        return {
            ...pro,
            skills: JSON.parse(pro.skills || '[]'),
            portfolioPhotos: JSON.parse(pro.portfolioPhotos || '[]'),
            secondaryCategories: JSON.parse(pro.secondaryCategories || '[]'),
            distanceKm,
        };
    })
        .filter((pro) => {
        if (searchLower) {
            const matchName = pro.user.fullName.toLowerCase().includes(searchLower);
            const matchCat = pro.primaryCategory.nameFr.toLowerCase().includes(searchLower) ||
                pro.primaryCategory.nameAr.includes(searchLower);
            const matchBio = pro.bio.toLowerCase().includes(searchLower);
            if (!matchName && !matchCat && !matchBio)
                return false;
        }
        if (maxDistanceKm && pro.distanceKm !== null) {
            if (pro.distanceKm > parseFloat(String(maxDistanceKm)))
                return false;
        }
        return true;
    });
    if (clientLat !== null && clientLng !== null) {
        enriched.sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
    }
    res.json({ professionals: enriched });
});
// Pro dashboard summary for authenticated pro
router.get('/me/dashboard', auth_1.requireAuth, (0, auth_1.requireRole)('PRO'), async (req, res) => {
    const pro = await prisma_1.prisma.professionalProfile.findUnique({
        where: { userId: req.user.userId },
        include: {
            user: { select: { id: true, fullName: true, city: true, phone: true } },
            primaryCategory: true,
        },
    });
    if (!pro) {
        res.status(404).json({ error: 'Profil professionnel introuvable' });
        return;
    }
    const activeSub = await prisma_1.prisma.subscription.findFirst({
        where: {
            proId: pro.id,
            status: 'ACTIVE',
            expiresAt: { gt: new Date() },
        },
    });
    const hasActiveSubscription = Boolean(activeSub);
    const [openRequests, myQuotes, bookings, transactions] = await Promise.all([
        hasActiveSubscription
            ? prisma_1.prisma.quoteRequest.findMany({
                where: {
                    status: { in: ['REQUEST_SENT', 'AWAITING_QUOTES', 'QUOTE_RECEIVED'] },
                    OR: [
                        { targetProId: pro.id },
                        { targetProId: null, categoryId: pro.primaryCategoryId },
                    ],
                },
                include: { client: { select: { fullName: true, city: true } }, category: true },
                orderBy: { createdAt: 'desc' },
            })
            : Promise.resolve([]),
        prisma_1.prisma.quote.findMany({
            where: { proId: pro.id },
            include: { quoteRequest: { include: { client: { select: { fullName: true } }, category: true } } },
            orderBy: { createdAt: 'desc' },
        }),
        prisma_1.prisma.booking.findMany({
            where: { proId: pro.id },
            include: {
                client: { select: { fullName: true, phone: true, city: true } },
                quoteRequest: { include: { category: true } },
            },
            orderBy: { createdAt: 'desc' },
        }),
        prisma_1.prisma.transaction.findMany({
            where: { booking: { proId: pro.id } },
        }),
    ]);
    const totalRevenueTnd = transactions.reduce((sum, t) => sum + t.netProTnd, 0);
    res.json({
        hasActiveSubscription,
        profile: {
            ...pro,
            skills: JSON.parse(pro.skills || '[]'),
            portfolioPhotos: JSON.parse(pro.portfolioPhotos || '[]'),
        },
        stats: {
            newRequestsCount: openRequests.length,
            quotesSentCount: myQuotes.length,
            acceptedBookingsCount: bookings.filter((b) => ['QUOTE_ACCEPTED', 'APPOINTMENT_CONFIRMED', 'IN_PROGRESS'].includes(b.status)).length,
            completedBookingsCount: bookings.filter((b) => b.status === 'COMPLETED').length,
            totalRevenueTnd,
        },
        openRequests,
        myQuotes,
        bookings,
    });
});
router.patch('/me/availability', auth_1.requireAuth, (0, auth_1.requireRole)('PRO'), async (req, res) => {
    const { isAvailable } = req.body;
    const updated = await prisma_1.prisma.professionalProfile.update({
        where: { userId: req.user.userId },
        data: { isAvailable: Boolean(isAvailable) },
    });
    res.json({ isAvailable: updated.isAvailable });
});
router.patch('/me/document', auth_1.requireAuth, (0, auth_1.requireRole)('PRO'), async (req, res) => {
    const { idDocumentUrl, proDocumentUrl } = req.body;
    const updated = await prisma_1.prisma.professionalProfile.update({
        where: { userId: req.user.userId },
        data: {
            ...(idDocumentUrl ? { idDocumentUrl: String(idDocumentUrl) } : {}),
            ...(proDocumentUrl ? { proDocumentUrl: String(proDocumentUrl) } : {}),
        },
    });
    res.json({ professional: updated });
});
router.patch('/me/portfolio', auth_1.requireAuth, (0, auth_1.requireRole)('PRO'), async (req, res) => {
    const { photoUrl } = req.body;
    if (!photoUrl) {
        res.status(400).json({ error: 'photoUrl requis' });
        return;
    }
    const pro = await prisma_1.prisma.professionalProfile.findUnique({ where: { userId: req.user.userId } });
    if (!pro) {
        res.status(404).json({ error: 'Profil introuvable' });
        return;
    }
    const current = JSON.parse(pro.portfolioPhotos || '[]');
    const next = [...current, String(photoUrl)].slice(-10);
    const updated = await prisma_1.prisma.professionalProfile.update({
        where: { id: pro.id },
        data: { portfolioPhotos: JSON.stringify(next) },
    });
    res.json({ portfolioPhotos: JSON.parse(updated.portfolioPhotos) });
});
// Public detailed professional profile
router.get('/:id', async (req, res) => {
    const pro = await prisma_1.prisma.professionalProfile.findUnique({
        where: { id: String(req.params.id) },
        include: {
            user: {
                select: {
                    id: true,
                    fullName: true,
                    avatarUrl: true,
                    city: true,
                    lat: true,
                    lng: true,
                },
            },
            primaryCategory: true,
            reviews: {
                include: {
                    client: { select: { fullName: true } },
                },
                orderBy: { createdAt: 'desc' },
            },
        },
    });
    if (!pro) {
        res.status(404).json({ error: 'Professionnel introuvable' });
        return;
    }
    res.json({
        professional: {
            ...pro,
            skills: JSON.parse(pro.skills || '[]'),
            portfolioPhotos: JSON.parse(pro.portfolioPhotos || '[]'),
            secondaryCategories: JSON.parse(pro.secondaryCategories || '[]'),
        },
    });
});
exports.default = router;
