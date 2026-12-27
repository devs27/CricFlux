import { prisma, type Prisma } from '@cricflux/database';
import { economy, formatOvers, runRate, strikeRate, type BatterLine, type BowlerLine, type PartnershipLine } from '@cricflux/shared';
import { allTeams, getTeam, playerName, teamLite, loadRosters } from '../../simulator/players';
import { bowlerLine, partnershipLine } from '../../simulator/scoreboard';

type Db = Prisma.TransactionClient | typeof prisma;

export interface FallOfWicket { wicket: number; score: string; batter: string; over: string; dismissal: string | null }
export interface InningsCard {
  number: number; status: string; team: { id: string; code: string; name: string; color: string };
  runs: number; wickets: number; legalBalls: number; overs: string; runRate: number; target: number | null;
  batting: BatterLine[]; yetToBat: string[]; bowling: BowlerLine[];
  extras: { wides: number; noBalls: number; byes: number; legByes: number; total: number };
  fallOfWickets: FallOfWicket[]; partnerships: PartnershipLine[];
  summary: { highlights: string[]; source: string } | null;
}
export interface Scorecard { matchId: string; cycleId: string; cycleNumber: number; status: string; result: string | null; innings: InningsCard[]; cycles: Array<{ cycleNumber: number; cycleId: string; result: string | null; status: string }> }

export async function listCycles(db: Db, matchId: string, limit = 12) {
  const rows = await db.matchCycle.findMany({ where: { matchId }, orderBy: { cycleNumber: 'desc' }, take: limit });
  return rows.map((c) => ({ cycleNumber: c.cycleNumber, cycleId: c.id, result: c.resultText, status: c.status }));
}

/** Full scorecard for a cycle (default: the latest). Built only from persisted rows. */
export async function buildScorecard(db: Db, matchId: string, cycleNumber?: number): Promise<Scorecard | null> {
  await loadRosters();
  const cycle = cycleNumber
    ? await db.matchCycle.findUnique({ where: { matchId_cycleNumber: { matchId, cycleNumber } } })
    : await db.matchCycle.findFirst({ where: { matchId }, orderBy: { cycleNumber: 'desc' } });
  if (!cycle) return null;
  const inningsRows = await db.innings.findMany({
    where: { cycleId: cycle.id }, orderBy: { number: 'asc' },
    include: { batters: { orderBy: { position: 'asc' } }, bowlers: true, partnerships: { orderBy: { wicket: 'asc' } }, summary: true },
  });
  const out: InningsCard[] = [];
  for (const inn of inningsRows) {
    const wicketBalls = await db.ball.findMany({ where: { inningsId: inn.id, isWicket: true }, orderBy: { seq: 'asc' } });
    const state = inn.state as unknown as { strikerId: string; nonStrikerId: string };
    const team = getTeam(inn.battingTeamId)!;
    const seen = new Set(inn.batters.map((b) => b.playerId));
    const bowlerOrder = [...inn.bowlers].sort((a, b) => b.legalBalls - a.legalBalls);
    out.push({
      number: inn.number, status: inn.status, team: teamLite(inn.battingTeamId), runs: inn.runs, wickets: inn.wickets,
      legalBalls: inn.legalBalls, overs: formatOvers(inn.legalBalls), runRate: runRate(inn.runs, inn.legalBalls), target: inn.target,
      batting: inn.batters.map((b) => ({
        id: b.playerId, name: playerName(b.playerId), runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes,
        strikeRate: strikeRate(b.runs, b.balls), isOut: b.isOut, dismissal: b.isOut ? b.dismissal : inn.status === 'LIVE' ? 'batting' : 'not out',
        position: b.position, onStrike: inn.status === 'LIVE' && b.playerId === state.strikerId,
      })),
      yetToBat: team.players.filter((p) => !seen.has(p.id)).map((p) => p.name),
      bowling: bowlerOrder.map(bowlerLine),
      extras: { wides: inn.wides, noBalls: inn.noBalls, byes: inn.byes, legByes: inn.legByes, total: inn.wides + inn.noBalls + inn.byes + inn.legByes },
      fallOfWickets: wicketBalls.map((w, i) => ({
        wicket: i + 1, score: `${w.scoreRuns}/${w.scoreWickets}`, batter: playerName(w.dismissedId), over: formatOvers(w.legalBallsAfter),
        dismissal: inn.batters.find((b) => b.playerId === w.dismissedId)?.dismissal ?? null,
      })),
      partnerships: inn.partnerships.map(partnershipLine),
      summary: inn.summary ? { highlights: inn.summary.highlights as string[], source: inn.summary.source } : null,
    });
  }
  return { matchId, cycleId: cycle.id, cycleNumber: cycle.cycleNumber, status: cycle.status, result: cycle.resultText, innings: out, cycles: await listCycles(db, matchId) };
}

