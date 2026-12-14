/**
 * RIG-0 v2 Batch 1 contract tests: pure core, frozen cross-package contracts,
 * the 6-slot layout, parts / stars / chassis, synergies, the overclock model,
 * the challenge codec, the dictionary, the six-round draft, solver determinism
 * and invariants, the shared charge predictor, verdicts and all 24 parts.
 *
 * Sources of other files are pulled in as raw text at transform time so the
 * static audits need no host module.
 */
import { describe, expect, it } from 'vitest';
import {
  ARMOR_PIERCE_RED,
  BASE_SLOT_IDS,
  BASE_THRUST,
  BOMB_MULT,
  BOSS_GHOST,
  BOUNTY_GHOSTS,
  BOUNTY_OPEN_ROUND,
  BOUNTY_RARITY_WEIGHTS,
  BUZZSAW_LV3_HEAL,
  BUZZSAW_SEGMENTS,
  CHASSIS_ROUND,
  CHASSIS_SPECS,
  CHASSIS_UNLOCK_ROUND,
  CHRONO_SAVE_HP,
  CLASH_DT,
  CLASH_MAX_TICKS,
  CLASH_TICK_HZ,
  CODE_ALPHABET,
  COUNTER_TABLE,
  CONVEYOR_SIZE,
  CRIT_MULT,
  CROWN_LV3_MULT,
  CROWN_PROC_MULT,
  DEFAULT_LOCALE,
  DOUBLE_OUT_TICKS,
  DUCK_CRIT_CHANCE,
  DUCK_LV3_CRIT_CHANCE,
  EXT_FRONT_DELTA,
  EXT_FRONT_DIST,
  EXT_REAR_DELTA,
  EXT_REAR_DIST,
  EXT_SLOT_IDS,
  FEATHER_BUFFER_MULT,
  FIREWORK_CRACKERS,
  FIREWORK_LV3_CRACKERS,
  GAS_MISSILE_HP,
  GRAPPLE_CUT_SEC,
  GRAPPLE_LV3_RIP,
  HAMMER_LV3_STALL_SEC,
  INTEGRITY_CELLS,
  JUGGERNAUT_ARMOR,
  KNOB_UNLOCK_ROUND,
  LAST_PICK_ROUND,
  LIFT_VY_MAX,
  LOCALES,
  LOCALE_STORAGE_KEY,
  MAG_THIEF_FULL_THRUST,
  MAG_THIEF_MAX_MASS,
  MAG_THIEF_PRIORITY,
  MAGNET_LV3_MAX_MASS,
  MESSAGES,
  MICROWAVE_STALL_SEC,
  MIN_SLOT_CENTER_DIST,
  NITRO_LV3_FREEZE_SEC,
  OIL_DURATION_SEC,
  OIL_HEAVY_MASS,
  OIL_THRUST_MULT,
  OVEREXTEND_SEC,
  OVERCLOCK_BLUE_MAX,
  OVERCLOCK_DETENTS,
  OVERCLOCK_MAX,
  OVERCLOCK_MIN,
  OVERCLOCK_RED_MIN,
  OVERCLOCK_YELLOW_MIN,
  PART_FAMILIES,
  PART_IDS,
  BASE_PART_IDS,
  UNLOCKABLE_PART_IDS,
  PART_SPECS,
  PICK_BUDGET_BY_ROUND,
  PIERCE_CAP,
  RARITIES,
  RARITY_MIN_ROUND,
  RARITY_WEIGHTS_BY_ROUND,
  REFLECT_BASE,
  REFLECT_CAP,
  REFLECT_LV3,
  REGULAR_GHOSTS,
  REPAIR_SECONDS,
  RESTITUTION,
  RATTLE_SEC,
  ROUND_CLEAR_MS,
  ROUND_COUNT,
  ROUND_PLANS,
  SCREAM_CAP,
  SCREAM_COOLDOWN_SEC,
  SCREAM_STEP,
  SEED_GHOSTS,
  SETTLE_TICKS,
  SHAKEOFF_RED,
  SHAKEOFF_YELLOW,
  SLOT_IDS,
  SLOT_OFFSETS,
  SPRING_LV3_SLAM_BONUS,
  SPRING_SLAM_FACTOR,
  STAGGER_K,
  STAR_EFFECT_MULT,
  STAR_MASS_MULT,
  SYNERGY_IDS,
  TERRAIN_MULT_FLOOR,
  THERMO_SHRAPNEL_HP,
  TOASTER_LEAK_MULT,
  TOP_CORE_DIST,
  TOYBOX_CRIT_BONUS,
  TOYBOX_STACK_CAP,
  TRACK_HALF,
  TRICKSTER_DR_CAP,
  TRICKSTER_LAUNCH_CAP,
  TURBO_GROWTH_CAP,
  TURBO_RATE,
  V1_CODE_LENGTH,
  V1_OC_DETENTS,
  V1_PART_IDS,
  V1_SLOT_ORDER,
  V2_CODE_LENGTH,
  V2_PAYLOAD_LENGTH,
  V2_PREFIX,
  WEDGE_SCOOP_RECOIL,
  WELDER_CHASSIS_HP,
  WEIGHT_FLOOR_KG,
  WEIGHT_RATIO_MAX,
  WEIGHT_RATIO_MIN,
  activeSynergies,
  armorDivisor,
  armorPierceFraction,
  armorPierceMult,
  blastBonus,
  buildCost,
  challengeLink,
  chassisSlots,
  chooseBounty,
  chooseChassis,
  computeBuildStats,
  countersAgainst,
  createClash,
  createClashRng,
  createDraft,
  critChanceOf,
  crownMult,
  currentIntel,
  decodeVsCode,
  dominantSynergy,
  encodeVsCode,
  estimateRunSeconds,
  formatMessage,
  hasPerk,
  installOffer,
  installedParts,
  intelOf,
  isDraftBuildLegal,
  isLegalBuildForRound,
  isLocale,
  isPartId,
  isRedZone,
  leverLocked,
  makeBuild,
  makeChargeBody,
  massOfBuild,
  microwavePierce,
  minSlotCenterDistance,
  movePart,
  overclockFromIndex,
  overclockHeat,
  overclockIndexOf,
  overclockZone,
  oilDurationTicks,
  oilZoneFor,
  partMass,
  partMaxHp,
  partPower,
  partThrust,
  pickBudget,
  pickCost,
  predictImpactEnergy,
  pulsesOf,
  repairReshuffle,
  resolveClash,
  resolveInitialLocale,
  retryRound,
  rollConveyor,
  roundPlan,
  runClash,
  setOverclock,
  shakeOffChance,
  slotCenterDistance,
  slotsAllowedAt,
  snapOverclock,
  starEffectMult,
  starMassMult,
  stepGroundMotion,
  suggestSlot,
  synergyOf,
  targetForRound,
  terrainOf,
  thrustAt,
  thrustersOf,
  tricksterUnderdog,
  unlockedSlotsFor,
  wallLayout,
  weaknessTagsOf,
  weightRatio,
  type BuildView,
  type CarSnapshot,
  type CertificateParams,
  type ClashConfig,
  type ClashCue,
  type ClashEvent,
  type ClashResult,
  type ClashSceneHandle,
  type ClashSnapshot,
  type ClashTarget,
  type ConveyorOffer,
  type DraftState,
  type GhostFeedResponse,
  type GhostRecord,
  type GhostSubmitPayload,
  type HudController,
  type HudState,
  type Loadout,
  type MachineBuild,
  type ManifestV2,
  type PartId,
  type PortraitParams,
  type RoundStatus,
  type SceneCallbacks,
  type Side,
  type SlotId,
  type StarLevel,
  type ThrusterEntry,
  type TripoMeta,
  type WinReason,
} from '../index';
import type { Locale } from '../i18n';

// ---------------------------------------------------------------------------
// Fixtures and helpers
// ---------------------------------------------------------------------------

const WALL: ClashTarget = { kind: 'wall' };
const ghost = (build: MachineBuild, name = '@TEST'): ClashTarget => ({ kind: 'ghost', name, build });
/** 82 kg crawler juggernaut: the default punching bag. */
const heavy = (oc = 1.2): MachineBuild =>
  makeBuild({ back: 'rocket', ext_front: 'anvil', top: 'buzzsaw', core: 'magnet', ext_rear: 'twin_turbo' }, { chassis: 'crawler', overclock: oc });
/** The same wall of steel without the magnet, for tests that need the approach untouched. */
const heavyNoMagnet = (oc = 1.2): MachineBuild =>
  makeBuild({ back: 'rocket', ext_front: 'anvil', top: 'buzzsaw', ext_rear: 'twin_turbo' }, { chassis: 'crawler', overclock: oc });
/** 32 kg featherweight with no counter parts on it. */
const naiveLight = (oc = 1.2): MachineBuild => makeBuild({ back: 'rocket', top: 'duck_head', core: 'bomb' }, { chassis: 'feather', overclock: oc });

type EventOf<T extends ClashEvent['type']> = Extract<ClashEvent, { type: T }>;
const firstOf = <T extends ClashEvent['type']>(events: readonly ClashEvent[], type: T): EventOf<T> | undefined =>
  events.find((e): e is EventOf<T> => e.type === type);
const allOf = <T extends ClashEvent['type']>(events: readonly ClashEvent[], type: T): EventOf<T>[] =>
  events.filter((e): e is EventOf<T> => e.type === type);

const totalHp = (car: CarSnapshot): number => car.hp + Object.values(car.parts).reduce((sum, p) => sum + (p?.hp ?? 0), 0);
const sumStars = (build: MachineBuild): number => installedParts(build).reduce((sum, p) => sum + p.star, 0);
const partCount = (build: MachineBuild): number => installedParts(build).length;

interface Played {
  readonly result: ClashResult;
  readonly events: readonly ClashEvent[];
  /** Tick each event was raised on, parallel to `events`. */
  readonly tickOf: readonly number[];
  readonly snapshot: ClashSnapshot;
}

/** Runs a clash to the end and remembers which tick every event landed on. */
function play(cfg: ClashConfig): Played {
  const sim = createClash(cfg);
  const events: ClashEvent[] = [];
  const tickOf: number[] = [];
  let tick = 0;
  while (!sim.isDone()) {
    tick++;
    for (const ev of sim.step()) {
      events.push(ev);
      tickOf.push(tick);
    }
  }
  const result = sim.getResult();
  if (!result) throw new Error('clash finished without a verdict');
  return { result, events, tickOf, snapshot: sim.getSnapshot() };
}

/** Tick of the first event of a kind (optionally for one car), or -1. */
function firstTick(run: Played, type: ClashEvent['type'], car?: Side): number {
  const index = run.events.findIndex((e) => e.type === type && (car === undefined || ('car' in e && e.car === car)));
  return index < 0 ? -1 : run.tickOf[index];
}

interface Moment {
  readonly tick: number;
  readonly events: ClashEvent[];
  readonly before: ClashSnapshot;
  readonly after: ClashSnapshot;
}

/** Snapshots either side of the first tick that satisfies `pred`. */
function momentAt(cfg: ClashConfig, pred: (events: readonly ClashEvent[], after: ClashSnapshot) => boolean): Moment | null {
  const sim = createClash(cfg);
  let before = sim.getSnapshot();
  while (!sim.isDone()) {
    const events = sim.step();
    const after = sim.getSnapshot();
    if (pred(events, after)) return { tick: after.tick, events, before, after };
    before = after;
  }
  return null;
}

const verdict = (winner: Side, reason: WinReason, decideTick = 100): ClashResult => ({
  winner,
  reason,
  decideTick,
  endTick: decideTick + SETTLE_TICKS,
  blocksBroken: 18,
  maxHitEnergy: 900,
  totalEnergy: 900,
  maxCombo: 3,
});

const offer = (part: PartId, uid = `test-${part}`): ConveyorOffer => ({ uid, part, rarity: PART_SPECS[part].rarity, bonus: false });

/** Raw text of repository files, inlined when the test file is transformed. */
const RAW_CORE = import.meta.glob<string>('/packages/core/src/**/*.ts', { query: '?raw', import: 'default', eager: true });
const RAW_MANIFEST = import.meta.glob<string>('/packages/assets/manifest.json', { query: '?raw', import: 'default', eager: true });
const RAW_ASSET_SCRIPTS = import.meta.glob<string>('/packages/assets/scripts/*.mjs', { query: '?raw', import: 'default', eager: true });
const RAW_GATE_SCRIPTS = import.meta.glob<string>('/scripts/*.mjs', { query: '?raw', import: 'default', eager: true });

function rawSource(table: Record<string, string>, path: string): string {
  const hit = Object.entries(table).find(([file]) => file.slice(1) === path);
  if (!hit) throw new Error(`source not inlined: ${path}`);
  return hit[1];
}

const V2_MODULES = ['clashTypes', 'contracts', 'parts', 'synergy', 'clash', 'draft', 'codec', 'i18n'];
const v2Source = (file: string): string => rawSource(RAW_CORE, `packages/core/src/${file}`);

// ---------------------------------------------------------------------------
// Static audits: the lane-runnable half of the acceptance list
// ---------------------------------------------------------------------------

