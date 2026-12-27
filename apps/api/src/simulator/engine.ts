/**
 * Pure T20 cricket engine. No I/O: given an innings state and a random source it produces
 * the next delivery and mutates the state. Persistence lives in service.ts so that every rule
 * here is unit-testable and deterministic with a seeded RNG.
 *
 * Supported rules: legal deliveries, dot/1/2/3/4/6, wides, no-balls (+ free hit), byes, leg byes,
 * five dismissal types, strike rotation (odd runs + end of over), bowler rotation (max 4 overs,
 * no consecutive overs), 10 wickets / 20 overs / target chased innings completion.
 */
import { MAX_LEGAL_BALLS, BALLS_PER_OVER } from '@cricflux/shared';

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Skill { bat: number; bowl: number }
export type SkillMap = Record<string, Skill>;

export interface InningsState {
  number: number;
  battingOrder: string[]; // player ids, batting order
  bowlers: string[]; // ids who may bowl
  runs: number;
  wickets: number;
  legalBalls: number;
  strikerId: string;
  nonStrikerId: string;
  nextBatterIdx: number;
  bowlerId: string;
  lastOverBowlerId: string | null;
  overNumber: number; // over currently being bowled (1-based)
  deliveryInOver: number; // all deliveries in the over so far (incl. wides/no-balls)
  legalInOver: number;
  bowlerOvers: Record<string, number>; // overs started per bowler
  freeHit: boolean;
  target: number | null;
  done: boolean;
  wicketsFallen: number;
}

export type ExtraKind = 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE' | null;
export type WicketKind = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED' | null;

export interface Delivery {
  overNumber: number;
  deliveryNumber: number; // 1-based within over, counts illegal deliveries
  legalBallInOver: number; // legal balls completed in the over after this delivery
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
  batterRuns: number;
  extras: number;
  extraType: ExtraKind;
  totalRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: WicketKind;
  dismissedId: string | null;
  isFour: boolean;
  isSix: boolean;
  freeHit: boolean;
  shotDirection: number | null;
  scoreRuns: number;
  scoreWickets: number;
  legalBallsAfter: number;
  // derived bookkeeping for persistence
  batterFaced: boolean;
  bowlerCharged: number; // runs charged to the bowler
  overCompleted: boolean;
  newBatterId: string | null;
  inningsComplete: boolean;
  completionReason: 'ALL_OUT' | 'OVERS' | 'TARGET' | null;
  nextBowlerId: string | null;
  startsNewOver: boolean;
}

const pick = <T>(rng: Rng, entries: Array<[T, number]>): T => {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [v, w] of entries) {
    r -= w;
    if (r <= 0) return v;
  }
  return entries[entries.length - 1][0];
};

export function createInnings(args: {
  number: number;
  battingOrder: string[];
  bowlers: string[];
  skills: SkillMap;
  target: number | null;
  rng: Rng;
}): InningsState {
  const st: InningsState = {
    number: args.number,
    battingOrder: args.battingOrder,
    bowlers: args.bowlers,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    strikerId: args.battingOrder[0],
    nonStrikerId: args.battingOrder[1],
    nextBatterIdx: 2,
    bowlerId: '',
    lastOverBowlerId: null,
    overNumber: 1,
    deliveryInOver: 0,
    legalInOver: 0,
    bowlerOvers: Object.fromEntries(args.bowlers.map((b) => [b, 0])),
    freeHit: false,
    target: args.target,
    done: false,
    wicketsFallen: 0,
  };
  st.bowlerId = chooseBowler(st, args.skills, args.rng);
  st.bowlerOvers[st.bowlerId] = 1;
  return st;
}

/** Eligible bowlers: <4 overs, not the previous over's bowler. Prefers skill and remaining quota. */
export function chooseBowler(st: InningsState, skills: SkillMap, rng: Rng): string {
  let pool = st.bowlers.filter((b) => st.bowlerOvers[b] < 4 && b !== st.lastOverBowlerId);
  if (pool.length === 0) pool = st.bowlers.filter((b) => st.bowlerOvers[b] < 4);
  if (pool.length === 0) pool = st.bowlers;
  return pick(
    rng,
    pool.map((b) => [b, (skills[b]?.bowl ?? 50) / 20 + (4 - st.bowlerOvers[b]) * 1.5 + rng()] as [string, number]),
  );
}