export interface MatchStats {
  cycleNumber: number;
  innings: Array<{
    number: number; team: string; color: string;
    perOver: Array<{ over: number; runs: number; wickets: number; cumulative: number; runRate: number }>;
    progression: Array<{ ball: number; runs: number; wickets: number }>;
  }>;
  battingPerformance: Array<{ name: string; team: string; runs: number; balls: number; strikeRate: number; innings: number }>;
  bowlingPerformance: Array<{ name: string; team: string; overs: string; runs: number; wickets: number; economy: number; innings: number }>;
  partnerships: Array<{ innings: number; pair: string; runs: number; balls: number }>;
  comparison: Array<{ over: number; [key: string]: number | null }>;
  currentRunRate: number | null;
}

/** Chart data for the match centre, computed from stored overs/balls (no synthetic values). */
export async function buildStats(db: Db, matchId: string, cycleNumber?: number): Promise<MatchStats | null> {
  await loadRosters();
  const cycle = cycleNumber
    ? await db.matchCycle.findUnique({ where: { matchId_cycleNumber: { matchId, cycleNumber } } })
    : await db.matchCycle.findFirst({ where: { matchId }, orderBy: { cycleNumber: 'desc' } });
  if (!cycle) return null;
  const inningsRows = await db.innings.findMany({
    where: { cycleId: cycle.id }, orderBy: { number: 'asc' },
    include: { overs: { orderBy: { number: 'asc' } }, batters: true, bowlers: true, partnerships: true },
  });
  const balls = await db.ball.findMany({
    where: { cycleId: cycle.id }, orderBy: { seq: 'asc' },
    select: { inningsNumber: true, legalBallsAfter: true, scoreRuns: true, scoreWickets: true, isLegal: true },
  });
  const innings = inningsRows.map((inn) => {
    let cum = 0;
    const perOver = inn.overs.map((o) => {
      cum += o.runs;
      return { over: o.number, runs: o.runs, wickets: o.wickets, cumulative: cum, runRate: o.legalBalls ? cum / ((o.number - 1) + o.legalBalls / 6) : 0 };
    });
    const progression = [{ ball: 0, runs: 0, wickets: 0 }];
    for (const b of balls.filter((x) => x.inningsNumber === inn.number && x.isLegal)) progression.push({ ball: b.legalBallsAfter, runs: b.scoreRuns, wickets: b.scoreWickets });
    const t = teamLite(inn.battingTeamId);
    return { number: inn.number, team: t.code, color: t.color, perOver, progression };
  });
  const maxOver = Math.max(0, ...innings.map((i) => i.perOver.length));
  const comparison = Array.from({ length: maxOver }, (_, k) => {
    const row: { over: number; [key: string]: number | null } = { over: k + 1 };
    for (const inn of innings) row[`inn${inn.number}`] = inn.perOver[k]?.cumulative ?? null;
    return row;
  });
  const battingPerformance = inningsRows.flatMap((inn) => inn.batters.map((b) => ({
    name: playerName(b.playerId), team: teamLite(inn.battingTeamId).code, runs: b.runs, balls: b.balls, strikeRate: strikeRate(b.runs, b.balls), innings: inn.number,
  }))).sort((a, b) => b.runs - a.runs).slice(0, 8);
  const bowlingPerformance = inningsRows.flatMap((inn) => inn.bowlers.map((b) => ({
    name: playerName(b.playerId), team: teamLite(inn.bowlingTeamId).code, overs: formatOvers(b.legalBalls), runs: b.runs, wickets: b.wickets,
    economy: economy(b.runs, b.legalBalls), innings: inn.number,
  }))).sort((a, b) => b.wickets - a.wickets || a.economy - b.economy).slice(0, 8);
  const partnerships = inningsRows.flatMap((inn) => inn.partnerships.map((p) => ({ innings: inn.number, pair: `${playerName(p.batter1Id)} & ${playerName(p.batter2Id)}`, runs: p.runs, balls: p.balls })))
    .sort((a, b) => b.runs - a.runs).slice(0, 6);
  const cur = inningsRows.find((i) => i.number === cycle.currentInnings);
  void allTeams;
  return { cycleNumber: cycle.cycleNumber, innings, battingPerformance, bowlingPerformance, partnerships, comparison, currentRunRate: cur && cur.legalBalls ? runRate(cur.runs, cur.legalBalls) : null };
}
