import { prisma, type Prisma } from '@cricflux/database';
import {
  ballLabel, classifyBall, economy, formatOvers, requiredRunRate, runRate, strikeRate, MAX_LEGAL_BALLS,
  type BallLite, type BatterLine, type BowlerLine, type Scoreboard, type PartnershipLine, type ExtraType, type WicketType,
} from '@cricflux/shared';
import type { InningsState } from './engine';
import { playerName, teamLite } from './players';

type Db = Prisma.TransactionClient | typeof prisma;

type BallRow = Prisma.BallGetPayload<object>;

export function toBallLite(b: BallRow): BallLite {
  const view = { isWicket: b.isWicket, extraType: b.extraType, batterRuns: b.batterRuns, totalRuns: b.totalRuns };
  return {
    seq: b.seq, innings: b.inningsNumber, over: b.overNumber, delivery: b.deliveryNumber, legal: b.isLegal,
    label: ballLabel(view), kind: classifyBall(view), batterRuns: b.batterRuns, extras: b.extras, totalRuns: b.totalRuns,
    isWicket: b.isWicket, wicketType: b.wicketType as WicketType, extraType: b.extraType as ExtraType,
    striker: playerName(b.strikerId), bowler: playerName(b.bowlerId), dir: b.shotDirection,
  };
}

export function toBallPayload(b: BallRow) {
  return {
    ...toBallLite(b),
    strikerId: b.strikerId, nonStrikerId: b.nonStrikerId, bowlerId: b.bowlerId,
    wicketPlayer: b.dismissedId ? playerName(b.dismissedId) : null,
    scoreRuns: b.scoreRuns, scoreWickets: b.scoreWickets, legalBallsAfter: b.legalBallsAfter,
  };
}

const batterLine = (s: Prisma.BatterStatsGetPayload<object>, onStrike?: boolean): BatterLine => ({
  id: s.playerId, name: playerName(s.playerId), runs: s.runs, balls: s.balls, fours: s.fours, sixes: s.sixes,
  strikeRate: strikeRate(s.runs, s.balls), isOut: s.isOut, dismissal: s.dismissal, position: s.position, onStrike,
});
export const bowlerLine = (s: Prisma.BowlerStatsGetPayload<object>): BowlerLine => ({
  id: s.playerId, name: playerName(s.playerId), legalBalls: s.legalBalls, overs: formatOvers(s.legalBalls), runs: s.runs,
  wickets: s.wickets, maidens: s.maidens, wides: s.wides, noBalls: s.noBalls, economy: economy(s.runs, s.legalBalls),
});
export const partnershipLine = (p: Prisma.PartnershipGetPayload<object>): PartnershipLine => ({
  wicket: p.wicket, batter1: playerName(p.batter1Id), batter2: playerName(p.batter2Id), runs: p.runs, balls: p.balls,
  batter1Runs: p.batter1Runs, batter2Runs: p.batter2Runs, active: p.active,
});

export const EMPTY_BATTER = (id: string): BatterLine => ({ id, name: playerName(id), runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, isOut: false, dismissal: null, position: 0 });

