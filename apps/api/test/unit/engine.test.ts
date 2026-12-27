import { describe, expect, it } from 'vitest';
import { formatOvers, runRate, requiredRunRate, bucketForRuns, scorePrediction, MAX_LEGAL_BALLS } from '@cricflux/shared';
import { bowlNext, createInnings, mulberry32, type Delivery, type InningsState, type SkillMap } from '../../src/simulator/engine';

const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const batters = ids('b', 11);
const bowlers = ids('b', 11).slice(5); // b6..b11 bowl
const skills: SkillMap = Object.fromEntries(batters.map((id, i) => [id, { bat: 80 - i * 4, bowl: i >= 5 ? 60 + i : 0 }]));

function playInnings(seed: number, target: number | null = null) {
  const rng = mulberry32(seed);
  const st = createInnings({ number: target ? 2 : 1, battingOrder: batters, bowlers, skills, target, rng });
  const balls: Delivery[] = [];
  while (!st.done) balls.push(bowlNext(st, skills, rng));
  return { st, balls };
}

describe('cricket maths', () => {
  it('formats overs from legal balls only', () => {
    expect(formatOvers(26)).toBe('4.2');
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(120)).toBe('20.0');
  });
  it('run rate handles zero balls and uses legalBalls/6', () => {
    expect(runRate(10, 0)).toBe(0);
    expect(runRate(30, 18)).toBe(10);
    expect(runRate(1, 1)).toBe(6);
  });
  it('required run rate', () => {
    expect(requiredRunRate(161, 100, 60)).toBeCloseTo(6.1, 5);
    expect(requiredRunRate(100, 100, 60)).toBeNull();
    expect(requiredRunRate(150, 100, 120)).toBeNull();
  });
  it('prediction buckets and scoring', () => {
    expect([0, 5, 6, 10, 11, 30].map(bucketForRuns)).toEqual(['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
    expect(scorePrediction('6-10', 8).points).toBe(10);
    expect(scorePrediction('0-5', 8).points).toBe(3);
    expect(scorePrediction('11+', 8).points).toBe(3);
    expect(scorePrediction('0-5', 14).points).toBe(0);
    expect(scorePrediction('11+', 2).points).toBe(0);
  });
});

describe('simulator engine invariants', () => {
  for (const seed of [1, 2, 3, 7, 42, 99, 1234, 2026]) {
    it(`seed ${seed}: accounting is consistent`, () => {
      const { st, balls } = playInnings(seed);
      const legal = balls.filter((b) => b.isLegal).length;
      expect(legal).toBe(st.legalBalls);
      expect(st.legalBalls).toBeLessThanOrEqual(MAX_LEGAL_BALLS);
      expect(balls.reduce((s, b) => s + b.totalRuns, 0)).toBe(st.runs);
      expect(balls.filter((b) => b.isWicket).length).toBe(st.wickets);
      expect(st.wickets).toBeLessThanOrEqual(10);
      for (const b of balls) {
        expect(b.totalRuns).toBe(b.batterRuns + b.extras);
        expect(b.strikerId).not.toBe(b.nonStrikerId);
        if (b.extraType === 'WIDE') { expect(b.isLegal).toBe(false); expect(b.batterFaced).toBe(false); expect(b.extras).toBe(1); }
        if (b.extraType === 'NO_BALL') { expect(b.isLegal).toBe(false); expect(b.isWicket && b.wicketType !== 'RUN_OUT').toBe(false); }
        if (b.freeHit) expect(b.isWicket).toBe(false);
        if (b.isWicket) expect(b.dismissedId).toBeTruthy();
        expect(b.legalBallInOver).toBeLessThanOrEqual(6);
      }
      // innings ends for a legitimate reason
      const last = balls[balls.length - 1];
      expect(['ALL_OUT', 'OVERS']).toContain(last.completionReason);
      if (last.completionReason === 'OVERS') expect(st.legalBalls).toBe(120);
      if (last.completionReason === 'ALL_OUT') expect(st.wickets).toBe(10);
    });
    it(`seed ${seed}: bowler rules`, () => {
      const { balls } = playInnings(seed);
      const overs = new Map<number, string>();
      for (const b of balls) overs.set(b.overNumber, b.bowlerId);
      const counts: Record<string, number> = {};
      let prev = '';
      for (const [, bw] of [...overs.entries()].sort((a, b) => a[0] - b[0])) {
        counts[bw] = (counts[bw] ?? 0) + 1;
        expect(bw).not.toBe(prev);
        prev = bw;
      }
      for (const c of Object.values(counts)) expect(c).toBeLessThanOrEqual(4);
      // one bowler per over
      for (const n of overs.keys()) expect(new Set(balls.filter((b) => b.overNumber === n).map((b) => b.bowlerId)).size).toBe(1);
    });
  }

  it('rotates strike on odd runs and at the end of the over', () => {
    const rng = mulberry32(5);
    const st: InningsState = createInnings({ number: 1, battingOrder: batters, bowlers, skills, target: null, rng });
    let prevStriker = st.strikerId;
    let prevNon = st.nonStrikerId;
    for (let i = 0; i < 80 && !st.done; i++) {
      const d = bowlNext(st, skills, rng);
      if (!d.isWicket) {
        const odd = (d.extraType === 'WIDE' ? 0 : d.batterRuns + (d.extraType === 'BYE' || d.extraType === 'LEG_BYE' ? d.extras : 0)) % 2 === 1;
        let expected = odd ? [prevNon, prevStriker] : [prevStriker, prevNon];
        if (d.overCompleted) expected = [expected[1], expected[0]];
        if (!d.inningsComplete) expect([st.strikerId, st.nonStrikerId]).toEqual(expected);
      }
      prevStriker = st.strikerId;
      prevNon = st.nonStrikerId;
    }
  });

  it('chase ends as soon as the target is reached or passed', () => {
    let reached = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { st, balls } = playInnings(seed, 120);
      const last = balls[balls.length - 1];
      if (last.completionReason === 'TARGET') {
        reached++;
        expect(st.runs).toBeGreaterThanOrEqual(120);
        expect(balls.slice(0, -1).every((b) => b.scoreRuns < 120)).toBe(true);
      } else {
        expect(st.runs).toBeLessThan(120);
      }
    }
    expect(reached).toBeGreaterThan(5);
  });

  it('produces realistic T20 scores on average', () => {
    let total = 0;
    const n = 200;
    for (let seed = 1; seed <= n; seed++) total += playInnings(seed * 31).st.runs;
    const avg = total / n;
    expect(avg).toBeGreaterThan(110);
    expect(avg).toBeLessThan(215);
  });
});
