import { prisma, type Prisma } from '@cricflux/database';
import type { InningsSummaryEvent } from '@cricflux/shared';
import { logger } from '../../core/logger';
import { bus } from '../../realtime/eventbus';
import { llm, numbersAllowed, numbersIn } from './llm';
import { buildMatchFacts } from '../matches/facts';
import { simEvents, type TickResult } from '../../simulator/service';

const r1 = (n: number) => Number(n.toFixed(2));

/** Exactly three highlights, derived from stored statistics. */
export async function deterministicHighlights(inningsNumber: number, cycleId: string, matchId: string): Promise<string[]> {
  void cycleId;
  const f = await buildMatchFacts(matchId);
  const i = f?.innings.find((x) => x.number === inningsNumber);
  if (!f || !i) return [];
  const bat = [...i.batters].sort((a, b) => b.runs - a.runs)[0];
  const bowl = [...i.bowlers].sort((a, b) => b.wickets - a.wickets || a.economy - b.economy)[0];
  const part = i.bestPartnership;
  return [
    `${i.teamName} finished on ${i.runs}/${i.wickets} from ${i.overs} overs at ${r1(i.runRate)} runs per over.`,
    bat && bat.balls > 0 ? `${bat.name} top-scored with ${bat.runs} off ${bat.balls} balls, including ${bat.fours} fours and ${bat.sixes} sixes.` : `No batter passed a run in this innings.`,
    bowl && bowl.wickets > 0
      ? `${bowl.name} was the pick of the bowlers with ${bowl.wickets} wicket${bowl.wickets === 1 ? '' : 's'} for ${bowl.runs} in ${bowl.overs} overs.`
      : part
        ? `The best stand was ${part.pair} with ${part.runs} runs off ${part.balls} balls.`
        : `The innings contained ${i.boundaries.fours} fours and ${i.boundaries.sixes} sixes.`,
  ];
}

export async function summarizeInnings(inningsId: string): Promise<boolean> {
  const exists = await prisma.inningsSummary.findUnique({ where: { inningsId }, select: { id: true } });
  if (exists) return false;
  const inn = await prisma.innings.findUnique({ where: { id: inningsId }, include: { cycle: true } });
  if (!inn) return false;
  const matchId = inn.cycle.matchId;
  let highlights = await deterministicHighlights(inn.number, inn.cycleId, matchId);
  if (highlights.length !== 3) return false;
  let source: 'LLM' | 'FALLBACK' = 'FALLBACK';
  const ai = llm();
  if (ai.configured) {
    try {
      const facts = await buildMatchFacts(matchId);
      const i = facts?.innings.find((x) => x.number === inn.number);
      const { data } = await ai.generateJson<{ highlights?: unknown }>({
        system: `Rewrite the three verified cricket innings highlights as exactly three short, energetic sentences (one per input).
Use ONLY the verified highlights and JSON facts. Do not add numbers, names or claims. Reply ONLY with JSON {"highlights":["...","...","..."]}.`,
        user: JSON.stringify({ verified: highlights, facts: i }), maxTokens: 260, temperature: 0.4, timeoutMs: 6000,
      });
      const out = Array.isArray(data.highlights) ? data.highlights.filter((h): h is string => typeof h === 'string' && h.length < 260) : [];
      const allowed = new Set<number>([...numbersIn(highlights.join(' ')), ...numbersIn(JSON.stringify(i))]);
      if (out.length === 3 && out.every((h) => numbersAllowed(h, allowed))) {
        highlights = out;
        source = 'LLM';
      }
    } catch (e) {
      logger.warn({ err: (e as Error).message }, 'summary LLM failed; deterministic highlights used');
    }
  }
  const res = await prisma.inningsSummary.createMany({ data: [{ inningsId, highlights: highlights as unknown as Prisma.InputJsonValue, source }], skipDuplicates: true });
  if (res.count === 0) return false;
  const last = await prisma.ball.findFirst({ where: { inningsId }, orderBy: { seq: 'desc' }, select: { seq: true } });
  const ev: InningsSummaryEvent = { type: 'innings_summary', matchId, seq: last?.seq ?? 0, innings: inn.number, highlights, source };
  await bus.publish(ev);
  return true;
}

export function startSummaryWorker() {
  simEvents.on('ball', (r: TickResult) => {
    if (r.inningsCompleted) summarizeInnings(r.inningsId).catch((e) => logger.error({ err: (e as Error).message }, 'summary failed'));
  });
  // recovery sweep: completed innings without a summary
  setInterval(async () => {
    try {
      const missing = await prisma.innings.findMany({ where: { status: 'COMPLETED', summary: null }, orderBy: { completedAt: 'desc' }, take: 4, select: { id: true } });
      for (const m of missing) await summarizeInnings(m.id);
    } catch {
      /* next sweep */
    }
  }, 20_000).unref();
}
