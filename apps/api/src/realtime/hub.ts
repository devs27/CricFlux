import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import jwt from 'jsonwebtoken';
import { prisma } from '@cricflux/database';
import { wsClientMessageSchema, WS_PATH, type ServerEvent, type BallEvent } from '@cricflux/shared';
import { config } from '../core/config';
import { logger } from '../core/logger';
import { bus } from './eventbus';
import { toBallPayload, buildScoreboard } from '../simulator/scoreboard';
import { loadRosters } from '../simulator/players';
import { getRedis } from '../core/redis';

interface Client {
  ws: WebSocket;
  id: number;
  matchId: string;
  userId: string | null;
  mode: 'buffering' | 'live';
  buffer: ServerEvent[];
  lastSeq: number; // last ball seq delivered to this client
  alive: boolean;
  connectedAt: number;
}

const MAX_CLIENTS = 5000;
const MAX_BUFFERED_BYTES = 2 * 1024 * 1024;

/** Ring buffer of recent broadcast latencies (commit -> socket write) for the admin dashboard. */
class LatencyWindow {
  private samples: number[] = [];
  push(ms: number) {
    this.samples.push(ms);
    if (this.samples.length > 500) this.samples.shift();
  }
  stats() {
    if (!this.samples.length) return { count: 0, p50: 0, p95: 0, max: 0 };
    const s = [...this.samples].sort((a, b) => a - b);
    const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
    return { count: s.length, p50: q(0.5), p95: q(0.95), max: s[s.length - 1] };
  }
}

export class WsHub {
  private wss: WebSocketServer | null = null;
  private clients = new Set<Client>();
  private nextId = 1;
  private hb: NodeJS.Timeout | null = null;
  private unsub: (() => void) | null = null;
  private presence: NodeJS.Timeout | null = null;
  readonly latency = new LatencyWindow();
  stats = { connections: 0, messagesSent: 0, ballsBroadcast: 0, replays: 0, replayedBalls: 0, droppedSlow: 0, rejected: 0 };

  attach(server: HttpServer) {
    this.wss = new WebSocketServer({ server, path: WS_PATH, maxPayload: 4096, perMessageDeflate: false });
    this.wss.on('connection', (ws, req) => void this.onConnection(ws, req));
    this.unsub = bus.subscribe((e) => this.onEvent(e));
    // protocol-level ping/pong: detects half-open sockets and cleans them up
    this.hb = setInterval(() => {
      for (const c of this.clients) {
        if (!c.alive) {
          c.ws.terminate();
          continue;
        }
        c.alive = false;
        try {
          c.ws.ping();
        } catch {
          /* socket closing */
        }
      }
    }, 15000);
    // aggregate presence across instances (admin dashboard)
    this.presence = setInterval(() => void this.publishPresence(), 5000);
    void this.publishPresence();
  }

  get connected() {
    return this.clients.size;
  }

  private async publishPresence() {
    const r = getRedis();
    if (!r) return;
    try {
      await r.set(`cricflux:presence:${config().instanceId}`, String(this.clients.size), 'EX', 15);
    } catch {
      /* best effort */
    }
  }

  async clusterConnected(): Promise<{ total: number; instances: Record<string, number> }> {
    const r = getRedis();
    if (!r) return { total: this.clients.size, instances: { [config().instanceId]: this.clients.size } };
    const keys = await r.keys('cricflux:presence:*');
    const instances: Record<string, number> = {};
    let total = 0;
    for (const k of keys) {
      const n = Number(await r.get(k));
      instances[k.replace('cricflux:presence:', '')] = n;
      total += n;
    }
    instances[config().instanceId] = this.clients.size;
    total = Object.values(instances).reduce((a, b) => a + b, 0);
    return { total, instances };
  }

  async close() {
    if (this.hb) clearInterval(this.hb);
    if (this.presence) clearInterval(this.presence);
    this.unsub?.();
    for (const c of this.clients) c.ws.close(1001, 'server shutting down');
    await new Promise<void>((r) => (this.wss ? this.wss.close(() => r()) : r()));
  }

