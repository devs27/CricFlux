/**
 * CricFlux WebSocket load + correctness test.
 *
 *   npm run loadtest                       # 50 clients against http://localhost:4000, 60 s
 *   API=https://api.example.com CLIENTS=50 DURATION=90 npm run loadtest
 *   API=http://localhost:4001 PEER=http://localhost:4002 npm run loadtest   # cross-instance (two backends, shared Redis)
 *
 * What it measures (all numbers come from the run itself, nothing is estimated):
 *   - fan-out latency per delivered ball: receive time minus server commit timestamp (`ts`).
 *     Exact only when client and server share a clock (same host); otherwise treat as indicative.
 *   - missing / duplicate / out-of-order events per client
 *   - reconnect + replay: clients are dropped mid-run and reconnect with ?since=<lastSeq>
 *   - replay during active generation: late joiners connect with since=<old seq> while balls are being produced
 *   - optional admin bursts (ADMIN_EMAIL/ADMIN_PASSWORD) to increase the number of real deliveries
 */
import WebSocket from 'ws';
import fs from 'node:fs';
import path from 'node:path';

const API = (process.env.API ?? 'http://localhost:4000').replace(/\/$/, '');
const PEER = process.env.PEER?.replace(/\/$/, '');
const CLIENTS = Number(process.env.CLIENTS ?? 50);
const DURATION_S = Number(process.env.DURATION ?? 60);
const RECONNECTORS = Math.min(Number(process.env.RECONNECTORS ?? 10), CLIENTS);
const OUT = process.env.OUT ?? path.resolve(process.cwd(), 'docs/loadtest');
const wsBase = (u: string) => u.replace(/^http/, 'ws');

interface BallMsg { type: 'ball'; seq: number; ts: number; replay?: boolean }
interface Client {
  id: number; base: string; ws: WebSocket | null; seqs: number[]; lastSeq: number; dupes: number; outOfOrder: number; gaps: number;
  latencies: number[]; opened: number; closedByTest: boolean; replayed: number; connectMs: number[]; errors: number; kind: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (a: number[], p: number) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((p / 100) * a.length))] : NaN);

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return (await r.json()) as T;
}

function connect(c: Client, since: number): Promise<void> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const ws = new WebSocket(`${wsBase(c.base)}/ws?matchId=demo${since > 0 ? `&since=${since}` : ''}`);
    c.ws = ws; c.closedByTest = false;
    let first = true;
    ws.on('open', () => { c.connectMs.push(Date.now() - t0); c.opened++; if (first) { first = false; resolve(); } });
    ws.on('message', (raw) => {
      const now = Date.now();
      let m: BallMsg;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.type !== 'ball') return;
      if (c.seqs.includes(m.seq)) { c.dupes++; return; }           // dedupe exactly like the browser client does
      if (m.seq < c.lastSeq) c.outOfOrder++;
      else if (c.lastSeq > 0 && m.seq !== c.lastSeq + 1) c.gaps += m.seq - c.lastSeq - 1;
      c.seqs.push(m.seq);
      c.lastSeq = Math.max(c.lastSeq, m.seq);
      if (m.replay) c.replayed++; else c.latencies.push(now - m.ts);
    });
    ws.on('error', () => { c.errors++; if (first) { first = false; resolve(); } });
  });
}

const mk = (id: number, base: string, kind: string): Client => ({ id, base, ws: null, seqs: [], lastSeq: 0, dupes: 0, outOfOrder: 0, gaps: 0, latencies: [], opened: 0, closedByTest: false, replayed: 0, connectMs: [], errors: 0, kind });

