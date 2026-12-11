"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const zod_1 = require("zod");
const prisma_1 = require("../lib/prisma");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
const registerClientSchema = zod_1.z.object({
    fullName: zod_1.z.string().min(2),
    phone: zod_1.z.string().min(8),
    email: zod_1.z.string().email().optional().or(zod_1.z.literal('')),
    password: zod_1.z.string().min(6),
    city: zod_1.z.string().optional(),
    address: zod_1.z.string().optional(),
    lat: zod_1.z.number().optional(),
    lng: zod_1.z.number().optional(),
    language: zod_1.z.enum(['fr', 'ar', 'en']).optional(),
});
const registerProSchema = registerClientSchema.extend({
    primaryCategoryId: zod_1.z.string().min(1),
    secondaryCategories: zod_1.z.array(zod_1.z.string()).optional(),
    bio: zod_1.z.string().min(10),
    experienceYears: zod_1.z.number().min(0).max(60).default(1),
    skills: zod_1.z.array(zod_1.z.string()).optional(),
    indicativeRateMin: zod_1.z.number().min(0).default(30),
    indicativeRateMax: zod_1.z.number().min(0).default(120),
    serviceZone: zod_1.z.string().default('Grand Tunis'),
    serviceRadiusKm: zod_1.z.number().min(1).max(200).default(25),
    idDocumentUrl: zod_1.z.string().optional(),
    proDocumentUrl: zod_1.z.string().optional(),
});
router.post('/register/client', async (req, res) => {
    try {
        const data = registerClientSchema.parse(req.body);
        const existing = await prisma_1.prisma.user.findUnique({ where: { phone: data.phone } });
        if (existing) {
            res.status(409).json({ error: 'Ce numéro de téléphone est déjà enregistré.' });
            return;
        }
        const passwordHash = await bcryptjs_1.default.hash(data.password, 10);
        const user = await prisma_1.prisma.user.create({
            data: {
                role: 'CLIENT',
                fullName: data.fullName,
                phone: data.phone,
                email: data.email || null,
                passwordHash,
                city: data.city || 'Tunis',
                address: data.address,
                lat: data.lat ?? 36.8065,
                lng: data.lng ?? 10.1815,
                language: data.language || 'fr',
            },
            select: { id: true, role: true, fullName: true, phone: true, email: true, city: true, language: true },
        });
        const token = (0, auth_1.signToken)({ userId: user.id, role: user.role });
        res.status(201).json({ token, user });
    }
    catch (err) {
        res.status(400).json({ error: err?.message || 'Données invalides' });
    }
});
router.post('/register/pro', async (req, res) => {
    try {
        const data = registerProSchema.parse(req.body);
        const existing = await prisma_1.prisma.user.findUnique({ where: { phone: data.phone } });
        if (existing) {
            res.status(409).json({ error: 'Ce numéro de téléphone est déjà enregistré.' });
            return;
        }
        const passwordHash = await bcryptjs_1.default.hash(data.password, 10);
        const user = await prisma_1.prisma.user.create({
            data: {
                role: 'PRO',
                fullName: data.fullName,
                phone: data.phone,
                email: data.email || null,
                passwordHash,
                city: data.city || 'Tunis',
                address: data.address,
                lat: data.lat ?? 36.8065,
                lng: data.lng ?? 10.1815,
                language: data.language || 'fr',
                proProfile: {
                    create: {
                        primaryCategoryId: data.primaryCategoryId,
                        secondaryCategories: JSON.stringify(data.secondaryCategories || []),
                        bio: data.bio,
                        experienceYears: data.experienceYears,
                        skills: JSON.stringify(data.skills || []),
                        indicativeRateMin: data.indicativeRateMin,
                        indicativeRateMax: data.indicativeRateMax,
                        serviceZone: data.serviceZone,
                        serviceRadiusKm: data.serviceRadiusKm,
                        idDocumentUrl: data.idDocumentUrl || 'uploaded-cin-pending.jpg',
                        proDocumentUrl: data.proDocumentUrl,
                        verificationStatus: 'PENDING',
                    },
                },
            },
            include: { proProfile: true },
        });
        const token = (0, auth_1.signToken)({ userId: user.id, role: user.role });
        res.status(201).json({
            token,
            user: {
                id: user.id,
                role: user.role,
                fullName: user.fullName,
                phone: user.phone,
                email: user.email,
                city: user.city,
                proProfile: user.proProfile,
            },
        });
    }
    catch (err) {
        res.status(400).json({ error: err?.message || 'Données invalides' });
    }
});
router.post('/login', async (req, res) => {
    try {
        const { identifier, password } = zod_1.z
            .object({ identifier: zod_1.z.string().min(3), password: zod_1.z.string().min(1) })
            .parse(req.body);
        const user = await prisma_1.prisma.user.findFirst({
            where: { OR: [{ phone: identifier }, { email: identifier }] },
            include: { proProfile: { include: { primaryCategory: true } } },
        });
        if (!user || !(await bcryptjs_1.default.compare(password, user.passwordHash))) {
            res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' });
            return;
        }
        if (!user.isActive) {
            res.status(403).json({ error: 'Votre compte a été suspendu par l’administrateur.' });
            return;
        }
        const token = (0, auth_1.signToken)({ userId: user.id, role: user.role });
        res.json({
            token,
            user: {
                id: user.id,
                role: user.role,
                fullName: user.fullName,
                phone: user.phone,
                email: user.email,
                city: user.city,
                language: user.language,
                proProfile: user.proProfile,
            },
        });
    }
    catch (err) {
        res.status(400).json({ error: err?.message || 'Erreur de connexion' });
    }
});
router.post('/otp/request', async (req, res) => {
    try {
        const { phone } = zod_1.z.object({ phone: zod_1.z.string().min(8) }).parse(req.body);
        const user = await prisma_1.prisma.user.findUnique({ where: { phone } });
        if (!user) {
            res.status(404).json({ error: 'Aucun compte trouvé avec ce numéro.' });
            return;
        }
        const otpCode = process.env.NODE_ENV === 'production' ? String(Math.floor(100000 + Math.random() * 900000)) : '123456';
        await prisma_1.prisma.user.update({
            where: { id: user.id },
            data: { otpCode, otpExpiresAt: new Date(Date.now() + 10 * 60 * 1000) },
        });
        res.json({
            message: 'Code OTP envoyé par SMS.',
            ...(process.env.NODE_ENV !== 'production' ? { devOtp: otpCode } : {}),
        });
    }
    catch (err) {
        res.status(400).json({ error: err?.message || 'Requête invalide' });
    }
});
router.post('/otp/verify', async (req, res) => {
    try {
        const { phone, code } = zod_1.z.object({ phone: zod_1.z.string().min(8), code: zod_1.z.string().length(6) }).parse(req.body);
        const user = await prisma_1.prisma.user.findUnique({
            where: { phone },
            include: { proProfile: { include: { primaryCategory: true } } },
        });
        if (!user || user.otpCode !== code || !user.otpExpiresAt || user.otpExpiresAt < new Date()) {
            res.status(401).json({ error: 'Code OTP invalide ou expiré.' });
            return;
        }
        await prisma_1.prisma.user.update({ where: { id: user.id }, data: { otpCode: null, otpExpiresAt: null } });
        const token = (0, auth_1.signToken)({ userId: user.id, role: user.role });
        res.json({
            token,
            user: {
                id: user.id,
                role: user.role,
                fullName: user.fullName,
                phone: user.phone,
                email: user.email,
                city: user.city,
                language: user.language,
                proProfile: user.proProfile,
            },
        });
    }
    catch (err) {
        res.status(400).json({ error: err?.message || 'Erreur de vérification OTP' });
    }
});
router.get('/me', auth_1.requireAuth, async (req, res) => {
    const user = await prisma_1.prisma.user.findUnique({
        where: { id: req.user.userId },
        select: {
            id: true,
            role: true,
            fullName: true,
            phone: true,
            email: true,
            avatarUrl: true,
            city: true,
            address: true,
            lat: true,
            lng: true,
            language: true,
            proProfile: { include: { primaryCategory: true } },
        },
    });
    if (!user) {
        res.status(404).json({ error: 'Utilisateur introuvable' });
        return;
    }
    res.json({ user });
});
router.patch('/me/language', auth_1.requireAuth, async (req, res) => {
    const { language } = zod_1.z.object({ language: zod_1.z.enum(['fr', 'ar', 'en']) }).parse(req.body);
    const user = await prisma_1.prisma.user.update({
        where: { id: req.user.userId },
        data: { language },
        select: { id: true, language: true },
    });
    res.json({ user });
});
exports.default = router;
