import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatOvers, runRate } from '@cricflux/shared';
import { adminToken, app, auth, prisma, request, resetDb, tickN, tickUntil } from '../helpers/env';
import { buildScoreboard } from '../../src/simulator/scoreboard';
import { tick } from '../../src/simulator/service';

beforeAll(async () => {
  await resetDb();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('M2 live feed and data model', () => {
  it('lists the always-live demo match', async () => {
    await tickN(1);
    const res = await request(app).get('/api/matches');
    expect(res.status).toBe(200);
    const demo = res.body.matches.find((m: { id: string }) => m.id === 'demo');
    expect(demo).toBeTruthy();
    expect(demo.simulated).toBe(true);
  });

  it('GET /balls?since returns every ball strictly after seq, ascending, unpaginated', async () => {
    await tickN(40);
    const all = (await request(app).get('/api/matches/demo/balls?since=0')).body.balls;
    expect(all.length).toBeGreaterThanOrEqual(41);
    const seqs = all.map((b: { seq: number }) => b.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    const since = seqs[10];
    const part = (await request(app).get(`/api/matches/demo/balls?since=${since}`)).body.balls;
    expect(part.map((b: { seq: number }) => b.seq)).toEqual(seqs.slice(11));
    expect(part.every((b: { seq: number; matchId: string }) => b.seq > since && b.matchId === 'demo')).toBe(true);
    expect((await request(app).get('/api/matches/demo/balls?since=999999')).body.balls).toEqual([]);
    expect((await request(app).get('/api/matches/demo/balls?since=abc')).status).toBe(400);
    expect((await request(app).get('/api/matches/nope/balls?since=0')).status).toBe(404);
  });

  it('scoreboard values equal what the persisted deliveries add up to', async () => {
    const sb = await buildScoreboard(prisma, 'demo');
    const balls = await prisma.ball.findMany({ where: { cycleId: sb!.cycleId, inningsNumber: sb!.innings } });
    expect(sb!.runs).toBe(balls.reduce((s, b) => s + b.totalRuns, 0));
    expect(sb!.wickets).toBe(balls.filter((b) => b.isWicket).length);
    const legal = balls.filter((b) => b.isLegal).length;
    expect(sb!.legalBalls).toBe(legal);
    expect(sb!.overs).toBe(formatOvers(legal));
    expect(sb!.runRate).toBeCloseTo(runRate(sb!.runs, legal), 6);
    const inn = await prisma.innings.findFirstOrThrow({ where: { cycleId: sb!.cycleId, number: sb!.innings }, include: { batters: true, bowlers: true } });
    const extras = inn.wides + inn.noBalls + inn.byes + inn.legByes;
    // runs = bat runs + extras (no-ball off-the-bat runs belong to the batter, the no-ball itself is an extra)
    expect(inn.batters.reduce((s, b) => s + b.runs, 0) + extras).toBe(inn.runs);
    expect(inn.bowlers.reduce((s, b) => s + b.wickets, 0)).toBe(balls.filter((b) => b.isWicket && b.wicketType !== 'RUN_OUT').length);
    expect(inn.bowlers.reduce((s, b) => s + b.legalBalls, 0)).toBe(legal);
  });

  it('plays a whole match, transitions innings, chases a target and restarts with continuous seq', async () => {
    const before = (await prisma.ball.aggregate({ _max: { seq: true } }))._max.seq!;
    const cycleBefore = (await prisma.matchCycle.findFirstOrThrow({ orderBy: { cycleNumber: 'desc' } })).cycleNumber;
    await tickUntil(async (r) => r.cycleCompleted, 600);
    const done = await prisma.matchCycle.findFirstOrThrow({ where: { cycleNumber: cycleBefore } });
    expect(done.status).toBe('COMPLETED');
    expect(done.resultText).toMatch(/won by|tied/);
    const inn = await prisma.innings.findMany({ where: { cycleId: done.id }, orderBy: { number: 'asc' } });
    expect(inn).toHaveLength(2);
    expect(inn[1].target).toBe(inn[0].runs + 1);
    expect(inn[0].legalBalls).toBeLessThanOrEqual(120);
    const next = await tickN(3);
    const nc = await prisma.matchCycle.findFirstOrThrow({ orderBy: { cycleNumber: 'desc' } });
    expect(nc.cycleNumber).toBe(cycleBefore + 1);
    expect(nc.matchId).toBe('demo');
    expect(next[0].seq).toBeGreaterThan(before);
    const seqs = (await prisma.ball.findMany({ orderBy: { seq: 'asc' }, select: { seq: true } })).map((b) => b.seq);
    seqs.forEach((s, i) => i && expect(s).toBe(seqs[i - 1] + 1)); // gap-free and strictly increasing across cycles
    expect(await prisma.matchCycle.count()).toBe(2);
  });

  it('exposes scorecard and chart data from stored rows', async () => {
    const card = (await request(app).get('/api/matches/demo/scorecard?cycle=1')).body;
    expect(card.innings).toHaveLength(2);
    expect(card.innings[0].batting.length).toBeGreaterThan(2);
    expect(card.innings[0].bowling.length).toBeGreaterThan(2);
    const e = card.innings[0].extras;
    expect(e.total).toBe(e.wides + e.noBalls + e.byes + e.legByes);
    expect(card.innings[0].fallOfWickets).toHaveLength(card.innings[0].wickets);
    const stats = (await request(app).get('/api/matches/demo/stats')).body;
    expect(stats.innings.length).toBeGreaterThan(0);
  });

  it('admin can pause, resume and restart a cycle', async () => {
    const admin = await adminToken();
    await request(app).post('/api/matches/demo/simulate').set(auth(admin)).send({ action: 'pause' });
    expect((await prisma.match.findUniqueOrThrow({ where: { id: 'demo' } })).simulatorPaused).toBe(true);
    expect(await tick()).toBeNull();
    await request(app).post('/api/matches/demo/simulate').set(auth(admin)).send({ action: 'resume' });
    expect(await tick()).not.toBeNull();
    const r = await request(app).post('/api/matches/demo/simulate').set(auth(admin)).send({ action: 'restart_cycle' });
    expect(r.status).toBe(200);
    expect((await tick())!.cycleStarted).toBe(true);
  });
});
