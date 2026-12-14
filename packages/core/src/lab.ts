/**
 * Crash lab (puzzle mode v0): a work order is a fixed opponent, a fixed part bin and a goal.
 *
 * Pure and deterministic. The same canonical layout feeds the solver (`labSolver.ts`) and the
 * playable lab (`src/lab.ts`), so what the solver proves is exactly what the player sees.
 * Plan: docs/plans/2026-12-12-rig-zero-crash-lab-plan.md §3.1.
 */
import { TRACK_HALF, createClash } from './clash';
import {
  CHASSIS_SPECS,
  OVERCLOCK_DETENTS,
  PART_SPECS,
  computeBuildStats,
  makeBuild,
  OVERCLOCK_RED_MIN,
  overclockFromIndex,
  overclockIndexOf,
} from './parts';
import type { ChassisId, ClashEvent, ClashResult, ClashTarget, Loadout, MachineBuild, PartId, SlotId } from './clashTypes';
import type { Locale } from './i18n';

/** Work-order clients of chapter 1; each has a name and one line in `MESSAGES[locale].lab.clients`. */
export const LAB_CLIENT_IDS = ['duck', 'quarry', 'pressure', 'tank', 'charge', 'rush', 'baron', 'scrap'] as const;
export type LabClientId = (typeof LAB_CLIENT_IDS)[number];

/** teach: learn one trick · apply: spot it among decoys · combine: two tricks · twist: the trick is banned or the goal changes */
export type LabKind = 'teach' | 'apply' | 'combine' | 'twist';

/** out: push the opponent off the rail · core: destroy its core (a ring-out does not count) · wall: break through the block wall */
export type LabWin = 'out' | 'core' | 'wall';

export type StarRule =
  | { readonly kind: 'maxMass'; readonly kg: number }
  | { readonly kind: 'maxTick'; readonly tick: number }
  | { readonly kind: 'maxParts'; readonly n: number }
  | { readonly kind: 'noPart'; readonly part: PartId }
  | { readonly kind: 'noFamily'; readonly family: 'propulsion' };

export interface LabLevel {
  readonly id: string;
  /** Internal design name, never shown to the player (it would give the answer away). */
  readonly title: string;
  readonly kind: LabKind;
  /** Key under `lab.clients` (client name + one line that states the problem, not the answer). */
  readonly client: LabClientId;
  /** Full opponent build, never looked up by ghost name. */
  readonly target: MachineBuild;
  readonly chassis: ChassisId;
  /** Pre-mounted parts the player cannot remove. */
  readonly locked?: Partial<Record<SlotId, PartId>>;
  /** One of each, Lv.1. The order is the canonical layout order. */
  readonly bin: readonly PartId[];
  /**
   * Display order of the crate (a permutation of `bin`); layout and judging still follow `bin`.
   * Kept apart so the crate never lists the answer first (gate G10a).
   */
  readonly shelf?: readonly PartId[];
  readonly win: LabWin;
  /** Fixed seed: a work order plays out the same way every time. */
  readonly seed: number;
  /** ★2 and ★3 (★1 = cleared). apply/combine/twist: exactly 2; teach: 0-2. */
  readonly stars: readonly StarRule[];
  /** Most parts the player may mount (teach: required and below the bin size). */
  readonly slotCap?: number;
  /** teach: the parts the lesson is about; twist: earlier lesson parts this order bans. */
  readonly lesson?: readonly PartId[];
}

/** Second-pass slot order of the canonical layout. */
export const LAB_SLOT_ORDER: readonly SlotId[] = ['front', 'top', 'core', 'back', 'ext_front', 'ext_rear'];

/** Overclock at or below this is the blue band (no shake-off): a lesson must be winnable here. */
export const LAB_BLUE_MAX = 1.4;

/** Every knob detent the player can pick, low to high. */
export const LAB_OVERCLOCKS: readonly number[] = Array.from({ length: OVERCLOCK_DETENTS }, (_, i) => overclockFromIndex(i));

