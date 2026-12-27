import type { QueryClient } from '@tanstack/react-query';
import type { BallEvent, ChatMessageDTO, Scoreboard, ServerEvent } from '@cricflux/shared';
import { api, wsUrl } from './api';
import { nextCelebrationId, useMatch, type BallItem } from '@/store/match';
import { useAuth } from '@/store/auth';

const MATCH = 'demo';
const toItem = (e: BallEvent): BallItem => ({ ...e.ball, ts: e.ts });

/**
 * Realtime client:
 *  - exponential backoff with jitter (0.5s -> 15s), instant retry on `online` / tab focus
 *  - app-level heartbeat detects half-open sockets
 *  - reconnects with ?since=<lastSeq> so the server replays every missed ball in order
 *  - deduplicates by seq, detects gaps and repairs them through GET /balls?since=
 */
export class RealtimeClient {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private timer: number | null = null;
  private hb: number | null = null;
  private lastMsgAt = 0;
  private closed = false;
  private resyncing = false;
  private pending: BallEvent[] = [];
  private invalidateTimer: number | null = null;
  private opened = false;

  constructor(private qc: QueryClient) {}

  start() {
    this.closed = false;
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
    document.addEventListener('visibilitychange', this.onVisible);
    void this.bootstrap().finally(() => this.connect());
  }

