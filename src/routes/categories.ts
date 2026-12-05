import { Router } from 'express';
import { prisma } from '../lib/prisma';

const router = Router();

router.get('/', async (req, res) => {
  const popularOnly = req.query.popular === 'true';
  const categories = await prisma.category.findMany({
    where: popularOnly ? { isPopular: true } : undefined,
    orderBy: { sortOrder: 'asc' },
  });
  res.json({ categories });
});

export default router;
