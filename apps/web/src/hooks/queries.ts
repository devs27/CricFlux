import { useQuery } from '@tanstack/react-query';
import type { LeaderboardRow, PredictionDTO, PublicUser } from '@cricflux/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import type { MatchStats, Scorecard } from './types';

const M = '/api/matches/demo';

export const useScorecard = (cycle?: number) =>
  useQuery({ queryKey: ['scorecard', cycle ?? 'latest'], queryFn: () => api<Scorecard>(`${M}/scorecard${cycle ? `?cycle=${cycle}` : ''}`, { auth: false }), staleTime: 1500, placeholderData: (p) => p });

export const useStats = () =>
  useQuery({ queryKey: ['stats'], queryFn: () => api<MatchStats>(`${M}/stats`, { auth: false }), staleTime: 1500, placeholderData: (p) => p });

export interface Upcoming {
  open: boolean; innings?: number; over?: number; buckets: string[]; cycleNumber?: number; ballsRemainingInCurrentOver?: number;
  estimatedStartAt?: number; serverTime: number; intervalMs?: number; deadline?: string; mine?: PredictionDTO | null; reason?: string;
}
export const useUpcoming = () => {
  const token = useAuth((s) => s.token);
  return useQuery({ queryKey: ['upcoming', !!token], queryFn: () => api<Upcoming>(`${M}/predictions/upcoming`), staleTime: 1000, refetchInterval: 4000 });
};

export interface PredStats { points: number; correct: number; adjacent: number; scored: number; accuracy: number; streak: number; bestStreak: number; rank: number | null; total: number; pending: number; void: number }
export const useMyPredictions = () => {
  const token = useAuth((s) => s.token);
  return useQuery({ queryKey: ['predictions', 'me'], enabled: !!token, queryFn: () => api<{ predictions: PredictionDTO[]; stats: PredStats }>(`${M}/predictions/me`), staleTime: 1000 });
};

export const useLeaderboard = () => {
  const token = useAuth((s) => s.token);
  return useQuery({ queryKey: ['leaderboard', !!token], queryFn: () => api<{ leaderboard: LeaderboardRow[]; you: LeaderboardRow | null; updatedAt: string }>(`${M}/leaderboard`), staleTime: 1000, placeholderData: (p) => p });
};

export interface Achievement { id: string; title: string; description: string; unlocked: boolean }
export const useMe = () => {
  const token = useAuth((s) => s.token);
  return useQuery({
    queryKey: ['me'], enabled: !!token,
    queryFn: () => api<{ user: PublicUser; stats: PredStats & { players: number; predictions: number; chatMessages: number }; achievements: Achievement[] }>('/api/users/me'),
  });
};

export interface AdminOverview {
  simulator: { status: string; paused: boolean; isLeaderHere: boolean; role: string; intervalMs: number; lastTickAt: string | null; ticksThisProcess: number; errors: number; lastError: string | null; leaderLease: string };
  clients: { thisInstance: number; cluster: number; instances: Record<string, number> };
  match: { id: string; ballSeq: number; cycles: number; scoreboard: import('@cricflux/shared').Scoreboard | null };
  health: { status: string; instance: string; uptimeSec: number; node: string; memoryMb: { rss: number; heapUsed: number }; db: { ok: boolean; latencyMs: number }; redis: { ok: boolean; latencyMs: number | null; pubsub?: boolean; note?: string } };
  ai: { provider: string; model: string; configured: boolean; note: string; requests: number; failures: number; timeouts: number; cacheHits: number; avgLatencyMs: number; lastError: string | null; commentaryQueue: number; commentaryProcessed: number; commentaryStored: number };
  moderation: { checked24h: number; blocked24h: number; byCategory: Record<string, number>; bySource: Record<string, number> };
  realtime: { broadcastLatencyMs: { count: number; p50: number; p95: number; max: number }; connections: number; messagesSent: number; ballsBroadcast: number; replays: number; replayedBalls: number; droppedSlow: number; outboxPending: number; outboxPublished: number };
  totals: { users: number; balls: number; predictions: number; chatMessages: number };
}
export const useAdmin = () => useQuery({ queryKey: ['admin'], queryFn: () => api<AdminOverview>('/api/admin/overview'), refetchInterval: 3000 });