  stop() {
    this.closed = true;
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.onOffline);
    document.removeEventListener('visibilitychange', this.onVisible);
    if (this.timer) clearTimeout(this.timer);
    if (this.hb) clearInterval(this.hb);
    this.ws?.close();
  }

  private onOnline = () => {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.attempt = 0;
      this.connect();
    }
  };
  private onOffline = () => {
    useMatch.getState().set({ conn: 'offline' });
    this.ws?.close(); // the socket is dead anyway; close it so `online` can reconnect immediately
  };
  private onVisible = () => {
    if (document.visibilityState === 'visible' && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) this.onOnline();
  };

  /** Initial snapshot so the UI is never empty while the socket connects. */
  private async bootstrap() {
    try {
      const [m, c] = await Promise.all([
        api<{ scoreboard: Scoreboard | null }>(`/api/matches/${MATCH}`, { auth: false }),
        api<{ commentary: Array<{ seq: number; text: string; source: 'LLM' | 'FALLBACK'; ball: BallItem }> }>(`/api/matches/${MATCH}/commentary?limit=80`, { auth: false }),
      ]);
      const st = useMatch.getState();
      const items = c.commentary.map((x) => ({ ...x.ball, ts: Date.now() })) as BallItem[];
      st.addBalls(items);
      const commentary = { ...st.commentary };
      for (const x of c.commentary) commentary[x.seq] = { seq: x.seq, text: x.text, source: x.source };
      const lastSeq = Math.max(st.lastSeq, m.scoreboard?.lastSeq ?? 0);
      useMatch.getState().set({ scoreboard: m.scoreboard, commentary, lastSeq, lastUpdate: Date.now() });
    } catch {
      /* the socket hello still delivers a scoreboard */
    }
  }

  private connect() {
    if (this.closed) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    const st = useMatch.getState();
    const since = st.lastSeq > 0 ? `&since=${st.lastSeq}` : '';
    const token = useAuth.getState().token;
    const url = wsUrl(`matchId=${MATCH}${since}${token ? `&token=${encodeURIComponent(token)}` : ''}`);
    useMatch.getState().set({ conn: this.attempt === 0 && !this.opened ? 'connecting' : 'reconnecting' });
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      if (this.opened) useMatch.getState().patchStats({ reconnects: useMatch.getState().stats.reconnects + 1 });
      this.opened = true;
      this.lastMsgAt = Date.now();
      useMatch.getState().set({ conn: 'live' });
      if (this.hb) clearInterval(this.hb);
      this.hb = window.setInterval(() => {
        if (Date.now() - this.lastMsgAt > 35_000) {
          ws.close(); // half-open: nothing for 35s even though pings are answered normally
          return;
        }
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', t: Date.now() }));
      }, 12_000);
    };
    ws.onmessage = (m) => {
      this.lastMsgAt = Date.now();
      try {
        this.handle(JSON.parse(m.data as string) as ServerEvent & { replay?: boolean });
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return; // a newer socket already replaced this one
      if (this.hb) clearInterval(this.hb);
      if (this.closed) return;
      useMatch.getState().set({ conn: navigator.onLine ? 'reconnecting' : 'offline' });
      this.scheduleReconnect();
    };
    ws.onerror = () => ws.close();
  }

  private scheduleReconnect() {
    if (this.closed || this.timer) return;
    const delay = Math.min(15_000, 500 * 2 ** this.attempt) * (0.75 + Math.random() * 0.5);
    this.attempt++;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.connect();
    }, delay);
  }

  private handle(e: ServerEvent & { replay?: boolean }) {
    const s = useMatch.getState();
    switch (e.type) {
      case 'hello':
        if (e.scoreboard && !e.replaying) s.set({ scoreboard: e.scoreboard, lastUpdate: Date.now() });
        if (s.lastSeq === 0) s.set({ lastSeq: e.lastSeq });
        break;
      case 'ball':
        this.onBall(e as BallEvent & { replay?: boolean });
        break;
      case 'replay_done':
        if (e.scoreboard) s.set({ scoreboard: e.scoreboard, lastUpdate: Date.now() });
        this.flushPending();
        this.invalidate();
        break;
      case 'commentary':
        s.set({ commentary: { ...s.commentary, [e.seq]: { seq: e.seq, text: e.text, source: e.source } } });
        break;
      case 'innings_summary': {
        const sb = s.scoreboard;
        s.set({ summaries: { ...s.summaries, [`${sb?.cycleNumber ?? 0}-${e.innings}`]: { highlights: e.highlights, source: e.source } } });
        this.qc.invalidateQueries({ queryKey: ['scorecard'] });
        break;
      }
      case 'cycle':
        this.qc.invalidateQueries();
        break;
      case 'chat':
        s.addChat(e.message as ChatMessageDTO);
        break;
      case 'leaderboard':
        s.set({ leaderboardVersion: s.leaderboardVersion + 1 });
        this.qc.invalidateQueries({ queryKey: ['leaderboard'] });
        this.qc.invalidateQueries({ queryKey: ['predictions'] });
        break;
      case 'prediction_result':
        s.set({ predictionResult: e.result });
        this.qc.invalidateQueries({ queryKey: ['predictions'] });
        this.qc.invalidateQueries({ queryKey: ['me'] });
        break;
      default:
        break;
    }
  }

  private onBall(e: BallEvent & { replay?: boolean }) {
    const s = useMatch.getState();
    if (e.seq <= s.lastSeq) {
      s.patchStats({ duplicatesDropped: s.stats.duplicatesDropped + 1 });
      return; // client-side dedupe
    }
    if (this.resyncing) {
      this.pending.push(e);
      return;
    }
    if (s.lastSeq > 0 && e.seq > s.lastSeq + 1 && !e.replay) {
      // sequence gap: park this event, repair from the REST replay endpoint, then continue
      s.patchStats({ gapsDetected: s.stats.gapsDetected + 1 });
      this.pending.push(e);
      void this.resync();
      return;
    }
    this.applyBall(e);
  }

  private applyBall(e: BallEvent & { replay?: boolean }) {
    const s = useMatch.getState();
    s.addBalls([toItem(e)]);
    const patch: Parameters<typeof s.set>[0] = { lastSeq: e.seq, lastUpdate: Date.now() };
    if (e.scoreboard) patch.scoreboard = e.scoreboard;
    if (e.replay) s.patchStats({ replayed: s.stats.replayed + 1 });
    else {
      patch.stats = { ...s.stats, lastLatencyMs: Math.max(0, Date.now() - e.ts) };
      const b = e.ball;
      if (b.isWicket) patch.celebration = { id: nextCelebrationId(), kind: 'wicket', title: 'WICKET!', sub: `${b.wicketPlayer ?? b.striker} · ${(b.wicketType ?? 'out').toLowerCase().replace('_', ' ')}` };
      else if (b.kind === 'six') patch.celebration = { id: nextCelebrationId(), kind: 'six', title: 'SIX!', sub: `${b.striker} clears the rope` };
      else if (b.kind === 'four') patch.celebration = { id: nextCelebrationId(), kind: 'four', title: 'FOUR!', sub: `${b.striker} finds the gap` };
    }
    useMatch.setState(patch);
    if (!e.replay) this.invalidate();
  }

  private flushPending() {
    const list = this.pending.sort((a, b) => a.seq - b.seq);
    this.pending = [];
    for (const e of list) {
      const s = useMatch.getState();
      if (e.seq <= s.lastSeq) continue;
      if (e.seq > s.lastSeq + 1 && s.lastSeq > 0) {
        this.pending.push(e);
        continue;
      }
      this.applyBall(e);
    }
    if (this.pending.length) void this.resync();
  }

  private async resync() {
    if (this.resyncing) return;
    this.resyncing = true;
    const s0 = useMatch.getState();
    s0.patchStats({ resyncs: s0.stats.resyncs + 1 });
    try {
      const r = await api<{ balls: Array<BallEvent['ball'] & { ts: number; cycleId: string; matchId: string }> }>(`/api/matches/${MATCH}/balls?since=${useMatch.getState().lastSeq}`, { auth: false });
      for (const b of r.balls) {
        if (b.seq <= useMatch.getState().lastSeq) continue;
        const { ts, cycleId: _c, matchId: _m, ...ball } = b as never as BallEvent['ball'] & { ts: number; cycleId: string; matchId: string };
        void _c; void _m;
        this.applyBall({ type: 'ball', seq: b.seq, matchId: MATCH, cycleId: '', ts, ball: ball as BallEvent['ball'], replay: true });
      }
      const m = await api<{ scoreboard: Scoreboard | null }>(`/api/matches/${MATCH}`, { auth: false });
      if (m.scoreboard) useMatch.getState().set({ scoreboard: m.scoreboard, lastUpdate: Date.now() });
    } catch {
      /* the next reconnect/gap will retry */
    } finally {
      this.resyncing = false;
      this.flushPending();
      this.invalidate();
    }
  }

  /** Throttled cache invalidation so charts/scorecards refresh at most ~1/s. */
  private invalidate() {
    if (this.invalidateTimer) return;
    this.invalidateTimer = window.setTimeout(() => {
      this.invalidateTimer = null;
      this.qc.invalidateQueries({ queryKey: ['scorecard'] });
      this.qc.invalidateQueries({ queryKey: ['stats'] });
      this.qc.invalidateQueries({ queryKey: ['upcoming'] });
    }, 900);
  }
}