/** Builds the complete live scoreboard from persisted rows only (the database is the source of truth). */
export async function buildScoreboard(db: Db, matchId: string, cycleId?: string): Promise<Scoreboard | null> {
  const cycle = cycleId
    ? await db.matchCycle.findUnique({ where: { id: cycleId } })
    : await db.matchCycle.findFirst({ where: { matchId }, orderBy: { cycleNumber: 'desc' } });
  if (!cycle) return null;
  const inningsList = await db.innings.findMany({ where: { cycleId: cycle.id }, orderBy: { number: 'asc' } });
  const cur = inningsList.find((i) => i.number === cycle.currentInnings) ?? inningsList[inningsList.length - 1];
  if (!cur) return null;
  const first = inningsList.find((i) => i.number === 1) ?? null;
  const state = cur.state as unknown as InningsState;

  const [batters, bowlerStat, partnership, recentRows, overRows, lastSeqRow] = await Promise.all([
    db.batterStats.findMany({ where: { inningsId: cur.id, playerId: { in: [state.strikerId, state.nonStrikerId] } } }),
    db.bowlerStats.findUnique({ where: { inningsId_playerId: { inningsId: cur.id, playerId: state.bowlerId } } }),
    db.partnership.findFirst({ where: { inningsId: cur.id, active: true }, orderBy: { wicket: 'desc' } }),
    db.ball.findMany({ where: { cycleId: cycle.id }, orderBy: { seq: 'desc' }, take: 12 }),
    db.ball.findMany({ where: { inningsId: cur.id, overNumber: state.overNumber }, orderBy: { seq: 'asc' } }),
    db.ball.findFirst({ orderBy: { seq: 'desc' }, select: { seq: true } }),
  ]);

  const striker = batters.find((b) => b.playerId === state.strikerId);
  const nonStriker = batters.find((b) => b.playerId === state.nonStrikerId);
  const battingTeam = teamLite(cur.battingTeamId);
  const bowlingTeam = teamLite(cur.bowlingTeamId);
  const teams: [ReturnType<typeof teamLite>, ReturnType<typeof teamLite>] = [teamLite(cycle.teamAId), teamLite(cycle.teamBId)];
  const target = cur.target;
  const need = target !== null ? Math.max(0, target - cur.runs) : null;
  const ballsLeft = Math.max(0, MAX_LEGAL_BALLS - cur.legalBalls);
  const inningsDone = cur.status === 'COMPLETED';

  let status: Scoreboard['status'] = 'LIVE';
  let statusText = '';
  if (cycle.status === 'COMPLETED') {
    status = 'COMPLETED';
    statusText = cycle.resultText ?? 'Match complete';
  } else if (inningsDone) {
    status = 'INNINGS_BREAK';
    statusText = `Innings break · ${teamLite(cur.bowlingTeamId).name} need ${cur.runs + 1} to win`;
  } else if (target !== null) {
    statusText = `${battingTeam.name} need ${need} run${need === 1 ? '' : 's'} from ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'}`;
  } else {
    statusText = `${battingTeam.name} batting first`;
  }

  let upcoming: number | null = null;
  if (cycle.status === 'LIVE' && !inningsDone) upcoming = state.deliveryInOver > 0 ? state.overNumber + 1 : state.overNumber;
  if (upcoming !== null && upcoming > 20) upcoming = null;
  if (cycle.status === 'LIVE' && inningsDone && cur.number === 1) upcoming = 1; // innings 2 over 1

  const tossTeam = cycle.tossWinnerId ? teamLite(cycle.tossWinnerId).name : null;
  return {
    matchId, cycleId: cycle.id, cycleNumber: cycle.cycleNumber, status, statusText, result: cycle.resultText ?? null,
    toss: tossTeam ? `${tossTeam} won the toss and chose to ${cycle.tossDecision}` : null,
    innings: cur.number, battingTeam, bowlingTeam, runs: cur.runs, wickets: cur.wickets, legalBalls: cur.legalBalls,
    overs: formatOvers(cur.legalBalls), runRate: runRate(cur.runs, cur.legalBalls), target,
    requiredRunRate: target !== null ? requiredRunRate(target, cur.runs, cur.legalBalls) : null,
    runsRequired: need, ballsRemaining: ballsLeft,
    striker: striker ? batterLine(striker, true) : status === 'COMPLETED' || inningsDone ? null : EMPTY_BATTER(state.strikerId),
    nonStriker: nonStriker ? batterLine(nonStriker, false) : status === 'COMPLETED' || inningsDone ? null : EMPTY_BATTER(state.nonStrikerId),
    bowler: bowlerStat ? bowlerLine(bowlerStat) : null,
    partnership: partnership ? partnershipLine(partnership) : null,
    currentOver: overRows.map(toBallLite),
    recent: recentRows.reverse().map(toBallLite),
    firstInnings: first && cur.number === 2 ? { teamCode: teamLite(first.battingTeamId).code, runs: first.runs, wickets: first.wickets, overs: formatOvers(first.legalBalls) } : null,
    upcomingOver: upcoming,
    freeHit: !inningsDone && state.freeHit,
    lastSeq: lastSeqRow?.seq ?? 0,
    teams,
  };
}
