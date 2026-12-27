import os from 'node:os';
import { Router } from 'express';
import { prisma } from '@cricflux/database';
import { DEMO_MATCH_ID } from '@cricflux/shared';
import { asyncHandler, requireAuth, requireRole } from '../../core/middleware';
import { config } from '../../core/config';
import { getRedis } from '../../core/redis';
import { hub } from '../../realtime/hub';
import { simulator } from '../../simulator/runner';
import { buildScoreboard } from '../../simulator/scoreboard';
import { aiStatus } from '../ai/llm';
import { commentaryWorker } from '../ai/commentary';
import { outbox } from '../../realtime/outbox';
import { bus } from '../../realtime/eventbus';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole('ADMIN'));

adminRouter.get('/overview', asyncHandler(async (_req, res) => {
  const t0 = Date.now();
  await prisma.$queryRaw`SELECT 1`;
  const dbMs = Date.now() - t0;
  const redis = getRedis();
  let redisMs: number | null = null;
  if (redis) {
    const r0 = Date.now();
    redisMs = await redis.ping().then(() => Date.now() - r0).catch(() => null);
  }
  const since = new Date(Date.now() - 24 * 3600_000);
  const [match, lastBall, pendingOutbox, users, balls, predictions, chat, modTotal, modBlocked, modRows, cycles, withCommentary] = await Promise.all([
    prisma.match.findUnique({ where: { id: DEMO_MATCH_ID } }),
    prisma.ball.findFirst({ orderBy: { seq: 'desc' } }),
    prisma.outboxEvent.count({ where: { publishedAt: null } }),
    prisma.user.count(), prisma.ball.count(), prisma.prediction.count(), prisma.chatMessage.count(),
    prisma.moderationEvent.count({ where: { createdAt: { gte: since } } }),
    prisma.moderationEvent.count({ where: { createdAt: { gte: since }, blocked: true } }),
    prisma.moderationEvent.findMany({ where: { createdAt: { gte: since }, blocked: true }, select: { categories: true, source: true } }),
    prisma.matchCycle.count({ where: { matchId: DEMO_MATCH_ID } }),
    prisma.aICommentary.count(),
  ]);
  const byCategory: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  for (const m of modRows) {
    bySource[m.source] = (bySource[m.source] ?? 0) + 1;
    for (const c of m.categories) byCategory[c] = (byCategory[c] ?? 0) + 1;
  }
  const cluster = await hub.clusterConnected();
  const mem = process.memoryUsage();
  res.json({
    simulator: {
      status: match?.simulatorPaused ? 'paused' : simulator.isLeader || config().ROLE === 'api' ? 'running' : 'standby',
      paused: !!match?.simulatorPaused, isLeaderHere: simulator.isLeader, role: config().ROLE, intervalMs: config().SIMULATOR_INTERVAL_MS,
      lastTickAt: lastBall?.createdAt.toISOString() ?? null, ticksThisProcess: simulator.ticks, errors: simulator.errors, lastError: simulator.lastError,
      leaderLease: redis ? 'redis (token-owned lease)' : 'single instance (no redis)',
    },
    clients: { thisInstance: hub.connected, cluster: cluster.total, instances: cluster.instances },
    match: { id: DEMO_MATCH_ID, ballSeq: lastBall?.seq ?? 0, cycles, scoreboard: await buildScoreboard(prisma, DEMO_MATCH_ID) },
    health: {
      status: 'ok', instance: config().instanceId, uptimeSec: Math.round(process.uptime()), node: process.version, hostLoad: os.loadavg()[0],
      memoryMb: { rss: Math.round(mem.rss / 1048576), heapUsed: Math.round(mem.heapUsed / 1048576) },
      db: { ok: true, latencyMs: dbMs }, redis: redis ? { ok: redisMs !== null, latencyMs: redisMs, pubsub: bus.redisEnabled } : { ok: false, latencyMs: null, note: 'REDIS_URL not set' },
    },
    ai: { ...aiStatus(), commentaryQueue: commentaryWorker.depth, commentaryProcessed: commentaryWorker.processed, commentaryStored: withCommentary },
    moderation: { checked24h: modTotal, blocked24h: modBlocked, byCategory, bySource },
    realtime: { broadcastLatencyMs: hub.latency.stats(), ...hub.stats, outboxPending: pendingOutbox, outboxPublished: outbox.published },
    totals: { users, balls, predictions, chatMessages: chat },
  });
}));
