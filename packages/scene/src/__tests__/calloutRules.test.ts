import { describe, expect, it } from 'vitest';
import { createClash } from '@core/clash';
import type { ClashEvent, MachineBuild, Side } from '@core/clashTypes';
import { CalloutPlanner, type CalloutPlan } from '../calloutRules';

const build = (chassis: MachineBuild['chassis'], loadout: MachineBuild['loadout'], overclock = 1.5): MachineBuild => ({ chassis, loadout, stars: {}, overclock });

/** Runs a real clash; returns, per tick that had events, the plans the planner makes for them. */
function run(player: MachineBuild, foe: MachineBuild, seed: number): { tick: number; evs: ClashEvent[]; plans: CalloutPlan[] }[] {
  const clash = createClash({ player, target: { kind: 'ghost', name: 'g', build: foe }, seed });
  const planner = new CalloutPlanner();
  const out: { tick: number; evs: ClashEvent[]; plans: CalloutPlan[] }[] = [];
  while (!clash.isDone()) {
    const evs = clash.step();
    if (evs.length === 0) continue;
    const snap = clash.getSnapshot();
    const plans: CalloutPlan[] = [];
    for (const e of evs) planner.plan(e, snap, plans);
    out.push({ tick: snap.tick, evs, plans });
  }
  return out;
}
const has = (plans: CalloutPlan[], side: Side, part: string): boolean => plans.some((p) => p.side === side && p.part === part);
const allPlans = (r: ReturnType<typeof run>): CalloutPlan[] => r.flatMap((t) => t.plans);

describe('callout rules against real clashes', () => {
  it('oil_spray tags the machine that carries the sprayer', () => {
    const me = build('standard', { front: 'anvil', back: 'rocket', core: 'oil_sprayer' });
    const foe = build('crawler', { front: 'anvil', back: 'rocket' });
    const r = run(me, foe, 5);
    expect(r.some((t) => t.evs.some((e) => e.type === 'oil_spray' && e.car === 'player'))).toBe(true);
    expect(has(allPlans(r), 'player', 'oil_sprayer')).toBe(true);
    expect(has(allPlans(r), 'enemy', 'oil_sprayer')).toBe(false);
    // and the other way round
    const r2 = run(foe, me, 5);
    expect(has(allPlans(r2), 'enemy', 'oil_sprayer')).toBe(true);
    expect(has(allPlans(r2), 'player', 'oil_sprayer')).toBe(false);
  });

  it('second_slam tags the OTHER machine\'s spring or wedge, not an anvil on the one that was slammed', () => {
    let checked = 0;
    for (const lifter of ['spring', 'wedge'] as const) {
      for (let seed = 1; seed <= 12; seed++) {
        const me = build('standard', { front: lifter, back: 'rocket', top: 'duck_head' });
        const foe = build('crawler', { front: 'anvil', back: 'rocket' });
        const r = run(me, foe, seed);
        const slams = r.filter((t) => t.evs.some((e) => e.type === 'second_slam' && e.car === 'enemy'));
        for (const t of slams) {
          const slam = t.evs.find((e) => e.type === 'second_slam');
          expect(slam).toBeTruthy();
          expect(has(t.plans, 'player', lifter)).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('a nitro brake gets its tag from its basic overextend stall, on the carrier', () => {
    let seen = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const me = build('standard', { front: 'anvil', back: 'rocket', top: 'nitro_brake' });
      const foe = build('feather', { front: 'anvil', back: 'twin_turbo' });
      const r = run(me, foe, seed);
      for (const t of r) {
        if (t.evs.some((e) => e.type === 'stall' && e.cause === 'overextend' && e.car === 'enemy')) {
          expect(has(t.plans, 'player', 'nitro_brake')).toBe(true);
          expect(has(t.plans, 'enemy', 'nitro_brake')).toBe(false);
          seen++;
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('one collision: our wedge lift and their anvil both get a tag, ours first in priority', () => {
    let found = 0;
    for (let seed = 1; seed <= 40 && found === 0; seed++) {
      const me = build('standard', { front: 'wedge', back: 'rocket', top: 'duck_head' }, 1.6);
      const foe = build('crawler', { front: 'anvil', back: 'rocket' }, 1.3);
      for (const t of run(me, foe, seed)) {
        if (has(t.plans, 'player', 'wedge') && has(t.plans, 'enemy', 'anvil')) {
          found++;
          const mine = t.plans.find((p) => p.side === 'player' && p.part === 'wedge')!;
          const theirs = t.plans.find((p) => p.side === 'enemy' && p.part === 'anvil')!;
          expect(mine.priority).toBeGreaterThan(theirs.priority);
        }
      }
    }
    expect(found).toBeGreaterThan(0);
  });
});
