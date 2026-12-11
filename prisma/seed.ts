import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding ITQAN database...');

  const categoriesData = [
    { slug: 'plomberie', nameFr: 'Plomberie', nameAr: 'السباكة', nameEn: 'Plumbing', icon: 'water', isPopular: true, sortOrder: 1 },
    { slug: 'electricite', nameFr: 'Électricité', nameAr: 'الكهرباء', nameEn: 'Electricity', icon: 'flash', isPopular: true, sortOrder: 2 },
    { slug: 'peinture', nameFr: 'Peinture & Travaux', nameAr: 'الدهن والأشغال', nameEn: 'Painting & Works', icon: 'color-fill', isPopular: true, sortOrder: 3 },
    { slug: 'depannage', nameFr: 'Dépannage & Réparations', nameAr: 'الإصلاحات السريعة', nameEn: 'Repairs & Handyman', icon: 'construct', isPopular: true, sortOrder: 4 },
    { slug: 'climatisation', nameFr: 'Climatisation', nameAr: 'التكييف', nameEn: 'Air Conditioning', icon: 'snow', isPopular: false, sortOrder: 5 },
    { slug: 'menuiserie', nameFr: 'Menuiserie', nameAr: 'النجارة', nameEn: 'Carpentry', icon: 'hammer', isPopular: false, sortOrder: 6 },
    { slug: 'nettoyage', nameFr: 'Nettoyage & Ménage', nameAr: 'التنظيف المنزلي', nameEn: 'Cleaning', icon: 'sparkles', isPopular: false, sortOrder: 7 },
    { slug: 'jardinage', nameFr: 'Jardinage', nameAr: 'البستنة', nameEn: 'Gardening', icon: 'leaf', isPopular: false, sortOrder: 8 },
    { slug: 'maconnerie', nameFr: 'Maçonnerie', nameAr: 'البناء', nameEn: 'Masonry', icon: 'business', isPopular: false, sortOrder: 9 },
    { slug: 'montage-meubles', nameFr: 'Montage de meubles', nameAr: 'تركيب الأثاث', nameEn: 'Furniture Assembly', icon: 'bed', isPopular: false, sortOrder: 10 },
    { slug: 'informatique', nameFr: 'Informatique', nameAr: 'الإعلامية', nameEn: 'IT & Tech', icon: 'laptop', isPopular: false, sortOrder: 11 },
    { slug: 'autres', nameFr: 'Autres services', nameAr: 'خدمات أخرى', nameEn: 'Other Services', icon: 'apps', isPopular: false, sortOrder: 12 },
  ];

  const categories: Record<string, string> = {};
  for (const cat of categoriesData) {
    const upserted = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: cat,
      create: cat,
    });
    categories[cat.slug] = upserted.id;
  }

  const passHash = await bcrypt.hash('Itqan2026!', 10);

  // Admin
  await prisma.user.upsert({
    where: { phone: '+21620000000' },
    update: {},
    create: {
      role: 'ADMIN',
      fullName: 'Admin ITQAN',
      phone: '+21620000000',
      email: 'admin@itqan.tn',
      passwordHash: passHash,
      city: 'Tunis',
    },
  });

  // Sample Client
  const client = await prisma.user.upsert({
    where: { phone: '+21655123456' },
    update: {},
    create: {
      role: 'CLIENT',
      fullName: 'Sarra Ben Ali',
      phone: '+21655123456',
      email: 'sarra@example.tn',
      passwordHash: passHash,
      city: 'La Marsa, Tunis',
      address: 'Rue de la Plage, La Marsa',
      lat: 36.8782,
      lng: 10.3247,
    },
  });

  // Sample Professionals (matching the reference mockup + Tunisian cities)
  const prosData = [
    {
      phone: '+21622111222',
      email: 'mohamed.k@itqan.tn',
      fullName: 'Mohamed K.',
      city: 'La Marsa, Tunis',
      lat: 36.876,
      lng: 10.321,
      catSlug: 'plomberie',
      bio: 'Plombier certifié avec 12 ans d’expérience dans le Grand Tunis. Intervention rapide pour fuites, sanitaires, chauffe-eau et installation complète.',
      experienceYears: 12,
      skills: ['Détection de fuites', 'Chauffe-eau & Chaudière', 'Sanitaires', 'Soudure cuivre/PEX'],
      indicativeRateMin: 40,
      indicativeRateMax: 150,
      serviceZone: 'Grand Tunis (La Marsa, Carthage, Lac, Ariana)',
      responseTimeLabel: 'Réponse rapide (~15 min)',
      verificationStatus: 'VERIFIED',
      ratingAvg: 4.8,
      reviewCount: 42,
      isPremium: true,
    },
    {
      phone: '+21622333444',
      email: 'slim.b@itqan.tn',
      fullName: 'Slim B.',
      city: 'Ariana',
      lat: 36.8625,
      lng: 10.1956,
      catSlug: 'plomberie',
      bio: 'Artisan plombier qualifié. Dépannage d’urgence, débouchage haute pression et rénovation salle de bain.',
      experienceYears: 8,
      skills: ['Débouchage', 'Rénovation salle de bain', 'Robinetterie'],
      indicativeRateMin: 35,
      indicativeRateMax: 120,
      serviceZone: 'Ariana, Menzah, Ennasr, Tunis Centre',
      responseTimeLabel: 'Répond sous 2 h',
      verificationStatus: 'VERIFIED',
      ratingAvg: 4.6,
      reviewCount: 28,
      isPremium: false,
    },
    {
      phone: '+21622555666',
      email: 'ahmed.t@itqan.tn',
      fullName: 'Ahmed T.',
      city: 'Tunis Centre',
      lat: 36.8065,
      lng: 10.1815,
      catSlug: 'plomberie',
      bio: 'Plombier chauffagiste polyvalent, devis transparents et travail soigné garanti.',
      experienceYears: 6,
      skills: ['Chauffage central', 'Fuites d’eau', 'Installation cuisine'],
      indicativeRateMin: 30,
      indicativeRateMax: 110,
      serviceZone: 'Tunis, Ben Arous, Manouba',
      responseTimeLabel: 'Répond sous 1 h',
      verificationStatus: 'VERIFIED',
      ratingAvg: 4.5,
      reviewCount: 19,
      isPremium: false,
    },
    {
      phone: '+21622777888',
      email: 'karim.m@itqan.tn',
      fullName: 'Karim M.',
      city: 'Les Berges du Lac, Tunis',
      lat: 36.835,
      lng: 10.233,
      catSlug: 'electricite',
      bio: 'Électricien bâtiment et industriel. Mise aux normes, tableaux électriques, domotique et dépannage 7j/7.',
      experienceYears: 10,
      skills: ['Tableau électrique', 'Éclairage LED', 'Recherche de panne', 'Domotique'],
      indicativeRateMin: 45,
      indicativeRateMax: 180,
      serviceZone: 'Grand Tunis',
      responseTimeLabel: 'Réponse rapide (~20 min)',
      verificationStatus: 'VERIFIED',
      ratingAvg: 4.9,
      reviewCount: 54,
      isPremium: true,
    },
    {
      phone: '+21622999000',
      email: 'youssef.s@itqan.tn',
      fullName: 'Youssef S.',
      city: 'Sousse',
      lat: 35.8256,
      lng: 10.6369,
      catSlug: 'climatisation',
      bio: 'Spécialiste climatisation split & gainable : installation, recharge gaz, nettoyage antibactérien.',
      experienceYears: 9,
      skills: ['Installation Split', 'Entretien & Nettoyage', 'Recharge Gaz'],
      indicativeRateMin: 50,
      indicativeRateMax: 200,
      serviceZone: 'Sousse, Hammam Sousse, Monastir',
      responseTimeLabel: 'Répond sous 1 h',
      verificationStatus: 'VERIFIED',
      ratingAvg: 4.7,
      reviewCount: 31,
      isPremium: false,
    },
    {
      phone: '+21623111222',
      email: 'anis.g@itqan.tn',
      fullName: 'Anis G.',
      city: 'Sfax',
      lat: 34.7406,
      lng: 10.7603,
      catSlug: 'peinture',
      bio: 'Peintre décorateur professionnel. Peinture intérieure, stuc, enduit et finitions haut de gamme.',
      experienceYears: 7,
      skills: ['Peinture intérieure', 'Stuc & Décoration', 'Enduit'],
      indicativeRateMin: 60,
      indicativeRateMax: 300,
      serviceZone: 'Sfax & environs',
      responseTimeLabel: 'Répond sous 3 h',
      verificationStatus: 'PENDING',
      ratingAvg: 4.4,
      reviewCount: 11,
      isPremium: false,
    },
  ];

  const createdPros: Record<string, string> = {};
  for (const p of prosData) {
    const user = await prisma.user.upsert({
      where: { phone: p.phone },
      update: {},
      create: {
        role: 'PRO',
        fullName: p.fullName,
        phone: p.phone,
        email: p.email,
        passwordHash: passHash,
        city: p.city,
        lat: p.lat,
        lng: p.lng,
        proProfile: {
          create: {
            primaryCategoryId: categories[p.catSlug],
            bio: p.bio,
            experienceYears: p.experienceYears,
            skills: JSON.stringify(p.skills),
            indicativeRateMin: p.indicativeRateMin,
            indicativeRateMax: p.indicativeRateMax,
            serviceZone: p.serviceZone,
            responseTimeLabel: p.responseTimeLabel,
            verificationStatus: p.verificationStatus,
            ratingAvg: p.ratingAvg,
            reviewCount: p.reviewCount,
            isPremium: p.isPremium,
            idDocumentUrl: 'cin-verifie.jpg',
          },
        },
      },
      include: { proProfile: true },
    });
    if (user.proProfile) {
      createdPros[p.fullName] = user.proProfile.id;
      const existingSub = await prisma.subscription.findFirst({ where: { proId: user.proProfile.id } });
      if (!existingSub && p.verificationStatus === 'VERIFIED') {
        await prisma.subscription.create({
          data: {
            proId: user.proProfile.id,
            paymentMethod: 'D17',
            amountTnd: 120,
            receiptImageUrl: 'seed-receipt.jpg',
            status: 'ACTIVE',
            startsAt: new Date(),
            expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          },
        });
      }
    }
  }

  // Create one sample QuoteRequest + Quote + Message if none exist
  const existingReq = await prisma.quoteRequest.findFirst();
  if (!existingReq && createdPros['Mohamed K.']) {
    const req1 = await prisma.quoteRequest.create({
      data: {
        clientId: client.id,
        categoryId: categories['plomberie'],
        title: 'Fuite d’eau sous l’évier de la cuisine',
        description: 'Fuite persistante au niveau du siphon et du robinet mitigeur depuis ce matin.',
        address: 'Rue de la Plage, La Marsa',
        city: 'La Marsa, Tunis',
        lat: 36.8782,
        lng: 10.3247,
        preferredDate: '2026-12-06',
        preferredSlot: 'Matin (08h-12h)',
        status: 'QUOTE_RECEIVED',
      },
    });

    await prisma.quote.create({
      data: {
        quoteRequestId: req1.id,
        proId: createdPros['Mohamed K.'],
        priceTnd: 65,
        estimatedDelay: 'Intervention aujourd’hui sous 1h',
        message: 'Bonjour Sarra, je peux passer ce matin pour remplacer le joint et vérifier le mitigeur. Pièces incluses.',
      },
    });

    await prisma.message.create({
      data: {
        quoteRequestId: req1.id,
        senderId: client.id,
        content: 'Bonjour Mohamed, est-ce que le déplacement est inclus dans les 65 TND ?',
      },
    });
  }

  console.log('Seed completed successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
