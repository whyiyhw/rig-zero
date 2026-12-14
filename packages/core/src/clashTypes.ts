/**
 * RIG-0 v2 shared shapes: 24 parts, 6 slots, 3 chassis, 4 synergies.
 *
 * Pure data module. It holds id lists and the event / snapshot vocabulary that
 * the solver, the renderer, the HUD and the cloud endpoint all speak. No
 * behaviour beyond `starOf` lives here.
 */

// ---------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------

export const PART_IDS = [
  'rocket',
  'firework',
  'twin_turbo',
  'nitro_brake',
  'gas_canister',
  'warp_thruster',
  'anvil',
  'spring',
  'wedge',
  'oil_sprayer',
  'buzzsaw',
  'suction_grapple',
  'bomb',
  'magnet',
  'reflect_mirror',
  'mag_thief',
  'microwave_core',
  'chrono_watch',
  'duck_head',
  'scream_chicken',
  'toaster_eject',
  'inflatable_hammer',
  'mini_welder',
  'crown_beacon',
  // v0.3 out-of-run unlocks: appended so every existing challenge code keeps its meaning.
  'bumper_pad',
  'jet_skates',
  'party_horn',
] as const;
export type PartId = (typeof PART_IDS)[number];

/** Parts that only reach the belts after an out-of-run unlock (`./postgame`). */
export const UNLOCKABLE_PART_IDS = ['bumper_pad', 'jet_skates', 'party_horn'] as const satisfies readonly PartId[];
export type UnlockablePartId = (typeof UNLOCKABLE_PART_IDS)[number];

/** The 24 parts every run (and every daily challenge) draws from. */
export const BASE_PART_IDS: readonly PartId[] = PART_IDS.filter((id) => !(UNLOCKABLE_PART_IDS as readonly string[]).includes(id));

/** Nose to tail. Also the canonical slot order of the V2 challenge code. */
export const SLOT_IDS = ['ext_front', 'front', 'top', 'core', 'back', 'ext_rear'] as const;
export type SlotId = (typeof SLOT_IDS)[number];

/** Slots every chassis has from round 1. */
export const BASE_SLOT_IDS = ['front', 'top', 'core', 'back'] as const;

/** Extension slots in the order bounty rewards unlock them. */
export const EXT_SLOT_IDS = ['ext_rear', 'ext_front'] as const;

export const CHASSIS_IDS = ['standard', 'feather', 'crawler'] as const;
export type ChassisId = (typeof CHASSIS_IDS)[number];

export const SYNERGY_IDS = ['trickster', 'juggernaut', 'thermo', 'toybox'] as const;
export type SynergyId = (typeof SYNERGY_IDS)[number];

export const PART_FAMILIES = ['propulsion', 'front', 'core', 'toy'] as const;
export type PartFamily = (typeof PART_FAMILIES)[number];

export const RARITIES = ['C', 'R', 'E', 'L'] as const;
export type Rarity = (typeof RARITIES)[number];

export type StarLevel = 1 | 2 | 3;

export type Side = 'player' | 'enemy';

// ---------------------------------------------------------------------------
// Builds
// ---------------------------------------------------------------------------

export type Loadout = Partial<Record<SlotId, PartId>>;
export type StarMap = Partial<Record<SlotId, StarLevel>>;

/** Everything the solver needs to field a machine. */
export interface MachineBuild {
  readonly chassis: ChassisId;
  readonly loadout: Loadout;
  readonly stars: StarMap;
  readonly overclock: number;
}

/** Star level of an installed part; parts without an entry are Lv.1. */
export function starOf(stars: StarMap | undefined, slot: SlotId): StarLevel {
  return stars?.[slot] ?? 1;
}

// ---------------------------------------------------------------------------
// Enemy intel (bounty card)
// ---------------------------------------------------------------------------

/** Two-character weakness badges shown on the folded bounty capsule. */
export type WeaknessTag = 'oil' | 'wedge' | 'steal' | 'saw' | 'blast';

/** Optional AI-opponent tag a ghost may carry (Batch 4A). Language neutral keys only. */
export interface AiTag {
  readonly provider?: string;
  readonly mode?: string;
  readonly intentKey?: string;
}

export interface EnemyIntel {
  /** Handle such as `@UNIT_00_PRIME`; language neutral. */
  readonly name: string;
  readonly build: MachineBuild;
  readonly bounty: boolean;
  readonly weakness: readonly WeaknessTag[];
  /** Synergy the opponent leans on hardest, for the capsule icon. */
  readonly family: SynergyId | null;
  /** Set when the opponent came from an AI-assisted ghost; absent otherwise. */
  readonly aiTag?: AiTag;
}

// ---------------------------------------------------------------------------
// Targets & outcomes
// ---------------------------------------------------------------------------

export type ClashTarget =
  | { readonly kind: 'wall' }
  | {
      readonly kind: 'ghost';
      readonly name: string;
      readonly build: MachineBuild;
      readonly bounty?: boolean;
    };

export type WinReason =
  | 'wall_cleared'
  | 'out_of_bounds'
  | 'core_destroyed'
  | 'mutual_destruction'
  | 'timeout';

