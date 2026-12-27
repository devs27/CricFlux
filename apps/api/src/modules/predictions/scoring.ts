import type { Prisma } from '@cricflux/database';
import { scorePrediction, type Bucket, type PredictionDTO, type PredictionResultEvent, type ServerEvent } from '@cricflux/shared';

type Tx = Prisma.TransactionClient;

/**
 * Idempotent over scoring. Runs inside the same transaction that commits the over's final ball.
 * Each prediction is flipped PENDING -> SCORED with a guarded updateMany; only the transaction that
 * wins that flip creates the PredictionResult and credits points, so duplicates can never add points twice.
 * Over totals include extras (they are the sum of Ball.totalRuns for the over).
 */
export async function scoreOver(tx: Tx, args: { matchId: string; cycleId: string; cycleNumber: number; innings: number; over: number }): Promise<ServerEvent[]> {
  const agg = await tx.ball.aggregate({
    where: { cycleId: args.cycleId, inningsNumber: args.innings, overNumber: args.over },
    _sum: { totalRuns: true },
  });
  const actualRuns = agg._sum.totalRuns ?? 0;
  const preds = await tx.prediction.findMany({
    where: { cycleId: args.cycleId, inningsNumber: args.innings, overNumber: args.over, status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
  });
  const events: ServerEvent[] = [];
  let changed = false;
  for (const p of preds) {
    const flipped = await tx.prediction.updateMany({ where: { id: p.id, status: 'PENDING' }, data: { status: 'SCORED' } });
    if (flipped.count !== 1) continue; // another transaction already scored it
    const s = scorePrediction(p.bucket as Bucket, actualRuns);
    const result = await tx.predictionResult.create({
      data: { predictionId: p.id, actualRuns, actualBucket: s.actualBucket, points: s.points, outcome: s.outcome },
    });
    const cur = await tx.userMatchPoints.findUnique({ where: { userId_matchId: { userId: p.userId, matchId: args.matchId } } });
    const streak = s.outcome === 'correct' ? (cur?.streak ?? 0) + 1 : 0;
    await tx.userMatchPoints.upsert({
      where: { userId_matchId: { userId: p.userId, matchId: args.matchId } },
      create: { userId: p.userId, matchId: args.matchId, totalPoints: s.points, correct: s.outcome === 'correct' ? 1 : 0, adjacent: s.outcome === 'adjacent' ? 1 : 0, scored: 1, streak, bestStreak: streak },
      update: {
        totalPoints: { increment: s.points },
        correct: { increment: s.outcome === 'correct' ? 1 : 0 },
        adjacent: { increment: s.outcome === 'adjacent' ? 1 : 0 },
        scored: { increment: 1 },
        streak,
        bestStreak: Math.max(cur?.bestStreak ?? 0, streak),
      },
    });
    changed = true;
    const dto: PredictionDTO = {
      id: p.id, matchId: args.matchId, cycleNumber: args.cycleNumber, innings: p.inningsNumber, over: p.overNumber,
      bucket: p.bucket as Bucket, status: 'SCORED', actualRuns, actualBucket: s.actualBucket, points: s.points,
      outcome: s.outcome, createdAt: p.createdAt.toISOString(),
    };
    const ev: PredictionResultEvent = { type: 'prediction_result', matchId: args.matchId, userId: p.userId, result: dto };
    events.push(ev);
    void result;
  }
  if (changed) {
    await recomputeRanks(tx, args.matchId);
    events.push({ type: 'leaderboard', matchId: args.matchId, reason: `over ${args.over} scored`, ts: Date.now() });
  }
  return events;
}

/** Predictions for overs that will never be completed (all out / target chased) are voided. */
export async function voidUnfinishedOvers(tx: Tx, args: { cycleId: string; innings: number; fromOver: number }): Promise<number> {
  const r = await tx.prediction.updateMany({
    where: { cycleId: args.cycleId, inningsNumber: args.innings, overNumber: { gte: args.fromOver }, status: 'PENDING' },
    data: { status: 'VOID' },
  });
  return r.count;
}

/** rank = position by points, then correct predictions, then earliest joiner; previousRank keeps the prior standing. */
export async function recomputeRanks(tx: Tx, matchId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE "UserMatchPoints" u
    SET "previousRank" = u."rank", "rank" = r.rn
    FROM (
      SELECT id, ROW_NUMBER() OVER (ORDER BY "totalPoints" DESC, "correct" DESC, "createdAt" ASC) AS rn
      FROM "UserMatchPoints" WHERE "matchId" = ${matchId}
    ) r
    WHERE u.id = r.id`;
}
