/**
 * Pure Free Test Bench (Sandbox) helpers: preset rival pool, random contraption generator,
 * and one-line causal clash summary (`firstBreak`, timing delta vs previous shot).
 * Zero Three.js / DOM dependencies.
 */
import type {
  ChassisId,
  ClashEvent,
  ClashResult,
  ClashTarget,
  Loadout,
  MachineBuild,
  PartId,
  Side,
  SlotId,
  WinReason,
} from './clashTypes';
import { CHASSIS_IDS, PART_IDS } from './clashTypes';
import { CLASH_TICK_HZ } from './clash';
import { OVERCLOCK_DETENTS, PART_SPECS, makeBuild, overclockFromIndex } from './parts';
import { SEED_GHOSTS } from './seedGhosts';

export interface SandboxPreset {
  readonly id: string;
  readonly target: ClashTarget;
}

const CURATED_RIVAL_NAMES = [
  '@DUCK_LORD',
  '@SPRINGY_BOI',
  '@OIL_CAN_SAM',
  '@WELD_HOG',
  '@MAG_BARON',
  '@WEDGE_WEDNESDAY',
  '@SCREAM_BEAN',
  '@PICKLE_MECH',
  '@WAVE_DAD',
  '@SIR_CLANKS',
  '@POCKET_THUNDER',
  '@MIRROR_MINT',
  '@LUNCHBOX_PRIME',
] as const;

export const SANDBOX_PRESETS: readonly SandboxPreset[] = [
  { id: 'wall', target: { kind: 'wall' } },
  ...CURATED_RIVAL_NAMES.flatMap((name): readonly SandboxPreset[] => {
    const g = SEED_GHOSTS.find((row) => row.name === name);
    if (!g) return [];
    return [
      {
        id: g.name,
        target: {
          kind: 'ghost',
          name: g.name,
          build: { chassis: g.chassis, loadout: g.loadout, stars: g.stars, overclock: g.overclock },
        },
      },
    ];
  }),
];

export interface SandboxShotSummary {
  readonly winner: Side;
  readonly reason: WinReason;
  readonly seconds: number;
  readonly firstBreak: {
    readonly car: Side;
    readonly part: PartId;
    readonly shakeoff: boolean;
  } | null;
  readonly deltaSeconds: number | null;
}

export function summarizeSandboxClash(
  result: ClashResult,
  events: readonly ClashEvent[],
  prevSameRival: SandboxShotSummary | null = null,
): SandboxShotSummary {
  const seconds = Math.round((result.decideTick / CLASH_TICK_HZ) * 100) / 100;
  let firstBreak: SandboxShotSummary['firstBreak'] = null;
  for (const ev of events) {
    if (ev.type === 'break') {
      firstBreak = { car: ev.car, part: ev.part, shakeoff: ev.cause === 'shakeoff' };
      break;
    }
    if (ev.type === 'shakeoff') {
      firstBreak = { car: ev.car, part: ev.part, shakeoff: true };
      break;
    }
  }
  const deltaSeconds =
    prevSameRival !== null && prevSameRival.winner === result.winner
      ? Math.round((seconds - prevSameRival.seconds) * 100) / 100
      : null;
  return {
    winner: result.winner,
    reason: result.reason,
    seconds,
    firstBreak,
    deltaSeconds,
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SANDBOX_CHASSIS_SLOTS: Readonly<Record<ChassisId, readonly SlotId[]>> = {
  standard: ['front', 'core', 'back', 'top'],
  feather: ['front', 'core', 'back', 'top', 'ext_front'],
  crawler: ['front', 'core', 'back', 'top', 'ext_rear'],
};

/** Build a playful randomized contraption (guaranteed propulsion + 3-5 unique parts). */
export function randomSandboxBuild(seed: number): MachineBuild {
  const rng = mulberry32(seed || 1);
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)]!;
  const chassis = pick(CHASSIS_IDS);
  const allowed = SANDBOX_CHASSIS_SLOTS[chassis];
  const byFamily = (f: string) => PART_IDS.filter((p) => PART_SPECS[p].family === f);

  const loadout: Loadout = {};
  const used = new Set<PartId>();

  const backPart = pick(byFamily('propulsion'));
  loadout.back = backPart;
  used.add(backPart);

  const frontPart = pick(byFamily('front'));
  loadout.front = frontPart;
  used.add(frontPart);

  const extraSlots = allowed.filter((s) => s !== 'back' && s !== 'front');
  const wantExtras = 1 + Math.floor(rng() * extraSlots.length);
  const shuffledSlots = [...extraSlots].sort(() => rng() - 0.5).slice(0, wantExtras);
  for (const slot of shuffledSlots) {
    const pool = PART_IDS.filter((p) => !used.has(p));
    if (pool.length === 0) break;
    const part = pick(pool);
    loadout[slot] = part;
    used.add(part);
  }

  // Keep overclock inside blue/yellow/mild-red range so random rigs mostly hold together.
  const ocIdx = Math.min(OVERCLOCK_DETENTS - 1, Math.floor(rng() * Math.max(1, OVERCLOCK_DETENTS - 2)));
  return makeBuild(loadout, { chassis, overclock: overclockFromIndex(ocIdx) });
}
