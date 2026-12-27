import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { prisma } from '@cricflux/database';
import { config } from './core/config';
import { errorHandler, HttpError } from './core/errors';
import { logger } from './core/logger';
import { authRouter } from './modules/auth/routes';
import { matchesRouter } from './modules/matches/routes';
import { predictionsRouter, leaderboardRouter } from './modules/predictions/routes';
import { chatRouter } from './modules/chat/routes';
import { adminRouter } from './modules/admin/routes';
import { pushRouter, usersRouter } from './modules/push/routes';

export function createApp(): Express {
  const app = express();
  const c = config();
  app.disable('x-powered-by');
  if (c.TRUST_PROXY) app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }));
  app.use(
    cors({
      origin(origin, cb) {
        // non-browser clients (no Origin) are allowed; browsers must come from a configured origin
        if (!origin || c.corsOrigins.includes(origin) || (!c.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) return cb(null, true);
        cb(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '16kb' }));
  if (c.NODE_ENV !== 'test') {
    app.use((req, res, next) => {
      const t = Date.now();
      res.on('finish', () => logger.info({ method: req.method, url: req.originalUrl.split('?')[0], status: res.statusCode, ms: Date.now() - t }, 'http'));
      next();
    });
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/api/health/ready', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', instance: c.instanceId });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/push', pushRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/matches/:id/predictions', predictionsRouter);
  app.use('/api/matches/:id/leaderboard', leaderboardRouter);
  app.use('/api/matches/:id/chat', chatRouter);
  app.use('/api/matches', matchesRouter);

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'Route not found')));
  app.use(errorHandler);
  return app;
}
