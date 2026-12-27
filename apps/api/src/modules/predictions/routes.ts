import { Router } from 'express';
import { prisma, Prisma } from '@cricflux/database';
import { BUCKETS, predictionSchema, type PredictionDTO, type Bucket, type LeaderboardRow } from '@cricflux/shared';
import { asyncHandler, optionalAuth, rateLimit, requireAuth } from '../../core/middleware';
import { conflict, notFound } from '../../core/errors';
import { TICK_LOCK } from '../../simulator/service';
import { recomputeRanks } from './scoring';
import { config } from '../../core/config';
import { bus } from '../../realtime/eventbus';
import type { InningsState } from '../../simulator/engine';

export const predictionsRouter = Router({ mergeParams: true });
export const leaderboardRouter = Router({ mergeParams: true });

const toDTO = (p: Prisma.PredictionGetPayload<{ include: { result: true; cycle: true } }>): PredictionDTO => ({
  id: p.id, matchId: p.matchId, cycleNumber: p.cycle.cycleNumber, innings: p.inningsNumber, over: p.overNumber, bucket: p.bucket as Bucket,
  status: p.status, actualRuns: p.result?.actualRuns ?? null, actualBucket: (p.result?.actualBucket as Bucket) ?? null, points: p.result?.points ?? null,
  outcome: (p.result?.outcome as PredictionDTO['outcome']) ?? null, createdAt: p.createdAt.toISOString(),
});

/** The first over that has not yet had a delivery, plus how long until it starts (informational only). */
export async function upcomingWindow(matchId: string) {
  const cycle = await prisma.matchCycle.findFirst({ where: { matchId, status: 'LIVE' }, orderBy: { cycleNumber: 'desc' } });
  if (!cycle) return null;
  const innings = await prisma.innings.findUnique({ where: { cycleId_number: { cycleId: cycle.id, number: cycle.currentInnings } } });
  if (!innings) return null;
  const interval = config().SIMULATOR_INTERVAL_MS;
  if (innings.status === 'COMPLETED') {
    // innings break: over 1 of the chase is next
    return { cycle, inningsNumber: 2, nextOver: 1, ballsToGo: 1, estStartMs: Date.now() + interval, interval };
  }
  const st = innings.state as unknown as InningsState;
  const inProgress = st.deliveryInOver > 0;
  const nextOver = inProgress ? st.overNumber + 1 : st.overNumber;
  const legalLeft = inProgress ? 6 - st.legalInOver : 0;
  const ballsToGo = inProgress ? legalLeft : 0;
  return { cycle, inningsNumber: innings.number, nextOver: nextOver > 20 ? null : nextOver, ballsToGo, estStartMs: Date.now() + (ballsToGo + 1) * interval, interval };
}

predictionsRouter.get('/upcoming', optionalAuth, asyncHandler(async (req, res) => {
  const matchId = String(req.params.id);
  if (!(await prisma.match.findUnique({ where: { id: matchId } }))) throw notFound('Match not found');
  const w = await upcomingWindow(matchId);
  if (!w || w.nextOver === null) {
    res.json({ open: false, buckets: BUCKETS, serverTime: Date.now(), reason: w ? 'No further overs this innings' : 'No live match' });
    return;
  }
  let mine: PredictionDTO | null = null;
  if (req.user) {
    const p = await prisma.prediction.findUnique({
      where: { userId_cycleId_inningsNumber_overNumber: { userId: req.user.id, cycleId: w.cycle.id, inningsNumber: w.inningsNumber, overNumber: w.nextOver } },
      include: { result: true, cycle: true },
    });
    mine = p ? toDTO(p) : null;
  }
  res.json({
    open: true, innings: w.inningsNumber, over: w.nextOver, buckets: BUCKETS, cycleNumber: w.cycle.cycleNumber,
    ballsRemainingInCurrentOver: w.ballsToGo, estimatedStartAt: w.estStartMs, serverTime: Date.now(), intervalMs: w.interval,
    deadline: 'Predictions lock the moment the first delivery of the over is bowled (server-enforced).', mine,
  });
}));

