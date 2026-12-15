/**
 * RIG-0 Breakout Campaign (`rig0.campaign.v1`): persistent garage inventory, deterministic
 * post-clash wreck salvage (3-pick-1), blueprint welding, deterministic star upgrades, the 6-slot
 * Prototype Zero progression (8 sources -> 6 lamps on GATE-0), the 6-zone / 30-stage table
 * (Zones 1-2 from Phase 1, Zones 3-6 from Phase 2 with their own `TrackMod`), and free-rogue /
 * daily reward rules.
 *
 * Pure deterministic TypeScript: zero renderer, DOM, or host worker APIs.
 */
import { createClash } from './clash';
import {
  CHASSIS_IDS,
  PART_IDS,
  SLOT_IDS,
  UNLOCKABLE_PART_IDS,
  type ChassisId,
  type ClashEvent,
  type ClashResult,
  type ClashTarget,
  type Loadout,
  type MachineBuild,
  type PartId,
  type Rarity,
  type SlotId,
  type StarLevel,
  type StarMap,
  type TrackMod,
  type WinReason,
} from './clashTypes';
import { labBeatOf, labEdgeDistance, labTimeline, type LabBeat, type LabFail, type LabJudgement, type LabRun, type LabTimedEvent, type LabWin, type StarRule } from './lab';
import {
  CHASSIS_SPECS,
  PART_SPECS,
  clampOverclock,
  computeBuildStats,
  makeBuild,
  OVERCLOCK_MIN,
} from './parts';
import { OVERLOAD_MAX } from './overload';
import { parseMeta, type MetaProgress, type PlayMode } from './postgame';

export const CAMPAIGN_STORAGE_KEY = 'rig0.campaign.v1';

/** Exact 8 prototype-part sources; any 6 light up the 6 Prototype Zero slots & turn off GATE-0 lamps. */
export const PROTOTYPE_SOURCES = [
  'stage_1_1',
  'zone_1_boss',
  'zone_2_boss',
  'zone_3_boss',
  'zone_4_boss',
  'zone_5_boss',
  'rogue_clear',
  'rogue_peak',
] as const;
export type PrototypeSourceId = (typeof PROTOTYPE_SOURCES)[number];
export const PROTOTYPE_SLOTS_TOTAL = 6;

/** Starter parts available at ★1 from minute 0. */
export const STARTER_PARTS: readonly PartId[] = ['rocket', 'anvil', 'spring', 'duck_head'];
export const STARTER_CHASSIS: ChassisId = 'standard';

/** Deterministic scrap cost to weld a seen blueprint into a ★1 owned part (no RNG). */
export const WELD_COST: Readonly<Record<Rarity, number>> = {
  C: 2,
  R: 3,
  E: 4,
  L: 6,
};

/** Scrap added per newly earned bonus star (★2 / ★3). */
export const STAR_BONUS_SCRAP = 2;
/** Scrap cap per UTC+8 day from free-play rogue endurance runs. */
export const DAILY_ROGUE_SCRAP_CAP = 4;
/** Daily challenge completion scrap (once per UTC+8 day). */
export const DAILY_CHALLENGE_SCRAP = 2;
/** Extra scrap on clearing all 6 rounds of free rogue (still subject to `DAILY_ROGUE_SCRAP_CAP`). */
export const ROGUE_CLEAR_BONUS_SCRAP = 2;

export interface OwnedPart {
  readonly star: StarLevel;
  readonly copies: number;
}

export interface StageProgress {
  readonly cleared: boolean;
  readonly stars: readonly [boolean, boolean, boolean];
  readonly salvageClaimed: boolean;
}

export interface CampaignSave {
  readonly v: 1;
  readonly inventory: Partial<Record<PartId, OwnedPart>>;
  readonly seenBlueprints: readonly PartId[];
  readonly chassis: readonly ChassisId[];
  /** Precision scrap (integer workshop material, never currency). */
  readonly scrap: number;
  readonly stages: Readonly<Record<string, StageProgress>>;
  readonly prototypes: readonly PrototypeSourceId[];
  readonly gateBroken: boolean;
  readonly phase1Certified: boolean;
  /** Phase 2 certification: Zone 6 boss cleared (endgame pass, GATE-0 still sealed until Phase 3). */
  readonly phase2Certified: boolean;
  readonly lastDailyRewardDay?: string;
  readonly dailyRogueScrapDay?: string;
  readonly dailyRogueScrap: number;
  readonly legacyMetaUnlocked: boolean;
  readonly legacyLabMigrated: boolean;
}

export interface CampaignZoneSpec {
  readonly zone: 1 | 2 | 3 | 4 | 5 | 6;
  readonly trackMod?: TrackMod;
  readonly prototypeSource?: PrototypeSourceId;
  readonly available: boolean;
}