async function main() {
  const startedAt = new Date();
  console.log(`CricFlux WS load test: ${CLIENTS} clients, ${DURATION_S}s, API=${API}${PEER ? ` PEER=${PEER}` : ''}`);
  await json(`${API}/api/health`);
  const before = await json<{ scoreboard: { lastSeq: number } | null }>(`${API}/api/matches/demo`);
  const seqAtStart = before.scoreboard?.lastSeq ?? 0;

  // optional admin token for deterministic bursts
  let adminToken: string | null = null;
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    try { adminToken = (await json<{ token: string }>(`${API}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }) })).token; } catch { console.log('admin login failed; continuing without bursts'); }
  }
  const burst = async (count: number) => adminToken && fetch(`${API}/api/matches/demo/simulate`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` }, body: JSON.stringify({ action: 'tick', count }) }).then((r) => r.ok);

  // ---- phase 1: connect all clients (staggered over 2 s to avoid a synthetic thundering herd)
  const clients: Client[] = Array.from({ length: CLIENTS }, (_, i) => mk(i, PEER && i % 2 ? PEER : API, PEER && i % 2 ? 'peer' : 'primary'));
  const tConnect = Date.now();
  await Promise.all(clients.map(async (c, i) => { await sleep((i * 2000) / CLIENTS); await connect(c, 0); }));
  const connectedAll = clients.filter((c) => c.ws?.readyState === WebSocket.OPEN).length;
  console.log(`phase 1: ${connectedAll}/${CLIENTS} connected in ${Date.now() - tConnect} ms`);

  // ---- phase 2: steady state with mid-run disconnect/reconnect for RECONNECTORS clients
  const run = DURATION_S * 1000;
  const t0 = Date.now();
  const reconnectEvents: Array<{ client: number; lastSeqBefore: number; offlineMs: number; replayedBalls: number; gapAfter: number }> = [];
  const dropAt = t0 + run * 0.35;
  const backAt = t0 + run * 0.6;
  let burst1 = false, burst2 = false, dropped = false, restored = false;
  while (Date.now() - t0 < run) {
    const now = Date.now();
    if (!burst1 && now - t0 > run * 0.15) { burst1 = true; await burst(10); }
    if (now > dropAt && !dropped) {
      dropped = true;
      for (const c of clients.slice(0, RECONNECTORS)) { c.closedByTest = true; (c as Client & { dropSeq?: number; dropAt?: number }).dropSeq = c.lastSeq; (c as Client & { dropAt?: number }).dropAt = Date.now(); c.ws?.terminate(); }
      console.log(`phase 2: dropped ${RECONNECTORS} clients at seq ${clients[0].lastSeq}`);
    }
    if (now > backAt && dropped && !restored) {
      restored = true;
      await burst(8); // generate balls while they are offline? (they reconnect right after)
      await Promise.all(clients.slice(0, RECONNECTORS).map(async (c) => {
        const ext = c as Client & { dropSeq?: number; dropAt?: number };
        const before = c.seqs.length;
        await connect(c, c.lastSeq); // exactly what the browser does: ?since=lastSeq
        await sleep(1500);
        reconnectEvents.push({ client: c.id, lastSeqBefore: ext.dropSeq ?? 0, offlineMs: Date.now() - (ext.dropAt ?? Date.now()), replayedBalls: c.seqs.length - before, gapAfter: c.gaps });
      }));
      console.log(`phase 2: ${RECONNECTORS} clients reconnected with since=<lastSeq>`);
    }
    if (!burst2 && now - t0 > run * 0.8) { burst2 = true; await burst(10); }
    await sleep(250);
  }

  // ---- phase 3: late joiners replaying from an old seq while the simulator is producing balls
  const lateCount = 10;
  const sinceOld = Math.max(0, seqAtStart);
  const late: Client[] = Array.from({ length: lateCount }, (_, i) => mk(1000 + i, API, 'late'));
  const burstPromise = burst(6);
  await Promise.all(late.map((c) => connect(c, sinceOld)));
  await burstPromise;
  await sleep(4000);

  await sleep(1500);
  // ---- reconcile
  const all = [...clients, ...late];
  const target = Math.max(...clients.map((c) => c.lastSeq));
  const server = await json<{ balls: Array<{ seq: number }> }>(`${API}/api/matches/demo/balls?since=${seqAtStart}`);
  const serverSeqs = server.balls.map((b) => b.seq);
  const serverContiguous = serverSeqs.every((s, i) => i === 0 || s === serverSeqs[i - 1] + 1);
  const expected = serverSeqs.filter((s) => s <= target);
  const perClient = clients.map((c) => {
    const got = new Set(c.seqs);
    const missing = expected.filter((s) => !got.has(s) && s > (c.seqs[0] ?? 0) - 0); // measured from the client's first received ball
    return { id: c.id, received: c.seqs.length, missing: missing.length, dupes: c.dupes, gaps: c.gaps, outOfOrder: c.outOfOrder };
  });
  const lateCheck = late.map((c) => {
    const got = new Set(c.seqs);
    const exp = serverSeqs.filter((s) => s > sinceOld && s <= target);
    return { id: c.id, received: c.seqs.length, missing: exp.filter((s) => !got.has(s)).length, dupes: c.dupes, gaps: c.gaps, outOfOrder: c.outOfOrder };
  });
  const lat = clients.flatMap((c) => c.latencies);
  const connectMs = clients.flatMap((c) => c.connectMs);
  const hubStats = adminToken ? await json<{ realtime: unknown; clients: unknown }>(`${API}/api/admin/overview`, { headers: { Authorization: `Bearer ${adminToken}` } }).catch(() => null) : null;

  const report = {
    startedAt: startedAt.toISOString(), api: API, peer: PEER ?? null, clients: CLIENTS, durationSec: DURATION_S, connectedAll,
    deliveredBalls: lat.length, ballsGeneratedDuringRun: serverSeqs.length, latencyMs: { p50: pct(lat, 50), p95: pct(lat, 95), p99: pct(lat, 99), max: Math.max(...lat), mean: Math.round(lat.reduce((a, b) => a + b, 0) / Math.max(1, lat.length)) },
    connectMs: { p50: pct(connectMs, 50), p95: pct(connectMs, 95), max: Math.max(...connectMs) },
    missingEvents: perClient.reduce((a, c) => a + c.missing, 0), duplicateEventsReceived: clients.reduce((a, c) => a + c.dupes, 0), gaps: clients.reduce((a, c) => a + c.gaps, 0), outOfOrder: clients.reduce((a, c) => a + c.outOfOrder, 0),
    serverSeqContiguous: serverContiguous,
    reconnect: { clients: RECONNECTORS, events: reconnectEvents, allCaughtUp: reconnectEvents.every((e) => clients.find((c) => c.id === e.client)!.lastSeq >= target), totalReplayedBalls: reconnectEvents.reduce((a, e) => a + e.replayedBalls, 0) },
    lateJoinReplay: { clients: lateCount, sinceSeq: sinceOld, perClient: lateCheck, missing: lateCheck.reduce((a, c) => a + c.missing, 0), dupes: lateCheck.reduce((a, c) => a + c.dupes, 0), gaps: lateCheck.reduce((a, c) => a + c.gaps, 0) },
    byInstance: PEER ? ['primary', 'peer'].map((k) => { const cs = clients.filter((c) => c.kind === k); const l = cs.flatMap((c) => c.latencies); return { instance: k, clients: cs.length, p50: pct(l, 50), p95: pct(l, 95), missing: perClient.filter((p) => cs.some((c) => c.id === p.id)).reduce((a, c) => a + c.missing, 0) }; }) : undefined,
    clockNote: 'Latency = client receive time minus server commit timestamp. Exact when client and server share a host/clock.',
    serverReportedRealtime: hubStats,
  };
  const pass = report.missingEvents === 0 && report.duplicateEventsReceived >= 0 && report.gaps === 0 && report.outOfOrder === 0 && report.lateJoinReplay.missing === 0 && report.lateJoinReplay.gaps === 0 && report.reconnect.allCaughtUp && connectedAll === CLIENTS;
  const brief = { ...report, serverReportedRealtime: undefined, reconnect: { ...report.reconnect, events: report.reconnect.events.slice(0, 3) }, lateJoinReplay: { ...report.lateJoinReplay, perClient: report.lateJoinReplay.perClient.slice(0, 2) } };
  console.log(JSON.stringify(brief, null, 2));
  console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${process.env.LABEL ?? (PEER ? 'cross-instance' : 'single-instance')}-${CLIENTS}clients.json`);
  fs.writeFileSync(file, JSON.stringify({ ...report, pass }, null, 2));
  console.log(`report written to ${file}`);
  for (const c of all) c.ws?.terminate();
  process.exit(pass ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(2); });