/** Slots the chassis owns, in layout order, including locked ones. */
export function labChassisSlots(level: LabLevel): SlotId[] {
  const owned = new Set<SlotId>(['front', 'top', 'core', 'back', ...CHASSIS_SPECS[level.chassis].extSlots]);
  return LAB_SLOT_ORDER.filter((s) => owned.has(s));
}

/** Slots the player's parts may go into (locked ones excluded). */
export function labOpenSlots(level: LabLevel): SlotId[] {
  return labChassisSlots(level).filter((s) => !level.locked?.[s]);
}

/** Scene `unlockedSlots`: locked slots stay in so a drag on them can start (and be refused). */
export function labUnlockedSlots(level: LabLevel): SlotId[] {
  return labChassisSlots(level);
}

/** Scene `undoSlots`: every mounted slot the player may take back (locked ones never). */
export function labUndoSlots(level: LabLevel, loadout: Loadout): SlotId[] {
  return labOpenSlots(level).filter((s) => loadout[s] !== undefined);
}

/** How many parts the player may mount at most. */
export function labCapacity(level: LabLevel): number {
  const open = labOpenSlots(level).length;
  return Math.min(open, level.slotCap ?? open);
}

/** The crate as the player sees it: `shelf` when set, else the bin order. */
export function labShelf(level: LabLevel): readonly PartId[] {
  return level.shelf ?? level.bin;
}

/**
 * What a player gets by taking parts in `order` and keeping each one the car accepts, up to the
 * cap (the same refusals as the build page). Normalised by `labSelection`.
 */
export function labFill(level: LabLevel, order: readonly PartId[]): PartId[] {
  const cap = labCapacity(level);
  let cur: PartId[] = [];
  for (const p of order) {
    if (cur.length >= cap) break;
    const next = labSelection(level, [...cur, p]);
    if (next.length > cur.length && labLayout(level, next)) cur = next;
  }
  return cur;
}

/** Order a selection by the bin, dropping anything not in the bin and duplicates. */
export function labSelection(level: LabLevel, parts: readonly PartId[]): PartId[] {
  const want = new Set(parts);
  return level.bin.filter((p) => want.has(p));
}

/**
 * Canonical layout. Pass 1, in bin order: each part takes its home slot if it is open and free.
 * Pass 2, in bin order: the rest take the first free open slot in `LAB_SLOT_ORDER`.
 * Where the player dropped a part never matters. `null` when the selection does not fit.
 */
export function labLayout(level: LabLevel, parts: readonly PartId[]): Loadout | null {
  const picked = labSelection(level, parts);
  if (picked.length > labCapacity(level)) return null;
  const open = labOpenSlots(level);
  const out: Partial<Record<SlotId, PartId>> = {};
  const rest: PartId[] = [];
  for (const p of picked) {
    const home = PART_SPECS[p].slot;
    if (open.includes(home) && out[home] === undefined) out[home] = p;
    else rest.push(p);
  }
  for (const p of rest) {
    const free = open.find((s) => out[s] === undefined);
    if (!free) return null;
    out[free] = p;
  }
  return { ...level.locked, ...out };
}

export function labBuild(level: LabLevel, parts: readonly PartId[], overclock: number): MachineBuild | null {
  const loadout = labLayout(level, parts);
  return loadout ? makeBuild(loadout, { chassis: level.chassis, overclock }) : null;
}

export interface LabTimedEvent {
  readonly tick: number;
  readonly event: ClashEvent;
}

export interface LabRun {
  readonly result: ClashResult;
  readonly events: readonly LabTimedEvent[];
  /** Closest the opponent came to either end of the rail (m, 0 = at the edge); only with `track`. */
  readonly closest?: number;
}

/** Metres between a car and the nearer end of the rail (`half` defaults to the stock rail). */
export const labEdgeDistance = (x: number, half: number = TRACK_HALF): number => Math.max(0, half - Math.abs(x));

/** The opponent of a work order as a clash target (`name` only labels it). */
export function labTarget(level: LabLevel, name: string = level.id): ClashTarget {
  return { kind: 'ghost', name, build: level.target };
}

/**
 * Run a work order tick by tick, stamping every event with the tick it happened on. `track` also
 * follows the opponent's distance to the edge (slower: one snapshot per tick; the solver skips it).
 */
