/**
 * RIG-0 v2 build synergies (2-piece bonus / 3-piece perk), their hard caps,
 * and the counter queries behind the folded bounty capsule.
 *
 * A synergy counts distinct part ids carrying its tag: two different ids
 * switch on the bonus, 3 switch on the perk. Stacked copies of one part
 * never count twice.
 */

import {
  CHASSIS_SPECS,
  PART_SPECS,
  installedParts,
  massOfBuild,
  partMass,
  type InstalledPart,
  type PartView,
} from './parts';
import {
  SYNERGY_IDS,
  type EnemyIntel,
  type MachineBuild,
  type SynergyId,
  type WeaknessTag,
} from './clashTypes';

export interface SynergyState {
  /** Distinct part ids carrying each tag. */
  readonly distinct: Readonly<Record<SynergyId, number>>;
  /** 0 = off, 1 = 2-piece bonus, 2 = 3-piece perk. */
  readonly level: Readonly<Record<SynergyId, 0 | 1 | 2>>;
}

export function synergyOfParts(list: readonly InstalledPart[]): SynergyState {
  const seen: Record<SynergyId, Set<string>> = {
    trickster: new Set(),
    juggernaut: new Set(),
    thermo: new Set(),
    toybox: new Set(),
  };
  for (const p of list) seen[PART_SPECS[p.id].synergy].add(p.id);
  const distinct = {} as Record<SynergyId, number>;
  const level = {} as Record<SynergyId, 0 | 1 | 2>;
  for (const id of SYNERGY_IDS) {
    distinct[id] = seen[id].size;
    level[id] = seen[id].size >= 3 ? 2 : seen[id].size >= 2 ? 1 : 0;
  }
  return { distinct, level };
}

export function synergyOf(build: PartView): SynergyState {
  return synergyOfParts(installedParts(build));
}

/** Tags with at least the two-piece bonus, in canonical order. */
export function activeSynergies(state: SynergyState): SynergyId[] {
  return SYNERGY_IDS.filter((id) => state.level[id] >= 1);
}

// ---------------------------------------------------------------------------
// Caps and coefficients (all deterministic, all bounded)
// ---------------------------------------------------------------------------

/** trickster 2-piece: steal and oil effect. */
export const TRICKSTER_EFFECT_MULT = 1.25;
/** trickster 2-piece: a wedge also lifts foes down to this fraction of its own mass. */
export const TRICKSTER_LIFT_THRESHOLD = 0.8;
export const TRICKSTER_DR_PER_KG = 0.01;
export const TRICKSTER_DR_CAP = 0.3;
export const TRICKSTER_LAUNCH_PER_KG = 0.012;
export const TRICKSTER_LAUNCH_CAP = 0.35;

/** juggernaut 2-piece: extra armour on the chassis and the front-line parts. */
export const JUGGERNAUT_ARMOR = 0.22;
/** juggernaut 3-piece: normal knockback and terrain slowdown keep half their effect. */
export const JUGGERNAUT_KNOCKBACK_MULT = 0.5;
export const JUGGERNAUT_TERRAIN_MULT = 0.5;

export const THERMO_BLAST_BONUS = 0.3;
export const THERMO_SHRAPNEL_HP = 18;

export const TOYBOX_CRIT_BONUS = 0.15;
export const TOYBOX_IMBALANCE_SEC = 0.3;
export const TOYBOX_STACK_BONUS = 0.1;
export const TOYBOX_STACK_CAP = 5;

/** Heavier than this and an oil slick steals your grip. */
export const OIL_HEAVY_MASS = 34;
/** mag_thief can only rip away parts up to this mass (before the trickster bonus). */
export const MAG_THIEF_MAX_MASS = 10;

export interface UnderdogBonus {
  /** Fraction of damage removed, 0..TRICKSTER_DR_CAP. */
  readonly dr: number;
  /** Extra launch energy, 0..TRICKSTER_LAUNCH_CAP. */
  readonly launch: number;
}

/**
 * trickster 3-piece: while lighter than the opponent, every missing kilogram
 * adds 1% damage reduction (capped at 30%) and 1.2% launch energy (capped at 35%).
 */
export function tricksterUnderdog(state: SynergyState, ownMass: number, foeMass: number): UnderdogBonus {
  if (state.level.trickster < 2 || ownMass >= foeMass) return { dr: 0, launch: 0 };
  const deficit = foeMass - ownMass;
  return {
    dr: Math.min(TRICKSTER_DR_CAP, TRICKSTER_DR_PER_KG * deficit),
    launch: Math.min(TRICKSTER_LAUNCH_CAP, TRICKSTER_LAUNCH_PER_KG * deficit),
  };
}

/** juggernaut 2-piece: damage to the chassis and front-line parts is divided by this. */
export function armorDivisor(state: SynergyState): number {
  return state.level.juggernaut >= 1 ? 1 + JUGGERNAUT_ARMOR : 1;
}

export function blastBonus(state: SynergyState): number {
  return state.level.thermo >= 1 ? 1 + THERMO_BLAST_BONUS : 1;
}

// ---------------------------------------------------------------------------
// Counter cycle
// ---------------------------------------------------------------------------

/**
 * juggernaut (armoured shove) loses to trickster (wedge lift, oil slip, theft)
 * loses to thermo / toybox (blast fragments, high-line piercing) loses back to
 * juggernaut (burst cannot crack a wall of steel).
 */
export const COUNTER_TABLE: Readonly<Record<SynergyId, readonly SynergyId[]>> = {
  trickster: ['thermo', 'toybox'],
  juggernaut: ['trickster'],
  thermo: ['juggernaut', 'trickster'],
  toybox: ['juggernaut'],
};

export function countersAgainst(synergy: SynergyId): readonly SynergyId[] {
  return COUNTER_TABLE[synergy];
}

/** The synergy an opponent leans on hardest, for the capsule icon. */
export function dominantSynergy(state: SynergyState): SynergyId | null {
  let best: SynergyId | null = null;
  for (const id of SYNERGY_IDS) {
    if (state.distinct[id] > 0 && (best === null || state.distinct[id] > state.distinct[best])) best = id;
  }
  return best;
}

/** Weakness badges for a machine: what a lighter challenger should bring. */
export function weaknessTagsOf(build: MachineBuild): WeaknessTag[] {
  const state = synergyOf(build);
  const parts = installedParts(build);
  const mass = massOfBuild(build);
  const tags: WeaknessTag[] = [];
  // Slip and lift badges still apply to the heavy builds that only resist them.
  if (mass > OIL_HEAVY_MASS) tags.push('oil');
  if (mass >= 30) tags.push('wedge');
  for (const p of parts) {
    if (p.slot !== 'core' && partMass(p.id, p.star) <= MAG_THIEF_MAX_MASS) {
      tags.push('steal');
      break;
    }
  }
  if (parts.some((p) => p.id === 'anvil' || p.id === 'magnet') || state.level.juggernaut >= 1) tags.push('saw');
  if (CHASSIS_SPECS[build.chassis].hp <= 70 || parts.length <= 2) tags.push('blast');
  return tags;
}

export function intelOf(name: string, build: MachineBuild, bounty = false): EnemyIntel {
  return {
    name,
    build,
    bounty,
    weakness: weaknessTagsOf(build),
    family: dominantSynergy(synergyOf(build)),
  };
}
