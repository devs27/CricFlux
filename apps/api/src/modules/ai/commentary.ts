import { prisma } from '@cricflux/database';
import { classifyBall, formatOvers, type CommentaryEvent } from '@cricflux/shared';
import { logger } from '../../core/logger';
import { bus } from '../../realtime/eventbus';
import { llm, numbersAllowed } from './llm';
import { playerName, loadRosters, teamLite } from '../../simulator/players';
import { simEvents, type TickResult } from '../../simulator/service';
import { config } from '../../core/config';

type BallRow = NonNullable<Awaited<ReturnType<typeof prisma.ball.findUnique>>>;

export interface CommentaryFacts {
  over: string; striker: string; bowler: string; kind: string; batterRuns: number; extras: number; extraType: string | null;
  totalRuns: number; wicketType: string | null; dismissed: string | null; freeHit: boolean; score: string; team: string; overs: string;
}

export function factsForBall(b: BallRow, teamName: string): CommentaryFacts {
  return {
    over: `${b.overNumber - 1}.${b.legalBallInOver}`,
    striker: playerName(b.strikerId), bowler: playerName(b.bowlerId), kind: classifyBall(b), batterRuns: b.batterRuns, extras: b.extras,
    extraType: b.extraType, totalRuns: b.totalRuns, wicketType: b.wicketType, dismissed: b.dismissedId ? playerName(b.dismissedId) : null,
    freeHit: b.freeHit, score: `${b.scoreRuns}/${b.scoreWickets}`, team: teamName, overs: formatOvers(b.legalBallsAfter),
  };
}

const WICKET_TEXT: Record<string, string> = { BOWLED: 'bowled', CAUGHT: 'caught out', LBW: 'out lbw', RUN_OUT: 'run out', STUMPED: 'stumped' };

/** Deterministic commentary built only from stored fields. Used when no LLM is configured or it fails. */
export function fallbackCommentary(f: CommentaryFacts): string {
  const tail = `${f.team} ${f.score} after ${f.overs} overs.`;
  const who = `${f.striker} faces ${f.bowler}`;
  switch (f.kind) {
    case 'wicket': return `WICKET! ${f.dismissed ?? f.striker} is ${WICKET_TEXT[f.wicketType ?? ''] ?? 'out'}, ${f.bowler} on the attack. ${tail}`;
    case 'six': return `SIX! ${f.striker} clears the rope off ${f.bowler}. ${tail}`;
    case 'four': return `FOUR! ${f.striker} finds the boundary off ${f.bowler}. ${tail}`;
    case 'wide': return `Wide from ${f.bowler}, ${f.totalRuns} extra${f.totalRuns === 1 ? '' : 's'} added. ${tail}`;
    case 'noball': return `No-ball from ${f.bowler}${f.batterRuns ? ` and ${f.batterRuns} off the bat` : ''}, free hit next. ${tail}`;
    case 'bye': return `${f.extras} bye${f.extras === 1 ? '' : 's'} as the ball beats everyone. ${tail}`;
    case 'legbye': return `${f.extras} leg bye${f.extras === 1 ? '' : 's'} off the pads. ${tail}`;
    case 'dot': return `Dot ball. ${who}, no run. ${tail}`;
    case 'single': return `${f.striker} takes a single off ${f.bowler}. ${tail}`;
    case 'double': return `${f.striker} comes back for two off ${f.bowler}. ${tail}`;
    case 'triple': return `Three runs for ${f.striker} off ${f.bowler}. ${tail}`;
    default: return `${who}: ${f.totalRuns} run${f.totalRuns === 1 ? '' : 's'}. ${tail}`;
  }
}

const SYSTEM = `You write ONE line of live cricket commentary (max 28 words).
Use ONLY the facts in the JSON. Do not invent shot types, fielders, directions, emotions about players' form, statistics or numbers that are not in the JSON.
Mention the batter or bowler by the exact names given. Output the line only, no quotes, no markdown.`;

