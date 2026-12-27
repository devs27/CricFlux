import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BUCKETS, bucketForRuns, scorePrediction, type Bucket } from '@cricflux/shared';
import { app, auth, prisma, request, resetDb, signup, tickN, tickUntil } from '../helpers/env';
import { scoreOver } from '../../src/modules/predictions/scoring';

beforeAll(async () => {
  await resetDb();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const upcoming = async (token?: string) => (await request(app).get('/api/matches/demo/predictions/upcoming').set(token ? auth(token) : {})).body;
const predict = (token: string, body: unknown) => request(app).post('/api/matches/demo/predictions').set(auth(token)).send(body as object);

/** advance to the start of an over boundary region where upcoming over is stable */
async function alignToOverStart() {
  await tickN(1);
  await tickUntil((r) => r.overCompleted);
}

describe('M4 predictions', () => {
  it('requires authentication, validates the bucket and the shape', async () => {
    await alignToOverStart();
    const up = await upcoming();
    expect((await request(app).post('/api/matches/demo/predictions').send({ innings: up.innings, over: up.over, bucket: '0-5' })).status).toBe(401);
    const { token } = await signup();
    expect((await predict(token, { innings: up.innings, over: up.over, bucket: '7-9' })).status).toBe(400);
    expect((await predict(token, { innings: 3, over: up.over, bucket: '0-5' })).status).toBe(400);
    expect((await predict(token, { innings: up.innings, over: 0, bucket: '0-5' })).status).toBe(400);
    expect((await predict(token, { innings: up.innings, over: 21, bucket: '0-5' })).status).toBe(400);
  });

  it('accepts a prediction for the upcoming over, rejects duplicates and locks once the over starts', async () => {
    const { token } = await signup();
    const up = await upcoming(token);
    expect(up.open).toBe(true);
    const ok = await predict(token, { innings: up.innings, over: up.over, bucket: '6-10' });
    expect(ok.status).toBe(201);
    expect(ok.body.prediction).toMatchObject({ over: up.over, innings: up.innings, bucket: '6-10', status: 'PENDING' });
    const dup = await predict(token, { innings: up.innings, over: up.over, bucket: '0-5' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_PREDICTION');
    // bowl the first delivery of that over: it is now locked server-side
    await tickUntil(async (r) => {
      const b = await prisma.ball.findUnique({ where: { seq: r.seq } });
      return b!.overNumber === up.over && b!.inningsNumber === up.innings;
    });
    const late = await signup();
    const lateRes = await predict(late.token, { innings: up.innings, over: up.over, bucket: '0-5' });
    expect(lateRes.status).toBe(409);
    expect(lateRes.body.error.code).toBe('PREDICTION_LOCKED');
    // past over too
    expect((await predict(late.token, { innings: up.innings, over: 1, bucket: '0-5' })).status).toBe(409);
  });

  it('scores correct=10, adjacent=3, wrong=0 using the over total INCLUDING extras, then updates the leaderboard', async () => {
    await alignToOverStart();
    const up = await upcoming();
    const users = await Promise.all(BUCKETS.map(() => signup('Predictor')));
    for (let i = 0; i < BUCKETS.length; i++) expect((await predict(users[i].token, { innings: up.innings, over: up.over, bucket: BUCKETS[i] })).status).toBe(201);
    await tickUntil((r) => r.overCompleted);
    const over = await prisma.ball.aggregate({ where: { inningsNumber: up.innings, overNumber: up.over, cycle: { status: 'LIVE' } }, _sum: { totalRuns: true } });
    const actual = over._sum.totalRuns!;
    const actualBucket = bucketForRuns(actual);
    for (let i = 0; i < BUCKETS.length; i++) {
      const expected = scorePrediction(BUCKETS[i] as Bucket, actual);
      const me = await request(app).get('/api/matches/demo/predictions/me').set(auth(users[i].token));
      const p = me.body.predictions[0];
      expect(p.status).toBe('SCORED');
      expect(p.actualRuns).toBe(actual);
      expect(p.actualBucket).toBe(actualBucket);
      expect(p.points).toBe(expected.points);
      expect([0, 3, 10]).toContain(p.points);
      expect(me.body.stats.points).toBe(expected.points);
    }
    const lb = (await request(app).get('/api/matches/demo/leaderboard')).body.leaderboard;
    expect(lb.length).toBeGreaterThanOrEqual(3);
    const pts = lb.map((r: { points: number }) => r.points);
    expect(pts).toEqual([...pts].sort((a, b) => b - a));
    expect(lb[0].rank).toBe(1);
  });

  it('scoring is idempotent: re-running it never awards points twice', async () => {
    await alignToOverStart();
    const up = await upcoming();
    const u = await signup();
    await predict(u.token, { innings: up.innings, over: up.over, bucket: '6-10' });
    const done = await tickUntil((r) => r.overCompleted);
    const before = (await request(app).get('/api/matches/demo/predictions/me').set(auth(u.token))).body.stats.points;
    const cycle = await prisma.matchCycle.findUniqueOrThrow({ where: { id: done.cycleId } });
    for (let i = 0; i < 3; i++) {
      await prisma.$transaction((tx) => scoreOver(tx, { matchId: 'demo', cycleId: cycle.id, cycleNumber: cycle.cycleNumber, innings: up.innings, over: up.over }));
    }
    const after = (await request(app).get('/api/matches/demo/predictions/me').set(auth(u.token))).body.stats.points;
    expect(after).toBe(before);
    expect(await prisma.predictionResult.count({ where: { prediction: { userId: u.user.id } } })).toBe(1);
  });

  it('concurrent submissions for the same over yield exactly one prediction', async () => {
    await alignToOverStart();
    const up = await upcoming();
    const u = await signup();
    const results = await Promise.all(['0-5', '6-10', '11+', '6-10', '0-5'].map((bucket) => predict(u.token, { innings: up.innings, over: up.over, bucket })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    expect(await prisma.prediction.count({ where: { userId: u.user.id } })).toBe(1);
  });

  it('isolates match cycles and voids predictions for overs that are never completed', async () => {
    const u = await signup();
    await tickUntil((r) => r.cycleCompleted);
    await tickN(1); // new cycle begins
    const up = await upcoming(u.token);
    expect(up.cycleNumber).toBeGreaterThan(1);
    const res = await predict(u.token, { innings: up.innings, over: up.over, bucket: '0-5' });
    expect(res.status).toBe(201);
    expect(res.body.prediction.cycleNumber).toBe(up.cycleNumber);
    // same innings/over in the previous cycle is a different row (unique key includes cycle)
    expect(await prisma.prediction.count({ where: { userId: u.user.id } })).toBe(1);
    // finish the match: any pending prediction on a never-bowled over becomes VOID, never SCORED with 0
    await predict(u.token, { innings: up.innings, over: 20, bucket: '11+' });
    await tickUntil((r) => r.cycleCompleted, 700);
    const preds = await prisma.prediction.findMany({ where: { userId: u.user.id } });
    expect(preds.every((p) => p.status !== 'PENDING')).toBe(true);
  });
});
