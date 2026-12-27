import type { BatterLine, BowlerLine, PartnershipLine } from '@cricflux/shared';

export interface FallOfWicket { wicket: number; score: string; batter: string; over: string; dismissal: string | null }
export interface InningsCard {
  number: number; status: string; team: { id: string; code: string; name: string; color: string };
  runs: number; wickets: number; legalBalls: number; overs: string; runRate: number; target: number | null;
  batting: BatterLine[]; yetToBat: string[]; bowling: BowlerLine[];
  extras: { wides: number; noBalls: number; byes: number; legByes: number; total: number };
  fallOfWickets: FallOfWicket[]; partnerships: PartnershipLine[];
  summary: { highlights: string[]; source: string } | null;
}
export interface Scorecard {
  matchId: string; cycleId: string; cycleNumber: number; status: string; result: string | null; innings: InningsCard[];
  cycles: Array<{ cycleNumber: number; cycleId: string; result: string | null; status: string }>;
}
export interface MatchStats {
  cycleNumber: number;
  innings: Array<{ number: number; team: string; color: string; perOver: Array<{ over: number; runs: number; wickets: number; cumulative: number; runRate: number }>; progression: Array<{ ball: number; runs: number; wickets: number }> }>;
  battingPerformance: Array<{ name: string; team: string; runs: number; balls: number; strikeRate: number; innings: number }>;
  bowlingPerformance: Array<{ name: string; team: string; overs: string; runs: number; wickets: number; economy: number; innings: number }>;
  partnerships: Array<{ innings: number; pair: string; runs: number; balls: number }>;
  comparison: Array<{ over: number; [k: string]: number | null }>;
  currentRunRate: number | null;
}
