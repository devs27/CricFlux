import { EventEmitter } from 'node:events';
import { prisma, type Prisma } from '@cricflux/database';
import { DEMO_MATCH_ID, MAX_LEGAL_BALLS, resultText, type ServerEvent, type BallEvent, type CycleEvent } from '@cricflux/shared';
import { bowlNext, createInnings, dismissalText, mulberry32, type InningsState, type Rng } from './engine';
import { getPlayer, getTeam, loadRosters, playerName, skillMap } from './players';
import { buildScoreboard, toBallPayload } from './scoreboard';
import { scoreOver, voidUnfinishedOvers } from '../modules/predictions/scoring';

type Tx = Prisma.TransactionClient;
export const TICK_LOCK = 7002;

export interface TickResult {
  seq: number;
  ballId: string;
  cycleId: string;
  matchId: string;
  inningsNumber: number;
  inningsId: string;
  isWicket: boolean;
  inningsCompleted: boolean;
  cycleCompleted: boolean;
  cycleStarted: boolean;
  overCompleted: boolean;
}

/** In-process notifications fired AFTER the transaction committed (commentary, push, summaries). */
export const simEvents = new EventEmitter();
simEvents.setMaxListeners(50);

const newRng = (): Rng => mulberry32((Math.random() * 2 ** 32) >>> 0);

async function createInningsRows(tx: Tx, cycleId: string, number: number, battingTeamId: string, bowlingTeamId: string, target: number | null, rng: Rng) {
  const bat = getTeam(battingTeamId)!;
  const bowl = getTeam(bowlingTeamId)!;
  const skills = skillMap([battingTeamId, bowlingTeamId]);
  const state = createInnings({
    number,
    battingOrder: bat.players.map((p) => p.id),
    bowlers: bowl.players.filter((p) => p.bowl >= 60).map((p) => p.id),
    skills,
    target,
    rng,
  });
  const innings = await tx.innings.create({
    data: { cycleId, number, battingTeamId, bowlingTeamId, target, status: 'LIVE', state: state as unknown as Prisma.InputJsonValue },
  });
  await tx.batterStats.createMany({
    data: [
      { inningsId: innings.id, playerId: state.strikerId, position: 1 },
      { inningsId: innings.id, playerId: state.nonStrikerId, position: 2 },
    ],
  });
  await tx.partnership.create({ data: { inningsId: innings.id, wicket: 1, batter1Id: state.strikerId, batter2Id: state.nonStrikerId } });
  return innings;
}

async function startCycle(tx: Tx, matchId: string, rng: Rng) {
  const all = [...(await tx.team.findMany({ where: { code: { in: ['IND', 'AUS'] } }, orderBy: { code: 'asc' } }))];
  const india = all.find((t) => t.code === 'IND')!;
  const aus = all.find((t) => t.code === 'AUS')!;
  const last = await tx.matchCycle.findFirst({ where: { matchId }, orderBy: { cycleNumber: 'desc' } });
  const tossWinner = rng() < 0.5 ? india : aus;
  const decision = rng() < 0.6 ? 'bat' : 'bowl';
  const other = tossWinner.id === india.id ? aus : india;
  const battingFirst = decision === 'bat' ? tossWinner : other;
  const cycle = await tx.matchCycle.create({
    data: {
      matchId, cycleNumber: (last?.cycleNumber ?? 0) + 1, teamAId: india.id, teamBId: aus.id, tossWinnerId: tossWinner.id,
      tossDecision: decision, battingFirstId: battingFirst.id, currentInnings: 1,
    },
  });
  const bowlingFirst = battingFirst.id === india.id ? aus : india;
  await createInningsRows(tx, cycle.id, 1, battingFirst.id, bowlingFirst.id, null, rng);
  return cycle;
}

/**
 * Generates exactly one delivery in a single serialized transaction:
 * ball + stats + over/innings/cycle rows + prediction scoring + outbox events commit atomically.
 * The advisory lock serializes concurrent callers (leader loop and admin "simulate"), and the unique index on
 * Ball.seq is a second line of defence against duplicate generation.
 */
