import http from 'node:http';
import { prisma, seedAdmin, seedReferenceData } from '@cricflux/database';
import { config } from './core/config';
import { logger } from './core/logger';
import { closeRedis, getRedis } from './core/redis';
import { createApp } from './app';
import { hub } from './realtime/hub';
import { bus } from './realtime/eventbus';
import { outbox } from './realtime/outbox';
import { simulator } from './simulator/runner';
import { loadRosters } from './simulator/players';
import { commentaryWorker } from './modules/ai/commentary';
import { startSummaryWorker } from './modules/ai/summary';
import { startPushWorker } from './modules/push/push';

async function main() {
  const c = config();
  await seedReferenceData();
  if (c.ADMIN_EMAIL && c.ADMIN_PASSWORD) await seedAdmin(c.ADMIN_EMAIL, c.ADMIN_PASSWORD);
  else logger.warn('ADMIN_EMAIL/ADMIN_PASSWORD not set: no admin account will be seeded');
  await loadRosters();
  getRedis();
  await bus.start();

  const server = http.createServer(createApp());
  const serveHttp = c.ROLE !== 'simulator';
  if (serveHttp) hub.attach(server);

  // every instance drains the outbox (advisory lock => one active drainer) and runs AI/push workers
  outbox.start();
  commentaryWorker.start();
  startSummaryWorker();
  startPushWorker();
  if (c.SIMULATOR_ENABLED && c.ROLE !== 'api') await simulator.start();

  server.listen(c.PORT, '0.0.0.0', () => logger.info({ port: c.PORT, role: c.ROLE, instance: c.instanceId, redis: bus.redisEnabled }, 'CricFlux API ready'));

  let closing = false;
  const shutdown = async (sig: string) => {
    if (closing) return;
    closing = true;
    logger.info({ sig }, 'graceful shutdown');
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    await simulator.stop();
    outbox.stop();
    commentaryWorker.stop();
    await hub.close().catch(() => undefined);
    await new Promise<void>((r) => server.close(() => r()));
    await bus.stop();
    await closeRedis();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((e) => {
  logger.fatal({ err: e }, 'fatal startup error');
  process.exit(1);
});
