/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import {
  BASE_SCORE,
  BLUEPRINT_IDS,
  CHAMBER_H,
  CHAMBER_W,
  OVERFLOW_SEC,
  SCRAP_RADIUS,
  SHOCK_RADIUS,
  STEP,
  TIER_COLOR,
  TIER_COUNT,
  clampDropX,
  createReactor,
  type BlueprintId,
  type Reactor,
  type ReactorEvent,
  type ReactorSnapshot,
} from '../core';
import coreSource from '../core?raw';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const advance = (reactor: Reactor, seconds: number, sink: ReactorEvent[] = []): ReactorEvent[] => {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) sink.push(...reactor.advance(STEP));
  return sink;
};

/** Runs one fixed step at a time until `done` holds or the sim-time budget is spent. */
const stepUntil = (
  reactor: Reactor,
  done: (snap: ReactorSnapshot) => boolean,
  maxSeconds: number,
): { snap: ReactorSnapshot; events: ReactorEvent[] } => {
  const events: ReactorEvent[] = [];
  let snap = reactor.getSnapshot();
  const maxSteps = Math.round(maxSeconds / STEP);
  for (let i = 0; i < maxSteps && !done(snap); i++) {
    events.push(...reactor.advance(STEP));
    snap = reactor.getSnapshot();
  }
  return { snap, events };
};

/** True once every unit has been motionless for a few steps and the lever is ready again. */
const isSettled = (snap: ReactorSnapshot): boolean =>
  snap.dropCooldown <= 0 && snap.bodies.every((b) => Math.abs(b.vx) < 1e-6 && Math.abs(b.vy) < 1e-6);

/** Pulls the lever once and lets the chamber come to rest. */
const pullAndSettle = (reactor: Reactor, x: number, overclock = false): ReactorEvent[] => {
  reactor.drop(x, overclock);
  const settled = stepUntil(reactor, (s) => isSettled(s) && s.dropCooldown <= 0, 3);
  if (!isSettled(settled.snap)) throw new Error(`chamber never settled after the drop at x=${x}`);
  return settled.events;
};

/** Linear congruential generator so the auto-player itself is fully deterministic. */
const createLcg = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
};

interface AutoPlayResult {
  readonly snap: ReactorSnapshot;
  readonly inside: boolean;
  /** Snapshot taken on the first step of the MELTDOWN sequence. */
  readonly meltdown: ReactorSnapshot | null;
  readonly events: ReactorEvent[];
}

/** Simple deterministic auto-player: aims at a resting same-tier partner when there is one. */
const autoPlay = (reactor: Reactor, seed: number, pace: number, maxSeconds: number): AutoPlayResult => {
  const next = createLcg(seed);
  const events: ReactorEvent[] = [];
  let nextDrop = 0;
  let inside = true;
  let meltdown: ReactorSnapshot | null = null;
  let snap = reactor.getSnapshot();
  const maxSteps = Math.round(maxSeconds / STEP);
  for (let i = 0; i < maxSteps && snap.phase !== 'report'; i++) {
    if (snap.phase === 'blueprint') {
      reactor.chooseBlueprint(snap.offer[0]);
    } else if (snap.phase === 'running' && snap.dropCooldown <= 0 && snap.time >= nextDrop) {
      const partners = snap.bodies.filter((b) => b.kind === 'unit' && b.tier === snap.nextTier && b.vy > -1);
      const x =
        partners.length > 0 && next() < 0.85 ? partners[Math.floor(next() * partners.length)].x : (next() * 2 - 1) * 3;
      reactor.drop(x, next() < 0.1);
      nextDrop = snap.time + pace;
    }
    events.push(...reactor.advance(STEP));
    snap = reactor.getSnapshot();
    if (snap.phase === 'meltdown' && !meltdown) meltdown = snap;
    if (Math.round(snap.time / STEP) % 30 === 0) inside = inside && isInsideChamber(snap);
  }
  return { snap, inside, meltdown, events };
};

const isInsideChamber = (snap: ReactorSnapshot): boolean =>
  snap.bodies.every(
    (b) =>
      Number.isFinite(b.x) &&
      Number.isFinite(b.y) &&
      b.x - b.r >= -CHAMBER_W / 2 - 0.05 &&
      b.x + b.r <= CHAMBER_W / 2 + 0.05 &&
      b.y - b.r >= -0.05 &&
      b.y + b.r <= CHAMBER_H + 0.05,
  );