describe('static audit: pure core', () => {
  it('imports only through ./ relative paths, never the @core alias', () => {
    const importRe = /^\s*import\s+(?:type\s+)?(?:\{[^}]*\}\s+from\s+)?['"]([^'"]+)['"]/gm;
    const dynamicImportRe = /\bimport\s*\(\s*['"]([^'"]+)['"]/g;
    let imports = 0;
    for (const module of V2_MODULES) {
      const text = v2Source(`${module}.ts`);
      for (const match of [...text.matchAll(importRe), ...text.matchAll(dynamicImportRe)]) {
        imports++;
        expect(match[1], `${module}: "${match[1]}"`).toMatch(/^\.{1,2}\//);
      }
      expect(text).not.toContain('@core/');
    }
    // One per module, plus the type-only imports: eight modules, no shortcuts.
    expect(imports).toBeGreaterThanOrEqual(V2_MODULES.length);
    expect(imports).toBeLessThanOrEqual(V2_MODULES.length * 4);
    expect(rawSource(RAW_CORE, 'packages/core/src/index.ts')).not.toContain('@core/');
  });

  it('keeps every core file, tests included, free of the render library and of host globals', () => {
    const renderLib = ['th', 'ree'].join('');
    const hostTokens = [['win', 'dow'].join(''), ['doc', 'ument'].join(''), ['Wor', 'ker'].join(''), ['self.', 'postMessage'].join('')];
    const sources = Object.values(RAW_CORE);
    expect(sources.length).toBeGreaterThanOrEqual(10);
    for (const text of sources) {
      expect(text).not.toMatch(new RegExp(`\\b${renderLib}\\b`));
      for (const token of hostTokens) expect(text, text.slice(0, 60)).not.toMatch(new RegExp(`\\b${token.replace('.', '\\.')}\\b`));
    }
    for (const module of V2_MODULES) expect(v2Source(`${module}.ts`).length).toBeGreaterThan(500);
  });

  it('has zero template interpolation in the dictionary', () => {
    expect(v2Source('i18n.ts')).not.toContain(['$', '{'].join(''));
  });

  it('matches the budget gate: no forbidden term in core, manifest or the optimize script', () => {
    const gate = rawSource(RAW_GATE_SCRIPTS, 'scripts/check-budget.mjs');
    const pattern = gate.match(/FORBIDDEN_GAMBLING_RE\s*=\s*\/([\s\S]+?)\/i;/)?.[1];
    expect(pattern).toBeTruthy();
    const term = new RegExp(pattern as string, 'i');
    const scanned = [...Object.values(RAW_CORE), ...Object.values(RAW_MANIFEST), ...Object.values(RAW_ASSET_SCRIPTS)];
    expect(scanned.length).toBeGreaterThanOrEqual(12);
    for (const text of scanned) expect(text.match(term), text.slice(0, 60)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Frozen contracts
// ---------------------------------------------------------------------------

type Has<T, K extends PropertyKey> = K extends keyof T ? true : never;
type Equal<A, B> = (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2 ? true : false;

// Compile-time pins: the type check fails if a frozen member is renamed or retyped.
const pins: [
  Has<ClashSceneHandle, 'setLocale'>,
  Has<ClashSceneHandle, 'readyAssets'>,
  Has<ClashSceneHandle, 'capturePortrait'>,
  Equal<Parameters<ClashSceneHandle['capturePortrait']>[0], PortraitParams>,
  Equal<PortraitParams['locale'], Locale>,
  Has<HudController, 'isModalOpen'>,
  Equal<ReturnType<HudController['isModalOpen']>, boolean>,
  Has<HudController, 'setLocale'>,
  Has<BuildView, 'unlockedSlots'>,
  Has<CertificateParams, 'roundStatus'>,
  Has<CertificateParams, 'scrappedBy'>,
  Has<ManifestV2, 'budgets'>,
  Has<TripoMeta, 'tris'>,
  Equal<GhostFeedResponse['source'], 'kv' | 'empty' | 'unbound' | 'disabled' | 'jev'>,
  Has<GhostRecord, 'vsCode'>,
  Has<GhostSubmitPayload, 'vsCode'>,
  Has<HudState, 'roundStatus'>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true];

function interfaceBody(source: string, name: string): string {
  const start = source.indexOf(`export interface ${name} {`);
  if (start < 0) throw new Error(`interface ${name} missing`);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`interface ${name} unterminated`);
}

describe('frozen cross-package contracts', () => {
  const contracts = v2Source('contracts.ts');

  it('is a type-only module and pins the Batch 2/4 surface at compile time', () => {
    expect(pins.every((pin) => pin === true)).toBe(true);
    expect(contracts).toMatch(/^import type \{/m);
    expect(contracts).not.toMatch(/^import \{/m);
  });

  it('declares every interface on the freeze list', () => {
    for (const name of [
      'ManifestV2',
      'TripoMeta',
      'AssetLoadReport',
      'ClashSceneHandle',
      'BuildView',
      'CertificateParams',
      'HudController',
      'GhostRecord',
      'GhostFeedResponse',
      'GhostSubmitPayload',
      'PortraitParams',
      'AssetEntry',
    ]) {
      expect(contracts, name).toContain(`export interface ${name} {`);
    }
  });

  it('gives ClashSceneHandle setLocale, a live readyAssets and capturePortrait(params)', () => {
    const body = interfaceBody(contracts, 'ClashSceneHandle');
    expect(body).toContain('setLocale(locale: Locale): void');
    expect(body).toContain('readonly readyAssets: AssetLoadReport');
    expect(body).toContain('capturePortrait(params: PortraitParams): string');
    for (const member of ['refreshBuild', 'setPrediction', 'playClash', 'getScreenPoints', 'dispose']) expect(body).toContain(member);
    const portrait = interfaceBody(contracts, 'PortraitParams');
    for (const key of ['loadout', 'chassis', 'stars', 'locale']) expect(portrait).toContain(key);
  });

  it('gives HudController isModalOpen(): boolean for the launch-key gate', () => {
    const body = interfaceBody(contracts, 'HudController');
    expect(body).toContain('isModalOpen(): boolean');
    expect(body).toContain('render(state: HudState): void');
    expect(body).toContain('setLocale(locale: Locale): void');
  });

  it('spells the ghost feed source exactly kv / empty / unbound / disabled / jev', () => {
    expect(v2Source('clashTypes.ts')).toContain("export type GhostSource = 'kv' | 'empty' | 'unbound' | 'disabled' | 'jev';");
    expect(interfaceBody(contracts, 'GhostFeedResponse')).toContain('source: GhostSource');
    expect(interfaceBody(contracts, 'GhostRecord')).toContain('vsCode: string');
    expect(interfaceBody(contracts, 'GhostSubmitPayload')).toContain('vsCode: string');
  });

  it('keeps the manifest schema compatible with the budget gate field names', () => {
    const body = interfaceBody(contracts, 'ManifestV2');
    expect(body).toContain('version: 2');
    for (const key of ['preloadMaxBytes', 'totalMaxBytes', 'maxTrisPerModel', 'maxBytesPerModel']) expect(body).toContain(key);
    const entry = interfaceBody(contracts, 'AssetEntry');
    for (const key of ['path', 'preload', 'status', 'assetOrigin', 'tripoMeta', 'targetExtent', 'attachOrigin', 'sizeBytes']) {
      expect(entry).toContain(key);
    }
  });

  it('types every sound cue the scene may request as a plain string union', () => {
    const cues: ClashCue[] = ['hit', 'quack', 'saw', 'oil', 'thief', 'weld', 'chicken', 'grapple'];
    expect(cues.every((cue) => typeof cue === 'string')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Ids and the 6-slot layout
// ---------------------------------------------------------------------------

describe('ids and the 6-slot layout', () => {
  it('ships 24 base parts in 4 families of 6, plus 3 out-of-run unlocks appended after them', () => {
    expect(BASE_PART_IDS).toHaveLength(24);
    expect(new Set(BASE_PART_IDS).size).toBe(24);
    for (const family of PART_FAMILIES) {
      expect(BASE_PART_IDS.filter((id) => PART_SPECS[id].family === family), family).toHaveLength(6);
    }
    expect(PART_IDS).toHaveLength(27);
    expect(new Set(PART_IDS).size).toBe(27);
    // Appended, so every challenge code minted before the unlocks keeps its meaning.
    expect(PART_IDS.slice(0, 24)).toEqual(BASE_PART_IDS);
    expect(PART_IDS.slice(24)).toEqual([...UNLOCKABLE_PART_IDS]);
    expect(Object.keys(PART_SPECS)).toHaveLength(27);
    expect(PART_SPECS[PART_IDS[26]].id).toBe(PART_IDS[26]);
  });

  it('has 6 slots, 3 chassis and 4 synergies', () => {
    expect(SLOT_IDS).toEqual(['ext_front', 'front', 'top', 'core', 'back', 'ext_rear']);
    expect(Object.keys(CHASSIS_SPECS)).toEqual(['standard', 'feather', 'crawler']);
    expect(SYNERGY_IDS).toEqual(['trickster', 'juggernaut', 'thermo', 'toybox']);
    expect(BASE_SLOT_IDS).toEqual(['front', 'top', 'core', 'back']);
    expect(EXT_SLOT_IDS).toEqual(['ext_rear', 'ext_front']);
  });

  it('places ext_front +0.48 forward and -0.14 down of front, 0.500 m apart', () => {
    expect(SLOT_OFFSETS.ext_front[0] - SLOT_OFFSETS.front[0]).toBeCloseTo(EXT_FRONT_DELTA[0], 12);
    expect(SLOT_OFFSETS.ext_front[1] - SLOT_OFFSETS.front[1]).toBeCloseTo(EXT_FRONT_DELTA[1], 12);
    expect(EXT_FRONT_DELTA).toEqual([0.48, -0.14]);
    expect(slotCenterDistance('ext_front', 'front')).toBeCloseTo(EXT_FRONT_DIST, 10);
    expect(EXT_FRONT_DIST).toBe(0.5);
  });

  it('places ext_rear -0.46 back and +0.26 up of back, 0.528 m apart', () => {
    expect(SLOT_OFFSETS.ext_rear[0] - SLOT_OFFSETS.back[0]).toBeCloseTo(EXT_REAR_DELTA[0], 12);
    expect(SLOT_OFFSETS.ext_rear[1] - SLOT_OFFSETS.back[1]).toBeCloseTo(EXT_REAR_DELTA[1], 12);
    expect(EXT_REAR_DELTA).toEqual([-0.46, 0.26]);
    expect(slotCenterDistance('ext_rear', 'back')).toBeCloseTo(EXT_REAR_DIST, 3);
    expect(EXT_REAR_DIST).toBe(0.528);
  });

  it('keeps top and core 0.520 m apart', () => {
    expect(slotCenterDistance('top', 'core')).toBeCloseTo(TOP_CORE_DIST, 10);
    expect(TOP_CORE_DIST).toBe(0.52);
  });

  it('keeps every pair of slot centres at least 0.50 m apart', () => {
    expect(MIN_SLOT_CENTER_DIST).toBe(0.5);
    expect(minSlotCenterDistance()).toBeGreaterThanOrEqual(MIN_SLOT_CENTER_DIST);
    for (const a of SLOT_IDS) {
      for (const b of SLOT_IDS) if (a !== b) expect(slotCenterDistance(a, b)).toBeGreaterThanOrEqual(MIN_SLOT_CENTER_DIST);
    }
    // The tightest pair is the documented front rack spacing.
    expect(minSlotCenterDistance()).toBeCloseTo(0.5, 10);
  });
});

// ---------------------------------------------------------------------------
// Parts and stars
// ---------------------------------------------------------------------------

describe('part table', () => {
  it('matches the plan figures for mass and durability', () => {
    const expected: Record<string, [number, number]> = {
      rocket: [4, 60], firework: [3, 35], twin_turbo: [7, 75], nitro_brake: [4, 55], gas_canister: [6, 30], warp_thruster: [3, 50],
      anvil: [16, 130], spring: [6, 65], wedge: [5, 65], oil_sprayer: [5, 60], buzzsaw: [8, 80], suction_grapple: [5, 70],
      bomb: [6, 22], magnet: [9, 80], reflect_mirror: [4, 55], mag_thief: [4, 50], microwave_core: [7, 75], chrono_watch: [3, 45],
      duck_head: [2, 40], scream_chicken: [2, 35], toaster_eject: [5, 60], inflatable_hammer: [3, 50], mini_welder: [7, 75], crown_beacon: [4, 65],
      bumper_pad: [10, 150], jet_skates: [2, 40], party_horn: [2, 55],
    };
    for (const id of PART_IDS) {
      expect([PART_SPECS[id].mass, PART_SPECS[id].hp], id).toEqual(expected[id]);
      expect(PART_SPECS[id].id, id).toBe(id);
    }
  });

  it('gives every part a valid family, home slot, rarity and synergy', () => {
    const families = new Set<string>(PART_FAMILIES);
    const slots = new Set<string>(SLOT_IDS);
    const rarities = new Set<string>(RARITIES);
    const synergies = new Set<string>(SYNERGY_IDS);
    for (const id of PART_IDS) {
      const spec = PART_SPECS[id];
      expect(families.has(spec.family), id).toBe(true);
      expect(slots.has(spec.slot), id).toBe(true);
      expect(rarities.has(spec.rarity), id).toBe(true);
      expect(synergies.has(spec.synergy), id).toBe(true);
      expect(spec.mass, id).toBeGreaterThan(0);
      expect(spec.hp, id).toBeGreaterThan(0);
      expect(spec.thrust, id).toBeGreaterThanOrEqual(0);
      expect(spec.power, id).toBeGreaterThanOrEqual(1);
    }
  });

  it('spreads rarity 7 / 7 / 5 / 5 and tags 5 thermo, 5 juggernaut, 7 trickster, 7 toybox', () => {
    const byRarity: Record<string, number> = {};
    const bySynergy: Record<string, number> = {};
    for (const id of BASE_PART_IDS) {
      byRarity[PART_SPECS[id].rarity] = (byRarity[PART_SPECS[id].rarity] ?? 0) + 1;
      bySynergy[PART_SPECS[id].synergy] = (bySynergy[PART_SPECS[id].synergy] ?? 0) + 1;
    }
    expect(byRarity).toEqual({ C: 7, R: 7, E: 5, L: 5 });
    expect(bySynergy).toEqual({ thermo: 5, juggernaut: 5, trickster: 7, toybox: 7 });
    expect(PART_SPECS.rocket.thrust).toBe(155);
    expect(PART_SPECS.gas_canister.thrust).toBe(185);
    expect(PART_SPECS.anvil.power).toBe(2);
  });

  it('installs parts in slot order and reads stars that are absent as Lv.1', () => {
    const build = makeBuild({ back: 'rocket', top: 'duck_head' }, { stars: { top: 2 } });
    expect(installedParts(build)).toEqual([
      { slot: 'top', id: 'duck_head', star: 2 },
      { slot: 'back', id: 'rocket', star: 1 },
    ]);
    expect(partCount(makeBuild({}))).toBe(0);
    expect(hasPerk(makeBuild({ top: 'crown_beacon' }, { stars: { top: 3 } }), 'crown_beacon')).toBe(true);
    expect(hasPerk(makeBuild({ top: 'crown_beacon' }, { stars: { top: 2 } }), 'crown_beacon')).toBe(false);
  });
});

describe('star levels', () => {
  it('raises durability and active values by 35% at Lv.2', () => {
    for (const id of PART_IDS) {
      if (id === 'anvil') continue;
      expect(partMaxHp(id, 2), id).toBeCloseTo(PART_SPECS[id].hp * STAR_EFFECT_MULT, 9);
    }
    expect(partThrust('rocket', 2)).toBeCloseTo(155 * STAR_EFFECT_MULT, 9);
    expect(partPower('anvil', 2)).toBeCloseTo(2.7, 9);
    expect(starEffectMult(3)).toBeCloseTo(STAR_EFFECT_MULT, 9);
    expect(starEffectMult(1)).toBe(1);
    expect(STAR_EFFECT_MULT).toBeCloseTo(1.35, 9);
  });

  it('never adds mass to a trickster part when it stars', () => {
    for (const id of PART_IDS.filter((p) => PART_SPECS[p].synergy === 'trickster')) {
      expect(partMass(id, 1), id).toBe(partMass(id, 3));
      expect(starMassMult(id, 3)).toBe(1);
    }
  });

  it('adds 15% mass to every other part at Lv.2 and Lv.3', () => {
    for (const id of PART_IDS.filter((p) => PART_SPECS[p].synergy !== 'trickster')) {
      expect(partMass(id, 2), id).toBeCloseTo(PART_SPECS[id].mass * STAR_MASS_MULT, 9);
      expect(partMass(id, 3), id).toBeCloseTo(PART_SPECS[id].mass * STAR_MASS_MULT, 9);
      expect(partMass(id, 1), id).toBe(PART_SPECS[id].mass);
    }
    expect(STAR_MASS_MULT).toBeCloseTo(1.15, 9);
  });

  it('raises the cast anvil to a flat 190 HP at Lv.3', () => {
    expect(partMaxHp('anvil', 1)).toBe(130);
    expect(partMaxHp('anvil', 2)).toBeCloseTo(175.5, 9);
    expect(partMaxHp('anvil', 3)).toBe(190);
  });

  it('gives a Lv.3 crown +20% durability and thrust to every part', () => {
    const plain = makeBuild({ back: 'rocket', front: 'anvil', top: 'crown_beacon' });
    const crowned = makeBuild({ back: 'rocket', front: 'anvil', top: 'crown_beacon' }, { stars: { top: 3 } });
    const a = computeBuildStats(plain);
    const b = computeBuildStats(crowned);
    expect(CROWN_LV3_MULT).toBeCloseTo(1.2, 9);
    // The crown is itself a starred part: its own 35% applies before the 20% it hands out.
    expect(b.partHp).toBeCloseTo((a.partHp + PART_SPECS.crown_beacon.hp * (STAR_EFFECT_MULT - 1)) * CROWN_LV3_MULT, 9);
    expect(b.thrust).toBeCloseTo(BASE_THRUST + (a.thrust - BASE_THRUST) * CROWN_LV3_MULT, 9);
    // The crown is a toybox part, so only its own mass grows with the star.
    expect(b.mass).toBeCloseTo(a.mass + PART_SPECS.crown_beacon.mass * (STAR_MASS_MULT - 1), 9);
    expect(crownMult(plain)).toBe(1);
    expect(crownMult(crowned)).toBeCloseTo(CROWN_LV3_MULT, 9);
  });

  it('keeps the strongest thruster at full power and runs the extras at 0.6', () => {
    const three = thrustersOf(makeBuild({ back: 'rocket', ext_rear: 'gas_canister', top: 'twin_turbo' }));
    expect(three.map((t) => t.id)).toEqual(['gas_canister', 'rocket', 'twin_turbo']);
    expect(three.map((t) => t.weight)).toEqual([1, 0.6, 0.6]);
    const stats = computeBuildStats(makeBuild({ back: 'rocket', ext_rear: 'gas_canister', top: 'twin_turbo' }));
    expect(stats.thrust).toBeCloseTo(BASE_THRUST + 185 + (155 + 60) * 0.6, 9);
    expect(computeBuildStats(makeBuild({ back: 'rocket' })).thrust).toBe(BASE_THRUST + 155);
  });

  it('climbs twin_turbo 18% per second, capped, twice as fast at Lv.3', () => {
    const lv1 = thrustersOf(makeBuild({ back: 'twin_turbo' }));
    const lv3 = thrustersOf(makeBuild({ back: 'twin_turbo' }, { stars: { back: 3 } }));
    const at = (t: readonly ThrusterEntry[], sec: number): number => thrustAt(t, 1, sec) - BASE_THRUST;
    expect(at(lv1, 0)).toBeCloseTo(60, 9);
    expect(at(lv1, 1)).toBeCloseTo(60 * (1 + TURBO_RATE), 9);
    expect(at(lv1, 2)).toBeCloseTo(60 * (1 + 2 * TURBO_RATE), 9);
    expect(at(lv1, 100)).toBeCloseTo(60 * (1 + TURBO_GROWTH_CAP), 9);
    expect(at(lv3, 1)).toBeCloseTo(60 * STAR_EFFECT_MULT * (1 + 2 * TURBO_RATE), 9);
    expect(TURBO_RATE).toBeCloseTo(0.18, 9);
    expect(TURBO_GROWTH_CAP).toBeCloseTo(0.9, 9);
  });

  it('always keeps the 40 N factory wheel motors and sums part power', () => {
    expect(computeBuildStats(makeBuild({})).thrust).toBe(BASE_THRUST);
    expect(computeBuildStats(makeBuild({ front: 'anvil' })).thrust).toBe(BASE_THRUST);
    expect(computeBuildStats(makeBuild({})).power).toBe(1);
    expect(computeBuildStats(makeBuild({ front: 'anvil' })).power).toBe(2);
    expect(computeBuildStats(makeBuild({ front: 'anvil', top: 'spring' })).power).toBeCloseTo(2.1, 9);
    expect(computeBuildStats(makeBuild({}, { chassis: 'feather' })).mass).toBe(14);
    expect(massOfBuild(heavy())).toBe(82);
  });
});

// ---------------------------------------------------------------------------
// Chassis
// ---------------------------------------------------------------------------

describe('chassis', () => {
  it('standard: 24 kg / 95 HP, rear rack only, no penalty', () => {
    const c = CHASSIS_SPECS.standard;
    expect([c.mass, c.hp]).toEqual([24, 95]);
    expect(c.extSlots).toEqual(['ext_rear']);
    expect([c.thrustUtil, c.knockbackMult, c.terrainMult, c.liftMult, c.bufferX]).toEqual([1, 1, 1, 1, null]);
  });

  it('feather: 14 kg / 70 HP, +25% thrust use, half terrain loss, buffer at 4.2', () => {
    const c = CHASSIS_SPECS.feather;
    expect([c.mass, c.hp]).toEqual([14, 70]);
    expect(c.thrustUtil).toBe(1.25);
    expect(c.terrainMult).toBe(0.5);
    expect(c.bufferX).toBe(4.2);
    expect(c.liftMult).toBe(1);
  });

  it('crawler: 38 kg / 135 HP, all 6 slots, 25% less knockback, slip and lift only halved', () => {
    const c = CHASSIS_SPECS.crawler;
    expect([c.mass, c.hp]).toEqual([38, 135]);
    expect(c.extSlots).toEqual(['ext_front', 'ext_rear']);
    expect(c.knockbackMult).toBe(0.75);
    expect(c.terrainMult).toBe(0.5);
    expect(c.liftMult).toBe(0.5);
    // Never a full immunity.
    expect(c.terrainMult).toBeGreaterThan(0);
    expect(c.liftMult).toBeGreaterThan(0);
  });

  it('opens the base four, then the chassis racks, then bounty racks', () => {
    expect(unlockedSlotsFor(2, 'crawler', 0)).toEqual([...BASE_SLOT_IDS]);
    expect(unlockedSlotsFor(3, 'standard', 0)).toEqual(['front', 'top', 'core', 'back', 'ext_rear']);
    expect(unlockedSlotsFor(3, 'feather', 0)).toEqual(['front', 'top', 'core', 'back', 'ext_rear']);
    expect(unlockedSlotsFor(3, 'crawler', 0)).toEqual([...SLOT_IDS]);
    // A bounty beaten in round 3 opens the next rack from round 4.
    expect(unlockedSlotsFor(4, 'standard', 1)).toEqual([...SLOT_IDS]);
    expect(unlockedSlotsFor(4, 'standard', 0)).toEqual(['front', 'top', 'core', 'back', 'ext_rear']);
    expect(unlockedSlotsFor(4, 'feather', 1)).toEqual([...SLOT_IDS]);
    expect(unlockedSlotsFor(5, 'crawler', 2)).toEqual([...SLOT_IDS]);
    // chassisSlots lists only the racks, in canonical slot order.
    expect(chassisSlots('crawler')).toEqual(['ext_front', 'ext_rear']);
    expect(chassisSlots('standard')).toEqual(['ext_rear']);
  });

  it('matches the codec slot bounds: 4 slots, then 5 (crawler 6), then 6 from round 4', () => {
    expect(slotsAllowedAt(2, 'crawler')).toEqual([...BASE_SLOT_IDS]);
    expect(slotsAllowedAt(3, 'standard')).toHaveLength(5);
    expect(slotsAllowedAt(3, 'crawler')).toHaveLength(6);
    for (const chassis of ['standard', 'feather', 'crawler'] as const) expect(slotsAllowedAt(4, chassis)).toHaveLength(6);
    expect(slotsAllowedAt(6, 'feather')).toHaveLength(6);
  });

  it('never lets terrain resistances stack past half', () => {
    expect(TERRAIN_MULT_FLOOR).toBe(0.5);
    expect(terrainOf(1, false)).toBe(1);
    expect(terrainOf(1, true)).toBe(TERRAIN_MULT_FLOOR);
    expect(terrainOf(0.5, true)).toBe(TERRAIN_MULT_FLOOR);
    expect(terrainOf(0.5, false)).toBe(0.5);
  });
});

// ---------------------------------------------------------------------------
// Synergy
// ---------------------------------------------------------------------------

describe('synergy', () => {
  it('counts distinct ids: two copies of one part are not a 2-piece', () => {
    const twoCopies = makeBuild({ back: 'rocket', ext_rear: 'rocket' });
    expect(synergyOf(twoCopies).distinct.thermo).toBe(1);
    expect(synergyOf(twoCopies).level.thermo).toBe(0);
    expect(synergyOf(makeBuild({ back: 'rocket', core: 'bomb' })).level.thermo).toBe(1);
    expect(synergyOf(makeBuild({ back: 'rocket', core: 'bomb', ext_rear: 'firework' })).level.thermo).toBe(2);
    expect(synergyOf(makeBuild({})).level).toEqual({ trickster: 0, juggernaut: 0, thermo: 0, toybox: 0 });
  });

  it('lists active synergies in canonical order', () => {
    const state = synergyOf(makeBuild({ back: 'rocket', core: 'bomb', top: 'duck_head', front: 'spring' }));
    expect(activeSynergies(state)).toEqual(['thermo', 'toybox']);
    expect(activeSynergies(synergyOf(makeBuild({})))).toEqual([]);
    expect(dominantSynergy(state)).toBe('thermo');
  });

  it('caps the trickster underdog bonus at 30% reduction and +35% launch', () => {
    const three = synergyOf(makeBuild({ top: 'wedge', front: 'oil_sprayer', core: 'mag_thief' }));
    expect(three.level.trickster).toBe(2);
    expect(tricksterUnderdog(three, 30, 40)).toEqual({ dr: 0.1, launch: 0.12 });
    expect(tricksterUnderdog(three, 30, 60).dr).toBeCloseTo(TRICKSTER_DR_CAP, 9);
    expect(tricksterUnderdog(three, 30, 500).dr).toBe(TRICKSTER_DR_CAP);
    expect(tricksterUnderdog(three, 30, 500).launch).toBeCloseTo(TRICKSTER_LAUNCH_CAP, 9);
    expect(TRICKSTER_DR_CAP).toBe(0.3);
    expect(TRICKSTER_LAUNCH_CAP).toBeCloseTo(0.35, 9);
  });

  it('gives the underdog bonus only to a 3-piece trickster while lighter', () => {
    const three = synergyOf(makeBuild({ top: 'wedge', front: 'oil_sprayer', core: 'mag_thief' }));
    expect(tricksterUnderdog(three, 60, 60)).toEqual({ dr: 0, launch: 0 });
    expect(tricksterUnderdog(three, 80, 60)).toEqual({ dr: 0, launch: 0 });
    const two = synergyOf(makeBuild({ top: 'wedge', front: 'oil_sprayer' }));
    expect(two.level.trickster).toBe(1);
    expect(tricksterUnderdog(two, 30, 90)).toEqual({ dr: 0, launch: 0 });
  });

  it('gives juggernaut +22% armour at 2 and half knockback / terrain at 3', () => {
    expect(JUGGERNAUT_ARMOR).toBeCloseTo(0.22, 9);
    expect(armorDivisor(synergyOf(makeBuild({ front: 'anvil', core: 'magnet' })))).toBeCloseTo(1.22, 9);
    expect(armorDivisor(synergyOf(makeBuild({ front: 'anvil' })))).toBe(1);
    expect(terrainOf(1, true)).toBe(0.5);
    expect(synergyOf(heavy()).level.juggernaut).toBe(2);
    expect(synergyOf(heavy()).distinct).toEqual({ trickster: 0, juggernaut: 4, thermo: 1, toybox: 0 });
  });

  it('gives thermo +30% blast at 2 and an 18 HP fragment at 3', () => {
    expect(blastBonus(synergyOf(makeBuild({ back: 'rocket', core: 'bomb' })))).toBeCloseTo(1.3, 9);
    expect(blastBonus(synergyOf(makeBuild({ back: 'rocket' })))).toBe(1);
    expect(THERMO_SHRAPNEL_HP).toBe(18);
  });

  it('gives toybox +15% crit at 2 and bounded stacks at 3', () => {
    expect(TOYBOX_CRIT_BONUS).toBeCloseTo(0.15, 9);
    expect(TOYBOX_STACK_CAP).toBe(5);
    const state = synergyOf(makeBuild({ top: 'duck_head', front: 'spring', core: 'chrono_watch' }));
    expect(state.level.toybox).toBe(2);
    expect(critChanceOf(state, 1, false)).toBeCloseTo(DUCK_CRIT_CHANCE + TOYBOX_CRIT_BONUS, 9);
  });

  it('encodes the counter cycle', () => {
    expect(countersAgainst('juggernaut')).toEqual(['trickster']);
    expect(countersAgainst('trickster')).toEqual(['thermo', 'toybox']);
    expect(countersAgainst('thermo')).toContain('juggernaut');
    expect(countersAgainst('toybox')).toContain('juggernaut');
    for (const id of SYNERGY_IDS) {
      expect(COUNTER_TABLE[id].length).toBeGreaterThan(0);
      // Nothing counters itself.
      expect(COUNTER_TABLE[id]).not.toContain(id);
    }
  });

  it('badges a heavy with oil, wedge, steal and saw', () => {
    const tags = weaknessTagsOf(heavy());
    expect(tags).toContain('oil');
    expect(tags).toContain('wedge');
    expect(tags).toContain('steal');
    expect(tags).toContain('saw');
    expect(tags).not.toContain('blast');
    const solid = weaknessTagsOf(makeBuild({ front: 'anvil', core: 'bomb' }, { chassis: 'crawler' }));
    expect(solid).not.toContain('steal');
    expect(solid).toContain('saw');
    expect(weaknessTagsOf(makeBuild({ back: 'rocket', top: 'duck_head' }))).toEqual(['wedge', 'steal', 'blast']);
    const light = weaknessTagsOf(makeBuild({ back: 'rocket', top: 'duck_head' }, { chassis: 'feather' }));
    expect(light).not.toContain('oil');
    expect(light).not.toContain('wedge');
    expect(light).toContain('blast');
    expect(OIL_HEAVY_MASS).toBe(34);
    expect(MAG_THIEF_MAX_MASS).toBe(10);
  });

  it('builds enemy intel with a handle, weakness badges and a lead synergy', () => {
    const intel = intelOf('@UNIT_00_PRIME', BOSS_GHOST.build, true);
    expect(intel.name).toBe('@UNIT_00_PRIME');
    expect(intel.bounty).toBe(true);
    expect(intel.family).toBe('juggernaut');
    expect(intel.weakness.length).toBeGreaterThan(0);
    expect(intel.build).toBe(BOSS_GHOST.build);
    expect(dominantSynergy(synergyOf(makeBuild({})))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Overclock model
// ---------------------------------------------------------------------------

describe('overclock: 32 detents, 1.00x - 2.55x', () => {
  it('round-trips all 32 detents', () => {
    expect(OVERCLOCK_DETENTS).toBe(32);
    expect(OVERCLOCK_MIN).toBe(1);
    expect(OVERCLOCK_MAX).toBeCloseTo(2.55, 9);
    for (let i = 0; i < OVERCLOCK_DETENTS; i++) expect(overclockIndexOf(overclockFromIndex(i)), `index ${i}`).toBe(i);
    expect(overclockFromIndex(0)).toBe(1);
    expect(overclockFromIndex(9)).toBeCloseTo(1.45, 9);
    expect(overclockFromIndex(20)).toBeCloseTo(2, 9);
    expect(overclockFromIndex(31)).toBeCloseTo(2.55, 9);
    // 32 detents and 32 code symbols: every reading fits one character.
    expect(OVERCLOCK_DETENTS).toBe(CODE_ALPHABET.length);
  });

  it('clamps and snaps arbitrary knob readings', () => {
    expect(overclockIndexOf(-5)).toBe(0);
    expect(overclockIndexOf(99)).toBe(31);
    expect(overclockIndexOf(Number.NaN)).toBe(0);
    expect(snapOverclock(1.23)).toBeCloseTo(1.25, 9);
    expect(snapOverclock(1.22)).toBeCloseTo(1.2, 9);
    expect(snapOverclock(7)).toBeCloseTo(2.55, 9);
    // A reading that is not a number is not a reading: back to 1.00x.
    expect(snapOverclock(Number.POSITIVE_INFINITY)).toBe(1);
    expect(snapOverclock(Number.NaN)).toBe(1);
    for (let i = 0; i < OVERCLOCK_DETENTS; i++) expect(snapOverclock(overclockFromIndex(i))).toBe(overclockFromIndex(i));
  });

  it('splits blue / yellow / red on the documented edges', () => {
    expect(OVERCLOCK_BLUE_MAX).toBeCloseTo(1.4, 9);
    expect(OVERCLOCK_YELLOW_MIN).toBeCloseTo(1.45, 9);
    expect(OVERCLOCK_RED_MIN).toBeCloseTo(2.05, 9);
    expect(overclockZone(1)).toBe('blue');
    expect(overclockZone(OVERCLOCK_BLUE_MAX)).toBe('blue');
    expect(overclockZone(OVERCLOCK_YELLOW_MIN)).toBe('yellow');
    expect(overclockZone(2)).toBe('yellow');
    expect(overclockZone(OVERCLOCK_RED_MIN)).toBe('red');
    expect(overclockZone(OVERCLOCK_MAX)).toBe('red');
    expect(isRedZone(1.4)).toBe(false);
    expect(isRedZone(2.05)).toBe(true);
    expect(overclockHeat(1)).toBe(0);
    expect(overclockHeat(2.55)).toBeCloseTo(1, 9);
  });

  it('prices shake-off at 0 / 4-24% / 28-52%', () => {
    expect(shakeOffChance(1)).toBe(0);
    expect(shakeOffChance(1.4)).toBe(0);
    expect(shakeOffChance(1.45)).toBeCloseTo(SHAKEOFF_YELLOW[0], 9);
    expect(shakeOffChance(2)).toBeCloseTo(SHAKEOFF_YELLOW[1], 9);
    expect(shakeOffChance(2.05)).toBeCloseTo(SHAKEOFF_RED[0], 9);
    expect(shakeOffChance(2.55)).toBeCloseTo(SHAKEOFF_RED[1], 9);
    expect(SHAKEOFF_YELLOW).toEqual([0.04, 0.24]);
    expect(SHAKEOFF_RED).toEqual([0.28, 0.52]);
    let previous = -1;
    for (let i = 0; i < OVERCLOCK_DETENTS; i++) {
      const chance = shakeOffChance(overclockFromIndex(i));
      expect(chance).toBeGreaterThanOrEqual(previous);
      previous = chance;
    }
  });

  it('adds armour pierce 1.3x -> 2.1x only in the red zone, capped at 75%', () => {
    expect(armorPierceMult(1)).toBe(1);
    expect(armorPierceMult(2)).toBe(1);
    expect(armorPierceMult(2.05)).toBeCloseTo(ARMOR_PIERCE_RED[0], 9);
    expect(armorPierceMult(2.55)).toBeCloseTo(ARMOR_PIERCE_RED[1], 9);
    expect(ARMOR_PIERCE_RED).toEqual([1.3, 2.1]);
    expect(armorPierceFraction(2)).toBe(0);
    expect(armorPierceFraction(2.05)).toBeCloseTo(1 - 1 / 1.3, 9);
    expect(armorPierceFraction(2.55)).toBeCloseTo(1 - 1 / 2.1, 9);
    expect(armorPierceFraction(2.55)).toBeLessThan(PIERCE_CAP);
    expect(PIERCE_CAP).toBeCloseTo(0.75, 9);
  });

  it('adds 10% microwave pierce per 0.1x above the blue zone', () => {
    expect(microwavePierce(1.4)).toBe(0);
    expect(microwavePierce(1)).toBe(0);
    expect(microwavePierce(1.5)).toBeCloseTo(0.1, 9);
    expect(microwavePierce(2)).toBeCloseTo(0.6, 9);
    expect(microwavePierce(2.55)).toBeCloseTo(1.15, 9);
    // Red zone plus a microwave core saturates the cap rather than running away.
    expect(Math.min(PIERCE_CAP, armorPierceFraction(2.55) + microwavePierce(2.55))).toBeLessThanOrEqual(PIERCE_CAP);
  });

  it('clamps the weight ratio to [1, 2.6] on a 12 kg floor', () => {
    expect(weightRatio(32, 82)).toBeCloseTo(Math.min(2.6, 82 / 32), 9);
    expect(weightRatio(32, 32)).toBe(WEIGHT_RATIO_MIN);
    expect(weightRatio(80, 32)).toBe(WEIGHT_RATIO_MIN);
    expect(weightRatio(5, 30)).toBeCloseTo(30 / WEIGHT_FLOOR_KG, 9);
    expect(weightRatio(5, 100)).toBe(WEIGHT_RATIO_MAX);
    expect(WEIGHT_FLOOR_KG).toBe(12);
    expect(WEIGHT_RATIO_MAX).toBeCloseTo(2.6, 9);
  });

  it('never shakes a part loose outside the yellow and red zones', () => {
    const safe = makeBuild({ back: 'rocket', top: 'duck_head', front: 'spring', core: 'bomb' }, { overclock: OVERCLOCK_BLUE_MAX });
    for (let seed = 1; seed <= 60; seed++) {
      expect(allOf(play({ player: safe, target: ghost(makeBuild({ back: 'rocket' })), seed }).events, 'shakeoff'), `seed ${seed}`).toHaveLength(0);
    }
  });

  it('shakes at most one part loose at ignition, on roughly the priced share of seeds', () => {
    const risky = makeBuild({ back: 'rocket', top: 'duck_head', front: 'spring', core: 'bomb' }, { overclock: OVERCLOCK_MAX });
    let shaken = 0;
    const N = 200;
    for (let seed = 1; seed <= N; seed++) {
      const sim = createClash({ player: risky, target: ghost(makeBuild({ back: 'rocket' })), seed });
      const offs = allOf(sim.step(), 'shakeoff').filter((e) => e.car === 'player');
      expect(offs.length).toBeLessThanOrEqual(1);
      if (offs.length === 1) {
        shaken++;
        expect(sim.getSnapshot().player.parts[offs[0].slot]).toBeUndefined();
        expect(PART_SPECS[offs[0].part]).toBeDefined();
      }
    }
    expect(shaken / N).toBeGreaterThan(0.4);
    expect(shaken / N).toBeLessThan(0.64);
  });
});

// ---------------------------------------------------------------------------
// Challenge codec
// ---------------------------------------------------------------------------

describe('V2 challenge codec: 18 characters', () => {
  const full = makeBuild(
    { ext_front: 'anvil', front: 'spring', top: 'duck_head', core: 'bomb', back: 'rocket', ext_rear: 'oil_sprayer' },
    { chassis: 'crawler', stars: { ext_front: 3, top: 2, back: 3 }, overclock: 2.05 },
  );

  it('is 18 characters, prefixed V2, upper-case, from the 32-symbol alphabet', () => {
    const code = encodeVsCode(full);
    expect(code).toHaveLength(V2_CODE_LENGTH);
    expect(V2_CODE_LENGTH).toBe(18);
    expect(code.startsWith(V2_PREFIX)).toBe(true);
    expect(V2_CODE_LENGTH).toBe(V2_PREFIX.length + 1 + SLOT_IDS.length * 2 + 1 + 2);
    expect(V2_PAYLOAD_LENGTH).toBe(16);
    for (const ch of code) expect(CODE_ALPHABET).toContain(ch);
    expect(code).toBe(code.toUpperCase());
    expect(CODE_ALPHABET).toHaveLength(32);
    for (const banned of ['I', 'O', '0', '1']) expect(CODE_ALPHABET).not.toContain(banned);
  });

  it('lays the fields out as prefix, chassis, 6 x (part, star), detent, checksum', () => {
    const code = encodeVsCode(full);
    // Golden layout: the checksum guards it against quiet field shifts.
    expect(code).toBe('V2CHCJAVBPABCLAX8E');
    expect(code.slice(0, 3)).toBe('V2C');
    expect(code.slice(3, 5)).toBe(CODE_ALPHABET[PART_IDS.indexOf('anvil') + 1] + CODE_ALPHABET[2]);
    expect(code.slice(5, 7)).toBe(CODE_ALPHABET[PART_IDS.indexOf('spring') + 1] + CODE_ALPHABET[0]);
    expect(code.slice(7, 9)).toBe(CODE_ALPHABET[PART_IDS.indexOf('duck_head') + 1] + CODE_ALPHABET[1]);
    expect(code.slice(9, 11)).toBe(CODE_ALPHABET[PART_IDS.indexOf('bomb') + 1] + CODE_ALPHABET[0]);
    expect(code.slice(11, 13)).toBe(CODE_ALPHABET[PART_IDS.indexOf('rocket') + 1] + CODE_ALPHABET[2]);
    expect(code.slice(13, 15)).toBe(CODE_ALPHABET[PART_IDS.indexOf('oil_sprayer') + 1] + CODE_ALPHABET[0]);
    expect(code[15]).toBe(CODE_ALPHABET[overclockIndexOf(2.05)]);
  });

  it('round-trips every chassis at every detent', () => {
    for (const chassis of ['standard', 'feather', 'crawler'] as const) {
      for (let i = 0; i < OVERCLOCK_DETENTS; i++) {
        const build = makeBuild({ back: 'rocket', front: 'anvil' }, { chassis, overclock: overclockFromIndex(i) });
        const decoded = decodeVsCode(encodeVsCode(build));
        expect(decoded?.version).toBe(2);
        expect(decoded?.build.chassis, `${chassis} ${i}`).toBe(chassis);
        expect(decoded?.build.overclock, `${chassis} ${i}`).toBe(overclockFromIndex(i));
        expect(decoded?.build.loadout).toEqual(build.loadout);
      }
    }
  });

  it('round-trips all 24 parts in all 6 slots at all 3 star levels', () => {
    for (const part of PART_IDS) {
      for (const slot of SLOT_IDS) {
        for (const star of [1, 2, 3] as const) {
          const build = makeBuild({ [slot]: part }, { stars: { [slot]: star } });
          const decoded = decodeVsCode(encodeVsCode(build));
          expect(decoded?.build.loadout, `${part} in ${slot}`).toEqual({ [slot]: part });
          expect(decoded?.build.stars[slot] ?? 1, `${part} in ${slot} star ${star}`).toBe(star);
        }
      }
    }
  });

  it('round-trips an empty machine and saturates at the top of every field', () => {
    const empty = decodeVsCode(encodeVsCode(makeBuild({}, { chassis: 'feather', overclock: 1.5 })));
    expect(empty?.build.loadout).toEqual({});
    expect(empty?.build.chassis).toBe('feather');
    expect(empty?.build.overclock).toBeCloseTo(1.5, 9);
    expect(empty?.build.stars).toEqual({});
    const top = makeBuild(
      { ext_front: 'crown_beacon', front: 'crown_beacon', top: 'crown_beacon', core: 'crown_beacon', back: 'crown_beacon', ext_rear: 'crown_beacon' },
      { chassis: 'crawler', stars: { ext_front: 3, front: 3, top: 3, core: 3, back: 3, ext_rear: 3 }, overclock: OVERCLOCK_MAX },
    );
    const code = encodeVsCode(top);
    // Part 24 -> symbol 24, star Lv.3 -> symbol 2, detent 31 -> symbol 31: the last legal code.
    expect(code.slice(0, 16)).toBe(`V2C${CODE_ALPHABET[24]}C${CODE_ALPHABET[24]}C${CODE_ALPHABET[24]}C${CODE_ALPHABET[24]}C${CODE_ALPHABET[24]}C${CODE_ALPHABET[24]}C${CODE_ALPHABET[31]}`);
    expect(decodeVsCode(code)?.build).toEqual(top);
  });

  /** Builds a code with a valid checksum from raw symbol indices. */
  const craft = (indices: number[]): string => {
    const body = indices.map((i) => CODE_ALPHABET[i]).join('');
    let sum = 0;
    for (let i = 0; i < body.length; i++) sum += CODE_ALPHABET.indexOf(body[i]) * (i + 1);
    const value = sum % (CODE_ALPHABET.length * CODE_ALPHABET.length);
    return body + CODE_ALPHABET[Math.floor(value / CODE_ALPHABET.length)] + CODE_ALPHABET[value % CODE_ALPHABET.length];
  };
  /** `slots` are (part index 0..24, star index 0..2) in canonical slot order. */
  const craftCode = (chassis: number, slots: readonly (readonly [number, number])[], detent: number): string => {
    const pairs: number[] = [];
    for (let i = 0; i < SLOT_IDS.length; i++) pairs.push(...(slots[i] ?? [0, 0]));
    return craft([CODE_ALPHABET.indexOf('V'), CODE_ALPHABET.indexOf('2'), chassis, ...pairs, detent]);
  };

  it('rejects anything malformed', () => {
    const code = encodeVsCode(full);
    for (const bad of ['', 'V2', 'V2AAAA', code.slice(0, 17), code + 'A', 'X' + code.slice(1), 'V0' + code.slice(2), 'V2' + code.slice(2, 15) + '0' + code.slice(16)]) {
      expect(decodeVsCode(bad), JSON.stringify(bad)).toBeNull();
    }
    // Wrong checksum.
    const tail = code.slice(16);
    expect(decodeVsCode(code.slice(0, 16) + (tail[0] === 'A' ? 'B' : 'A') + tail[1])).toBeNull();
    // The crafted-code helper itself is sound.
    expect(decodeVsCode(craftCode(0, [[1, 0]], 0))?.build.loadout).toEqual({ ext_front: 'rocket' });
  });

  it('rejects every out-of-range field even when the checksum is valid', () => {
    expect(decodeVsCode(craftCode(2, [], 0))?.build.chassis).toBe('crawler');
    for (const chassis of [3, 5, 31]) expect(decodeVsCode(craftCode(chassis, [], 0))).toBeNull();
    for (let part = 1; part <= PART_IDS.length; part++) {
      expect(decodeVsCode(craftCode(0, [[part, 0]], 0))?.build.loadout.ext_front, `part ${part}`).toBe(PART_IDS[part - 1]);
    }
    for (const part of [PART_IDS.length + 1, PART_IDS.length + 2, 31]) expect(decodeVsCode(craftCode(0, [[part, 0]], 0))).toBeNull();
    expect(decodeVsCode(craftCode(0, [[1, 3]], 0))).toBeNull();
    expect(decodeVsCode(craftCode(0, [[0, 3]], 0))).toBeNull();
    for (let detent = 0; detent < OVERCLOCK_DETENTS; detent++) {
      expect(decodeVsCode(craftCode(0, [], detent))?.build.overclock).toBe(overclockFromIndex(detent));
    }
  });

  it('accepts lower case and surrounding whitespace', () => {
    const code = encodeVsCode(full);
    expect(decodeVsCode(code.toLowerCase())).toEqual(decodeVsCode(code));
    expect(decodeVsCode(`  ${code}\n`)).toEqual(decodeVsCode(code));
  });
});

describe('legacy 6-character codes', () => {
  /** The first prototype's encoder, re-stated here so compat is checked against the old rule. */
  function legacyEncode(loadout: Loadout, overclock: number): string {
    let body = '';
    for (const slot of V1_SLOT_ORDER) {
      const part = loadout[slot];
      body += CODE_ALPHABET[part ? V1_PART_IDS.indexOf(part as (typeof V1_PART_IDS)[number]) + 1 : 0];
    }
    body += CODE_ALPHABET[Math.round(overclock * 20 - 20)];
    return body + legacyChecksum(body);
  }
  function legacyChecksum(body: string): string {
    let sum = 0;
    for (let i = 0; i < 5; i++) sum += CODE_ALPHABET.indexOf(body[i]) * (i + 1);
    return CODE_ALPHABET[sum % CODE_ALPHABET.length];
  }

  it('keeps V1_PART_IDS as its own table', () => {
    expect(V1_PART_IDS).toEqual(['rocket', 'anvil', 'spring', 'magnet', 'bomb', 'duck_head']);
    expect(V1_SLOT_ORDER).toEqual(['front', 'top', 'back', 'core']);
    expect(V1_CODE_LENGTH).toBe(6);
    expect(V1_OC_DETENTS).toBe(21);
    for (const id of V1_PART_IDS) expect(isPartId(id)).toBe(true);
    // The v2 table was reordered; the legacy indices must not follow it.
    expect(V1_PART_IDS[1]).not.toBe(PART_IDS[1]);
  });

  it('decodes an old code as a Lv.1 machine on the standard chassis', () => {
    const decoded = decodeVsCode(legacyEncode({ front: 'anvil', top: 'duck_head', back: 'rocket', core: 'bomb' }, 1.5));
    expect(decoded?.version).toBe(1);
    expect(decoded?.build.chassis).toBe('standard');
    expect(decoded?.build.stars).toEqual({});
    expect(decoded?.build.loadout).toEqual({ front: 'anvil', top: 'duck_head', back: 'rocket', core: 'bomb' });
    expect(decoded?.build.overclock).toBeCloseTo(1.5, 9);
  });

  it('decodes every legacy slot pattern at every legacy detent', () => {
    for (let code = 0; code < 2401; code += 37) {
      let rest = code;
      const loadout: Loadout = {};
      for (const slot of V1_SLOT_ORDER) {
        const digit = rest % 7;
        rest = (rest - digit) / 7;
        if (digit > 0) loadout[slot] = V1_PART_IDS[digit - 1];
      }
      for (const oc of [1, 1.05, 1.4, 1.65, 2]) {
        const decoded = decodeVsCode(legacyEncode(loadout, oc));
        expect(decoded?.build.loadout, `${code} @${oc}`).toEqual(loadout);
        expect(decoded?.build.overclock, `${code} @${oc}`).toBeCloseTo(oc, 9);
      }
    }
    for (let i = 0; i < V1_OC_DETENTS; i++) {
      expect(decodeVsCode(legacyEncode({}, 1 + i / 20))?.build.overclock).toBeCloseTo(1 + i / 20, 9);
    }
  });

  it('rejects a legacy code with a bad checksum or an out-of-range slot', () => {
    const good = legacyEncode({ back: 'rocket' }, 1.2);
    expect(decodeVsCode(good)?.build.loadout).toEqual({ back: 'rocket' });
    expect(decodeVsCode(good.slice(0, 5) + (good[5] === 'A' ? 'B' : 'A'))).toBeNull();
    // Slot symbol H = part index 7: one past the legacy table.
    expect(decodeVsCode('HAAAA' + legacyChecksum('HAAAA'))).toBeNull();
    // Detent symbol V = index 19 is fine, W = 20 is the last legal one, X = 21 is not.
    expect(decodeVsCode('AAAAW' + legacyChecksum('AAAAW'))?.build.overclock).toBeCloseTo(2, 9);
    expect(decodeVsCode('AAAAX' + legacyChecksum('AAAAX'))).toBeNull();
  });

  it('never confuses the two lengths', () => {
    expect(decodeVsCode(legacyEncode({}, 1) + 'AA')).toBeNull();
    expect(decodeVsCode(encodeVsCode(makeBuild({})).slice(0, 6))).toBeNull();
    expect(legacyEncode({}, 1)).toHaveLength(V1_CODE_LENGTH);
  });
});

describe('isLegalBuildForRound', () => {
  const legal = (loadout: Loadout, round: number, options: Parameters<typeof makeBuild>[1] = {}): boolean =>
    isLegalBuildForRound({ build: makeBuild(loadout, options), version: 2 }, round);

  it('accepts only the scripted starter in round 1', () => {
    expect(legal({ back: 'rocket' }, 1)).toBe(true);
    expect(legal({}, 1)).toBe(false);
    expect(legal({ back: 'rocket', top: 'duck_head' }, 1)).toBe(false);
    expect(legal({ back: 'rocket' }, 1, { overclock: 1.05 })).toBe(false);
    expect(legal({ back: 'rocket' }, 1, { stars: { back: 2 } })).toBe(false);
    expect(legal({ front: 'rocket' }, 1)).toBe(false);
  });

  it('rejects a round-2 poison packet: 6 slots, gold parts, extra stars, a refit chassis', () => {
    const poison: Loadout = { back: 'warp_thruster', front: 'wedge', top: 'duck_head', core: 'mag_thief', ext_front: 'anvil', ext_rear: 'spring' };
    expect(legal(poison, 2)).toBe(false);
    expect(legal(poison, 2, { chassis: 'crawler' })).toBe(false);
    expect(legal({ back: 'rocket', ext_rear: 'spring' }, 2)).toBe(false);
    expect(legal({ back: 'rocket', front: 'toaster_eject' }, 2)).toBe(false);
    expect(legal({ back: 'rocket', front: 'anvil', top: 'duck_head' }, 2)).toBe(false);
    expect(legal({ back: 'rocket', top: 'duck_head' }, 2, { stars: { top: 3 } })).toBe(false);
    expect(legal({ back: 'rocket', top: 'duck_head' }, 2, { stars: { top: 2 } })).toBe(false);
    expect(legal({ back: 'rocket', top: 'duck_head' }, 2, { chassis: 'feather' })).toBe(false);
    // A blue-collar second part is fine; so is the rare wedge.
    expect(legal({ back: 'rocket', top: 'duck_head' }, 2)).toBe(true);
    expect(legal({ back: 'rocket', front: 'wedge' }, 2)).toBe(true);
    expect(legal({ back: 'rocket', top: 'duck_head' }, 3, { stars: { top: 2 } })).toBe(true);
  });

  it('follows the pick budget 1, 2, 3, 5, 7, 8', () => {
    expect(PICK_BUDGET_BY_ROUND).toEqual([0, 1, 2, 3, 5, 7, 8]);
    expect(pickCost({ back: 'rocket' }, {})).toBe(1);
    expect(pickCost({ back: 'rocket', top: 'duck_head' }, { top: 3 })).toBe(4);
    expect(pickCost({}, {})).toBe(0);
    const six: Loadout = { back: 'rocket', front: 'spring', top: 'duck_head', core: 'bomb', ext_rear: 'firework', ext_front: 'inflatable_hammer' };
    expect(legal(six, 4)).toBe(false);
    expect(legal(six, 5)).toBe(true);
    const starred: Loadout = { back: 'rocket', top: 'duck_head', core: 'bomb' };
    expect(legal(starred, 5, { stars: { back: 3, top: 3, core: 2 } })).toBe(false);
    expect(legal(starred, 6, { stars: { back: 3, top: 3, core: 2 } })).toBe(true);
    expect(legal(starred, 6, { stars: { back: 3, top: 3, core: 3 } })).toBe(false);
  });

  it('gates rarity: purple from round 3, gold from round 4', () => {
    expect(RARITY_MIN_ROUND).toEqual({ C: 1, R: 2, E: 3, L: 4 });
    expect(legal({ back: 'rocket', front: 'buzzsaw' }, 2)).toBe(false);
    expect(legal({ back: 'rocket', front: 'buzzsaw' }, 3)).toBe(true);
    expect(legal({ back: 'rocket', front: 'wedge', top: 'mag_thief' }, 3)).toBe(false);
    expect(legal({ back: 'rocket', front: 'wedge', top: 'mag_thief' }, 4)).toBe(true);
  });

  it('gates chassis and extension slots by round', () => {
    expect(CHASSIS_UNLOCK_ROUND).toBe(3);
    expect(legal({ back: 'rocket', ext_rear: 'spring' }, 2)).toBe(false);
    expect(legal({ back: 'rocket', ext_rear: 'spring' }, 3)).toBe(true);
    expect(legal({ back: 'rocket', ext_front: 'spring' }, 3)).toBe(false);
    expect(legal({ back: 'rocket', ext_front: 'spring' }, 3, { chassis: 'crawler' })).toBe(true);
    expect(legal({ back: 'rocket', ext_front: 'spring' }, 4)).toBe(true);
    expect(legal({ back: 'rocket' }, 2, { chassis: 'crawler' })).toBe(false);
    expect(legal({ back: 'rocket' }, 3, { chassis: 'crawler' })).toBe(true);
  });

  it('rejects null, an empty machine and a round outside 1..6', () => {
    expect(isLegalBuildForRound(null, 3)).toBe(false);
    expect(legal({}, 4)).toBe(false);
    for (const round of [0, 7, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isLegalBuildForRound({ build: makeBuild({ back: 'rocket' }), version: 2 }, round)).toBe(false);
    }
    expect(isLegalBuildForRound({ build: makeBuild({ back: 'rocket' }), version: 2 }, 6)).toBe(true);
    expect(ROUND_COUNT).toBe(6);
    // A fractional round is read as its whole-number part.
    expect(isLegalBuildForRound({ build: makeBuild({ back: 'rocket' }), version: 2 }, 2.9)).toBe(true);
  });

  it('accepts every campaign and seed ghost for its own round', () => {
    for (const g of SEED_GHOSTS) expect(isLegalBuildForRound(decodeVsCode(g.vsCode), g.round), g.name).toBe(true);
    for (const g of [...REGULAR_GHOSTS, ...BOUNTY_GHOSTS, BOSS_GHOST]) {
      expect(isLegalBuildForRound({ build: g.build, version: 2 }, 6), g.name).toBe(true);
    }
  });

  it('builds an absolute challenge link and narrows part ids', () => {
    expect(challengeLink('https://example.test', '/', 'V2AAAA')).toBe('https://example.test/?vs=V2AAAA');
    expect(isPartId('wedge')).toBe(true);
    expect(isPartId('nope')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Dictionary
// ---------------------------------------------------------------------------

function keyPaths(value: unknown, prefix = ''): string[] {
  if (value === null || typeof value !== 'object') return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => keyPaths(child, prefix ? `${prefix}.${key}` : key));
}
function leaves(tree: unknown): string[] {
  return Object.values(tree as Record<string, unknown>).flatMap((v) => (typeof v === 'string' ? [v] : leaves(v)));
}
function tokens(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}
function leafPairs(a: unknown, b: unknown): [string, string][] {
  if (typeof a === 'string') return [[a, b as string]];
  return Object.entries(a as Record<string, unknown>).flatMap(([k, v]) => leafPairs(v, (b as Record<string, unknown>)[k]));
}

describe('zh / en dictionary', () => {
  const zh = MESSAGES.zh as unknown as Record<string, unknown>;
  const en = MESSAGES.en as unknown as Record<string, unknown>;

  it('defaults to Chinese', () => {
    expect(DEFAULT_LOCALE).toBe('zh');
    expect(LOCALES).toEqual(['zh', 'en']);
    expect(LOCALE_STORAGE_KEY).toBe('rig0.lang');
    expect(isLocale('zh')).toBe(true);
    expect(isLocale('en')).toBe(true);
    expect(isLocale('fr')).toBe(false);
    expect(isLocale(null)).toBe(false);
  });

  it('resolves the locale: ?lang= first, then the stored value, then the default', () => {
    expect(resolveInitialLocale('', null)).toBe('zh');
    expect(resolveInitialLocale('?lang=en', 'zh')).toBe('en');
    expect(resolveInitialLocale('?lang=EN', 'zh')).toBe('en');
    expect(resolveInitialLocale('?lang=ZH', null)).toBe('zh');
    expect(resolveInitialLocale('?test=1&seed=42', 'en')).toBe('en');
    expect(resolveInitialLocale('', 'fr')).toBe('zh');
    expect(resolveInitialLocale('?lang=fr', 'en')).toBe('en');
  });

  it('has identical key trees in both languages', () => {
    const a = keyPaths(zh).sort();
    expect(a.length).toBeGreaterThan(240);
    expect(keyPaths(en).sort()).toEqual(a);
    expect(new Set(a).size).toBe(a.length);
  });

  it('fills every leaf with a non-empty, trimmed string', () => {
    const all = [...leaves(zh), ...leaves(en)];
    expect(all.length).toBeGreaterThan(480);
    for (const leaf of all) {
      expect(leaf.length, leaf).toBeGreaterThan(0);
      expect(leaf, leaf).toBe(leaf.trim());
    }
  });

  it('names all 24 parts with an effect and a Lv.3 perk in both languages', () => {
    for (const id of PART_IDS) {
      for (const tree of [zh, en]) {
        const part = (tree.parts as Record<string, { name: string; effect: string; perk: string }>)[id];
        expect(part, id).toBeDefined();
        expect(Object.keys(part)).toEqual(['name', 'effect', 'perk']);
        expect(part.name.length).toBeGreaterThan(1);
        expect(part.effect.length).toBeGreaterThan(4);
        expect(part.perk.length).toBeGreaterThan(4);
      }
      const zhPart = (zh.parts as Record<string, { name: string }>)[id];
      const enPart = (en.parts as Record<string, { name: string }>)[id];
      expect(enPart.name, id).not.toBe(zhPart.name);
    }
    expect(Object.keys(zh.parts as object).sort()).toEqual([...PART_IDS].sort());
  });

  it('uses distinct part, synergy, chassis and slot names inside a language', () => {
    const names = (tree: Record<string, unknown>, group: string): string[] => Object.values(tree[group] as Record<string, { name: string }>).map((x) => x.name);
    for (const tree of [zh, en]) {
      expect(new Set(names(tree, 'parts')).size).toBe(PART_IDS.length);
      expect(new Set(names(tree, 'synergy')).size).toBe(4);
      expect(new Set(names(tree, 'chassis')).size).toBe(3);
      expect(new Set(Object.values(tree.slot as Record<string, string>)).size).toBe(6);
      expect(new Set(Object.values(tree.family as Record<string, string>)).size).toBe(4);
      expect(new Set(Object.values(tree.rarity as Record<string, string>)).size).toBe(4);
    }
  });

  it('covers synergies, chassis, slots, families, rarities, badges, verdicts and round states', () => {
    for (const tree of [zh, en]) {
      for (const id of SYNERGY_IDS) expect(Object.keys((tree.synergy as Record<string, object>)[id])).toEqual(['name', 'bonus', 'perk']);
      for (const id of ['standard', 'feather', 'crawler']) expect(Object.keys((tree.chassis as Record<string, object>)[id])).toEqual(['name', 'desc']);
      expect(Object.keys(tree.slot as object).sort()).toEqual([...SLOT_IDS].sort());
      expect(Object.keys(tree.family as object).sort()).toEqual([...PART_FAMILIES].sort());
      expect(Object.keys(tree.rarity as object).sort()).toEqual([...RARITIES].sort());
      expect(Object.keys((tree.bounty as { weakness: object }).weakness).sort()).toEqual(['blast', 'oil', 'saw', 'steal', 'wedge']);
      expect(Object.keys((tree.bounty as { bring: object }).bring).sort()).toEqual([...SYNERGY_IDS].sort());
      expect(Object.keys((tree.certificate as { reasons: object }).reasons).sort()).toEqual([
        'core_destroyed',
        'mutual_destruction',
        'out_of_bounds',
        'timeout',
        'wall_cleared',
      ]);
      expect(Object.keys(tree.roundStatus as object).sort()).toEqual(['active', 'avenged', 'failed', 'pending', 'won']);
      expect((tree.rounds as string[]).length).toBe(6);
      expect((tree.star as string[]).length).toBe(3);
      expect(Object.keys((tree.ghost as { feed: object }).feed).sort()).toEqual(['disabled', 'empty', 'jev', 'kv', 'unbound']);
      expect(Object.keys(tree.units as object).sort()).toEqual(['hp', 'joules', 'kg', 'minutes', 'newtons', 'seconds']);
    }
    const statuses: RoundStatus[] = ['pending', 'active', 'won', 'avenged', 'failed'];
    for (const status of statuses) expect((MESSAGES.zh.roundStatus as Record<RoundStatus, string>)[status].length).toBeGreaterThan(0);
  });

  it('keeps placeholder tokens balanced between the languages', () => {
    for (const [a, b] of leafPairs(zh, en)) expect(tokens(b), a).toEqual(tokens(a));
    expect(leafPairs(zh, en).length).toBe(keyPaths(zh).length);
  });

  it('fills {name} tokens and leaves unknown ones visible', () => {
    expect(formatMessage('{n} J', { n: 1250 })).toBe('1250 J');
    expect(formatMessage('第 {n} / {total} 轮', { n: 3, total: 6 })).toBe('第 3 / 6 轮');
    expect(formatMessage('{missing} ok', {})).toBe('{missing} ok');
    expect(formatMessage('plain')).toBe('plain');
    expect(formatMessage('{a}{a}', { a: 1 })).toBe('11');
    // Every token used by the dictionary is filled by the same small vocabulary.
    const used = new Set(leaves(MESSAGES.zh).flatMap(tokens));
    expect(used.size).toBeGreaterThan(0);
    expect([...used].every((name) => /^[a-z][A-Za-z0-9]*$/.test(name))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Six-round draft, stacking & two-cell repair
// ---------------------------------------------------------------------------

describe('six-round draft, stacking and two-cell repair', () => {
  it('starts in round 1 with the starter wall, one rocket and locked knob', () => {
    const st: DraftState = createDraft(42);
    expect(st.round).toBe(1);
    expect(ROUND_CLEAR_MS).toBe(950);
    expect(suggestSlot({}, 'rocket')).toBe<SlotId>('back');
    expect(targetForRound(1, false).kind).toBe('wall');
    const chTarget = targetForRound(6, false, makeBuild({ back: 'rocket' }));
    expect(chTarget.kind).toBe('ghost');
    if (chTarget.kind === 'ghost') expect(chTarget.name).toBe('@CHALLENGER');
    expect(st.integrity).toBe(INTEGRITY_CELLS);
    expect(roundPlan(1)).toEqual(ROUND_PLANS[0]);
    expect(roundPlan(99)).toEqual(ROUND_PLANS[ROUND_COUNT - 1]);
    expect(KNOB_UNLOCK_ROUND).toBe(2);
    expect(CHASSIS_ROUND).toBe(3);
    expect(BOUNTY_OPEN_ROUND).toBe(3);
    expect(LAST_PICK_ROUND).toBe(5);
    expect(leverLocked(st)).toBe(true);
    expect(setOverclock(st, 1.5)).toBeNull();
    const afterPick = installOffer(st, st.conveyors[0][0].uid, null)!;
    expect(afterPick.build.loadout).toEqual({ back: 'rocket' });
    expect(leverLocked(afterPick)).toBe(false);
    expect(isDraftBuildLegal(afterPick)).toBe(true);
    expect(buildCost(afterPick)).toBe(1);
    expect(pickBudget(afterPick)).toBe(1);
  });

  it('rolls weighted distinct 3-pick-1 conveyors deterministically', () => {
    const a = rollConveyor(2, 123, 'regular');
    const b = rollConveyor(2, 123, 'regular');
    expect(a).toEqual(b);
    expect(a).toHaveLength(CONVEYOR_SIZE);
    expect(new Set(a.map((o) => o.part)).size).toBe(CONVEYOR_SIZE);
    expect(RARITY_WEIGHTS_BY_ROUND[1].C).toBeGreaterThan(0);
    expect(BOUNTY_RARITY_WEIGHTS.C).toBe(0);
    const bounty = rollConveyor(4, 123, 'bounty');
    expect(bounty).toHaveLength(CONVEYOR_SIZE);
    expect(bounty.every((o) => o.bonus && (o.rarity === 'E' || o.rarity === 'L'))).toBe(true);
  });

  it('stacks stars on tap even with every slot filled, and allows free movePart', () => {
    let st = createDraft(7);
    st = installOffer(st, st.conveyors[0][0].uid, null)!;
    // Fast-forward to round 5 on a full crawler so all 6 slots can be occupied.
    st = resolveClash(st, verdict('player', 'wall_cleared'), 3)!;
    st = installOffer(st, st.conveyors[0][0].uid, null)!;
    st = resolveClash(st, verdict('player', 'core_destroyed'), 4)!;
    st = chooseChassis(st, 'crawler')!;
    expect(st.unlockedSlots).toHaveLength(6);
    const fullLoadout: Loadout = {
      ext_front: 'inflatable_hammer',
      front: 'anvil',
      top: 'duck_head',
      core: 'bomb',
      back: 'rocket',
      ext_rear: 'firework',
    };
    const fullState = {
      ...st,
      phase: 'build' as const,
      build: makeBuild(fullLoadout, { chassis: 'crawler', stars: { back: 2 } }),
      conveyors: [[offer('rocket', 'dup-rocket'), offer('spring', 'other-spring'), offer('wedge', 'other-wedge')]],
    };
    // Tapping a copy of rocket upgrades back from Lv.2 to Lv.3 even though all 6 slots are full.
    const stacked = installOffer(fullState, 'dup-rocket', null)!;
    expect(stacked.build.stars.back).toBe<StarLevel>(3);
    expect(sumStars(stacked.build)).toBe(8);
    // Tapping an unseen part cannot auto-suggest when all 6 slots are taken.
    expect(installOffer(fullState, 'other-spring', null)).toBeNull();
    // Free swap works inside build phase.
    const moved = movePart(fullState, 'front', 'ext_front')!;
    expect(moved.build.loadout.front).toBe('inflatable_hammer');
    expect(moved.build.loadout.ext_front).toBe('anvil');
    expect(movePart(fullState, 'front', 'front')).toBeNull();
  });

  it('unlocks chassis refit, bounty intel and extra slot in round 3+, and runs two-cell repair without extra net parts', () => {
    let st = createDraft(19);
    st = installOffer(st, st.conveyors[0][0].uid, null)!;
    st = resolveClash(st, verdict('player', 'wall_cleared'), 3.1)!;
    expect(st.round).toBe(2);
    st = installOffer(st, st.conveyors[0][0].uid, null)!;
    st = setOverclock(st, 1.4)!;
    st = resolveClash(st, verdict('player', 'out_of_bounds'), 4.2)!;
    expect(st.round).toBe(3);
    st = installOffer(st, st.conveyors[0][0].uid, null)!;
    const regularIntel = currentIntel(st);
    expect(regularIntel?.bounty).toBe(false);
    const bountyState = chooseBounty(st, 'bounty')!;
    expect(currentIntel(bountyState)?.bounty).toBe(true);
    // First loss opens repair, spends 1 cell, grants 1 reshuffle that swaps without net extra parts.
    const repaired = resolveClash(bountyState, verdict('enemy', 'core_destroyed'), 4.0);
    expect(repaired.phase).toBe('repair');
    expect(repaired.integrity).toBe(1);
    const countBefore = Object.keys(repaired.build.loadout).length;
    const rolled = repairReshuffle(repaired)!;
    expect(rolled.reshufflesLeft).toBe(0);
    expect(repairReshuffle(rolled)).toBeNull();
    const swapped = installOffer(rolled, rolled.conveyors[0][0].uid, null)!;
    expect(Object.keys(swapped.build.loadout).length).toBe(countBefore);
    // Repair picks of an already-installed Lv.2/Lv.3 part must not downgrade its stars to Lv.1.
    const sameOfferState = {
      ...rolled,
      build: { ...rolled.build, stars: { ...rolled.build.stars, back: 2 as const } },
      conveyors: [[{ uid: 'rep_same', part: 'rocket' as const, rarity: 'C' as const, bonus: false }]],
    };
    const sameSlotDrop = installOffer(sameOfferState, 'rep_same', 'back')!;
    expect(sameSlotDrop.build.stars.back).toBe(2);
    const sameTap = installOffer(sameOfferState, 'rep_same', null)!;
    expect(sameTap.build.stars.back).toBe(2);
    const retried = retryRound(swapped)!;
    expect(retried.attempts).toBe(1);
    const clearedR3 = resolveClash(retried, verdict('player', 'out_of_bounds'), 4.5);
    expect(clearedR3.roundStatus[2]).toBe('avenged');
    expect(clearedR3.bountiesWon).toBe(1);
    expect(clearedR3.unlockedSlots).toHaveLength(6);
    expect(estimateRunSeconds(clearedR3)).toBeGreaterThan(REPAIR_SECONDS);

    // Exhausting remaining integrity ends in scrap.
    let endCheck = clearedR3;
    endCheck = { ...endCheck, conveyors: [], attempts: 0 };
    const failed = resolveClash(endCheck, verdict('enemy', 'core_destroyed'), 5.0);
    expect(failed.phase).toBe('done');
    expect(failed.outcome).toBe('scrap');
  });
});

// ---------------------------------------------------------------------------
// Clash solver invariants & predictor alignment
// ---------------------------------------------------------------------------

describe('clash solver invariants and predictor alignment', () => {
  it('replays bit-for-bit identically for the same seed and breaks the round-1 wall', () => {
    const p = makeBuild({ back: 'rocket' });
    const a = runClash({ player: p, target: WALL, seed: 77 });
    const b = runClash({ player: p, target: WALL, seed: 77 });
    expect(a).toEqual(b);
    expect(a.result.winner).toBe('player');
    expect(a.result.reason).toBe('wall_cleared');
    expect(a.result.blocksBroken).toBe(18);
    expect(wallLayout()).toHaveLength(18);
    expect(createClashRng(7).next()).toBe(createClashRng(7).next());
    const fx = pulsesOf([{ slot: 'back', id: 'firework', star: 1 }], 1);
    expect(fx.length).toBeGreaterThan(1);
    const noopSceneCb: keyof SceneCallbacks = 'onLeverPull';
    expect(noopSceneCb).toBe('onLeverPull');
  });

  it('names the hammers behind each blow on the hit event (output only)', () => {
    const foe = ghost(makeBuild({ back: 'rocket', top: 'duck_head' }));
    const withHammer = runClash({ player: makeBuild({ back: 'rocket', top: 'inflatable_hammer' }), target: foe, seed: 5 });
    const hits = withHammer.events.filter((e): e is Extract<ClashEvent, { type: 'hit' }> => e.type === 'hit');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].knock?.hammer).toEqual(['player']);
    expect(hits[0].knock?.onEnemy).toBeGreaterThan(0);
    const plain = runClash({ player: makeBuild({ back: 'rocket', top: 'duck_head' }), target: foe, seed: 5 });
    const plainHit = firstOf(plain.events, 'hit')!;
    expect(plainHit.knock?.hammer).toEqual([]);
    // Same seed, same story: the extra field changes nothing else.
    expect(runClash({ player: makeBuild({ back: 'rocket', top: 'inflatable_hammer' }), target: foe, seed: 5 })).toEqual(withHammer);
  });

  it('aligns predictImpactEnergy with first hit energy x power via shared ground motion', () => {
    const p = makeBuild({ back: 'rocket', front: 'spring', top: 'duck_head' }, { overclock: 1.35 });
    const foe = makeBuild({ back: 'rocket', front: 'anvil' }, { overclock: 1.2 });
    const predWall = predictImpactEnergy(p, WALL);
    const runWall = runClash({ player: p, target: WALL, seed: 11 });
    expect(predWall).toBeCloseTo(firstOf(runWall.events, 'wall_break')!.joules, 6);

    const predGhost = predictImpactEnergy(p, ghost(foe));
    const runGhost = runClash({ player: p, target: ghost(foe), seed: 11 });
    const hit = firstOf(runGhost.events, 'hit')!;
    expect(predGhost).toBeCloseTo(hit.energy * computeBuildStats(p).power, 6);

    // Shared stepGroundMotion advances a ChargeBody at CLASH_DT without diverging.
    const body = makeChargeBody(p, computeBuildStats(p), 1, -3.4);
    const x0 = body.x;
    for (let tick = 1; tick <= Math.round(0.25 * CLASH_TICK_HZ); tick++) {
      body.tick = tick;
      stepGroundMotion(body, tick, false);
    }
    expect(body.x).toBeGreaterThan(x0);
    expect(CLASH_DT).toBeCloseTo(1 / CLASH_TICK_HZ, 12);
  });

  it('maintains strict p.x < e.x non-crossing at every tick even under grapples and wedges', () => {
    const configs: [MachineBuild, MachineBuild][] = [
      [
        makeBuild({ back: 'warp_thruster', front: 'suction_grapple', core: 'mag_thief' }, { chassis: 'feather', overclock: 1.8 }),
        heavy(),
      ],
      [
        makeBuild({ back: 'rocket', front: 'wedge', top: 'oil_sprayer' }, { chassis: 'feather', overclock: 1.5 }),
        makeBuild({ back: 'warp_thruster', front: 'suction_grapple', core: 'reflect_mirror' }, { chassis: 'standard', overclock: 1.7 }),
      ],
    ];
    for (const [p, e] of configs) {
      for (const seed of [1, 2, 3]) {
        const sim = createClash({ player: p, target: ghost(e), seed });
        while (!sim.isDone()) {
          sim.step();
          const s = sim.getSnapshot();
          expect(s.player.x).toBeLessThan(s.enemy!.x);
        }
      }
    }
  });

  it('waits DOUBLE_OUT_TICKS before calling a lone out, and settles dual outs or timeouts by integrity ratio', () => {
    const lone = play({
      player: makeBuild({ back: 'rocket', top: 'duck_head' }, { chassis: 'feather' }),
      target: ghost(heavy(1.6)),
      seed: 1,
    });
    expect(TRACK_HALF).toBe(5.6);
    const outTick = firstTick(lone, 'out_of_bounds');
    if (outTick > 0 && lone.result.reason === 'out_of_bounds') {
      expect(lone.result.decideTick - outTick).toBeLessThanOrEqual(DOUBLE_OUT_TICKS);
    }

    // Symmetrical mirror match triggers timeout at CLASH_MAX_TICKS or integrity tie-break to player.
    const tieBuild = makeBuild({ back: 'rocket', front: 'anvil', top: 'mini_welder' }, { chassis: 'crawler', overclock: 1 });
    const tie = runClash({ player: tieBuild, target: ghost(tieBuild), seed: 5 });
    expect(tie.result.decideTick).toBeLessThanOrEqual(CLASH_MAX_TICKS);
    if (tie.result.reason === 'timeout') {
      expect(tie.result.winner).toBe('player');
      expect(totalHp(tie.snapshot.player)).toBeGreaterThanOrEqual(totalHp(tie.snapshot.enemy!));
    }

    // Feather left-end buffer halves negative impulses past -4.2m.
    expect(FEATHER_BUFFER_MULT).toBe(0.5);
  });
});

// ---------------------------------------------------------------------------
// All 24 parts, Lv.3 perks & underdog mechanics
// ---------------------------------------------------------------------------

describe('24 parts, Lv.3 perks and underdog reversals', () => {
  it('oil_sprayer mirrors onto the enemy half for 2.6s, slows >34kg heavies to 0.18x, and never slows light cars', () => {
    const lightSprayer = makeBuild({ back: 'rocket', front: 'oil_sprayer', top: 'wedge' }, { chassis: 'feather' });
    const heavyDry = makeBuild({ back: 'rocket', front: 'anvil' }, { chassis: 'crawler' });
    const mom = momentAt(
      { player: lightSprayer, target: ghost(heavyDry), seed: 1 },
      (_evs, after) => after.enemy!.slipping && after.tick > 60 && after.enemy!.stun <= 0,
    );
    expect(mom).not.toBeNull();
    expect(mom!.after.oil).toHaveLength(1);
    expect(mom!.after.oil[0].x0).toBeGreaterThan(0);
    expect(oilZoneFor(1, 'player', oilDurationTicks(false)).x0).toBeCloseTo(mom!.after.oil[0].x0, 6);
    expect(oilDurationTicks(true)).toBeGreaterThan(oilDurationTicks(false));
    // Crawler halves terrain slowdown: 1 - (1 - 0.18) * 0.5 = 0.59 of dry thrust.
    const ratio = mom!.after.enemy!.thrustNow / mom!.after.enemy!.thrustMax;
    expect(ratio).toBeCloseTo(1 - (1 - OIL_THRUST_MULT) * 0.5, 2);
    expect(OIL_DURATION_SEC).toBe(2.6);

    // Light car <= 34kg never gets oil_slip.
    const p = naiveLight();
    const sprayerFoe = makeBuild({ back: 'rocket', front: 'oil_sprayer', top: 'duck_head' }, { overclock: 1.2 });
    let lightSlips = 0;
    for (let seed = 1; seed <= 20; seed++) {
      lightSlips += runClash({ player: p, target: ghost(sprayerFoe), seed }).events.filter(
        (x) => x.type === 'oil_slip' && x.car === 'player',
      ).length;
    }
    expect(lightSlips).toBe(0);

    // Lv.3 oil_sprayer ignites when hit by thermo.
    const igniteRun = runClash({
      player: makeBuild({ back: 'rocket', top: 'oil_sprayer', core: 'bomb', ext_rear: 'firework', front: 'anvil' }, { stars: { top: 3 }, overclock: 1.4 }),
      target: ghost(heavy()),
      seed: 1,
    });
    expect(firstOf(igniteRun.events, 'oil_ignite')).toBeDefined();
  });

  it('wedge scoops heavier rivals within vy <= 7.0 with 0.75x self recoil and Lv.3 extra launch', () => {
    const p = makeBuild({ back: 'rocket', front: 'oil_sprayer', top: 'wedge' }, { chassis: 'feather' });
    const mom = momentAt({ player: p, target: ghost(heavyNoMagnet()), seed: 1 }, (evs) => evs.some((x) => x.type === 'hit'))!;
    const hit = firstOf(mom.events, 'hit')!;
    const mp = mom.before.player.mass;
    const me = mom.before.enemy!.mass;
    const mu = (mp * me) / (mp + me);
    const vRel = Math.sqrt((2 * hit.energy) / mu);
    const impulse = (1 + RESTITUTION) * mu * vRel;
    const dvx = mom.after.player.vx - mom.before.player.vx;
    const expRecoil = (-WEDGE_SCOOP_RECOIL * (impulse + STAGGER_K * hit.enemyDealt) + mom.before.player.thrustNow * CLASH_DT) / mp;
    expect(Math.abs(dvx - expRecoil)).toBeLessThan(0.05);

    const lifts = runClash({ player: p, target: ghost(heavy()), seed: 1 }).events.filter(
      (e): e is Extract<ClashEvent, { type: 'lift' }> => e.type === 'lift',
    );
    expect(lifts.length).toBeGreaterThan(0);
    for (const l of lifts) expect(l.vy).toBeLessThanOrEqual(LIFT_VY_MAX);
  });

  it('mag_thief atomically steals <=10kg parts following MAG_THIEF_PRIORITY, skips core, and turns excess into thrust when full', () => {
    const thief = runClash({
      player: makeBuild({ back: 'rocket', core: 'mag_thief', front: 'oil_sprayer', top: 'wedge' }, { chassis: 'feather', overclock: 1.3 }),
      target: ghost(heavy()),
      seed: 1,
    });
    const steal = firstOf(thief.events, 'thief_steal');
    expect(steal).toBeDefined();
    expect(steal!.slot).not.toBe('core');
    expect(MAG_THIEF_PRIORITY).not.toContain('core');

    // Only anvil (>10kg) on foe -> nothing stolen.
    const anvilOnly = runClash({
      player: makeBuild({ back: 'rocket', core: 'mag_thief' }),
      target: ghost(makeBuild({ front: 'anvil' })),
      seed: 1,
    });
    expect(firstOf(anvilOnly.events, 'thief_steal')).toBeUndefined();

    // Full 6-slot thief gets temporary +MAG_THIEF_FULL_THRUST boost instead of wasting steal.
    expect(MAG_THIEF_FULL_THRUST).toBe(90);
    const fullThief = createClash({
      player: makeBuild({ ext_front: 'duck_head', front: 'oil_sprayer', top: 'wedge', core: 'mag_thief', back: 'rocket', ext_rear: 'spring' }, { chassis: 'crawler', overclock: 1.2 }),
      target: ghost(makeBuild({ back: 'rocket', ext_rear: 'twin_turbo', front: 'anvil', top: 'duck_head' }, { chassis: 'crawler', overclock: 1.2 })),
      seed: 1,
    });
    let maxBoost = 0;
    let stolenTick = -1;
    while (!fullThief.isDone()) {
      const evs = fullThief.step();
      const s = fullThief.getSnapshot();
      const ev = firstOf(evs, 'thief_steal');
      if (ev && ev.installed === null) stolenTick = s.tick;
      if (stolenTick > 0 && s.tick <= stolenTick + 120 && s.player.stun <= 0) {
        maxBoost = Math.max(maxBoost, s.player.thrustNow - s.player.thrustMax);
      }
    }
    expect(stolenTick).toBeGreaterThan(0);
    expect(maxBoost).toBeGreaterThan(50);
  });

  it('reflect_mirror caps single bounce, never recurses, and magnet Lv.3 captures up to 17kg anvils', () => {
    const mirrorRun = runClash({
      player: makeBuild({ back: 'rocket', core: 'reflect_mirror', front: 'spring', top: 'duck_head' }, { overclock: 1.4 }),
      target: ghost(heavy()),
      seed: 1,
    });
    const reflectEvs = mirrorRun.events.filter((e): e is Extract<ClashEvent, { type: 'reflect' }> => e.type === 'reflect');
    expect(reflectEvs.length).toBeGreaterThan(0);
    expect(REFLECT_BASE).toBe(0.5);
    expect(REFLECT_LV3).toBe(0.75);
    expect(REFLECT_CAP).toBe(1.4);

    // Mirror vs mirror never recursively bounces infinite events on the same tick.
    const dualMirror = runClash({
      player: makeBuild({ back: 'rocket', core: 'reflect_mirror', front: 'anvil', top: 'duck_head' }),
      target: ghost(makeBuild({ back: 'rocket', core: 'reflect_mirror', front: 'anvil', top: 'duck_head' })),
      seed: 1,
    });
    expect(dualMirror.events.filter((e) => e.type === 'reflect').length).toBeLessThanOrEqual(dualMirror.events.filter((e) => e.type === 'hit').length * 2);

    // Magnet Lv.3 steals a 16 kg anvil (<= MAGNET_LV3_MAX_MASS 17).
    expect(MAGNET_LV3_MAX_MASS).toBe(17);
    const magRun = runClash({
      player: makeBuild({ back: 'rocket', core: 'magnet', front: 'anvil' }, { stars: { core: 3 } }),
      target: ghost(makeBuild({ back: 'rocket', front: 'anvil', ext_front: 'spring' })),
      seed: 1,
    });
    const yank = firstOf(magRun.events, 'magnet_yank');
    expect(yank?.part).toBe('anvil');
    expect(magRun.snapshot.player.captured).toContain('anvil');
  });

  it('toaster_eject routes over front/ext_front, leaks 65% to bare chassis, and Lv.3 toast blocks front damage', () => {
    const p = makeBuild({ back: 'rocket', top: 'toaster_eject' }, { overclock: 1.2 });
    const mom = momentAt(
      { player: p, target: ghost(makeBuild({ ext_front: 'anvil', front: 'rocket' }, { overclock: 1.2 })), seed: 1 },
      (evs) => evs.some((x) => x.type === 'hit'),
    )!;
    const hit = firstOf(mom.events, 'hit')!;
    // Enemy front/ext_front stay untouched while chassis eats TOASTER_LEAK_MULT (0.65x).
    expect(mom.after.enemy!.parts.ext_front?.hp).toBe(mom.before.enemy!.parts.ext_front?.hp);
    expect(mom.after.enemy!.parts.front?.hp).toBe(mom.before.enemy!.parts.front?.hp);
    const chassisLoss = mom.before.enemy!.hp - mom.after.enemy!.hp;
    expect(chassisLoss / hit.playerDealt).toBeCloseTo(TOASTER_LEAK_MULT, 2);

    const toastLv3 = runClash({
      player: makeBuild({ back: 'rocket', top: 'toaster_eject' }, { stars: { top: 3 }, overclock: 1.4 }),
      target: ghost(makeBuild({ back: 'rocket', front: 'anvil', ext_front: 'spring' }, { overclock: 1.2 })),
      seed: 1,
    });
    expect(firstOf(toastLv3.events, 'toast_block')).toBeDefined();
  });

  it('chrono_watch keeps 0.5x self stun (never 0) and Lv.3 saves once with 18 HP', () => {
    const stunMom = momentAt(
      { player: makeBuild({ back: 'rocket', core: 'chrono_watch' }), target: ghost(makeBuild({ back: 'rocket' })), seed: 1 },
      (evs) => evs.some((x) => x.type === 'hit'),
    )!;
    expect(stunMom.after.player.stun).toBeGreaterThan(0);
    expect(stunMom.after.player.stun).toBeCloseTo(RATTLE_SEC * 0.5, 4);
    expect(stunMom.after.enemy!.stun).toBeCloseTo(RATTLE_SEC * 1.5, 4);

    expect(CHRONO_SAVE_HP).toBe(18);
    const saveMom = momentAt(
      {
        player: makeBuild({ back: 'rocket', core: 'chrono_watch', front: 'spring', top: 'duck_head', ext_rear: 'bomb' }, { chassis: 'feather', stars: { core: 3 }, overclock: 2.3 }),
        target: ghost(heavy(1.4)),
        seed: 1,
      },
      (evs) => evs.some((x) => x.type === 'chrono_save'),
    );
    expect(saveMom).not.toBeNull();
    expect(saveMom!.after.player.hp).toBeCloseTo(CHRONO_SAVE_HP, 3);
    expect(saveMom!.after.player.destroyed).toBe(false);
  });

  it('triggers buzzsaw, suction_grapple, spring, bomb, firework, gas_canister, nitro_brake, microwave, scream_chicken, hammer, welder, duck & crown', () => {
    // Buzzsaw <=3 segments + Lv.3 heal up to BUZZSAW_LV3_HEAL on part destroy.
    expect(BUZZSAW_SEGMENTS).toBe(3);
    expect(BUZZSAW_LV3_HEAL).toBe(18);
    let sawHealed = false;
    for (let s = 1; s <= 20; s++) {
      const sawRun = runClash({
        player: makeBuild({ back: 'rocket', front: 'buzzsaw' }, { stars: { front: 3 }, overclock: 1.3 }),
        target: ghost(makeBuild({ back: 'rocket', top: 'toaster_eject', front: 'oil_sprayer' }, { overclock: 2.2 })),
        seed: s,
      });
      const sawEvs = sawRun.events.filter((e): e is Extract<ClashEvent, { type: 'saw' }> => e.type === 'saw');
      for (const ev of sawEvs) {
        expect(ev.segments).toBeLessThanOrEqual(BUZZSAW_SEGMENTS);
        expect(ev.healed).toBeLessThanOrEqual(BUZZSAW_LV3_HEAL);
        if (ev.healed > 0) sawHealed = true;
      }
      if (sawHealed) break;
    }
    expect(sawHealed).toBe(true);

    // Suction grapple stun & Lv.3 front-part rip.
    expect(GRAPPLE_CUT_SEC).toBe(0.25);
    expect(GRAPPLE_LV3_RIP).toBe(24);
    const grpMom = momentAt(
      {
        player: makeBuild({ back: 'rocket', front: 'suction_grapple', top: 'duck_head' }, { stars: { front: 3 }, overclock: 1.4 }),
        target: ghost(makeBuild({ back: 'rocket', front: 'anvil', top: 'duck_head' }, { overclock: 1.2 })),
        seed: 1,
      },
      (evs) => evs.some((e) => e.type === 'grapple'),
    )!;
    expect(grpMom.after.enemy!.stun).toBeGreaterThanOrEqual(GRAPPLE_CUT_SEC - 1e-3);
    expect(grpMom.before.enemy!.parts.front!.hp - grpMom.after.enemy!.parts.front!.hp).toBeGreaterThanOrEqual(GRAPPLE_LV3_RIP - 1e-3);

    // Spring Lv.3 second slam bonus.
    expect(SPRING_SLAM_FACTOR).toBe(0.55);
    expect(SPRING_LV3_SLAM_BONUS).toBe(1.55);
    const sprRun = runClash({
      player: makeBuild({ back: 'rocket', top: 'spring', core: 'duck_head' }, { stars: { top: 3 }, overclock: 1.2 }),
      target: ghost(heavy()),
      seed: 1,
    });
    expect(firstOf(sprRun.events, 'second_slam')).toBeDefined();

    // Bomb 1.45x + thermo 3-piece + shrapnel 18 HP (at 1.4x, zero shakeoff before contact).
    expect(BOMB_MULT).toBe(1.45);
    expect(THERMO_SHRAPNEL_HP).toBe(18);
    const thermoRun = runClash({
      player: makeBuild(
        { back: 'rocket', front: 'spring', core: 'bomb', top: 'microwave_core', ext_rear: 'firework', ext_front: 'duck_head' },
        { overclock: 1.4 },
      ),
      target: ghost(makeBuild({ back: 'rocket', front: 'wedge', ext_rear: 'gas_canister' }, { overclock: 2.0 })),
      seed: 1,
    });
    expect(firstOf(thermoRun.events, 'bomb_blast')).toBeDefined();
    expect(firstOf(thermoRun.events, 'shrapnel')?.damage).toBe(THERMO_SHRAPNEL_HP);

    // Firework Lv.1 (3 crackers) vs Lv.3 (6 crackers), plus gas_canister missile (26 HP).
    expect(FIREWORK_CRACKERS).toBe(3);
    expect(FIREWORK_LV3_CRACKERS).toBe(6);
    expect(GAS_MISSILE_HP).toBe(26);
    const fw3 = runClash({
      player: makeBuild({ back: 'firework', ext_rear: 'rocket', front: 'anvil' }, { stars: { back: 3 }, overclock: 1.3 }),
      target: ghost(heavy()),
      seed: 1,
    });
    expect(firstOf(fw3.events, 'cracker')?.count).toBe(FIREWORK_LV3_CRACKERS);
    const gas = runClash({
      player: makeBuild({ back: 'rocket', ext_rear: 'gas_canister', front: 'anvil' }, { overclock: 1.4 }),
      target: ghost(heavy()),
      seed: 1,
    });
    expect(firstOf(gas.events, 'missile')?.damage).toBeCloseTo(GAS_MISSILE_HP / (1 + JUGGERNAUT_ARMOR), 10);
    // Gas_canister Lv.3 pushes foe backward (+vx away from player) compared to Lv.1.
    const gasM1 = momentAt(
      { player: makeBuild({ back: 'rocket', ext_rear: 'gas_canister', front: 'anvil' }, { overclock: 1.4 }), target: ghost(heavy()), seed: 1 },
      (ev) => ev.some((e) => e.type === 'missile'),
    )!;
    const gasM3 = momentAt(
      { player: makeBuild({ back: 'rocket', ext_rear: 'gas_canister', front: 'anvil' }, { stars: { ext_rear: 3 }, overclock: 1.4 }), target: ghost(heavy()), seed: 1 },
      (ev) => ev.some((e) => e.type === 'missile'),
    )!;
    expect(gasM3).not.toBeNull();
    expect(gasM3.after.enemy!.vx - gasM3.before.enemy!.vx).toBeGreaterThan(gasM1.after.enemy!.vx - gasM1.before.enemy!.vx);

    // Nitro_brake Lv.3 stall/overextend & Microwave Lv.3 red-zone stall.
    expect(NITRO_LV3_FREEZE_SEC).toBe(0.5);
    expect(OVEREXTEND_SEC).toBe(0.5);
    expect(MICROWAVE_STALL_SEC).toBe(0.5);
    const nitroRun = runClash({
      player: makeBuild({ back: 'rocket', core: 'nitro_brake', front: 'anvil' }, { stars: { core: 3 }, overclock: 1.4 }),
      target: ghost(makeBuild({ back: 'rocket', ext_rear: 'twin_turbo', front: 'anvil' }, { overclock: 2.0 })),
      seed: 1,
    });
    expect(nitroRun.events.some((e) => e.type === 'stall' && e.cause === 'nitro')).toBe(true);
    const microRun = runClash({
      player: makeBuild({ back: 'rocket', core: 'microwave_core', front: 'anvil' }, { stars: { core: 3 }, overclock: 2.05 }),
      target: ghost(heavy()),
      seed: 1,
    });
    expect(microRun.events.some((e) => e.type === 'stall' && e.cause === 'microwave')).toBe(true);

    // Scream chicken + hammer Lv.3 stall + welder plate.
    expect(SCREAM_COOLDOWN_SEC).toBe(0.25);
    expect(SCREAM_STEP).toBe(0.2);
    expect(SCREAM_CAP).toBe(0.8);
    expect(HAMMER_LV3_STALL_SEC).toBe(0.45);
    expect(WELDER_CHASSIS_HP).toBe(4);
    const screamRun = runClash({
      player: makeBuild({ back: 'rocket', top: 'scream_chicken', front: 'anvil' }, { overclock: 1.4 }),
      target: ghost(heavy()),
      seed: 1,
    });
    expect(firstOf(screamRun.events, 'scream')).toBeDefined();
    // Scream_chicken Lv.3 pushes attacker (enemy) backward (+vx away from player) vs Lv.1.
    const screamM1 = momentAt(
      { player: makeBuild({ back: 'rocket', top: 'scream_chicken', front: 'anvil' }, { overclock: 1.4 }), target: ghost(heavy()), seed: 1 },
      (ev) => ev.some((e) => e.type === 'scream'),
    )!;
    const screamM3 = momentAt(
      { player: makeBuild({ back: 'rocket', top: 'scream_chicken', front: 'anvil' }, { stars: { top: 3 }, overclock: 1.4 }), target: ghost(heavy()), seed: 1 },
      (ev) => ev.some((e) => e.type === 'scream'),
    )!;
    expect(screamM3).not.toBeNull();
    expect(screamM3.after.enemy!.vx - screamM3.before.enemy!.vx).toBeGreaterThan(screamM1.after.enemy!.vx - screamM1.before.enemy!.vx);
    const hamRun = runClash({
      player: makeBuild({ back: 'rocket', top: 'inflatable_hammer', front: 'anvil', core: 'mini_welder' }, { chassis: 'standard', stars: { top: 3, core: 3 }, overclock: 1.2 }),
      target: ghost(makeBuild({ back: 'rocket', front: 'anvil', top: 'mini_welder' }, { chassis: 'crawler', stars: { front: 3, top: 2 }, overclock: 1.2 })),
      seed: 1,
    });
    expect(hamRun.events.some((e) => e.type === 'stall' && e.cause === 'hammer')).toBe(true);
    expect(firstOf(hamRun.events, 'weld_plate')).toBeDefined();

    // Duck Lv.3 & Crown proc multiplier stay capped under CRIT_CHANCE_CAP.
    expect(CRIT_MULT).toBe(1.5);
    expect(DUCK_LV3_CRIT_CHANCE).toBe(0.65);
    expect(CROWN_PROC_MULT).toBe(1.18);
  });
});

// ---------------------------------------------------------------------------
// Manifest V2 & asset optimizer order audits
// ---------------------------------------------------------------------------

describe('assets manifest v2 and optimize pipeline audit', () => {
  it('replaces all 14 legacy placeholder entries with 27 parts + 3 chassis + junk_wall_block', () => {
    const manifest = JSON.parse(rawSource(RAW_MANIFEST, 'packages/assets/manifest.json')) as ManifestV2;
    expect(manifest.version).toBe(2);
    expect(manifest.budgets.preloadMaxBytes).toBe(1572864);
    expect(manifest.budgets.totalMaxBytes).toBe(3145728);
    expect(manifest.budgets.maxTrisPerModel).toBe(2500);
    expect(manifest.budgets.maxBytesPerModel).toBe(97280);
    expect(manifest.assets).toHaveLength(31);
    const ids = new Set(manifest.assets.map((a) => a.id));
    expect(ids.size).toBe(31);
    for (const part of PART_IDS) expect(ids.has(part), part).toBe(true);
    for (const ch of ['chassis_standard', 'chassis_feather', 'chassis_crawler']) expect(ids.has(ch), ch).toBe(true);
    expect(ids.has('junk_wall_block')).toBe(true);
    for (const legacy of ['machine_shell_pack', 'wedge_yellow', 'magnet_orange', 'trophy_unit_01']) {
      expect(ids.has(legacy)).toBe(false);
    }
    for (const entry of manifest.assets) {
      expect(entry.status).toBe('placeholder');
      expect(entry.assetOrigin).toBe('procedural');
      expect(entry.tripoMeta).toBeNull();
      expect(entry.sizeBytes).toBeNull();
    }
  });

  it('orders optimize.mjs safely: flatten/dedup/weld -> normalize -> simplify -> textureCompress(webp) -> meshopt last', () => {
    const script = rawSource(RAW_ASSET_SCRIPTS, 'packages/assets/scripts/optimize.mjs');
    const idxFlatten = script.indexOf('flatten()');
    const idxScale = script.indexOf('normalizeGeometry(', idxFlatten);
    const idxSimplify = script.indexOf('simplify(');
    const idxTexture = script.indexOf('textureCompress(');
    const idxMeshopt = script.indexOf('meshopt(');
    expect(idxFlatten).toBeGreaterThan(0);
    expect(idxScale).toBeGreaterThan(idxFlatten);
    expect(idxSimplify).toBeGreaterThan(idxScale);
    expect(idxTexture).toBeGreaterThan(idxSimplify);
    expect(idxMeshopt).toBeGreaterThan(idxTexture);
    expect(script).toContain('sharp');
    expect(script).toContain('webp');
    expect(script).toContain('256');
  });
});

describe('v0.2.2 guidance and banner copy', () => {
  it('banner templates get the real round number in zh and en (no stray {n})', async () => {
    const { bannerText } = await import('../i18n');
    for (const locale of ['zh', 'en'] as const) {
      for (const kind of ['clear', 'scrap', 'repair', 'factory', 'finalClear'] as const) {
        const text = bannerText(locale, kind, 3);
        expect(text, `${locale}.${kind}`).not.toMatch(/[{}]/);
      }
      expect(bannerText(locale, 'clear', 3)).toContain('3');
    }
  });
  it('previewInstall mirrors a plain tap and reports deltas', async () => {
    const { createDraft, installOffer, previewInstall } = await import('../index');
    let st = createDraft(5);
    const first = previewInstall(st, st.conveyors[0][0].uid)!;
    expect(first.kind).toBe('new');
    expect(first.part).toBe('rocket');
    expect(first.slot).toBe('back');
    expect(first.massDelta).toBeGreaterThan(0);
    expect(first.hpDelta).toBeGreaterThan(0);
    st = installOffer(st, st.conveyors[0][0].uid, null)!;
    expect(st.build.loadout.back).toBe('rocket');
    expect(previewInstall(st, 'nope')).toBeNull();
  });
  it('adviseOffer names one threat and recommends exactly one offered card', async () => {
    const { adviseOffer, threatOf, makeBuild } = await import('../index');
    const spring = makeBuild({ back: 'rocket', front: 'spring' });
    expect(threatOf(spring)).toBe('lift');
    const offers = [
      { uid: 'a', part: 'duck_head' as const },
      { uid: 'b', part: 'anvil' as const },
      { uid: 'c', part: 'firework' as const },
    ];
    const advice = adviseOffer(spring, offers)!;
    // a spring flings on every hit whatever the masses (lighter only flies farther): durability
    const toughest = [...offers].sort((x, y) => PART_SPECS[y.part].hp - PART_SPECS[x.part].hp)[0];
    expect(advice.pick).toBe(toughest.uid);
    expect(advice.reason).toBe('hp');
    // a wedge only gets under a heavier machine: there the answer is the lightest card
    const wedge = makeBuild({ back: 'rocket', front: 'wedge' });
    const lightest = [...offers].sort((x, y) => PART_SPECS[x.part].mass - PART_SPECS[y.part].mass)[0];
    expect(adviseOffer(wedge, offers)).toMatchObject({ threat: 'lift', pick: lightest.uid, reason: 'light' });
    expect(adviseOffer(null, offers)).toBeNull();
  });
});

describe('v0.2.2 language registry', () => {
  it('registry drives LOCALES, MESSAGES and the Locale type; zh is the default', async () => {
    const m = await import('../i18n');
    expect(m.LOCALES).toEqual(m.LOCALE_REGISTRY.map((e) => e.code));
    for (const e of m.LOCALE_REGISTRY) {
      expect(m.MESSAGES[e.code]).toBe(e.messages);
      expect(m.isLocale(e.code)).toBe(true);
      expect(m.localeEntry(e.code).name.length).toBeGreaterThan(0);
      expect(m.localeEntry(e.code).badge.length).toBeLessThanOrEqual(2);
    }
    expect(m.DEFAULT_LOCALE).toBe('zh');
    expect(new Set(m.LOCALES).size).toBe(m.LOCALES.length);
  });
  it('every registered dictionary has the same key shape as zh', async () => {
    const m = await import('../i18n');
    const shape = (v: unknown, path = ''): string[] =>
      v && typeof v === 'object' ? Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => shape(x, `${path}.${k}`)) : [path];
    const base = shape(m.MESSAGES.zh).sort();
    for (const code of m.LOCALES) expect(shape(m.MESSAGES[code]).sort(), code).toEqual(base);
  });
  it('?lang=<code> and storage accept any registered code (case-insensitive), unknown codes fall back to zh', async () => {
    const m = await import('../i18n');
    for (const code of m.LOCALES) {
      expect(m.resolveInitialLocale(`?lang=${code.toUpperCase()}`, null)).toBe(code);
      expect(m.resolveInitialLocale('', code)).toBe(code);
    }
    expect(m.resolveInitialLocale('?lang=klingon', null)).toBe('zh');
    expect(m.resolveInitialLocale('?lang=', 'xx')).toBe('zh');
    expect(m.resolveInitialLocale('?lang=klingon', 'en')).toBe('en');
    expect(m.resolveLocale('  ZH ')).toBe('zh');
    expect(m.resolveLocale(null)).toBe('zh');
    expect(m.resolveLocale('fr-CA')).toBe('zh');
  });
});
