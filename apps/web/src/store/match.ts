import { create } from 'zustand';
import type { BallEvent, ChatMessageDTO, PredictionDTO, Scoreboard } from '@cricflux/shared';

export type ConnState = 'connecting' | 'live' | 'reconnecting' | 'offline';
export type BallItem = BallEvent['ball'] & { ts: number };
export interface CommentaryItem { seq: number; text: string; source: 'LLM' | 'FALLBACK' }
export interface Celebration { id: number; kind: 'four' | 'six' | 'wicket'; title: string; sub: string }

interface MatchState {
  scoreboard: Scoreboard | null;
  balls: BallItem[]; // ascending by seq, capped
  commentary: Record<number, CommentaryItem>;
  lastSeq: number;
  conn: ConnState;
  lastUpdate: number | null;
  celebration: Celebration | null;
  summaries: Record<string, { highlights: string[]; source: string }>; // key `${cycle}-${innings}`
  chat: ChatMessageDTO[];
  leaderboardVersion: number;
  predictionResult: PredictionDTO | null;
  stats: { replayed: number; resyncs: number; reconnects: number; duplicatesDropped: number; gapsDetected: number; lastLatencyMs: number | null };
  set: (p: Partial<MatchState>) => void;
  patchStats: (p: Partial<MatchState['stats']>) => void;
  addBalls: (b: BallItem[]) => void;
  addChat: (m: ChatMessageDTO) => void;
}

const MAX_BALLS = 500;
let celebrationId = 0;
export const nextCelebrationId = () => ++celebrationId;

export const useMatch = create<MatchState>((set) => ({
  scoreboard: null,
  balls: [],
  commentary: {},
  lastSeq: 0,
  conn: 'connecting',
  lastUpdate: null,
  celebration: null,
  summaries: {},
  chat: [],
  leaderboardVersion: 0,
  predictionResult: null,
  stats: { replayed: 0, resyncs: 0, reconnects: 0, duplicatesDropped: 0, gapsDetected: 0, lastLatencyMs: null },
  set: (p) => set(p),
  patchStats: (p) => set((s) => ({ stats: { ...s.stats, ...p } })),
  addBalls: (incoming) =>
    set((s) => {
      const known = new Set(s.balls.map((b) => b.seq));
      const merged = [...s.balls, ...incoming.filter((b) => !known.has(b.seq))].sort((a, b) => a.seq - b.seq);
      return { balls: merged.length > MAX_BALLS ? merged.slice(-MAX_BALLS) : merged };
    }),
  addChat: (m) =>
    set((s) => (s.chat.some((c) => c.id === m.id) ? s : { chat: [...s.chat, m].slice(-300) })),
}));