const residualValue = (snap: ReactorSnapshot): number =>
  snap.bodies.reduce((sum, b) => sum + (b.kind === 'unit' ? BASE_SCORE[b.tier] : 0), 0);

const fusionLabels = (events: readonly ReactorEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'merge' ? [`T${e.tier + 1} x${e.chain} +${e.score}`] : []));

const fusionScore = (events: readonly ReactorEvent[]): number =>
  events.reduce((sum, e) => sum + (e.type === 'merge' ? e.score : 0), 0);

/**
 * Two T1 fusions leave two touching T2 units, so the second pair's fusion cascades:
 * T2 x1, T2 x1, then T3 x2.
 */
const runChainScenario = (blueprints: readonly BlueprintId[] = [], overclock = false): ReactorEvent[] => {
  const reactor = createReactor(7, { queue: [0, 0, 0, 0], guideDrops: 0, ghost: false, blueprints });
  const events: ReactorEvent[] = [];
  for (const x of [0, 0, 0.8, 0.8]) {
    reactor.drop(x, overclock);
    advance(reactor, 1.6, events);
  }
  return events;
};

describe('RIG-0 PROTO-A deterministic synthesis reactor core', () => {
  it('stays a pure module: zero imports, no rendering / DOM / Worker / host randomness', () => {
    const code = coreSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/^\s*import\s/m);
    expect(code).not.toMatch(/\b(three|window|document|Worker|globalThis|Math\.random|Date|performance)\b/);
    expect(TIER_COUNT).toBe(6);
    expect(BASE_SCORE).toEqual([10, 30, 90, 270, 810, 2430]);
    expect(TIER_COLOR).toHaveLength(TIER_COUNT);
  });

  it('replays an identical seed with zero drift', () => {
    const playScripted = (seed: number): { digest: string; snap: ReactorSnapshot; inside: boolean } => {
      const reactor = createReactor(seed);
      const next = createLcg(seed * 31 + 7);
      const parts: string[] = [];
      let inside = true;
      let snap = reactor.getSnapshot();
      let pull = 0;
      while (snap.phase !== 'report' && snap.time < 200) {
        if (snap.phase === 'blueprint') {
          reactor.chooseBlueprint(snap.offer[pull % snap.offer.length]);
        } else if (snap.phase === 'running' && snap.dropCooldown <= 0) {
          pull++;
          reactor.drop((next() * 2 - 1) * 3.2, pull % 5 === 0);
        }
        reactor.advance(STEP);
        snap = reactor.getSnapshot();
        if (Math.round(snap.time / STEP) % 30 === 0) {
          parts.push(
            [
              snap.phase,
              snap.time,
              snap.score,
              snap.heat,
              snap.chainIdx,
              snap.maxChain,
              snap.merges,
              snap.drops,
              snap.codexCount,
              snap.blueprints.join('+'),
              snap.ghost.progress,
              snap.ghost.warnX,
              snap.scrapCleared,
              ...snap.bodies.flatMap((b) => [b.id, b.kind, b.tier, b.x, b.y, b.vx, b.vy]),
            ].join(','),
          );
          inside = inside && isInsideChamber(snap);
        }
      }
      return { digest: parts.join('|'), snap, inside };
    };

    const first = playScripted(42);
    const second = playScripted(42);

    expect(second.digest).toBe(first.digest);
    expect(second.snap).toEqual(first.snap);
    expect(first.inside).toBe(true);
    expect(first.snap.merges).toBeGreaterThan(20);
    expect(first.snap.maxChain).toBeGreaterThan(1);
    expect(first.snap.blueprints).toHaveLength(4);
    expect(first.snap.meltdownReason).not.toBeNull();

    expect(playScripted(43).digest).not.toBe(first.digest);
  });

  it('locks the first three pulls to the centre and guarantees two growing fusions', () => {
    const reactor = createReactor(42);
    expect(reactor.getSnapshot().guideDropsLeft).toBe(3);
    expect(reactor.getSnapshot().codexCount).toBe(1);

    // Pull 1: the x argument is ignored while locked; a lone T1 lands centred.
    pullAndSettle(reactor, 2.9);
    let snap = reactor.getSnapshot();
    expect(snap.merges).toBe(0);
    expect(snap.bodies.map((b) => [b.tier, b.x])).toEqual([[0, 0]]);

    // Pull 2: T1 + T1 -> T2 for the base score of the fused tier.
    reactor.drop(-2.2);
    let step = stepUntil(reactor, (s) => s.merges >= 1, 2);
    snap = reactor.getSnapshot();
    expect(snap.merges).toBe(1);
    expect(snap.bodies.map((b) => b.tier)).toEqual([1]);
    expect(step.events.find((e) => e.type === 'merge')).toMatchObject({ tier: 1, chain: 1, score: 30, isNew: true });

    // Pull 3: T2 + T2 -> T3, then free aiming unlocks.
    reactor.drop(-2.2);
    step = stepUntil(reactor, (s) => s.merges >= 2, 2);
    snap = reactor.getSnapshot();
    expect(snap.guideDropsLeft).toBe(0);
    expect(snap.bodies.map((b) => b.tier)).toEqual([2]);
    expect(step.events.some((e) => e.type === 'unlock')).toBe(true);
    const third = step.events.find((e) => e.type === 'merge' && e.tier === 2);
    if (third?.type !== 'merge') throw new Error('third pull must fuse into T3');
    expect(third.score).toBe(BASE_SCORE[2] * third.chain);
    // 3 x 8 HEAT in, 12 + (12 + 6 x (chain - 1)) back out.
    expect(snap.heat).toBe(0);
    expect(snap.time).toBeLessThan(8); // comfortably inside the 15-20 s guide budget

    // Free aiming honours x, clamped to the chamber walls for the feed tier.
    advance(reactor, 1.2);
    expect(reactor.getSnapshot().phase).toBe('blueprint');
    reactor.chooseBlueprint(reactor.getSnapshot().offer[0]);
    const tier = reactor.getSnapshot().nextTier;
    pullAndSettle(reactor, 99);
    const free = reactor.getSnapshot().bodies.find((b) => b.tier === tier);
    expect(free?.x).toBeCloseTo(clampDropX(99, tier), 10);
  });

  it('multiplies the fused tier base score by the chain index (GEARBOX and overclock double it)', () => {
    const base = runChainScenario();
    expect(fusionLabels(base)).toEqual(['T2 x1 +30', 'T2 x1 +30', 'T3 x2 +180']);
    expect(fusionScore(base)).toBe(30 + 30 + 90 * 2);

    // The overclock flag is spent on the fusion the dropped unit takes part in: the T3
    // below is fused from two non-overclocked T2 units, so it scores the plain chain value.
    expect(fusionLabels(runChainScenario([], true))).toEqual(['T2 x1 +60', 'T2 x1 +60', 'T3 x2 +180']);
    expect(fusionLabels(runChainScenario(['gearbox']))).toEqual(['T2 x1 +60', 'T2 x1 +60', 'T3 x2 +360']);
    expect(fusionLabels(runChainScenario(['gearbox'], true))).toEqual(['T2 x1 +120', 'T2 x1 +120', 'T3 x2 +360']);
  });

  it('raises HEAT per drop (+8 / +14 overclock) and cools per fusion (-12, -6 per extra chain level)', () => {
    // Three lone T1 units, then an overclocked + a normal T2 sharing a drop point.
    const heats = (blueprints: readonly BlueprintId[] = []): number[] => {
      const reactor = createReactor(3, { queue: [0, 0, 0, 1, 1], guideDrops: 0, ghost: false, blueprints });
      const out: number[] = [];
      for (const [x, overclock] of [
        [-3.1, false],
        [-2.3, false],
        [-1.5, false],
        [1.5, true],
        [1.5, false],
      ] as const) {
        pullAndSettle(reactor, x, overclock);
        out.push(reactor.getSnapshot().heat);
      }
      return out;
    };

    expect(heats()).toEqual([8, 16, 24, 38, 34]); // 38 + 8 - 12
    expect(heats(['cooling_fan'])).toEqual([8, 16, 24, 38, 22]); // 38 + 8 - 24

    // Every drop overclocked: 4 x 14 - 12 - 12 - (12 + 6).
    const chainReactor = createReactor(7, { queue: [0, 0, 0, 0], guideDrops: 0, ghost: false });
    for (const x of [0, 0, 0.8, 0.8]) {
      chainReactor.drop(x, true);
      advance(chainReactor, 1.6);
    }
    const chainSnap = chainReactor.getSnapshot();
    expect(chainSnap.maxChain).toBe(2);
    expect(chainSnap.heat).toBe(14);
  });

  it('changes the simulation through bolt-on blueprints (MAG-COIL, SPLITTER, PRISM)', () => {
    // MAG-COIL: two T1 units 2 units apart stay put without it, fuse with it.
    const settlePair = (blueprints: readonly BlueprintId[]): number => {
      const reactor = createReactor(5, { queue: [0, 0, 0], guideDrops: 0, ghost: false, blueprints });
      pullAndSettle(reactor, -1);
      pullAndSettle(reactor, 1);
      advance(reactor, 6);
      return reactor.getSnapshot().merges;
    };
    expect(settlePair([])).toBe(0);
    expect(settlePair(['mag_coil'])).toBe(1);

    // SPLITTER: a T3+ fusion ejects two T1 byproducts.
    const splitter = createReactor(5, { queue: [1, 1, 1], guideDrops: 0, ghost: false, blueprints: ['splitter'] });
    const splitterEvents: ReactorEvent[] = [];
    for (const x of [0, 0]) {
      splitter.drop(x);
      advance(splitter, 1.2, splitterEvents);
    }
    expect(splitterEvents.filter((e) => e.type === 'eject')).toHaveLength(2);
    expect(splitter.getSnapshot().bodies.map((b) => b.tier).sort()).toEqual([0, 0, 2]);

    // PRISM: the same fusion reports a 50% larger shockwave radius.
    const fusionRadius = (blueprints: readonly BlueprintId[]): number => {
      const reactor = createReactor(5, { queue: [1, 1], guideDrops: 0, ghost: false, blueprints });
      const sink: ReactorEvent[] = [];
      for (const x of [0, 0]) {
        reactor.drop(x);
        advance(reactor, 1.2, sink);
      }
      const merge = sink.find((e): e is Extract<ReactorEvent, { type: 'merge' }> => e.type === 'merge');
      return merge?.radius ?? 0;
    };
    expect(fusionRadius([])).toBeCloseTo(SHOCK_RADIUS[2], 10);
    expect(fusionRadius(['prism'])).toBeCloseTo(SHOCK_RADIUS[2] * 1.5, 10);
  });

  it('offers a 3-choose-1 blueprint on a new tier and mounts the pick', () => {
    const reactor = createReactor(42);
    expect(reactor.chooseBlueprint('prism')).toBe(false); // nothing offered yet

    for (let pull = 0; pull < 3; pull++) {
      reactor.drop(0);
      const fusionsExpected = Math.max(0, pull);
      stepUntil(reactor, (s) => s.dropCooldown <= 0 && s.merges >= fusionsExpected, 2);
    }
    const offered = stepUntil(reactor, (s) => s.phase === 'blueprint', 3).snap;
    expect(offered.offer).toHaveLength(3);
    expect(new Set(offered.offer).size).toBe(3);
    for (const id of offered.offer) expect(BLUEPRINT_IDS).toContain(id);
    expect(offered.codexCount).toBe(3);

    // The sim is frozen while the offer is open.
    advance(reactor, 1);
    expect(reactor.getSnapshot().time).toBe(offered.time);

    expect(reactor.chooseBlueprint('nope' as BlueprintId)).toBe(false);
    expect(reactor.chooseBlueprint(offered.offer[0])).toBe(true);
    const picked = reactor.getSnapshot();
    expect(picked.phase).toBe('running');
    expect(picked.blueprints).toEqual([offered.offer[0]]);
    expect(reactor.chooseBlueprint(offered.offer[1])).toBe(false);
  });

  it('lets the ghost rival lob scrap that never fuses but shatters in a fusion shockwave', () => {
    for (const seed of [42, 1, 7, 99]) {
      const reactor = createReactor(seed, { queue: [1, 1], guideDrops: 0 });
      const landed = stepUntil(
        reactor,
        (s) => s.bodies.some((b) => b.kind === 'scrap' && b.y <= SCRAP_RADIUS + 0.01 && b.vy === 0),
        20,
      );
      const scrap = landed.snap.bodies.find((b) => b.kind === 'scrap');
      if (!scrap) throw new Error(`seed ${seed}: scrap never landed`);
      expect(landed.events.some((e) => e.type === 'ghost_warning')).toBe(true);
      expect(landed.snap.ghost.cycle).toBe(1);

      // Fuse a T2 pair one unit beside the scrap so the shockwave covers it.
      const pairX = scrap.x + (scrap.x <= 0 ? 1 : -1);
      const events: ReactorEvent[] = [];
      for (let i = 0; i < 2; i++) {
        reactor.drop(pairX);
        advance(reactor, 1.2, events);
      }
      const snap = reactor.getSnapshot();
      expect(snap.bodies.some((b) => b.kind === 'scrap'), `seed ${seed}: scrap must shatter`).toBe(false);
      expect(events.filter((e) => e.type === 'scrap_shatter')).toHaveLength(1);
      expect(snap.scrapCleared).toBe(1);
      expect(snap.score).toBe(BASE_SCORE[2] + 100);
    }
  });

  it('overheats into MELTDOWN, bursts every unit for its residual value and reports', () => {
    const reactor = createReactor(3, { queue: [1, 1, 1, 1, 0, 0, 0, 0, 0], guideDrops: 0, ghost: false });
    // Four T2 then four T1 units on one floor row: same-tier neighbours never touch.
    const layout = [
      [-2.9, true],
      [-1.9, true],
      [-0.9, true],
      [0.1, true],
      [1.05, true],
      [1.9, true],
      [2.75, true],
      [3.0, false],
    ] as const;
    const heats: number[] = [];
    const events: ReactorEvent[] = [];
    let snap = reactor.getSnapshot();
    for (const [x, overclock] of layout) {
      expect(snap.phase).toBe('running');
      expect(reactor.drop(x, overclock)).toBe(true);
      advance(reactor, 1, events);
      heats.push(reactor.getSnapshot().heat);
      // Snapshot right at the trigger: the MELTDOWN bursts start on the next steps.
      if (heats.length === layout.length) snap = reactor.getSnapshot();
    }
    // The eighth pull already triggered the sequence; replay it from the pre-meltdown state.
    const atTrigger = createReactor(3, { queue: [1, 1, 1, 1, 0, 0, 0, 0, 0], guideDrops: 0, ghost: false });
    for (const [x, overclock] of layout.slice(0, 7)) {
      atTrigger.drop(x, overclock);
      advance(atTrigger, 1);
    }
    expect(atTrigger.getSnapshot().heat).toBe(98);
    expect(atTrigger.drop(layout[7][0], layout[7][1])).toBe(true);
    snap = atTrigger.getSnapshot();
    // 7 overclock drops (+14) reach 98; the eighth plain drop (+8) crosses 100.
    expect(heats.slice(0, 7)).toEqual([14, 28, 42, 56, 70, 84, 98]);
    expect(snap.phase).toBe('meltdown');
    expect(snap.meltdownReason).toBe('overheat');
    expect(snap.merges).toBe(0);
    expect(snap.heat).toBe(100);
    expect(snap.bodies).toHaveLength(8);
    expect(atTrigger.drop(0)).toBe(false);
    expect(events.some((e) => e.type === 'meltdown')).toBe(true);

    const residual = 4 * BASE_SCORE[1] + 4 * BASE_SCORE[0];
    const { snap: reported, events: tail } = stepUntil(atTrigger, (s) => s.phase === 'report', 10);
    const bursts = tail.flatMap((e) => (e.type === 'burst' ? [e] : []));
    expect(bursts).toHaveLength(8);
    expect(bursts.reduce((sum, e) => sum + e.score, 0)).toBe(residual);
    expect(reported.phase).toBe('report');
    expect(reported.bodies).toHaveLength(0);
    expect(reported.score).toBe(residual);
    expect(tail.at(-1)?.type).toBe('report');
  });

  it('overflows into MELTDOWN once units linger above the line', () => {
    const reactor = createReactor(42);
    const play = autoPlay(reactor, 42, 1.2, 120);
    const meltdown = play.meltdown;
    if (!meltdown) throw new Error(`auto-play never melted down: ${play.snap.phase}`);

    expect(meltdown.meltdownReason).toBe('overflow');
    expect(meltdown.maxOverT).toBeGreaterThanOrEqual(OVERFLOW_SEC);
    expect(meltdown.heat).toBeLessThan(100);

    const bursts = play.events.flatMap((e) => (e.type === 'burst' ? [e] : []));
    expect(bursts).toHaveLength(meltdown.bodies.length);
    expect(bursts.reduce((sum, e) => sum + e.score, 0)).toBe(residualValue(meltdown));
    expect(play.snap.phase).toBe('report');
    expect(play.snap.bodies).toHaveLength(0);
    expect(play.inside).toBe(true);
  });
});
