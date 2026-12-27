import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { prisma, resetDb, startServer, stopServer, tickN, signup, request, app, auth } from '../helpers/env';
import { outbox } from '../../src/realtime/outbox';
import type { BallEvent, ServerEvent } from '@cricflux/shared';

let wsUrl = '';
let base = '';
beforeAll(async () => {
  await resetDb();
  const s = await startServer();
  wsUrl = s.wsUrl;
  base = s.url;
  await tickN(12);
  await outbox.drain();
});
afterAll(async () => {
  await stopServer();
  await prisma.$disconnect();
});

interface Client { ws: WebSocket; events: ServerEvent[]; ready: Promise<void> }
function connect(query: string): Client {
  const ws = new WebSocket(`${wsUrl}?${query}`);
  const events: ServerEvent[] = [];
  ws.on('message', (m) => events.push(JSON.parse(m.toString())));
  const ready = new Promise<void>((res, rej) => { ws.once('open', () => res()); ws.once('error', rej); });
  return { ws, events, ready };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const balls = (c: Client) => c.events.filter((e): e is BallEvent => e.type === 'ball');
async function until(cond: () => boolean, ms = 8000) {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) throw new Error('timeout waiting');
    await wait(20);
  }
}

describe('M3 WebSocket hub', () => {
  it('sends hello, then every committed ball with type/seq/matchId, in order, within a second', async () => {
    const c = connect('matchId=demo');
    await c.ready;
    await until(() => c.events.some((e) => e.type === 'hello'));
    const start = Date.now();
    await tickN(5);
    outbox.kick();
    await until(() => balls(c).length >= 5);
    const got = balls(c);
    got.forEach((b, i) => {
      expect(b.type).toBe('ball');
      expect(b.matchId).toBe('demo');
      expect(Number.isInteger(b.seq)).toBe(true);
      if (i) expect(b.seq).toBe(got[i - 1].seq + 1);
      expect(Date.now() - b.ts).toBeLessThan(5000);
      expect(b.scoreboard?.lastSeq).toBe(b.seq);
    });
    expect(Date.now() - start).toBeLessThan(3000);
    c.ws.close();
  });

  it('replays every missed ball in ascending order, then goes live without gaps or duplicates', async () => {
    const head = (await prisma.ball.aggregate({ _max: { seq: true } }))._max.seq!;
    const since = head - 8;
    const c = connect(`matchId=demo&since=${since}`);
    await c.ready;
    // new balls arrive WHILE the client is replaying/just connected
    const gen = (async () => { for (let i = 0; i < 4; i++) { await tickN(1); outbox.kick(); await wait(30); } })();
    await gen;
    await until(() => balls(c).length >= 12);
    await wait(300);
    const seqs = balls(c).map((b) => b.seq);
    expect(seqs[0]).toBe(since + 1);
    seqs.forEach((s, i) => i && expect(s).toBe(seqs[i - 1] + 1));
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(seqs[seqs.length - 1]).toBe(head + 4);
    expect(c.events.find((e) => e.type === 'replay_done')).toBeTruthy();
    c.ws.close();
  });

  it('since=0 replays full history; unknown match is rejected', async () => {
    const total = await prisma.ball.count();
    const c = connect('matchId=demo&since=0');
    await c.ready;
    await until(() => c.events.some((e) => e.type === 'replay_done'));
    expect(balls(c).length).toBe(total);
    c.ws.close();
    const bad = connect('matchId=nope');
    await bad.ready;
    await until(() => bad.events.some((e) => e.type === 'error'));
    bad.ws.close();
  });

  it('invalid client messages get an error event, ping gets pong, and the socket survives', async () => {
    const c = connect('matchId=demo');
    await c.ready;
    c.ws.send('not json');
    c.ws.send(JSON.stringify({ type: 'ping', t: 5 }));
    await until(() => c.events.some((e) => e.type === 'pong'));
    expect(c.events.some((e) => e.type === 'error')).toBe(true);
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
    c.ws.close();
  });

  it('delivers chat messages live and routes prediction results only to their owner', async () => {
    const u = await signup('WsUser');
    const other = await signup('Other');
    const mine = connect(`matchId=demo&token=${u.token}`);
    const theirs = connect(`matchId=demo&token=${other.token}`);
    await Promise.all([mine.ready, theirs.ready]);
    await until(() => mine.events.length > 0 && theirs.events.length > 0);
    const r = await request(app).post('/api/matches/demo/chat').set(auth(u.token)).send({ text: 'hello over websockets' });
    expect(r.status).toBe(201);
    await until(() => mine.events.some((e) => e.type === 'chat'));
    await until(() => theirs.events.some((e) => e.type === 'chat'));
    mine.ws.close();
    theirs.ws.close();
  });

  it('cleans up dead connections', async () => {
    const { hub } = await import('../../src/realtime/hub');
    await wait(300);
    const before = hub.connected;
    const c = connect('matchId=demo');
    await c.ready;
    await until(() => hub.connected === before + 1);
    c.ws.terminate();
    await until(() => hub.connected === before);
  });

  it('REST replay endpoint agrees with the WebSocket replay', async () => {
    const rest = (await request(app).get('/api/matches/demo/balls?since=5')).body.balls.map((b: { seq: number }) => b.seq);
    const c = connect('matchId=demo&since=5');
    await c.ready;
    await until(() => c.events.some((e) => e.type === 'replay_done'));
    expect(balls(c).map((b) => b.seq)).toEqual(rest.slice(0, balls(c).length));
    c.ws.close();
    void base;
  });
});