  private originAllowed(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin || !config().isProd) return true;
    return config().corsOrigins.includes(origin);
  }

  private send(c: Client, payload: string): boolean {
    if (c.ws.readyState !== WebSocket.OPEN) return false;
    if (c.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      this.stats.droppedSlow++;
      c.ws.terminate(); // slow consumer: it will reconnect and replay from its last seq
      return false;
    }
    c.ws.send(payload);
    this.stats.messagesSent++;
    return true;
  }

  private sendEvent(c: Client, e: ServerEvent) {
    this.send(c, JSON.stringify(e));
  }

  private async onConnection(ws: WebSocket, req: IncomingMessage) {
    if (this.clients.size >= MAX_CLIENTS || !this.originAllowed(req)) {
      this.stats.rejected++;
      ws.close(1013, 'try again later');
      return;
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const since = sinceParam !== null && /^\d+$/.test(sinceParam) ? Number(sinceParam) : null;
    let userId: string | null = null;
    const token = url.searchParams.get('token');
    if (token) {
      try {
        userId = (jwt.verify(token, config().JWT_SECRET) as { sub: string }).sub;
      } catch {
        /* anonymous spectator */
      }
    }

    const client: Client = { ws, id: this.nextId++, matchId, userId, mode: 'buffering', buffer: [], lastSeq: since ?? 0, alive: true, connectedAt: Date.now() };
    // 1) register FIRST so live events are buffered while we replay
    this.clients.add(client);
    this.stats.connections++;

    ws.on('pong', () => (client.alive = true));
    ws.on('close', () => this.clients.delete(client));
    ws.on('error', () => this.clients.delete(client));
    ws.on('message', (raw) => {
      client.alive = true;
      try {
        const msg = wsClientMessageSchema.parse(JSON.parse(raw.toString()));
        if (msg.type === 'ping') this.sendEvent(client, { type: 'pong', t: msg.t ?? Date.now() });
      } catch {
        this.sendEvent(client, { type: 'error', code: 'BAD_MESSAGE', message: 'Invalid message' });
      }
    });

    try {
      await loadRosters();
      const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
      if (!match) {
        this.sendEvent(client, { type: 'error', code: 'MATCH_NOT_FOUND', message: `Unknown match ${matchId}` });
        ws.close(1008, 'unknown match');
        return;
      }
      const head = await prisma.ball.findFirst({ orderBy: { seq: 'desc' }, select: { seq: true } });
      const scoreboard = await buildScoreboard(prisma, matchId);
      this.sendEvent(client, { type: 'hello', matchId, instance: config().instanceId, lastSeq: head?.seq ?? 0, replaying: since !== null, serverTime: Date.now(), scoreboard });

      // 2) fetch EVERY persisted ball after `since` (no pagination, no silent cap)
      if (since !== null) {
        const missed = await prisma.ball.findMany({ where: { matchId, seq: { gt: since } }, orderBy: { seq: 'asc' } });
        this.stats.replays++;
        this.stats.replayedBalls += missed.length;
        for (const b of missed) {
          const ev: BallEvent = { type: 'ball', seq: b.seq, matchId, cycleId: b.cycleId, ts: b.createdAt.getTime(), ball: toBallPayload(b), replay: true };
          if (!this.send(client, JSON.stringify(ev))) return;
          client.lastSeq = b.seq;
          // yield periodically so a large replay does not starve the event loop
          if (client.lastSeq % 200 === 0) await new Promise((r) => setImmediate(r));
        }
        // commentary for replayed balls
        if (missed.length) {
          const com = await prisma.aICommentary.findMany({ where: { seq: { in: missed.map((m) => m.seq) } } });
          for (const c of com) this.sendEvent(client, { type: 'commentary', matchId, seq: c.seq, text: c.text, source: c.source, ts: c.createdAt.getTime() });
        }
        const fresh = await buildScoreboard(prisma, matchId);
        this.sendEvent(client, { type: 'replay_done', matchId, from: since, to: client.lastSeq, count: missed.length, scoreboard: fresh });
      }

      // 3-5) flush buffered live events: drop balls already replayed, keep strict seq order, then go live.
      // There is no await between the final drain and `mode = 'live'`, so no event can slip through.
      const buffered = client.buffer.splice(0).sort((a, b) => ((a as BallEvent).seq ?? 0) - ((b as BallEvent).seq ?? 0));
      for (const e of buffered) this.deliver(client, e);
      client.mode = 'live';
    } catch (e) {
      logger.error({ err: (e as Error).message }, 'ws setup failed');
      ws.close(1011, 'server error');
    }
  }

  private deliver(c: Client, e: ServerEvent) {
    if (e.type === 'ball') {
      if (e.seq <= c.lastSeq) return; // duplicate (already replayed or delivered twice by at-least-once publication)
      c.lastSeq = e.seq;
      this.send(c, JSON.stringify(e));
      this.latency.push(Date.now() - e.ts);
      return;
    }
    this.sendEvent(c, e);
  }

  private onEvent(e: ServerEvent) {
    const matchId = (e as { matchId?: string }).matchId;
    if (!matchId) return;
    if (e.type === 'ball') this.stats.ballsBroadcast++;
    // serialize once for the common case
    let cached: string | null = null;
    for (const c of this.clients) {
      if (c.matchId !== matchId) continue;
      if (e.type === 'prediction_result' && e.userId !== c.userId) continue;
      if (c.mode === 'buffering') {
        c.buffer.push(e);
        continue;
      }
      if (e.type === 'ball') {
        if (e.seq <= c.lastSeq) continue;
        c.lastSeq = e.seq;
        cached ??= JSON.stringify(e);
        this.send(c, cached);
        this.latency.push(Date.now() - e.ts);
      } else {
        cached ??= JSON.stringify(e);
        this.send(c, cached);
      }
    }
  }
}

export const hub = new WsHub();