export function runLab(level: LabLevel, build: MachineBuild, seed: number = level.seed, track = false): LabRun {
  const clash = createClash({ player: build, target: labTarget(level), seed });
  const events: LabTimedEvent[] = [];
  let tick = 0;
  let closest = Infinity;
  while (!clash.isDone()) {
    tick++;
    for (const event of clash.step()) events.push({ tick, event });
    if (track) {
      const enemy = clash.getSnapshot().enemy;
      if (enemy && !enemy.out) closest = Math.min(closest, labEdgeDistance(enemy.x));
    }
  }
  const result = clash.getResult()!;
  return track ? { result, events, closest: Number.isFinite(closest) ? closest : 0 } : { result, events };
}

export interface LabJudgement {
  readonly cleared: boolean;
  /** Tick of the deciding event (opponent off the rail / core destroyed); null when not cleared. */
  readonly tick: number | null;
  readonly mass: number;
  /** Parts the player mounted (locked parts not counted). */
  readonly parts: number;
  /** [★1, ★2, ★3]; a star the order does not have is false. */
  readonly stars: readonly [boolean, boolean, boolean];
}

function decisiveTick(level: LabLevel, run: LabRun): number | null {
  const want = level.win === 'out' ? 'out_of_bounds' : 'core_destroyed';
  const hit = run.events.find((e) => e.event.type === want && e.event.car === 'enemy');
  return hit ? hit.tick : null;
}

/**
 * Cleared only on a real decision: the player wins, the reason is the order's goal, the
 * opponent's deciding event happened, and the player never left the rail nor lost its core
 * (so a player ring-out followed by an opponent core kill inside the grace period does not
 * count). Timeouts, mutual destruction and integrity tie-breaks never clear an order.
 */
export function judgeLab(level: LabLevel, parts: readonly PartId[], build: MachineBuild, run: LabRun): LabJudgement {
  const picked = labSelection(level, parts);
  const mass = computeBuildStats(build).mass;
  const { result } = run;
  const tick = decisiveTick(level, run);
  let cleared = false;
  if (result.winner === 'player' && tick !== null) {
    const selfLost = run.events.some(
      (e) => (e.event.type === 'out_of_bounds' || e.event.type === 'core_destroyed') && e.event.car === 'player',
    );
    cleared = !selfLost && result.reason === (level.win === 'out' ? 'out_of_bounds' : 'core_destroyed');
  }
  const meets = (rule: StarRule | undefined): boolean => {
    if (!cleared || !rule) return false;
    switch (rule.kind) {
      case 'maxMass':
        return mass <= rule.kg + 1e-9;
      case 'maxTick':
        return tick !== null && tick <= rule.tick;
      case 'maxParts':
        return picked.length <= rule.n;
      case 'noPart':
        return !picked.includes(rule.part);
      case 'noFamily':
        return !picked.some((p) => PART_SPECS[p].family === rule.family);
    }
  };
  return { cleared, tick: cleared ? tick : null, mass, parts: picked.length, stars: [cleared, meets(level.stars[0]), meets(level.stars[1])] };
}

/** Build, run and judge one attempt. `null` when the selection does not fit the order. */
export function playLab(
  level: LabLevel,
  parts: readonly PartId[],
  overclock: number,
  seed: number = level.seed,
  track = false,
): { readonly build: MachineBuild; readonly run: LabRun; readonly judgement: LabJudgement } | null {
  const build = labBuild(level, parts, overclock);
  if (!build) return null;
  const run = runLab(level, build, seed, track);
  return { build, run, judgement: judgeLab(level, parts, build, run) };
}

/** Overclock suggestion on the build page / failed result (`labOcNudge`). */
export interface LabOcNudge {
  /** Detent to try (one of `LAB_OVERCLOCKS`). */
  readonly target: number;
  /** Signed detent steps from the current setting to `target` (0 = already there). */
  readonly steps: number;
}