function aggression(st: InningsState): number {
  // 0..1: powerplay / death overs and tough chases push batters to attack
  let a = 0.35;
  if (st.overNumber <= 6) a += 0.15;
  if (st.overNumber >= 16) a += 0.25;
  if (st.target !== null) {
    const left = MAX_LEGAL_BALLS - st.legalBalls;
    const need = st.target - st.runs;
    if (left > 0) {
      const rrr = need / (left / BALLS_PER_OVER);
      a += Math.max(-0.2, Math.min(0.4, (rrr - 8) / 12));
    }
  }
  return Math.max(0.05, Math.min(1, a));
}

function shotDirection(rng: Rng, runs: number, isBoundary: boolean): number | null {
  if (runs === 0) return rng() < 0.55 ? Math.round(rng() * 360) % 360 : null;
  const base = Math.round(rng() * 360) % 360;
  return isBoundary ? base : base;
}

/** Bowl the next delivery. Mutates `st`. Throws when the innings is already complete. */
export function bowlNext(st: InningsState, skills: SkillMap, rng: Rng): Delivery {
  if (st.done) throw new Error('Innings already complete');
  const striker = st.strikerId;
  const nonStriker = st.nonStrikerId;
  const bowler = st.bowlerId;
  const bSkill = (skills[striker]?.bat ?? 50) - 50;
  const wSkill = (skills[bowler]?.bowl ?? 50) - 50;
  const agg = aggression(st);
  const tail = st.wicketsFallen >= 6 ? 1 : 0;
  const freeHit = st.freeHit;

  st.deliveryInOver += 1;
  const deliveryNumber = st.deliveryInOver;

  let batterRuns = 0;
  let extras = 0;
  let extraType: ExtraKind = null;
  let isLegal = true;
  let isWicket = false;
  let wicketType: WicketKind = null;
  let dismissedId: string | null = null;
  let isFour = false;
  let isSix = false;
  let batterFaced = true;
  let bowlerCharged = 0;
  let swapByRuns = 0;

  const extraRoll = rng();
  if (extraRoll < 0.034) {
    extraType = 'WIDE';
    extras = 1;
    isLegal = false;
    batterFaced = false;
    bowlerCharged = 1;
  } else if (extraRoll < 0.034 + 0.011) {
    extraType = 'NO_BALL';
    isLegal = false;
    extras = 1;
    batterRuns = pick(rng, [[0, 40], [1, 28], [2, 6], [4, 17], [6, 9]] as Array<[number, number]>);
    isFour = batterRuns === 4;
    isSix = batterRuns === 6;
    bowlerCharged = 1 + batterRuns;
    swapByRuns = batterRuns;
  } else if (extraRoll < 0.045 + 0.007) {
    extraType = 'BYE';
    extras = pick(rng, [[1, 70], [2, 22], [4, 8]] as Array<[number, number]>);
    swapByRuns = extras;
  } else if (extraRoll < 0.052 + 0.012) {
    extraType = 'LEG_BYE';
    extras = pick(rng, [[1, 78], [2, 18], [4, 4]] as Array<[number, number]>);
    swapByRuns = extras;
  } else {
    const wicketW = Math.max(0.012, 0.047 + 0.045 * (wSkill / 50) - 0.04 * (bSkill / 50) + agg * 0.022 + tail * 0.022);
    const w: Array<[string, number]> = [
      ['dot', 0.36 - 0.07 * (bSkill / 50) + 0.08 * (wSkill / 50) - agg * 0.08],
      ['1', 0.31 - agg * 0.04],
      ['2', 0.075],
      ['3', 0.006],
      ['4', 0.1 + agg * 0.07 + 0.04 * (bSkill / 50) - 0.03 * (wSkill / 50)],
      ['6', 0.04 + agg * 0.05 + 0.03 * (bSkill / 50) - 0.02 * (wSkill / 50)],
      ['W', freeHit ? 0 : wicketW],
    ];
    const out = pick(rng, w.map(([k, v]) => [k, Math.max(0.001, v)] as [string, number]));
    if (out === 'W') {
      isWicket = true;
      wicketType = pick<WicketKind>(rng, [['BOWLED', 27], ['CAUGHT', 44], ['LBW', 13], ['RUN_OUT', 9], ['STUMPED', 7]]);
      if (wicketType === 'RUN_OUT') {
        batterRuns = pick(rng, [[0, 50], [1, 40], [2, 10]] as Array<[number, number]>);
        swapByRuns = batterRuns;
        dismissedId = rng() < 0.6 ? striker : nonStriker;
      } else {
        dismissedId = striker;
      }
    } else {
      batterRuns = out === 'dot' ? 0 : Number(out);
      isFour = batterRuns === 4;
      isSix = batterRuns === 6;
      swapByRuns = batterRuns;
    }
  }

  const totalRuns = batterRuns + extras;
  if (isLegal) {
    st.legalBalls += 1;
    st.legalInOver += 1;
  }
  st.runs += totalRuns;
  if (extraType === 'BYE' || extraType === 'LEG_BYE') bowlerCharged = 0;
  else if (extraType === null) bowlerCharged = batterRuns;
  if (isWicket) {
    st.wickets += 1;
    st.wicketsFallen += 1;
  }
  st.freeHit = extraType === 'NO_BALL';

  // --- strike changes -------------------------------------------------
  let sId = striker;
  let nsId = nonStriker;
  if (swapByRuns % 2 === 1) [sId, nsId] = [nsId, sId];
  let newBatterId: string | null = null;
  if (isWicket && dismissedId) {
    if (st.nextBatterIdx < st.battingOrder.length && st.wickets < 10) {
      newBatterId = st.battingOrder[st.nextBatterIdx++];
      if (sId === dismissedId) sId = newBatterId;
      else nsId = newBatterId;
    }
  }

  const overCompleted = isLegal && st.legalInOver === BALLS_PER_OVER;
  if (overCompleted) [sId, nsId] = [nsId, sId];

  // --- innings completion ---------------------------------------------
  let completionReason: Delivery['completionReason'] = null;
  if (st.wickets >= 10) completionReason = 'ALL_OUT';
  else if (st.target !== null && st.runs >= st.target) completionReason = 'TARGET';
  else if (st.legalBalls >= MAX_LEGAL_BALLS) completionReason = 'OVERS';
  const inningsComplete = completionReason !== null;

  const legalBallInOver = st.legalInOver;
  const delivery: Delivery = {
    overNumber: st.overNumber,
    deliveryNumber,
    legalBallInOver,
    strikerId: striker,
    nonStrikerId: nonStriker,
    bowlerId: bowler,
    batterRuns,
    extras,
    extraType,
    totalRuns,
    isLegal,
    isWicket,
    wicketType,
    dismissedId,
    isFour,
    isSix,
    freeHit,
    shotDirection: extraType === 'WIDE' || wicketType === 'BOWLED' || wicketType === 'LBW' ? null : shotDirection(rng, batterRuns, isFour || isSix),
    scoreRuns: st.runs,
    scoreWickets: st.wickets,
    legalBallsAfter: st.legalBalls,
    batterFaced,
    bowlerCharged,
    overCompleted,
    newBatterId,
    inningsComplete,
    completionReason,
    nextBowlerId: null,
    startsNewOver: false,
  };

  st.strikerId = sId;
  st.nonStrikerId = nsId;

  if (inningsComplete) {
    st.done = true;
  } else if (overCompleted) {
    st.lastOverBowlerId = bowler;
    st.overNumber += 1;
    st.deliveryInOver = 0;
    st.legalInOver = 0;
    const next = chooseBowler(st, skills, rng);
    st.bowlerId = next;
    st.bowlerOvers[next] += 1;
    delivery.nextBowlerId = next;
    delivery.startsNewOver = true;
  }
  return delivery;
}

/** Human readable dismissal used in scorecards. */
export function dismissalText(type: WicketKind, bowlerName: string, fielderName?: string): string {
  switch (type) {
    case 'BOWLED': return `b ${bowlerName}`;
    case 'LBW': return `lbw b ${bowlerName}`;
    case 'CAUGHT': return `c ${fielderName ?? 'fielder'} b ${bowlerName}`;
    case 'STUMPED': return `st †${fielderName ?? 'keeper'} b ${bowlerName}`;
    case 'RUN_OUT': return `run out (${fielderName ?? 'fielder'})`;
    default: return 'not out';
  }
}