/**
 * Per-round record shown by the HUD round dots. `avenged` marks a round that was
 * lost once and then cleared on the repair retry; `failed` is the round that
 * spent the last integrity cell.
 */
export type RoundStatus = 'pending' | 'active' | 'won' | 'avenged' | 'failed';

/**
 * Where a ghost feed answer came from. The client switches to its local seed
 * pool for everything except `kv` and `jev` (a Jev-picked opponent, Batch 4A).
 */
export type GhostSource = 'kv' | 'empty' | 'unbound' | 'disabled' | 'jev';

/** Closed set of tactical intents a Jev opponent can carry on `AiTag.intentKey`. */
export const AI_INTENT_KEYS = ['anti_heavy', 'anti_trickster', 'anti_thermo', 'anti_overclock', 'anti_toybox', 'balanced_rival'] as const;
export type AiIntentKey = (typeof AI_INTENT_KEYS)[number];

export type TrackMod = 'oilFloor' | 'redHeat' | 'shortTrack' | 'fastClock';

/**
 * Physical span of one clash. `half` is the out-of-bounds line, `end` is where the rail physically
 * stops; `shortTrack` shrinks both (and the spawn distance) by the same factor.
 */
export interface RailSpan {
  readonly half: number;
  readonly end: number;
  /** Distance from centre each machine spawns at. */
  readonly spawn: number;
}

export type ClashConfig = {
  readonly player: MachineBuild;
  readonly target: ClashTarget;
  readonly seed: number;
  readonly trackMod?: TrackMod;
};

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** Sound cues the renderer may pull off a hit event. */
export type AudioTag =
  | 'quack'
  | 'anvil'
  | 'spring'
  | 'bomb'
  | 'saw'
  | 'oil'
  | 'thief'
  | 'mirror'
  | 'watch'
  | 'toast'
  | 'weld'
  | 'hammer'
  | 'chicken';

export type BreakCause = 'hit' | 'slam' | 'bomb' | 'burn' | 'saw' | 'destroyed' | 'shakeoff';

export type ClashEvent =
  | {
      readonly type: 'shakeoff';
      readonly car: Side;
      readonly slot: SlotId;
      readonly part: PartId;
      readonly star: StarLevel;
      readonly debrisId: number;
    }
  | {
      /** The opponent sprayed oil into this car's half of the rail. */
      readonly type: 'oil_spray';
      readonly car: Side;
      readonly x0: number;
      readonly x1: number;
      /** Tick the slick dries out. */
      readonly until: number;
    }
  | { readonly type: 'oil_slip'; readonly car: Side }
  | { readonly type: 'oil_ignite'; readonly car: Side; readonly dps: number }
  | { readonly type: 'grapple'; readonly car: Side; readonly target: Side }
  | {
      readonly type: 'magnet_yank';
      readonly car: Side;
      readonly target: Side;
      readonly part: PartId;
      readonly slot: SlotId;
      readonly x: number;
      readonly y: number;
    }
  | {
      /** `installed` is the thief's slot that received the part, or null when it became thrust. */
      readonly type: 'thief_steal';
      readonly car: Side;
      readonly target: Side;
      readonly slot: SlotId;
      readonly part: PartId;
      readonly star: StarLevel;
      readonly installed: SlotId | null;
    }
  | {
      readonly type: 'hit';
      readonly x: number;
      readonly y: number;
      /** Raw kinetic energy of the closing speed (J) */
      readonly energy: number;
      /** Raw energy x player power x crit, i.e. what the LED ticker shows (J) */
      readonly joules: number;
      readonly crit: boolean;
      readonly combo: number;
      readonly tags: readonly AudioTag[];
      readonly playerDealt: number;
      readonly enemyDealt: number;
      /** Whose nose rode high enough to strike the other machine's top slot first */
      readonly highHit: Side | null;
      /** True on the very first impact of the clash (most one-shot parts key off this) */
      readonly first: boolean;
      /**
       * Knockback this blow dealt. `onPlayer`/`onEnemy` are the combined multipliers each side took
       * (chassis, synergy, buffer, weight ratio, hammers); `hammer` lists the sides whose live
       * inflatable hammer, as the attacker, made the other side take extra knockback. Output only.
       */
      readonly knock?: { readonly onPlayer: number; readonly onEnemy: number; readonly hammer: readonly Side[] };
    }
  | {
      readonly type: 'reflect';
      readonly car: Side;
      readonly amount: number;
      readonly capped: boolean;
    }
  | {
      readonly type: 'lift';
      readonly car: Side;
      readonly target: Side;
      readonly part: 'spring' | 'wedge';
      readonly vy: number;
    }
  | {
      readonly type: 'saw';
      readonly car: Side;
      readonly target: Side;
      readonly segments: number;
      readonly damage: number;
      /** HP restored to the saw's owner when a Lv.3 blade saws a part off. */
      readonly healed: number;
    }
  | { readonly type: 'scream'; readonly car: Side; readonly bonus: number }
  | { readonly type: 'burn'; readonly car: Side; readonly dps: number }
  | { readonly type: 'shrapnel'; readonly car: Side; readonly part: PartId; readonly damage: number }
  | { readonly type: 'cracker'; readonly car: Side; readonly count: number }
  | { readonly type: 'missile'; readonly car: Side; readonly damage: number }
  | {
      /** A stall cut the named car's thrust: nitro freeze, microwave EM, hammer bonk, overextend. */
      readonly type: 'stall';
      readonly car: Side;
      readonly seconds: number;
      readonly cause: 'nitro' | 'microwave' | 'hammer' | 'overextend';
    }
  | { readonly type: 'toast_block'; readonly car: Side }
  | { readonly type: 'chrono_save'; readonly car: Side }
  | { readonly type: 'weld_plate'; readonly car: Side }
  | {
      readonly type: 'wall_break';
      readonly index: number;
      readonly cause: 'direct' | 'topple' | 'blast';
      readonly x: number;
      readonly y: number;
      readonly joules: number;
      readonly debrisId: number;
      readonly combo: number;
    }
  | {
      readonly type: 'break';
      readonly car: Side;
      readonly slot: SlotId;
      readonly part: PartId;
      readonly star: StarLevel;
      readonly cause: BreakCause;
      readonly debrisId: number;
    }
  | { readonly type: 'second_slam'; readonly car: Side; readonly x: number; readonly joules: number; readonly combo: number }
  | {
      readonly type: 'bomb_blast';
      readonly car: Side;
      readonly x: number;
      readonly y: number;
      readonly radius: number;
      readonly energy: number;
      readonly joules: number;
      readonly combo: number;
    }
  | { readonly type: 'out_of_bounds'; readonly car: Side }
  | { readonly type: 'core_destroyed'; readonly car: Side }
  | { readonly type: 'end'; readonly winner: Side; readonly reason: WinReason };

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

