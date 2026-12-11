import 'dotenv/config';
import http from 'http';
import path from 'path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import { initSocket } from './lib/socket';
import authRoutes from './routes/auth';
import categoryRoutes from './routes/categories';
import professionalRoutes from './routes/professionals';
import quoteRoutes from './routes/quotes';
import bookingRoutes from './routes/bookings';
import messageRoutes from './routes/messages';
import adminRoutes from './routes/admin';
import notificationRoutes from './routes/notifications';
import uploadRoutes from './routes/upload';
import subscriptionRoutes from './routes/subscriptions';

export const app = express();

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(morgan('dev'));
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

app.get('/api/health', (_req, res) => {
  res.json({
    service: 'ITQAN API',
    version: '2026.2.0',
    status: 'OK',
    slogan: 'Tous les services au même endroit.',
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/professionals', professionalRoutes);
app.use('/api/quotes', quoteRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/subscriptions', subscriptionRoutes);

const PORT = process.env.PORT || 4000;

if (require.main === module) {
  const server = http.createServer(app);
  initSocket(server);
  server.listen(PORT, () => {
    console.log(`ITQAN Backend API + Socket.IO listening on http://localhost:${PORT}`);
  });
}