export async function generateCommentaryText(f: CommentaryFacts): Promise<{ text: string; source: 'LLM' | 'FALLBACK'; provider?: string; model?: string }> {
  const ai = llm();
  if (ai.configured) {
    try {
      const r = await ai.generate({ system: SYSTEM, user: JSON.stringify(f), maxTokens: 80, temperature: 0.7, timeoutMs: 4000 });
      const line = r.text.split('\n')[0].trim().replace(/^["']|["']$/g, '');
      const allowed = new Set<number>([f.batterRuns, f.extras, f.totalRuns, ...(f.score.split('/').map(Number)), Number(f.overs.split('.')[0]), Number(f.overs.split('.')[1] ?? 0), 0, 1, 2, 3, 4, 6]);
      for (const part of f.over.split('.')) allowed.add(Number(part));
      if (line.length > 2 && line.length <= 240 && !line.includes('\n') && numbersAllowed(line, allowed)) return { text: line, source: 'LLM', provider: r.provider, model: r.model };
      logger.info({ line }, 'commentary rejected by output validation');
    } catch (e) {
      logger.warn({ err: (e as Error).message }, 'commentary LLM failed, using fallback');
    }
  }
  return { text: fallbackCommentary(f), source: 'FALLBACK' };
}

/** Persist + publish commentary for one ball. Idempotent: the unique ballId guarantees exactly one entry. */
export async function commentOnBall(ballId: string): Promise<boolean> {
  await loadRosters();
  if (await prisma.aICommentary.findUnique({ where: { ballId }, select: { id: true } })) return false;
  const ball = await prisma.ball.findUnique({ where: { id: ballId }, include: { innings: true } });
  if (!ball) return false;
  const gen = await generateCommentaryText(factsForBall(ball, teamLite(ball.innings.battingTeamId).code));
  const created = await prisma.aICommentary.createMany({
    data: [{ ballId, seq: ball.seq, text: gen.text, source: gen.source, provider: gen.provider, model: gen.model }],
    skipDuplicates: true,
  });
  if (created.count === 0) return false;
  const ev: CommentaryEvent = { type: 'commentary', matchId: ball.matchId, seq: ball.seq, text: gen.text, source: gen.source, ts: Date.now() };
  await bus.publish(ev);
  return true;
}

/**
 * Background worker: a bounded FIFO so AI latency can never block the simulator or the ball broadcast.
 * A periodic sweep guarantees that every ball eventually gets exactly one commentary line, even after a crash.
 */
class CommentaryWorker {
  private queue: string[] = [];
  private active = 0;
  private sweepTimer: NodeJS.Timeout | null = null;
  processed = 0;

  start() {
    simEvents.on('ball', (r: TickResult) => this.enqueue(r.ballId));
    this.sweepTimer = setInterval(() => void this.sweep(), 10_000);
    void this.sweep();
  }
  stop() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    simEvents.removeAllListeners('ball');
  }
  enqueue(ballId: string) {
    if (this.queue.length > 500) this.queue.shift(); // backpressure: oldest are recovered by the sweeper
    this.queue.push(ballId);
    this.pump();
  }
  private pump() {
    while (this.active < Math.max(1, config().AI_CONCURRENCY) && this.queue.length) {
      const id = this.queue.shift()!;
      this.active++;
      commentOnBall(id)
        .then(() => this.processed++)
        .catch((e) => logger.error({ err: (e as Error).message }, 'commentary job failed'))
        .finally(() => {
          this.active--;
          this.pump();
        });
    }
  }
  async sweep() {
    try {
      const missing = await prisma.ball.findMany({ where: { commentary: null }, orderBy: { seq: 'desc' }, take: 60, select: { id: true } });
      for (const m of missing.reverse()) if (!this.queue.includes(m.id)) this.enqueue(m.id);
    } catch (e) {
      logger.warn({ err: (e as Error).message }, 'commentary sweep failed');
    }
  }
  get depth() {
    return this.queue.length + this.active;
  }
}
export const commentaryWorker = new CommentaryWorker();
