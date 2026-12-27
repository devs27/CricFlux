/** Pure cricket helpers shared by the simulator, API and web client. */

export const BALLS_PER_OVER = 6;
export const MAX_OVERS = 20;
export const MAX_LEGAL_BALLS = BALLS_PER_OVER * MAX_OVERS;

export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

export const POINTS_CORRECT = 10;
export const POINTS_ADJACENT = 3;

/** 26 legal balls -> "4.2". Overs are ALWAYS derived from legal deliveries only. */
export function formatOvers(legalBalls: number): string {
  const lb = Math.max(0, Math.floor(legalBalls));
  return `${Math.floor(lb / BALLS_PER_OVER)}.${lb % BALLS_PER_OVER}`;
}

/** totalRuns / (legalBalls / 6); zero balls -> 0 (never NaN / Infinity). */
export function runRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return totalRuns / (legalBalls / BALLS_PER_OVER);
}

/** Required run rate for a chase; null when the chase is over or no balls remain. */
export function requiredRunRate(target: number, runs: number, legalBalls: number, maxBalls = MAX_LEGAL_BALLS): number | null {
  const needed = target - runs;
  const left = maxBalls - legalBalls;
  if (needed <= 0 || left <= 0) return null;
  return needed / (left / BALLS_PER_OVER);
}

export function strikeRate(runs: number, balls: number): number {
  return balls > 0 ? (runs / balls) * 100 : 0;
}

export function economy(runsConceded: number, legalBalls: number): number {
  return legalBalls > 0 ? runsConceded / (legalBalls / BALLS_PER_OVER) : 0;
}

export function bucketForRuns(runs: number): Bucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function isBucket(v: unknown): v is Bucket {
  return typeof v === 'string' && (BUCKETS as readonly string[]).includes(v);
}

/** Correct bucket 10, adjacent bucket 3, otherwise 0. */
export function scorePrediction(predicted: Bucket, actualRuns: number): { points: number; actualBucket: Bucket; outcome: 'correct' | 'adjacent' | 'wrong' } {
  const actualBucket = bucketForRuns(actualRuns);
  const diff = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actualBucket));
  if (diff === 0) return { points: POINTS_CORRECT, actualBucket, outcome: 'correct' };
  if (diff === 1) return { points: POINTS_ADJACENT, actualBucket, outcome: 'adjacent' };
  return { points: 0, actualBucket, outcome: 'wrong' };
}

export type BallOutcomeKind = 'dot' | 'single' | 'double' | 'triple' | 'four' | 'six' | 'wicket' | 'wide' | 'noball' | 'bye' | 'legbye';

/** Visual / semantic classification of one delivery used by the timeline and commentary. */
export function classifyBall(b: { isWicket: boolean; extraType?: string | null; batterRuns: number; totalRuns: number }): BallOutcomeKind {
  if (b.isWicket) return 'wicket';
  if (b.extraType === 'WIDE') return 'wide';
  if (b.extraType === 'NO_BALL') return 'noball';
  if (b.extraType === 'BYE') return 'bye';
  if (b.extraType === 'LEG_BYE') return 'legbye';
  switch (b.batterRuns) {
    case 0: return 'dot';
    case 1: return 'single';
    case 2: return 'double';
    case 3: return 'triple';
    case 4: return 'four';
    case 6: return 'six';
    default: return b.totalRuns > 0 ? 'single' : 'dot';
  }
}

/** Short label used in the recent-balls strip ("W", "4", "Wd", "Nb", "•"). */
export function ballLabel(b: { isWicket: boolean; extraType?: string | null; batterRuns: number; totalRuns: number }): string {
  const k = classifyBall(b);
  switch (k) {
    case 'wicket': return 'W';
    case 'wide': return b.totalRuns > 1 ? `${b.totalRuns}Wd` : 'Wd';
    case 'noball': return b.totalRuns > 1 ? `${b.totalRuns}Nb` : 'Nb';
    case 'bye': return `${b.totalRuns}B`;
    case 'legbye': return `${b.totalRuns}Lb`;
    case 'dot': return '•';
    default: return String(b.batterRuns);
  }
}

export function resultText(args: { winnerName: string | null; battingFirst: boolean; margin: number; tied: boolean }): string {
  if (args.tied) return 'Match tied';
  return args.battingFirst
    ? `${args.winnerName} won by ${args.margin} run${args.margin === 1 ? '' : 's'}`
    : `${args.winnerName} won by ${args.margin} wicket${args.margin === 1 ? '' : 's'}`;
}