export interface CampaignStage {
  readonly id: string;
  readonly zone: 1 | 2 | 3 | 4 | 5 | 6;
  readonly order: 1 | 2 | 3 | 4 | 5;
  readonly mode: 'garage' | 'conveyor';
  readonly enemyName: string;
  readonly target: MachineBuild;
  readonly win: LabWin;
  readonly seed: number;
  readonly trackMod?: TrackMod;
  readonly stars: readonly StarRule[];
  /** Static 3-pick-1 wreck salvage list (`mode === 'garage'`). */
  readonly salvagePool?: readonly [PartId, PartId, PartId];
  /** Deterministic 2-round 3-pick-1 trial offers (`mode === 'conveyor'`). */
  readonly conveyorOffers?: readonly [readonly [PartId, PartId, PartId], readonly [PartId, PartId, PartId]];
  readonly showcasePart?: PartId;
  readonly firstClearScrap: number;
  readonly prototypeReward?: PrototypeSourceId;
  readonly chassisReward?: ChassisId;
  readonly certifiesPhase1?: boolean;
  /** Zone 6 boss: awards the 《终局试车通行证》 (Phase 2 certification). */
  readonly certifiesPhase2?: boolean;
  /** Unlockable part (`bumper_pad` / `jet_skates` / `party_horn`) handed out on first clear. */
  readonly unlockableReward?: 'bumper_pad' | 'jet_skates' | 'party_horn';
  /**
   * GATE-0 finale (Phase 3): two clashes played back to back with the same machine — knock the
   * gatekeeper off the rail, then smash the iron door. Both phases must clear.
   */
  readonly gatePhases?: readonly [CampaignGatePhase, CampaignGatePhase];
}

/**
 * One clash of the GATE-0 finale. `door` has no machine: it is the 18-block iron gate, and it only
 * gives way under a red-zone overclock (that is the "slams red-zone through GATE-0" promise).
 */
export interface CampaignGatePhase {
  readonly label: 'gatekeeper' | 'door';
  readonly enemyName: string;
  readonly win: LabWin;
  readonly seed: number;
  readonly trackMod?: TrackMod;
  /** Opponent build; absent on the iron door (wall target). */
  readonly target?: MachineBuild;
  /** Phone the phase only honours an overclock at or above this (the door wants red-zone). */
  readonly minOverclock?: number;
}

export interface PrototypeSlotView {
  readonly slotIndex: number;
  readonly slotId: SlotId;
  readonly source: PrototypeSourceId | null;
  readonly filled: boolean;
}

const isPartId = (v: unknown): v is PartId => typeof v === 'string' && (PART_IDS as readonly string[]).includes(v);
const isChassisId = (v: unknown): v is ChassisId => typeof v === 'string' && (CHASSIS_IDS as readonly string[]).includes(v);
const isProtoId = (v: unknown): v is PrototypeSourceId => typeof v === 'string' && (PROTOTYPE_SOURCES as readonly string[]).includes(v);
const clampStar = (v: unknown): StarLevel => (v === 3 ? 3 : v === 2 ? 2 : 1);
const nonNegInt = (v: unknown, max = 1_000_000): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.trunc(v)) : 0;

/** Canonical slot list a chassis owns (`front, top, core, back` plus any chassis `extSlots`). */
export function campaignChassisSlots(chassis: ChassisId): SlotId[] {
  const owned = new Set<SlotId>(['front', 'top', 'core', 'back', ...CHASSIS_SPECS[chassis].extSlots]);
  return SLOT_IDS.filter((s) => owned.has(s));
}

export function createInitialCampaignSave(): CampaignSave {
  const inventory: Partial<Record<PartId, OwnedPart>> = {};
  for (const id of STARTER_PARTS) inventory[id] = { star: 1, copies: 0 };
  return {
    v: 1,
    inventory,
    seenBlueprints: [],
    chassis: [STARTER_CHASSIS],
    scrap: 0,
    stages: {},
    prototypes: [],
    gateBroken: false,
    phase1Certified: false,
    phase2Certified: false,
    dailyRogueScrap: 0,
    legacyMetaUnlocked: false,
    legacyLabMigrated: false,
  };
}