predictionsRouter.post('/', requireAuth, rateLimit('predict', 30, 60_000), asyncHandler(async (req, res) => {
  const matchId = String(req.params.id);
  const body = predictionSchema.parse(req.body);
  if (!(await prisma.match.findUnique({ where: { id: matchId } }))) throw notFound('Match not found');

  const created = await prisma.$transaction(async (tx) => {
    // Serialize with the simulator tick so "is the over still open?" and the insert are atomic.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TICK_LOCK})`;
    const cycle = await tx.matchCycle.findFirst({ where: { matchId, status: 'LIVE' }, orderBy: { cycleNumber: 'desc' } });
    if (!cycle) throw conflict('NO_LIVE_MATCH', 'There is no live match to predict right now');
    const cur = await tx.innings.findUnique({ where: { cycleId_number: { cycleId: cycle.id, number: cycle.currentInnings } } });
    if (!cur) throw conflict('NO_LIVE_MATCH', 'There is no live innings to predict right now');

    if (body.innings !== cur.number) {
      const breakForChase = cur.number === 1 && cur.status === 'COMPLETED' && body.innings === 2;
      if (!breakForChase) throw conflict('PREDICTION_LOCKED', body.innings < cur.number ? 'That innings is already over' : 'Predictions open once the innings starts');
    } else {
      const st = cur.state as unknown as InningsState;
      if (cur.status === 'COMPLETED') throw conflict('PREDICTION_LOCKED', 'That innings is already over');
      const lastStarted = st.deliveryInOver > 0 ? st.overNumber : st.overNumber - 1;
      if (body.over <= lastStarted) throw conflict('PREDICTION_LOCKED', `Over ${body.over} has already started — predictions are locked`);
    }
    try {
      const p = await tx.prediction.create({ data: { userId: req.user!.id, matchId, cycleId: cycle.id, inningsNumber: body.innings, overNumber: body.over, bucket: body.bucket }, include: { result: true, cycle: true } });
      await tx.userMatchPoints.upsert({ where: { userId_matchId: { userId: req.user!.id, matchId } }, create: { userId: req.user!.id, matchId }, update: {} });
      await recomputeRanks(tx, matchId);
      return p;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('DUPLICATE_PREDICTION', 'You already predicted this over');
      throw e;
    }
  }, { timeout: 10000 });

  void bus.publish({ type: 'leaderboard', matchId, reason: 'new prediction', ts: Date.now() });
  res.status(201).json({ prediction: toDTO(created) });
}));

predictionsRouter.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const matchId = String(req.params.id);
  const rows = await prisma.prediction.findMany({ where: { userId: req.user!.id, matchId }, orderBy: { createdAt: 'desc' }, take: 100, include: { result: true, cycle: true } });
  const ump = await prisma.userMatchPoints.findUnique({ where: { userId_matchId: { userId: req.user!.id, matchId } } });
  const scored = ump?.scored ?? 0;
  res.json({
    predictions: rows.map(toDTO),
    stats: { points: ump?.totalPoints ?? 0, correct: ump?.correct ?? 0, adjacent: ump?.adjacent ?? 0, scored, accuracy: scored ? Math.round(((ump?.correct ?? 0) / scored) * 1000) / 10 : 0, streak: ump?.streak ?? 0, bestStreak: ump?.bestStreak ?? 0, rank: ump?.rank ?? null, total: rows.length, pending: rows.filter((r) => r.status === 'PENDING').length, void: rows.filter((r) => r.status === 'VOID').length },
  });
}));

export async function leaderboardRows(matchId: string, meId?: string, limit = 100): Promise<LeaderboardRow[]> {
  const rows = await prisma.userMatchPoints.findMany({
    where: { matchId }, include: { user: { select: { id: true, name: true, avatarColor: true } } },
    orderBy: [{ totalPoints: 'desc' }, { correct: 'desc' }, { createdAt: 'asc' }], take: limit,
  });
  return rows.map((r, i) => ({
    rank: r.rank ?? i + 1, previousRank: r.previousRank, rankChange: r.previousRank ? r.previousRank - (r.rank ?? i + 1) : 0,
    userId: r.userId, name: r.user.name, avatarColor: r.user.avatarColor, points: r.totalPoints, correct: r.correct, adjacent: r.adjacent,
    scored: r.scored, accuracy: r.scored ? Math.round((r.correct / r.scored) * 1000) / 10 : 0, streak: r.streak, isYou: meId ? r.userId === meId : undefined,
  }));
}

leaderboardRouter.get('/', optionalAuth, asyncHandler(async (req, res) => {
  const matchId = String(req.params.id);
  if (!(await prisma.match.findUnique({ where: { id: matchId } }))) throw notFound('Match not found');
  const rows = await leaderboardRows(matchId, req.user?.id);
  res.json({ matchId, leaderboard: rows, rows, you: rows.find((r) => r.isYou) ?? null, updatedAt: new Date().toISOString() });
}));
