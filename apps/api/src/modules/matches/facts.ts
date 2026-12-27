import { prisma } from '@cricflux/database';
import { economy, formatOvers, runRate, strikeRate, requiredRunRate, ballLabel, MAX_LEGAL_BALLS } from '@cricflux/shared';
import { loadRosters, playerName, teamLite } from '../../simulator/players';

/** Structured facts for AI answers/summaries. Everything is read from persisted rows; nothing is estimated. */
export interface MatchFacts {
  cycleNumber: number;
  status: 'LIVE' | 'COMPLETED';
  result: string | null;
  currentInnings: number;
  innings: Array<{
    number: number; team: string; teamName: string; runs: number; wickets: number; overs: string; legalBalls: number; runRate: number;
    target: number | null; completed: boolean; extras: number;
    batters: Array<{ name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number; out: boolean }>;
    bowlers: Array<{ name: string; overs: string; runs: number; wickets: number; maidens: number; economy: number }>;
    boundaries: { fours: number; sixes: number };
    bestPartnership: { pair: string; runs: number; balls: number } | null;
  }>;
  live: {
    battingTeam: string; runs: number; wickets: number; overs: string; runRate: number; target: number | null;
    runsRequired: number | null; ballsRemaining: number; requiredRunRate: number | null;
    striker: string | null; nonStriker: string | null; bowler: string | null;
    partnership: { pair: string; runs: number; balls: number } | null;
  };
  previousOver: null | { innings: number; over: number; bowler: string; runs: number; wickets: number; balls: string[] };
  lastBall: null | { seq: number; label: string; striker: string; bowler: string };
}

export async function buildMatchFacts(matchId: string): Promise<MatchFacts | null> {
  await loadRosters();
  const cycle = await prisma.matchCycle.findFirst({ where: { matchId }, orderBy: { cycleNumber: 'desc' } });
  if (!cycle) return null;
  const inn = await prisma.innings.findMany({
    where: { cycleId: cycle.id }, orderBy: { number: 'asc' },
    include: { batters: true, bowlers: true, partnerships: true },
  });
  const cur = inn.find((i) => i.number === cycle.currentInnings) ?? inn[inn.length - 1];
  const state = cur.state as unknown as { strikerId: string; nonStrikerId: string; bowlerId: string };
  const balls = await prisma.ball.findMany({ where: { cycleId: cycle.id }, orderBy: { seq: 'asc' }, select: { seq: true, inningsNumber: true, overNumber: true, isFour: true, isSix: true, totalRuns: true, isWicket: true, extraType: true, batterRuns: true, strikerId: true, bowlerId: true } });
  const innings = inn.map((i) => {
    const b = balls.filter((x) => x.inningsNumber === i.number);
    const pairs = [...i.partnerships].sort((a, c) => c.runs - a.runs)[0];
    return {
      number: i.number, team: teamLite(i.battingTeamId).code, teamName: teamLite(i.battingTeamId).name, runs: i.runs, wickets: i.wickets,
      overs: formatOvers(i.legalBalls), legalBalls: i.legalBalls, runRate: runRate(i.runs, i.legalBalls), target: i.target,
      completed: i.status === 'COMPLETED', extras: i.wides + i.noBalls + i.byes + i.legByes,
      batters: i.batters.map((x) => ({ name: playerName(x.playerId), runs: x.runs, balls: x.balls, fours: x.fours, sixes: x.sixes, strikeRate: strikeRate(x.runs, x.balls), out: x.isOut })),
      bowlers: i.bowlers.map((x) => ({ name: playerName(x.playerId), overs: formatOvers(x.legalBalls), runs: x.runs, wickets: x.wickets, maidens: x.maidens, economy: economy(x.runs, x.legalBalls) })),
      boundaries: { fours: b.filter((x) => x.isFour).length, sixes: b.filter((x) => x.isSix).length },
      bestPartnership: pairs ? { pair: `${playerName(pairs.batter1Id)} & ${playerName(pairs.batter2Id)}`, runs: pairs.runs, balls: pairs.balls } : null,
    };
  });
  const act = cur.partnerships.find((p) => p.active) ?? null;
  const need = cur.target !== null ? Math.max(0, cur.target - cur.runs) : null;

  // previous completed over in the current innings
  const curState = cur.state as unknown as { overNumber: number; deliveryInOver: number };
  const prevOverNo = curState.deliveryInOver > 0 ? curState.overNumber - 1 : curState.overNumber - 1;
  let previousOver: MatchFacts['previousOver'] = null;
  if (prevOverNo >= 1) {
    const ob = await prisma.ball.findMany({ where: { inningsId: cur.id, overNumber: prevOverNo }, orderBy: { seq: 'asc' } });
    if (ob.length) {
      previousOver = {
        innings: cur.number, over: prevOverNo, bowler: playerName(ob[0].bowlerId), runs: ob.reduce((s, x) => s + x.totalRuns, 0),
        wickets: ob.filter((x) => x.isWicket).length, balls: ob.map((x) => ballLabel(x)),
      };
    }
  }
  const last = balls[balls.length - 1];
  const lastFull = last ? await prisma.ball.findUnique({ where: { seq: last.seq } }) : null;
  return {
    cycleNumber: cycle.cycleNumber, status: cycle.status, result: cycle.resultText, currentInnings: cur.number, innings,
    live: {
      battingTeam: teamLite(cur.battingTeamId).name, runs: cur.runs, wickets: cur.wickets, overs: formatOvers(cur.legalBalls),
      runRate: runRate(cur.runs, cur.legalBalls), target: cur.target, runsRequired: need,
      ballsRemaining: MAX_LEGAL_BALLS - cur.legalBalls,
      requiredRunRate: cur.target !== null ? requiredRunRate(cur.target, cur.runs, cur.legalBalls) : null,
      striker: cur.status === 'LIVE' ? playerName(state.strikerId) : null, nonStriker: cur.status === 'LIVE' ? playerName(state.nonStrikerId) : null,
      bowler: cur.status === 'LIVE' ? playerName(state.bowlerId) : null,
      partnership: act ? { pair: `${playerName(act.batter1Id)} & ${playerName(act.batter2Id)}`, runs: act.runs, balls: act.balls } : null,
    },
    previousOver,
    lastBall: lastFull ? { seq: lastFull.seq, label: ballLabel(lastFull), striker: playerName(lastFull.strikerId), bowler: playerName(lastFull.bowlerId) } : null,
  };
}