/** Safely parses untrusted storage data; falls back cleanly to initial state and keeps starter guarantees. */
export function parseCampaignSave(raw: unknown): CampaignSave {
  const base = createInitialCampaignSave();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<Record<keyof CampaignSave, unknown>>;
  if (r.v !== 1) return base;

  const inventory: Partial<Record<PartId, OwnedPart>> = { ...base.inventory };
  if (r.inventory && typeof r.inventory === 'object') {
    for (const [k, v] of Object.entries(r.inventory as Record<string, unknown>)) {
      if (!isPartId(k) || !v || typeof v !== 'object') continue;
      const item = v as Partial<OwnedPart>;
      inventory[k] = { star: clampStar(item.star), copies: nonNegInt(item.copies, 9999) };
    }
  }

  const seenSet = new Set<PartId>();
  if (Array.isArray(r.seenBlueprints)) {
    for (const item of r.seenBlueprints) {
      if (isPartId(item) && !inventory[item]) seenSet.add(item);
    }
  }

  const chassisSet = new Set<ChassisId>([STARTER_CHASSIS]);
  if (Array.isArray(r.chassis)) {
    for (const c of r.chassis) if (isChassisId(c)) chassisSet.add(c);
  }

  const stages: Record<string, StageProgress> = {};
  if (r.stages && typeof r.stages === 'object') {
    for (const [sid, val] of Object.entries(r.stages as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const sp = val as Partial<StageProgress>;
      const rawStars = Array.isArray(sp.stars) ? sp.stars : [];
      const cleared = sp.cleared === true;
      stages[sid] = {
        cleared,
        stars: [cleared || rawStars[0] === true, rawStars[1] === true, rawStars[2] === true],
        salvageClaimed: sp.salvageClaimed === true,
      };
    }
  }

  const prototypes: PrototypeSourceId[] = [];
  if (Array.isArray(r.prototypes)) {
    for (const p of r.prototypes) if (isProtoId(p) && !prototypes.includes(p)) prototypes.push(p);
  }

  return {
    v: 1,
    inventory,
    seenBlueprints: [...seenSet],
    chassis: CHASSIS_IDS.filter((c) => chassisSet.has(c)),
    scrap: nonNegInt(r.scrap),
    stages,
    prototypes,
    gateBroken: r.gateBroken === true,
    phase1Certified: r.phase1Certified === true,
    phase2Certified: r.phase2Certified === true,
    ...(typeof r.lastDailyRewardDay === 'string' && r.lastDailyRewardDay.length > 0
      ? { lastDailyRewardDay: r.lastDailyRewardDay }
      : {}),
    ...(typeof r.dailyRogueScrapDay === 'string' && r.dailyRogueScrapDay.length > 0
      ? { dailyRogueScrapDay: r.dailyRogueScrapDay }
      : {}),
    dailyRogueScrap: nonNegInt(r.dailyRogueScrap, DAILY_ROGUE_SCRAP_CAP),
    legacyMetaUnlocked: r.legacyMetaUnlocked === true,
    legacyLabMigrated: r.legacyLabMigrated === true,
  };
}

/**
 * One-time read-only migration from `rig0.lab.v1` and `rig0.meta.v1`.
 * Never marks campaign stages cleared or skips first-clear salvage; only unlocks legacy rogue access,
 * transfers matching rogue prototype sources, and grants up to +6 starter scrap for cleared lab orders.
 */
export function migrateLegacySaves(save: CampaignSave, labRaw: unknown, metaRaw: unknown): CampaignSave {
  let next = save;
  const meta = parseMeta(metaRaw);
  const hasMetaActivity = meta.clears > 0 || meta.dailyRuns > 0;
  if (hasMetaActivity) {
    const protos = [...next.prototypes];
    if (meta.clears > 0 && !protos.includes('rogue_clear')) protos.push('rogue_clear');
    if ((meta.overload >= 1 || meta.dailyRuns > 0) && !protos.includes('rogue_peak')) protos.push('rogue_peak');
    next = { ...next, legacyMetaUnlocked: true, prototypes: protos };
  }

  if (!next.legacyLabMigrated && labRaw && typeof labRaw === 'object') {
    const lr = labRaw as { v?: unknown; best?: unknown };
    if (lr.v === 1 && lr.best && typeof lr.best === 'object') {
      let clearedOrders = 0;
      for (const s of Object.values(lr.best as Record<string, unknown>)) {
        if (Array.isArray(s) && s[0] === true) clearedOrders++;
      }
      const gift = Math.min(6, clearedOrders);
      next = {
        ...next,
        scrap: next.scrap + gift,
        legacyLabMigrated: true,
      };
    } else {
      next = { ...next, legacyLabMigrated: true };
    }
  } else if (!next.legacyLabMigrated) {
    next = { ...next, legacyLabMigrated: true };
  }
  return next;
}

/**
 * Builds a legal campaign machine from current player picks.
 * In `'garage'` mode (default): checks owned chassis & parts, forbids duplicates, and clamps each slot's
 * star to `1..owned.star` so players can step down a star level for `maxMass` or `core` stages.
 */
export function buildCampaignMachine(
  save: CampaignSave,
  chassis: ChassisId,
  loadout: Loadout,
  starOverrides: StarMap = {},
  overclock: number = OVERCLOCK_MIN,
  opts?: { readonly allowUnownedParts?: boolean },
): MachineBuild | null {
  const trial = opts?.allowUnownedParts === true;
  if (!trial && !save.chassis.includes(chassis)) return null;
  const allowed = new Set<SlotId>(campaignChassisSlots(chassis));
  const cleanLoadout: Partial<Record<SlotId, PartId>> = {};
  const stars: Partial<Record<SlotId, StarLevel>> = {};
  const seenParts = new Set<PartId>();

  for (const slot of SLOT_IDS) {
    const part = loadout[slot];
    if (!part) continue;
    if (!allowed.has(slot)) return null;
    if (!trial) {
      const owned = save.inventory[part];
      if (!owned) return null;
      if (seenParts.has(part)) return null;
      seenParts.add(part);
      const wantStar = starOverrides[slot] ?? owned.star;
      const clamped = Math.min(owned.star, Math.max(1, wantStar)) as StarLevel;
      cleanLoadout[slot] = part;
      if (clamped !== 1) stars[slot] = clamped;
    } else {
      cleanLoadout[slot] = part;
      stars[slot] = 1;
    }
  }

  return makeBuild(cleanLoadout, {
    chassis,
    stars,
    overclock: clampOverclock(overclock),
  });
}

function decisiveTick(stage: CampaignStage, run: LabRun): number | null {
  if (stage.win === 'wall') {
    const end = run.events.find((e) => e.event.type === 'end' && e.event.winner === 'player' && e.event.reason === 'wall_cleared');
    return end ? end.tick : null;
  }
  const want = stage.win === 'out' ? 'out_of_bounds' : 'core_destroyed';
  const hit = run.events.find((e) => e.event.type === want && e.event.car === 'enemy');
  return hit ? hit.tick : null;
}

/** Executes a campaign stage deterministically (with optional `trackMod` and edge-distance tracking). */
export function runCampaignStage(stage: CampaignStage, build: MachineBuild, track = false): LabRun {
  const target: ClashTarget = stage.win === 'wall' ? { kind: 'wall' } : { kind: 'ghost', name: stage.enemyName, build: stage.target };
  const clash = createClash({
    player: build,
    target,
    seed: stage.seed,
    ...(stage.trackMod ? { trackMod: stage.trackMod } : {}),
  });
  const events: LabTimedEvent[] = [];
  let tick = 0;
  let closest = Infinity;
  while (!clash.isDone()) {
    tick++;
    for (const event of clash.step()) events.push({ tick, event });
    if (track) {
      const snap = clash.getSnapshot();
      const enemy = snap.enemy;
      if (enemy && !enemy.out) closest = Math.min(closest, labEdgeDistance(enemy.x, snap.rail.half));
    }
  }
  const result = clash.getResult()!;
  return track ? { result, events, closest: Number.isFinite(closest) ? closest : 0 } : { result, events };
}

/**
 * Builds the campaign record for the GATE-0 finale: the same machine plays the gatekeeper and the
 * iron door back to back. Judging is phase-by-phase; a clear only needs both phases to clear the
 * one goal each carries, and the reward stars are the finale's own.
 */
export function campaignGatePhases(stage: CampaignStage): readonly [CampaignGatePhase, CampaignGatePhase] {
  if (stage.gatePhases) return stage.gatePhases;
  throw new Error(`stage ${stage.id} has no gate phases`);
}

/** The clash target of one gate phase (`wall` for the iron door). */
export function gatePhaseTarget(phase: CampaignGatePhase): ClashTarget {
  return phase.target ? { kind: 'ghost', name: phase.enemyName, build: phase.target } : { kind: 'wall' };
}

/** Runs both finale phases with the same machine and reports each phase's judgement. */
export function runGateFinale(
  stage: CampaignStage,
  build: MachineBuild,
): { readonly phases: readonly [LabJudgement, LabJudgement]; readonly runs: readonly [LabRun, LabRun] } {
  const [gate, door] = campaignGatePhases(stage);
  const runs = [
    runOneClash(gate, build),
    runOneClash(door, build),
  ] as const;
  return {
    phases: [judgeGatePhase(gate, build, runs[0]), judgeGatePhase(door, build, runs[1])],
    runs,
  };
}

function runOneClash(phase: CampaignGatePhase, build: MachineBuild): LabRun {
  const clash = createClash({
    player: build,
    target: gatePhaseTarget(phase),
    seed: phase.seed,
    ...(phase.trackMod ? { trackMod: phase.trackMod } : {}),
  });
  const events: LabTimedEvent[] = [];
  let tick = 0;
  while (!clash.isDone()) {
    tick++;
    for (const event of clash.step()) events.push({ tick, event });
  }
  return { result: clash.getResult()!, events };
}

/**
 * Puts the two phase judgements together into the single verdict the hub settles on: both phases
 * must clear, the decisive tick is the door's, and the finale's own star rules judge the run.
 */
export function judgeGateFinale(
  stage: CampaignStage,
  build: MachineBuild,
  phases: readonly [LabJudgement, LabJudgement],
): LabJudgement {
  const [gate, door] = phases;
  const cleared = gate.cleared && door.cleared;
  const mass = computeBuildStats(build).mass;
  const parts = SLOT_IDS.map((s) => build.loadout[s]).filter((p): p is PartId => !!p).length;
  const tick = door.tick ?? gate.tick;
  const meets = (rule: StarRule | undefined): boolean => {
    if (!cleared || !rule) return false;
    switch (rule.kind) {
      case 'maxMass':
        return mass <= rule.kg + 1e-9;
      case 'maxTick':
        return tick !== null && tick <= rule.tick;
      case 'maxParts':
        return parts <= rule.n;
      case 'noPart':
        return !SLOT_IDS.some((s) => build.loadout[s] === rule.part);
      case 'noFamily':
        return !SLOT_IDS.some((s) => {
          const id = build.loadout[s];
          return id !== undefined && PART_SPECS[id].family === rule.family;
        });
    }
  };
  return {
    cleared,
    tick: cleared ? tick : null,
    mass,
    parts,
    stars: [cleared, meets(stage.stars[0]), meets(stage.stars[1])],
  };
}

/**
 * One gate phase is cleared when the win reason matches the phase goal and the player stayed alive.
 * Breaking the wall is exempt from the ring-out guard: the machine is supposed to plough through
 * the 18 blocks, and enough momentum carries it past the end of the rail right after.
 */
export function judgeGatePhase(phase: CampaignGatePhase, build: MachineBuild, run: LabRun): LabJudgement {
  const winReason: WinReason = phase.win === 'wall' ? 'wall_cleared' : phase.win === 'out' ? 'out_of_bounds' : 'core_destroyed';
  const { result } = run;
  const selfLost = run.events.some((e) => {
    if (e.event.type === 'core_destroyed') return e.event.car === 'player';
    return phase.win !== 'wall' && e.event.type === 'out_of_bounds' && e.event.car === 'player';
  });
  const powerEnough = phase.minOverclock === undefined || build.overclock >= phase.minOverclock - 1e-9;
  const cleared = powerEnough && result.winner === 'player' && !selfLost && result.reason === winReason;
  const decided = run.events.find((e) => e.event.type === 'end' && e.event.winner === 'player' && e.event.reason === winReason);
  const mass = computeBuildStats(build).mass;
  const picked = SLOT_IDS.map((s) => build.loadout[s]).filter((p): p is PartId => !!p);
  return {
    cleared,
    tick: cleared && decided ? decided.tick : null,
    mass,
    parts: picked.length,
    stars: [cleared, false, false],
  };
}
/** Judges a campaign run against `stage.win` and `stage.stars` (uses real mounted parts, never drops un-listed parts). */
export function judgeCampaignStage(stage: CampaignStage, build: MachineBuild, run: LabRun): LabJudgement {
  const picked = SLOT_IDS.map((s) => build.loadout[s]).filter((p): p is PartId => !!p);
  const mass = computeBuildStats(build).mass;
  const { result } = run;
  const tick = decisiveTick(stage, run);
  let cleared = false;
  if (result.winner === 'player' && tick !== null) {
    const selfLost = run.events.some((e) => {
      if (e.event.type === 'core_destroyed') return e.event.car === 'player';
      return stage.win !== 'wall' && e.event.type === 'out_of_bounds' && e.event.car === 'player';
    });
    const goal: WinReason = stage.win === 'wall' ? 'wall_cleared' : stage.win === 'out' ? 'out_of_bounds' : 'core_destroyed';
    cleared = !selfLost && result.reason === goal;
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
  return {
    cleared,
    tick: cleared ? tick : null,
    mass,
    parts: picked.length,
    stars: [cleared, meets(stage.stars[0]), meets(stage.stars[1])],
  };
}

export function playCampaignStage(
  stage: CampaignStage,
  build: MachineBuild,
  track = false,
): { readonly build: MachineBuild; readonly run: LabRun; readonly judgement: LabJudgement } {
  const run = runCampaignStage(stage, build, track);
  return { build, run, judgement: judgeCampaignStage(stage, build, run) };
}

export function campaignFailOf(stage: CampaignStage, run: LabRun, judgement: LabJudgement): LabFail | null {
  if (judgement.cleared) return null;
  const { result } = run;
  if (result.reason === 'mutual_destruction') return 'mutual';
  if (run.events.some((e) => e.event.type === 'out_of_bounds' && e.event.car === 'player')) return 'selfOut';
  if (result.reason === 'timeout') return 'timeout';
  if (result.winner !== 'player') return 'lost';
  return stage.win !== 'out' && result.reason === 'out_of_bounds' ? 'wrongGoal' : 'lost';
}

export function campaignTimeline(run: LabRun, until: number): LabBeat[] {
  return labTimeline(run, until);
}

export function campaignBeatOf(tick: number, e: ClashEvent): LabBeat | null {
  return labBeatOf(tick, e);
}

export interface SettleClearResult {
  readonly save: CampaignSave;
  readonly newStars: number;
  readonly scrapGained: number;
  readonly prototypeAdded: PrototypeSourceId | null;
  readonly chassisAdded: ChassisId | null;
  readonly needsSalvage: boolean;
  readonly phase1CertifiedNow: boolean;
  readonly phase2CertifiedNow: boolean;
  readonly unlockableAdded: PartId | null;
  /** GATE-0 finale only: the seal is off and the official 《0 号出厂证》 was issued just now. */
  readonly gateBrokenNow: boolean;
}

/**
 * Settles a cleared stage: updates star progress, awards +2 scrap per newly earned bonus star,
 * unlocks stage prototype / chassis / Phase 1 certification on first clear, and flags `needsSalvage`
 * for `'garage'` stages whose 3-pick-1 salvage has not been claimed yet.
 */
export function settleStageClear(
  save: CampaignSave,
  stage: CampaignStage,
  judgement: LabJudgement,
): SettleClearResult {
  if (!judgement.cleared) {
    return {
      save,
      newStars: 0,
      scrapGained: 0,
      prototypeAdded: null,
      chassisAdded: null,
      needsSalvage: false,
      phase1CertifiedNow: false,
      phase2CertifiedNow: false,
      unlockableAdded: null,
      gateBrokenNow: false,
    };
  }
  const prev: StageProgress = save.stages[stage.id] ?? {
    cleared: false,
    stars: [false, false, false],
    salvageClaimed: false,
  };
  const stars: [boolean, boolean, boolean] = [
    true,
    prev.stars[1] || judgement.stars[1],
    prev.stars[2] || judgement.stars[2],
  ];
  const newBonusStars = (stars[1] && !prev.stars[1] ? 1 : 0) + (stars[2] && !prev.stars[2] ? 1 : 0);
  const newStars = (!prev.cleared ? 1 : 0) + newBonusStars;
  let scrapGained = newBonusStars * STAR_BONUS_SCRAP;

  let seenBlueprints = save.seenBlueprints;
  let salvageClaimed = prev.salvageClaimed;
  let needsSalvage = false;
  if (stage.mode === 'conveyor') {
    if (!prev.cleared) scrapGained += stage.firstClearScrap;
    salvageClaimed = true;
    if (stage.showcasePart && !save.inventory[stage.showcasePart] && !seenBlueprints.includes(stage.showcasePart)) {
      seenBlueprints = [...seenBlueprints, stage.showcasePart];
    }
  } else if (!prev.salvageClaimed) {
    needsSalvage = true;
  }

  let prototypes = save.prototypes;
  let prototypeAdded: PrototypeSourceId | null = null;
  if (stage.prototypeReward && !prototypes.includes(stage.prototypeReward)) {
    prototypes = [...prototypes, stage.prototypeReward];
    prototypeAdded = stage.prototypeReward;
  }

  let chassis = save.chassis;
  let chassisAdded: ChassisId | null = null;
  if (stage.chassisReward && !chassis.includes(stage.chassisReward)) {
    const merged = new Set([...chassis, stage.chassisReward]);
    chassis = CHASSIS_IDS.filter((c) => merged.has(c));
    chassisAdded = stage.chassisReward;
  }

  const phase1CertifiedNow = stage.certifiesPhase1 === true && !save.phase1Certified;
  const phase2CertifiedNow = stage.certifiesPhase2 === true && !save.phase2Certified;
  // The GATE-0 finale is the only stage that carries phases; clearing it seals the run's story.
  const gateBrokenNow = stage.gatePhases !== undefined && !save.gateBroken;

  // Zone 3-6 parts arrive as first-clear rewards so the zone never depends on a 3-pick-1 roll.
  let inventory = save.inventory;
  let unlockableAdded: PartId | null = null;
  if (stage.unlockableReward && !inventory[stage.unlockableReward]) {
    inventory = { ...inventory, [stage.unlockableReward]: { star: 1, copies: 0 } };
    unlockableAdded = stage.unlockableReward;
  }

  const nextSave: CampaignSave = {
    ...save,
    scrap: save.scrap + scrapGained,
    inventory,
    seenBlueprints,
    chassis,
    prototypes,
    phase1Certified: save.phase1Certified || phase1CertifiedNow,
    phase2Certified: save.phase2Certified || phase2CertifiedNow,
    gateBroken: save.gateBroken || gateBrokenNow,
    stages: {
      ...save.stages,
      [stage.id]: { cleared: true, stars, salvageClaimed },
    },
  };
  return {
    save: nextSave,
    newStars,
    scrapGained,
    prototypeAdded,
    chassisAdded,
    needsSalvage,
    phase1CertifiedNow,
    phase2CertifiedNow,
    unlockableAdded,
    gateBrokenNow,
  };
}

/**
 * Claims the deterministic 3-pick-1 wreck salvage for a cleared `'garage'` stage (idempotent).
 * Chosen part is added at ★1 (or increments `copies`), the remaining 2 parts enter `seenBlueprints`
 * if unowned, and `stage.firstClearScrap` is awarded.
 */
export function claimSalvage(save: CampaignSave, stage: CampaignStage, chosen: PartId): CampaignSave {
  if (stage.mode !== 'garage' || !stage.salvagePool || !stage.salvagePool.includes(chosen)) return save;
  const prog = save.stages[stage.id];
  if (!prog?.cleared || prog.salvageClaimed) return save;

  const prevOwned = save.inventory[chosen];
  const nextInventory: Partial<Record<PartId, OwnedPart>> = {
    ...save.inventory,
    [chosen]: prevOwned ? { star: prevOwned.star, copies: prevOwned.copies + 1 } : { star: 1, copies: 0 },
  };
  const nextSeen = new Set<PartId>(save.seenBlueprints.filter((p) => !nextInventory[p]));
  for (const p of stage.salvagePool) {
    if (p !== chosen && !nextInventory[p]) nextSeen.add(p);
  }

  return {
    ...save,
    inventory: nextInventory,
    seenBlueprints: [...nextSeen],
    scrap: save.scrap + stage.firstClearScrap,
    stages: {
      ...save.stages,
      [stage.id]: { ...prog, salvageClaimed: true },
    },
  };
}

export function weldCostOf(part: PartId): number {
  return WELD_COST[PART_SPECS[part].rarity];
}

export function canWeldBlueprint(save: CampaignSave, part: PartId): boolean {
  return !save.inventory[part] && save.seenBlueprints.includes(part) && save.scrap >= weldCostOf(part);
}

/** Deterministically welds a seen blueprint into a ★1 owned part using scrap. */
export function weldBlueprint(save: CampaignSave, part: PartId): CampaignSave {
  if (!canWeldBlueprint(save, part)) return save;
  const cost = weldCostOf(part);
  return {
    ...save,
    scrap: save.scrap - cost,
    inventory: { ...save.inventory, [part]: { star: 1, copies: 0 } },
    seenBlueprints: save.seenBlueprints.filter((p) => p !== part),
  };
}

export interface UpgradeCost {
  readonly nextStar: StarLevel;
  readonly copiesUsed: number;
  readonly scrapUsed: number;
  readonly affordable: boolean;
}

/** Computes the exact deterministic cost to upgrade `part` (copies consumed first, 2 scrap per missing copy). */
export function upgradeCost(save: CampaignSave, part: PartId): UpgradeCost | null {
  const owned = save.inventory[part];
  if (!owned || owned.star >= 3) return null;
  const needCopies = owned.star === 1 ? 1 : 2;
  const copiesUsed = Math.min(owned.copies, needCopies);
  const scrapUsed = (needCopies - copiesUsed) * 2;
  return {
    nextStar: (owned.star + 1) as StarLevel,
    copiesUsed,
    scrapUsed,
    affordable: save.scrap >= scrapUsed,
  };
}

export function canUpgradePart(save: CampaignSave, part: PartId): boolean {
  return upgradeCost(save, part)?.affordable === true;
}

export function upgradePart(save: CampaignSave, part: PartId): CampaignSave {
  const owned = save.inventory[part];
  const cost = upgradeCost(save, part);
  if (!owned || !cost || !cost.affordable) return save;
  return {
    ...save,
    scrap: save.scrap - cost.scrapUsed,
    inventory: {
      ...save.inventory,
      [part]: { star: cost.nextStar, copies: owned.copies - cost.copiesUsed },
    },
  };
}

export interface RogueRewardOutcome {
  readonly mode: PlayMode;
  readonly roundsWon: number;
  readonly cleared: boolean;
  readonly overload: number;
  /** UTC+8 date key (`YYYY-MM-DD`). */
  readonly dayKey: string;
}

/** Settles free-play rogue (daily scrap cap 4) and daily challenge (once per day +2 scrap) into `CampaignSave`. */
export function settleRogueReward(
  save: CampaignSave,
  outcome: RogueRewardOutcome,
): { readonly save: CampaignSave; readonly scrapGained: number; readonly prototypesAdded: readonly PrototypeSourceId[] } {
  const prototypes = [...save.prototypes];
  const prototypesAdded: PrototypeSourceId[] = [];
  const addProto = (id: PrototypeSourceId): void => {
    if (!prototypes.includes(id)) {
      prototypes.push(id);
      prototypesAdded.push(id);
    }
  };

  if (outcome.mode === 'daily') {
    addProto('rogue_peak');
    const firstToday = save.lastDailyRewardDay !== outcome.dayKey;
    const scrapGained = firstToday ? DAILY_CHALLENGE_SCRAP : 0;
    return {
      save: {
        ...save,
        scrap: save.scrap + scrapGained,
        prototypes,
        lastDailyRewardDay: outcome.dayKey,
      },
      scrapGained,
      prototypesAdded,
    };
  }

  if (outcome.cleared) addProto('rogue_clear');
  if (outcome.cleared && outcome.overload >= 1) addProto('rogue_peak');
  const rawScrap = Math.floor(Math.max(0, outcome.roundsWon) / 2) + (outcome.cleared ? ROGUE_CLEAR_BONUS_SCRAP : 0);
  const usedToday = save.dailyRogueScrapDay === outcome.dayKey ? save.dailyRogueScrap : 0;
  const scrapGained = Math.min(rawScrap, Math.max(0, DAILY_ROGUE_SCRAP_CAP - usedToday));
  return {
    save: {
      ...save,
      scrap: save.scrap + scrapGained,
      prototypes,
      dailyRogueScrapDay: outcome.dayKey,
      dailyRogueScrap: usedToday + scrapGained,
    },
    scrapGained,
    prototypesAdded,
  };
}

/**
 * Syncs campaign-owned unlockable parts and GATE-0 Endless Overload unlock into `MetaProgress`
 * for free-play rogue runs (never affects daily challenge, which ignores `MetaProgress` completely).
 */
export function syncUnlockablesToMeta(save: CampaignSave, meta: MetaProgress): MetaProgress {
  const merged = UNLOCKABLE_PART_IDS.filter((id) => meta.parts.includes(id) || Boolean(save.inventory[id]));
  const nextOverload = save.gateBroken ? Math.max(meta.overload, OVERLOAD_MAX) : meta.overload;
  if (merged.length === meta.parts.length && nextOverload === meta.overload) return meta;
  return { ...meta, overload: nextOverload, parts: merged };
}

export interface CampaignCollectionSummary {
  readonly ownedParts: number;
  readonly maxedParts: number;
  readonly totalParts: number;
  readonly starsEarned: number;
  readonly starsTotal: number;
  readonly fullStarredStages: number;
  readonly stagesTotal: number;
  readonly fullCodex: boolean;
  readonly fullMaxStars: boolean;
  readonly allStagesFullStars: boolean;
}

/** Total earnable stars on one campaign stage (★1 clear + one per bonus star rule). */
export function stageMaxStars(stage: CampaignStage): number {
  return 1 + stage.stars.length;
}

/** Computes garage collection (owned / ★3 maxed out of 27) and 30-stage full-star mastery progress. */
export function campaignCollectionSummary(
  save: CampaignSave,
  stages: readonly CampaignStage[],
): CampaignCollectionSummary {
  let ownedParts = 0;
  let maxedParts = 0;
  for (const id of PART_IDS) {
    const own = save.inventory[id];
    if (!own) continue;
    ownedParts++;
    if (own.star >= 3) maxedParts++;
  }
  let starsEarned = 0;
  let starsTotal = 0;
  let fullStarredStages = 0;
  for (const st of stages) {
    const slots = stageMaxStars(st);
    starsTotal += slots;
    const prog = save.stages[st.id];
    if (!prog) continue;
    let earned = 0;
    for (let i = 0; i < slots; i++) {
      if (prog.stars[i]) earned++;
    }
    starsEarned += earned;
    if (earned >= slots) fullStarredStages++;
  }
  const totalParts = PART_IDS.length;
  const stagesTotal = stages.length;
  return {
    ownedParts,
    maxedParts,
    totalParts,
    starsEarned,
    starsTotal,
    fullStarredStages,
    stagesTotal,
    fullCodex: ownedParts >= totalParts,
    fullMaxStars: maxedParts >= totalParts,
    allStagesFullStars: stagesTotal > 0 && fullStarredStages >= stagesTotal,
  };
}

/** Visual fill order of the 6 Prototype Zero slots on the hub chassis (base slots first, then extensions). */
export const HUB_SLOT_ORDER: readonly SlotId[] = ['front', 'back', 'core', 'top', 'ext_front', 'ext_rear'];

/** Six Prototype Zero display slots filled in the order prototype sources were earned (8 sources -> 6 slots). */
export function prototypeSlotsView(save: CampaignSave): PrototypeSlotView[] {
  const filled = save.prototypes.slice(0, PROTOTYPE_SLOTS_TOTAL);
  return HUB_SLOT_ORDER.map((slotId, idx) => {
    const source = filled[idx] ?? null;
    return { slotIndex: idx, slotId, source, filled: source !== null };
  });
}

export function prototypeCount(save: CampaignSave): number {
  return Math.min(PROTOTYPE_SLOTS_TOTAL, save.prototypes.length);
}

export function isRogueUnlocked(save: CampaignSave): boolean {
  return Boolean(save.stages['2-5']?.cleared) || save.legacyMetaUnlocked || save.gateBroken;
}

export function isGateReady(save: CampaignSave): boolean {
  return prototypeCount(save) >= PROTOTYPE_SLOTS_TOTAL;
}

/** `1-1` is always open; each subsequent stage opens once the preceding stage in order is cleared. */
export function isStageUnlocked(save: CampaignSave, stageId: string, stages: readonly CampaignStage[]): boolean {
  const idx = stages.findIndex((s) => s.id === stageId);
  if (idx < 0) return false;
  if (idx === 0) return true;
  return save.stages[stages[idx - 1]!.id]?.cleared === true;
}

/** The next stage to push, or null once every stage is cleared (the bay is complete). */
export function nextCampaignStageId(save: CampaignSave, stages: readonly CampaignStage[]): string | null {
  const next = stages.find((s) => isStageUnlocked(save, s.id, stages) && !save.stages[s.id]?.cleared);
  return next ? next.id : null;
}

/** Live rule preview on the build page for a campaign build. */
export type CampaignRuleCheck = 'ok' | 'over' | 'pending';

export function campaignRulePreview(stage: CampaignStage, build: MachineBuild | null): CampaignRuleCheck[] {
  const picked = build ? SLOT_IDS.map((s) => build.loadout[s]).filter((p): p is PartId => !!p) : [];
  const mass = build ? computeBuildStats(build).mass : 0;
  return stage.stars.map((rule) => {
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

/** True if this enemy carries at least one part the player does not own yet. */
export function enemyNewParts(save: CampaignSave, stage: CampaignStage): PartId[] {
  const out: PartId[] = [];
  for (const s of SLOT_IDS) {
    const p = stage.target.loadout[s];
    if (p && !save.inventory[p] && !out.includes(p)) out.push(p);
  }
  return out;
}

/**
 * Representative showcase parts lit up on the Prototype Zero 6-slot hub chassis as the player recovers
 * prototype modules (purely visual hub showcase).
 */
export const HUB_PROTOTYPE_PARTS: Readonly<Record<SlotId, PartId>> = {
  ext_front: 'wedge',
  front: 'anvil',
  top: 'crown_beacon',
  core: 'microwave_core',
  back: 'rocket',
  ext_rear: 'twin_turbo',
};

export function hubPreviewLoadout(save: CampaignSave): Loadout {
  const out: Loadout = {};
  for (const slot of prototypeSlotsView(save)) {
    if (slot.filled) out[slot.slotId] = HUB_PROTOTYPE_PARTS[slot.slotId];
  }
  return out;
}

export { labEdgeDistance as campaignEdgeDistance };
export type { ClashResult, LabRun };
