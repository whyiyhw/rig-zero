/**
 * Crash lab chapter 1 「重量」: eight work orders. Every order here must pass the solver gates
 * in `__tests__/lab.balance.test.ts`; an order that fails does not ship.
 * `shelf` is the crate's display order, chosen so filling the crate in order never clears (G10a).
 * Plan: docs/plans/2026-12-12-rig-zero-crash-lab-plan.md §3.3; shelf: 2026-12-13-lab-polish-plan.md §3.4.
 */
import { makeBuild } from './parts';
import type { LabLevel } from './lab';

/** Same build as the `@DUCK_LORD` ghost, spelled out so a ghost tweak never moves a lab answer. */
const DUCK_LORD = makeBuild({ back: 'rocket', top: 'duck_head' });

export const LAB_LEVELS: readonly LabLevel[] = [
  {
    id: 'lab-01',
    title: '推力',
    kind: 'teach',
    client: 'duck',
    target: DUCK_LORD,
    chassis: 'standard',
    bin: ['rocket', 'anvil', 'mini_welder'],
    shelf: ['anvil', 'mini_welder', 'rocket'],
    slotCap: 2,
    lesson: ['rocket'],
    win: 'out',
    seed: 201,
    stars: [{ kind: 'maxParts', n: 1 }],
  },
  {
    id: 'lab-02',
    title: '铲子挑重车',
    kind: 'teach',
    client: 'quarry',
    target: makeBuild({ front: 'anvil', back: 'rocket' }, { chassis: 'crawler', overclock: 1.2 }),
    chassis: 'feather',
    bin: ['wedge', 'rocket', 'spring'],
    shelf: ['spring', 'rocket', 'wedge'],
    slotCap: 2,
    lesson: ['wedge', 'rocket'],
    win: 'out',
    seed: 202,
    stars: [],
  },
  {
    id: 'lab-03',
    title: '偷它推力',
    kind: 'teach',
    client: 'pressure',
    target: makeBuild({ front: 'anvil', back: 'gas_canister', top: 'mini_welder' }, { chassis: 'crawler', overclock: 1.5 }),
    chassis: 'standard',
    bin: ['mag_thief', 'rocket', 'anvil'],
    shelf: ['anvil', 'rocket', 'mag_thief'],
    slotCap: 2,
    lesson: ['mag_thief', 'rocket'],
    win: 'out',
    seed: 205,
    stars: [],
  },
  {
    id: 'lab-04',
    title: '推不动的铁砧坦克',
    kind: 'apply',
    client: 'tank',
    target: makeBuild({ front: 'anvil', back: 'twin_turbo', top: 'mini_welder' }, { chassis: 'crawler', overclock: 1.3 }),
    chassis: 'standard',
    bin: ['rocket', 'wedge', 'oil_sprayer', 'mag_thief', 'spring', 'anvil', 'inflatable_hammer', 'gas_canister'],
    shelf: ['spring', 'mag_thief', 'oil_sprayer', 'inflatable_hammer', 'wedge', 'anvil', 'rocket', 'gas_canister'],
    win: 'out',
    seed: 101,
    stars: [
      { kind: 'maxTick', tick: 244 },
      { kind: 'maxMass', kg: 37 },
    ],
  },
  {
    id: 'lab-05',
    title: '让它自己冲（不带推进件）',
    kind: 'teach',
    client: 'charge',
    target: DUCK_LORD,
    chassis: 'standard',
    bin: ['inflatable_hammer', 'anvil', 'spring', 'duck_head'],
    shelf: ['duck_head', 'anvil', 'inflatable_hammer', 'spring'],
    slotCap: 3,
    lesson: ['inflatable_hammer', 'anvil', 'spring'],
    win: 'out',
    seed: 204,
    stars: [],
  },
  {
    id: 'lab-06',
    title: '它冲过来了（对手 1.9× 狂冲）',
    kind: 'apply',
    client: 'rush',
    // G10b fix: the old hull (no front part) let "take every heaviest part" win at the top detent,
    // because a heavy enough pile rolls the 1.9x charger off by mass alone. A front wedge gives the
    // charger a nose to ride up and deflect, so the heavy pile loses at both ends of the knob and
    // the answer has to be the light lift (spring + inflatable hammer) that flips it.
    target: makeBuild({ back: 'gas_canister', ext_rear: 'rocket', top: 'duck_head', front: 'wedge' }, { overclock: 1.9 }),
    chassis: 'standard',
    bin: ['reflect_mirror', 'spring', 'inflatable_hammer', 'nitro_brake', 'anvil', 'gas_canister', 'wedge', 'rocket'],
    shelf: ['nitro_brake', 'anvil', 'spring', 'reflect_mirror', 'rocket', 'gas_canister', 'inflatable_hammer', 'wedge'],
    win: 'out',
    seed: 105,
    stars: [
      { kind: 'noPart', part: 'inflatable_hammer' },
      { kind: 'maxMass', kg: 35 },
    ],
  },
  {
    id: 'lab-07',
    title: '磁力男爵（零件箱里没有窃贼）',
    kind: 'combine',
    client: 'baron',
    target: makeBuild(
      { back: 'rocket', core: 'magnet', front: 'anvil', top: 'duck_head' },
      { chassis: 'crawler', overclock: 1.25 },
    ),
    chassis: 'standard',
    bin: ['rocket', 'gas_canister', 'warp_thruster', 'wedge', 'oil_sprayer', 'spring', 'inflatable_hammer', 'reflect_mirror', 'anvil'],
    shelf: ['warp_thruster', 'wedge', 'spring', 'anvil', 'oil_sprayer', 'inflatable_hammer', 'gas_canister', 'reflect_mirror', 'rocket'],
    win: 'out',
    seed: 106,
    stars: [
      { kind: 'maxTick', tick: 175 },
      { kind: 'maxParts', n: 3 },
    ],
  },
  {
    id: 'lab-08',
    title: '拆了它（只算打爆核心）',
    kind: 'twist',
    client: 'scrap',
    target: makeBuild({ back: 'rocket', front: 'spring' }, { overclock: 1.2 }),
    chassis: 'crawler',
    locked: { ext_front: 'anvil' },
    // G10b fix: with the old crate the heaviest-first fill (buzzsaw + microwave_core + bomb +
    // gas_canister + rocket) both pushed the rival off the rail at 1.00x and cracked its core at
    // 2.55x. mini_welder is a heavy decoy that the layout refuses once the five heaviest are in,
    // so the heaviest-first fill now spends its fifth slot on neither and clears at no detent.
    bin: ['buzzsaw', 'microwave_core', 'bomb', 'gas_canister', 'rocket', 'scream_chicken', 'duck_head', 'firework', 'mag_thief', 'mini_welder'],
    shelf: ['duck_head', 'mag_thief', 'buzzsaw', 'firework', 'rocket', 'microwave_core', 'scream_chicken', 'bomb', 'gas_canister', 'mini_welder'],
    win: 'core',
    seed: 103,
    stars: [
      { kind: 'maxTick', tick: 124 },
      { kind: 'maxMass', kg: 68 },
    ],
  },
];

export function labLevelById(id: string): LabLevel | undefined {
  return LAB_LEVELS.find((l) => l.id === id);
}