export interface DebrisState {
  readonly id: number;
  readonly kind: 'part' | 'junk';
  readonly part: PartId | null;
  /** Colour/shape variant for junk blocks and captured-part lookups */
  readonly variant: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Tumble in the rail plane */
  rot: number;
  spin: number;
  /** Roll around the rail axis (visual) */
  roll: number;
  rollSpin: number;
  rest: boolean;
}

export interface PartSnapshot {
  readonly id: PartId;
  readonly star: StarLevel;
  readonly hp: number;
  readonly maxHp: number;
}

/** Oil slick currently visible on the rail. */
export interface OilZoneSnapshot {
  readonly owner: Side;
  readonly x0: number;
  readonly x1: number;
  /** Seconds left before it dries out */
  readonly left: number;
  readonly lit: boolean;
}

export interface CarSnapshot {
  readonly side: Side;
  readonly name: string;
  readonly chassis: ChassisId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pitch: number;
  hp: number;
  readonly maxHp: number;
  mass: number;
  /** Current thrust in N (0 while rattling / airborne) */
  readonly thrustNow: number;
  readonly thrustMax: number;
  /** Seconds of thrust cut left (rattle, stalls) */
  readonly stun: number;
  readonly destroyed: boolean;
  readonly out: boolean;
  readonly launched: boolean;
  readonly hitFlash: number;
  readonly slipping: boolean;
  readonly burning: number;
  parts: Partial<Record<SlotId, PartSnapshot>>;
  /** Opponent parts ripped away by a magnet */
  readonly captured: readonly PartId[];
}

export interface BlockSnapshot {
  readonly id: number;
  readonly col: number;
  readonly row: number;
  readonly x: number;
  readonly y: number;
  readonly falling: boolean;
  readonly tilt: number;
}

export interface ClashResult {
  readonly winner: Side;
  readonly reason: WinReason;
  readonly decideTick: number;
  /** Tick the clash stopped producing motion (verdict + settle) */
  readonly endTick: number;
  readonly blocksBroken: number;
  readonly maxHitEnergy: number;
  readonly totalEnergy: number;
  readonly maxCombo: number;
}

export interface ClashSnapshot {
  readonly tick: number;
  readonly time: number;
  readonly player: CarSnapshot;
  readonly enemy: CarSnapshot | null;
  readonly debris: readonly DebrisState[];
  readonly oil: readonly OilZoneSnapshot[];
  readonly blocks: readonly BlockSnapshot[];
  readonly combo: number;
  readonly totalEnergy: number;
  readonly maxHitEnergy: number;
  readonly blocksBroken: number;
  readonly done: boolean;
  readonly result: ClashResult | null;
  /** Rail geometry this clash runs on (`shortTrack` shrinks it); HUD strips scale against this. */
  readonly rail: RailSpan;
  /** Tick cap before the integrity verdict (`fastClock` cuts it to 4.5 s). */
  readonly maxTicks: number;
}

export interface Clash {
  readonly target: ClashTarget;
  /** Advance exactly one tick and return everything that happened */
  step(): ClashEvent[];
  getSnapshot(): ClashSnapshot;
  isDone(): boolean;
  getResult(): ClashResult | null;
}

export interface ClashRun {
  readonly result: ClashResult;
  readonly events: readonly ClashEvent[];
  readonly snapshot: ClashSnapshot;
}