const clearingDetentsCache = new WeakMap<LabLevel, Map<string, readonly number[]>>();
/** Detents (low to high) where this exact part set clears the order with its fixed seed. Memoised per level object. */
export function labClearingDetents(level: LabLevel, parts: readonly PartId[]): readonly number[] {
  const picked = labSelection(level, parts);
  let byParts = clearingDetentsCache.get(level);
  if (!byParts) {
    byParts = new Map();
    clearingDetentsCache.set(level, byParts);
  }
  const key = picked.join(',');
  const hit = byParts.get(key);
  if (hit) return hit;
  const out = LAB_OVERCLOCKS.filter((oc) => playLab(level, picked, oc)?.judgement.cleared === true);
  byParts.set(key, out);
  return out;
}

/**
 * Teaching orders only: once every lesson part is mounted and the car is full, but the current
 * overclock cannot clear while a blue-band detent can, point at the clearing blue detent nearest the
 * current one. Never fires on apply/twist orders (no "follow the hint" puzzles) nor on a part set
 * that is short of the cap (lab-01's rocket-only bonus answer stays undiscovered).
 * `steps: 0` = the current blue detent clears and the default one does not (the overclock is part of
 * the lesson: "you're there, launch"). `null` = nothing to say (no lesson set, the lesson set already
 * clears at the default detent, or no blue answer for these parts).
 */
export function labOcNudge(level: LabLevel, parts: readonly PartId[], overclock: number): LabOcNudge | null {
  if (level.kind !== 'teach' || !level.lesson) return null;
  const picked = labSelection(level, parts);
  if (picked.length < labCapacity(level) || !level.lesson.every((p) => picked.includes(p))) return null;
  const clearing = labClearingDetents(level, picked);
  const cur = overclockIndexOf(overclock);
  const clearsAt = (i: number): boolean => clearing.some((oc) => overclockIndexOf(oc) === i);
  if (clearsAt(0)) return null;
  const blue = clearing.filter((oc) => oc <= LAB_BLUE_MAX + 1e-9);
  if (clearsAt(cur)) return blue.some((oc) => overclockIndexOf(oc) === cur) ? { target: overclockFromIndex(cur), steps: 0 } : null;
  if (blue.length === 0) return null;
  let best = blue[0]!;
  for (const oc of blue) if (Math.abs(overclockIndexOf(oc) - cur) < Math.abs(overclockIndexOf(best) - cur)) best = oc;
  return { target: best, steps: overclockIndexOf(best) - cur };
}

/** Rival this close to the edge (m) on a miss reads as "almost". */
export const LAB_ALMOST_M = 0.5;

/** One next step for a missed shot (first match wins, see `labAdvice`). */
export type LabAdvice =
  | { readonly kind: 'red' }
  | { readonly kind: 'core' }
  | { readonly kind: 'nudge'; readonly nudge: LabOcNudge }
  | { readonly kind: 'almost' }
  | { readonly kind: 'parts' };

/**
 * Result-panel advice after a miss: out of the red band first; a teaching order with the lesson
 * set gets the overclock nudge; a core order needs a core-breaking set; a push-off that ended
 * within `LAB_ALMOST_M` of the edge, with one more detent still in the blue band, gets "one step
 * higher"; anything else gets "try other parts". `null` on a clear.
 */
export function labAdvice(level: LabLevel, parts: readonly PartId[], overclock: number, cleared: boolean, closest: number): LabAdvice | null {
  if (cleared) return null;
  if (overclock >= OVERCLOCK_RED_MIN - 1e-9) return { kind: 'red' };
  const nudge = labOcNudge(level, parts, overclock);
  if (nudge && nudge.steps !== 0) return { kind: 'nudge', nudge };
  if (level.win === 'core') return { kind: 'core' };
  const up = overclockFromIndex(overclockIndexOf(overclock) + 1);
  if (closest < LAB_ALMOST_M && up > overclock && up <= LAB_BLUE_MAX + 1e-9) return { kind: 'almost' };
  return { kind: 'parts' };
}

/** Build-page check of one extra request against the current build: `pending` = needs a clash (time). */
export type LabRuleCheck = 'ok' | 'over' | 'pending';