export async function tick(opts: { force?: boolean; matchId?: string } = {}): Promise<TickResult | null> {
  await loadRosters();
  const matchId = opts.matchId ?? DEMO_MATCH_ID;
  const rng = newRng();
  const now = Date.now();

  const result = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TICK_LOCK})`;
      const match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) return null;
      if (match.simulatorPaused && !opts.force) return null;

      const events: ServerEvent[] = [];
      let cycle = await tx.matchCycle.findFirst({ where: { matchId, status: 'LIVE' }, orderBy: { cycleNumber: 'desc' } });
      let cycleStarted = false;
      if (!cycle) {
        cycle = await startCycle(tx, matchId, rng);
        cycleStarted = true;
      }
      let innings = await tx.innings.findUnique({ where: { cycleId_number: { cycleId: cycle.id, number: cycle.currentInnings } } });
      if (!innings) throw new Error('Cycle without innings');
      if (innings.status === 'COMPLETED') {
        // innings break -> start the chase
        const first = innings;
        cycle = await tx.matchCycle.update({ where: { id: cycle.id }, data: { currentInnings: 2 } });
        innings = await createInningsRows(tx, cycle.id, 2, first.bowlingTeamId, first.battingTeamId, first.runs + 1, rng);
      }
      if (cycleStarted) {
        const ce: CycleEvent = { type: 'cycle', matchId, seq: 0, phase: 'started', cycleNumber: cycle.cycleNumber, text: `Match ${cycle.cycleNumber} (simulated): ${getTeam(cycle.teamAId)?.name} vs ${getTeam(cycle.teamBId)?.name} is underway` };
        const lastSeq = (await tx.ball.aggregate({ _max: { seq: true } }))._max.seq ?? 0;
        ce.seq = lastSeq;
        events.push(ce);
      }

      const state = innings.state as unknown as InningsState;
      const skills = skillMap([innings.battingTeamId, innings.bowlingTeamId]);
      const d = bowlNext(state, skills, rng);
      const seq = ((await tx.ball.aggregate({ _max: { seq: true } }))._max.seq ?? 0) + 1;

      const ball = await tx.ball.create({
        data: {
          seq, matchId, cycleId: cycle.id, inningsId: innings.id, inningsNumber: innings.number,
          overNumber: d.overNumber, deliveryNumber: d.deliveryNumber, legalBallInOver: d.legalBallInOver,
          strikerId: d.strikerId, nonStrikerId: d.nonStrikerId, bowlerId: d.bowlerId,
          batterRuns: d.batterRuns, extras: d.extras, extraType: d.extraType, totalRuns: d.totalRuns,
          isLegal: d.isLegal, isWicket: d.isWicket, wicketType: d.wicketType, dismissedId: d.dismissedId,
          isFour: d.isFour, isSix: d.isSix, freeHit: d.freeHit, shotDirection: d.shotDirection,
          scoreRuns: d.scoreRuns, scoreWickets: d.scoreWickets, legalBallsAfter: d.legalBallsAfter, createdAt: new Date(now),
        },
      });

      // over row
      await tx.over.upsert({
        where: { inningsId_number: { inningsId: innings.id, number: d.overNumber } },
        create: { inningsId: innings.id, number: d.overNumber, bowlerId: d.bowlerId, runs: d.totalRuns, wickets: d.isWicket ? 1 : 0, legalBalls: d.isLegal ? 1 : 0, deliveries: 1, completed: d.overCompleted },
        update: { runs: { increment: d.totalRuns }, wickets: { increment: d.isWicket ? 1 : 0 }, legalBalls: { increment: d.isLegal ? 1 : 0 }, deliveries: { increment: 1 }, completed: d.overCompleted },
      });

      // batter stats
      await tx.batterStats.update({
        where: { inningsId_playerId: { inningsId: innings.id, playerId: d.strikerId } },
        data: { runs: { increment: d.batterRuns }, balls: { increment: d.batterFaced ? 1 : 0 }, fours: { increment: d.isFour ? 1 : 0 }, sixes: { increment: d.isSix ? 1 : 0 } },
      });
      const bowlingPlayers = getTeam(innings.bowlingTeamId)!.players;
      if (d.isWicket && d.dismissedId) {
        const fielder = (d.wicketType === 'STUMPED' ? bowlingPlayers.find((p) => p.role === 'WK') : bowlingPlayers.filter((p) => p.id !== d.bowlerId)[Math.floor(rng() * (bowlingPlayers.length - 1))])?.name;
        await tx.batterStats.update({
          where: { inningsId_playerId: { inningsId: innings.id, playerId: d.dismissedId } },
          data: { isOut: true, dismissal: dismissalText(d.wicketType, playerName(d.bowlerId), fielder) },
        });
      }
      if (d.newBatterId) {
        await tx.batterStats.create({ data: { inningsId: innings.id, playerId: d.newBatterId, position: state.battingOrder.indexOf(d.newBatterId) + 1 } });
      }

      // bowler stats
      await tx.bowlerStats.upsert({
        where: { inningsId_playerId: { inningsId: innings.id, playerId: d.bowlerId } },
        create: { inningsId: innings.id, playerId: d.bowlerId },
        update: {},
      });
      let maiden = 0;
      if (d.overCompleted) {
        const charged = await tx.ball.aggregate({
          where: { inningsId: innings.id, overNumber: d.overNumber, OR: [{ extraType: null }, { extraType: { in: ['WIDE', 'NO_BALL'] } }] },
          _sum: { totalRuns: true },
        });
        if ((charged._sum.totalRuns ?? 0) === 0) maiden = 1;
      }
      await tx.bowlerStats.update({
        where: { inningsId_playerId: { inningsId: innings.id, playerId: d.bowlerId } },
        data: {
          legalBalls: { increment: d.isLegal ? 1 : 0 }, runs: { increment: d.bowlerCharged },
          wickets: { increment: d.isWicket && d.wicketType !== 'RUN_OUT' ? 1 : 0 },
          wides: { increment: d.extraType === 'WIDE' ? d.extras : 0 }, noBalls: { increment: d.extraType === 'NO_BALL' ? 1 : 0 },
          maidens: { increment: maiden },
        },
      });

      // partnership
      const part = await tx.partnership.findFirst({ where: { inningsId: innings.id, active: true }, orderBy: { wicket: 'desc' } });
      if (part) {
        const strikerIsFirst = part.batter1Id === d.strikerId;
        await tx.partnership.update({
          where: { id: part.id },
          data: {
            runs: { increment: d.totalRuns }, balls: { increment: d.isLegal ? 1 : 0 },
            batter1Runs: { increment: strikerIsFirst ? d.batterRuns : 0 }, batter2Runs: { increment: strikerIsFirst ? 0 : d.batterRuns },
            active: d.isWicket ? false : true,
          },
        });
        if (d.isWicket && d.newBatterId) {
          const survivor = d.dismissedId === d.strikerId ? d.nonStrikerId : d.strikerId;
          await tx.partnership.create({ data: { inningsId: innings.id, wicket: part.wicket + 1, batter1Id: survivor, batter2Id: d.newBatterId } });
        }
      }

      const inningsUpdate = await tx.innings.update({
        where: { id: innings.id },
        data: {
          runs: d.scoreRuns, wickets: d.scoreWickets, legalBalls: d.legalBallsAfter,
          wides: { increment: d.extraType === 'WIDE' ? d.extras : 0 }, noBalls: { increment: d.extraType === 'NO_BALL' ? 1 : 0 },
          byes: { increment: d.extraType === 'BYE' ? d.extras : 0 }, legByes: { increment: d.extraType === 'LEG_BYE' ? d.extras : 0 },
          state: state as unknown as Prisma.InputJsonValue,
          status: d.inningsComplete ? 'COMPLETED' : 'LIVE', completedAt: d.inningsComplete ? new Date(now) : null,
        },
      });

      // prediction scoring / voiding (same transaction => atomic with the ball)
      let extraEvents: ServerEvent[] = [];
      if (d.overCompleted) {
        extraEvents = await scoreOver(tx, { matchId, cycleId: cycle.id, cycleNumber: cycle.cycleNumber, innings: innings.number, over: d.overNumber });
      }
      let cycleCompleted = false;
      if (d.inningsComplete) {
        const fromOver = d.overCompleted ? d.overNumber + 1 : d.overNumber;
        await voidUnfinishedOvers(tx, { cycleId: cycle.id, innings: innings.number, fromOver });
        if (innings.number === 2) {
          cycleCompleted = true;
          const first = await tx.innings.findUniqueOrThrow({ where: { cycleId_number: { cycleId: cycle.id, number: 1 } } });
          const chasing = inningsUpdate;
          const tied = chasing.runs === first.runs;
          let winnerId: string | null = null;
          let text: string;
          if (chasing.runs >= (chasing.target ?? Infinity)) {
            winnerId = chasing.battingTeamId;
            text = resultText({ winnerName: getTeam(winnerId)?.name ?? '', battingFirst: false, margin: 10 - chasing.wickets, tied: false });
          } else if (tied) {
            text = resultText({ winnerName: null, battingFirst: false, margin: 0, tied: true });
          } else {
            winnerId = first.battingTeamId;
            text = resultText({ winnerName: getTeam(winnerId)?.name ?? '', battingFirst: true, margin: first.runs - chasing.runs, tied: false });
          }
          await tx.matchCycle.update({ where: { id: cycle.id }, data: { status: 'COMPLETED', winnerTeamId: winnerId, resultText: text, completedAt: new Date(now) } });
          extraEvents.push({ type: 'cycle', matchId, seq, phase: 'completed', cycleNumber: cycle.cycleNumber, text });
        }
      }

      const scoreboard = await buildScoreboard(tx, matchId, cycle.id);
      const ballEvent: BallEvent = { type: 'ball', seq, matchId, cycleId: cycle.id, ts: now, ball: toBallPayload(ball), scoreboard: scoreboard! };
      events.push(ballEvent, ...extraEvents);
      await tx.outboxEvent.createMany({
        data: events.map((e) => ({ type: e.type, matchId, seq: e.type === 'ball' ? seq : null, payload: e as unknown as Prisma.InputJsonValue })),
      });

      const out: TickResult = {
        seq, ballId: ball.id, cycleId: cycle.id, matchId, inningsNumber: innings.number, inningsId: innings.id,
        isWicket: d.isWicket, inningsCompleted: d.inningsComplete, cycleCompleted, cycleStarted, overCompleted: d.overCompleted,
      };
      void MAX_LEGAL_BALLS;
      void getPlayer;
      return out;
    },
    { timeout: 20000, maxWait: 10000 },
  );

  if (result) simEvents.emit('ball', result);
  return result;
}

/** Admin: abandon the live cycle (its pending predictions are voided); the next tick starts a fresh cycle. */
export async function restartCycle(matchId = DEMO_MATCH_ID): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TICK_LOCK})`;
    const cycle = await tx.matchCycle.findFirst({ where: { matchId, status: 'LIVE' } });
    if (!cycle) return;
    await tx.prediction.updateMany({ where: { cycleId: cycle.id, status: 'PENDING' }, data: { status: 'VOID' } });
    await tx.matchCycle.update({ where: { id: cycle.id }, data: { status: 'COMPLETED', resultText: 'Match abandoned by admin', completedAt: new Date() } });
    await tx.innings.updateMany({ where: { cycleId: cycle.id, status: 'LIVE' }, data: { status: 'COMPLETED', completedAt: new Date() } });
  });
}

export async function setPaused(paused: boolean, matchId = DEMO_MATCH_ID) {
  await prisma.match.update({ where: { id: matchId }, data: { simulatorPaused: paused } });
}
