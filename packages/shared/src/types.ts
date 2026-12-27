import type { Bucket } from './cricket';

export type Role = 'FAN' | 'ADMIN';
export type ExtraType = 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE' | null;
export type WicketType = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED' | null;

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarColor: string;
  wicketPush: boolean;
  createdAt: string;
}

export interface TeamLite { id: string; code: string; name: string; color: string }
export interface PlayerRef { id: string; name: string }

export interface BatterLine {
  id: string; name: string; runs: number; balls: number; fours: number; sixes: number;
  strikeRate: number; isOut: boolean; dismissal: string | null; position: number; onStrike?: boolean;
}
export interface BowlerLine {
  id: string; name: string; legalBalls: number; overs: string; runs: number; wickets: number;
  maidens: number; wides: number; noBalls: number; economy: number;
}
export interface PartnershipLine {
  wicket: number; batter1: string; batter2: string; runs: number; balls: number;
  batter1Runs: number; batter2Runs: number; active: boolean;
}

/** One delivery, trimmed for timelines and the pitch view. */
export interface BallLite {
  seq: number; innings: number; over: number; delivery: number; legal: boolean;
  label: string; kind: string; batterRuns: number; extras: number; totalRuns: number;
  isWicket: boolean; wicketType: WicketType; extraType: ExtraType;
  striker: string; bowler: string; dir: number | null;
}

export interface Scoreboard {
  matchId: string;
  cycleId: string;
  cycleNumber: number;
  status: 'LIVE' | 'INNINGS_BREAK' | 'COMPLETED' | 'NOT_STARTED';
  statusText: string;
  result: string | null;
  toss: string | null;
  innings: number;
  battingTeam: TeamLite;
  bowlingTeam: TeamLite;
  runs: number; wickets: number; legalBalls: number; overs: string;
  runRate: number;
  target: number | null;
  requiredRunRate: number | null;
  runsRequired: number | null;
  ballsRemaining: number;
  striker: (BatterLine) | null;
  nonStriker: (BatterLine) | null;
  bowler: BowlerLine | null;
  partnership: PartnershipLine | null;
  currentOver: BallLite[];
  recent: BallLite[];
  firstInnings: { teamCode: string; runs: number; wickets: number; overs: string } | null;
  upcomingOver: number | null;
  freeHit: boolean;
  lastSeq: number;
  teams: [TeamLite, TeamLite];
}

/** WebSocket server -> client events. Every event carries `type`; ball events carry seq + matchId. */
export interface BallEvent {
  type: 'ball';
  seq: number;
  matchId: string;
  cycleId: string;
  ts: number; // server commit time (epoch ms) used to measure broadcast latency
  ball: BallLite & { strikerId: string; nonStrikerId: string; bowlerId: string; wicketPlayer: string | null; scoreRuns: number; scoreWickets: number; legalBallsAfter: number };
  /** Live events carry the full scoreboard; replayed (historical) balls omit it and the final scoreboard arrives in replay_done. */
  scoreboard?: Scoreboard;
  replay?: boolean;
}
export interface CommentaryEvent { type: 'commentary'; matchId: string; seq: number; text: string; source: 'LLM' | 'FALLBACK'; ts: number }
export interface InningsSummaryEvent { type: 'innings_summary'; matchId: string; seq: number; innings: number; highlights: string[]; source: 'LLM' | 'FALLBACK' }
export interface CycleEvent { type: 'cycle'; matchId: string; seq: number; phase: 'started' | 'completed'; cycleNumber: number; text: string }
export interface ChatEvent { type: 'chat'; matchId: string; message: ChatMessageDTO }
export interface LeaderboardEvent { type: 'leaderboard'; matchId: string; reason: string; ts: number }
export interface PredictionResultEvent { type: 'prediction_result'; matchId: string; userId: string; result: PredictionDTO }
export interface HelloEvent { type: 'hello'; matchId: string; instance: string; lastSeq: number; replaying: boolean; serverTime: number; scoreboard: Scoreboard | null }
export interface ReplayDoneEvent { type: 'replay_done'; matchId: string; from: number; to: number; count: number; scoreboard: Scoreboard | null }
export interface PongEvent { type: 'pong'; t: number }
export interface WsErrorEvent { type: 'error'; code: string; message: string }

export type ServerEvent =
  | BallEvent | CommentaryEvent | InningsSummaryEvent | CycleEvent | ChatEvent | LeaderboardEvent
  | PredictionResultEvent | HelloEvent | ReplayDoneEvent | PongEvent | WsErrorEvent;

/** Client -> server (validated with zod on the server). */
export type ClientMessage = { type: 'ping'; t?: number } | { type: 'subscribe'; matchId: string; since?: number };

export interface ChatMessageDTO {
  id: string; matchId: string; userId: string; userName: string; avatarColor: string; text: string; createdAt: string;
}

export interface PredictionDTO {
  id: string; matchId: string; cycleNumber: number; innings: number; over: number; bucket: Bucket;
  status: 'PENDING' | 'SCORED' | 'VOID';
  actualRuns: number | null; actualBucket: Bucket | null; points: number | null;
  outcome: 'correct' | 'adjacent' | 'wrong' | null; createdAt: string;
}

export interface LeaderboardRow {
  rank: number; previousRank: number | null; rankChange: number; userId: string; name: string; avatarColor: string;
  points: number; correct: number; adjacent: number; scored: number; accuracy: number; streak: number; isYou?: boolean;
}

export interface AskResponseDetail {
  answer: string; intent: string; source: 'DETERMINISTIC' | 'LLM'; facts: Record<string, unknown>;
  refused: boolean; aiConfigured: boolean;
}