/** Live preview of each extra request (index = `level.stars` index), before any launch. */
export function labRulePreview(level: LabLevel, parts: readonly PartId[], build: MachineBuild | null): LabRuleCheck[] {
  const picked = labSelection(level, parts);
  const mass = build ? computeBuildStats(build).mass : 0;
  return level.stars.map((rule) => {
    switch (rule.kind) {
      case 'maxTick':
        return 'pending';
      case 'maxMass':
        return mass <= rule.kg + 1e-9 ? 'ok' : 'over';
      case 'maxParts':
        return picked.length <= rule.n ? 'ok' : 'over';
      case 'noPart':
        return picked.includes(rule.part) ? 'over' : 'ok';
      case 'noFamily':
        return picked.some((p) => PART_SPECS[p].family === rule.family) ? 'over' : 'ok';
    }
  });
}

/**
 * Short names and nicknames per part, for the no-spoiler check (G9) on client lines.
 * zh: substring match; en: case-insensitive whole-word match. Words that collide with
 * opponent names or goal copy (core, duck, 核心) are left out on purpose.
 */
export const LAB_PART_ALIASES: Readonly<Record<Locale, Partial<Record<PartId, readonly string[]>>>> = {
  zh: {
    rocket: ['火箭'],
    firework: ['烟花', '爆竹'],
    twin_turbo: ['涡扇', '涡轮'],
    nitro_brake: ['液氮', '急刹', '氮气'],
    gas_canister: ['煤气', '燃气', '气罐'],
    warp_thruster: ['瞬冲', '脉冲'],
    anvil: ['砧'],
    spring: ['弹簧'],
    wedge: ['铲'],
    oil_sprayer: ['油'],
    buzzsaw: ['锯'],
    suction_grapple: ['钩爪', '吸盘'],
    bomb: ['炸弹', '爆裂'],
    magnet: ['磁铁'],
    reflect_mirror: ['镜', '反射'],
    mag_thief: ['偷', '窃'],
    microwave_core: ['微波'],
    chrono_watch: ['怀表', '时停', '滞缓'],
    duck_head: ['鸭'],
    scream_chicken: ['鸡'],
    toaster_eject: ['烤面包', '吐司'],
    inflatable_hammer: ['锤'],
    mini_welder: ['焊'],
    crown_beacon: ['王冠', '皇冠'],
  },
  en: {
    rocket: ['rocket', 'rockets'],
    firework: ['firework', 'fireworks'],
    twin_turbo: ['turbo', 'turbos'],
    nitro_brake: ['cryo', 'nitro', 'brake'],
    gas_canister: ['canister', 'gas'],
    warp_thruster: ['pulse', 'warp'],
    anvil: ['anvil', 'anvils'],
    spring: ['spring', 'springs', 'coil'],
    wedge: ['wedge', 'scoop', 'shovel'],
    oil_sprayer: ['oil', 'slick'],
    buzzsaw: ['saw', 'buzzsaw'],
    suction_grapple: ['grapple', 'claw', 'suction'],
    bomb: ['bomb', 'bombs', 'blast'],
    magnet: ['magnet', 'magnets', 'clamp'],
    reflect_mirror: ['mirror'],
    mag_thief: ['thief', 'steal', 'steals'],
    microwave_core: ['microwave'],
    chrono_watch: ['chrono', 'watch'],
    scream_chicken: ['chicken'],
    toaster_eject: ['toaster'],
    inflatable_hammer: ['hammer'],
    mini_welder: ['welder', 'weld'],
    crown_beacon: ['crown'],
  },
};

/** Words in `text` that name or nickname one of `parts` (empty = no spoiler). */
export function labSpoilers(text: string, parts: readonly PartId[], names: Readonly<Partial<Record<PartId, string>>>, locale: Locale): string[] {
  const found: string[] = [];
  for (const p of parts) {
    const words = [names[p], ...(LAB_PART_ALIASES[locale][p] ?? [])].filter((w): w is string => !!w);
    for (const w of words) {
      const hit =
        locale === 'en'
          ? new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)
          : text.includes(w);
      if (hit) found.push(w);
    }
  }
  return found;
}

/** Atomic mechanisms a win can be explained by; `push` = none of them (straight shove). */
export type LabAtom =
  | 'lift'
  | 'slam'
  | 'steal'
  | 'yank'
  | 'slip'
  | 'projectile'
  | 'reflect'
  | 'stun'
  | 'bomb'
  | 'saw'
  | 'grapple'
  | 'knock'
  | 'push';

export interface LabBeat {
  readonly tick: number;
  readonly atom: Exclude<LabAtom, 'push'>;
  /** Part involved, when the event names one (stolen / yanked part). */
  readonly part?: PartId;
}

/** The mechanism the player caused with this event, if any. */
export function labBeatOf(tick: number, e: ClashEvent): LabBeat | null {
  switch (e.type) {
    case 'lift':
      return e.car === 'player' ? { tick, atom: 'lift' } : null;
    case 'second_slam':
      return e.car === 'enemy' ? { tick, atom: 'slam' } : null;
    case 'thief_steal':
      return e.car === 'player' && e.installed !== null ? { tick, atom: 'steal', part: e.part } : null;
    case 'magnet_yank':
      return e.car === 'player' ? { tick, atom: 'yank', part: e.part } : null;
    case 'oil_slip':
      return e.car === 'enemy' ? { tick, atom: 'slip' } : null;
    case 'missile':
    case 'cracker':
    case 'shrapnel':
      return e.car === 'player' ? { tick, atom: 'projectile' } : null;
    case 'reflect':
      return e.car === 'player' ? { tick, atom: 'reflect' } : null;
    case 'stall':
      return e.car === 'enemy' && e.cause !== 'overextend' ? { tick, atom: 'stun' } : null;
    case 'bomb_blast':
      return e.car === 'player' ? { tick, atom: 'bomb' } : null;
    case 'saw':
      return e.car === 'player' ? { tick, atom: 'saw' } : null;
    case 'grapple':
      return e.car === 'player' ? { tick, atom: 'grapple' } : null;
    case 'hit':
      return e.knock?.hammer.includes('player') ? { tick, atom: 'knock' } : null;
    default:
      return null;
  }
}

/** Mechanisms the player caused up to tick `until` (sorted; `push` when none). */
export function labAtoms(run: LabRun, until: number): LabAtom[] {
  const found = new Set<LabAtom>();
  for (const { tick, event } of run.events) {
    if (tick > until) break;
    const beat = labBeatOf(tick, event);
    if (beat) found.add(beat.atom);
  }
  if (found.size === 0) found.add('push');
  return [...found].sort();
}

/** Same mechanism again within this many ticks is folded into one timeline line. */
const BEAT_FOLD_TICKS = 60;
/** Timeline lines before the ending. */
const BEAT_MAX = 7;

/**
 * Post-clash timeline: the player's mechanisms in tick order up to `until` (the deciding tick,
 * or the end of the clash when the order was not cleared), repeats folded, capped.
 */
export function labTimeline(run: LabRun, until: number): LabBeat[] {
  const out: LabBeat[] = [];
  const last = new Map<string, number>();
  for (const { tick, event } of run.events) {
    if (tick > until) break;
    const beat = labBeatOf(tick, event);
    if (!beat) continue;
    const key = `${beat.atom}:${beat.part ?? ''}`;
    const prev = last.get(key);
    last.set(key, tick);
    if (prev !== undefined && tick - prev <= BEAT_FOLD_TICKS) continue;
    out.push(beat);
    if (out.length >= BEAT_MAX) break;
  }
  return out;
}

/** Why a shot did not clear (null when it did). */
export type LabFail = 'timeout' | 'selfOut' | 'mutual' | 'lost' | 'wrongGoal';

export function labFailOf(level: LabLevel, run: LabRun, judgement: LabJudgement): LabFail | null {
  if (judgement.cleared) return null;
  const { result } = run;
  if (result.reason === 'mutual_destruction') return 'mutual';
  if (run.events.some((e) => e.event.type === 'out_of_bounds' && e.event.car === 'player')) return 'selfOut';
  if (result.reason === 'timeout') return 'timeout';
  if (result.winner !== 'player') return 'lost';
  return level.win === 'core' && result.reason === 'out_of_bounds' ? 'wrongGoal' : 'lost';
}
