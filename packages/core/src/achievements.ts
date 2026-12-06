/**
 * RIG-0 v0.1.5 cross-run retention: champion garage (12-slot FIFO), UNIT CODEX
 * lighting and the 10 industrial QC badges.
 *
 * Pure computation only. This module never touches the DOM or any browser
 * storage; the UI layer owns persistence and hands plain JSON in and out.
 * Everything that comes back from storage goes through the `normalize*`
 * functions here, which rebuild each record from validated fields only, so a
 * dirty payload can neither crash a caller nor smuggle extra data through.
 */

import {
  PART_IDS,
  SYNERGY_IDS,
  type AiTag,
  type ChassisId,
  type MachineBuild,
  type PartId,
  type SynergyId,
} from './clashTypes';
import { decodeVsCode, encodeVsCode, V2_CODE_LENGTH } from './codec';
import { INTEGRITY_CELLS } from './draft';
import { installedParts, OVERCLOCK_RED_MIN, ROUND_COUNT } from './parts';
import { synergyOf } from './synergy';

// ---------------------------------------------------------------------------
// Champion garage
// ---------------------------------------------------------------------------

export const GARAGE_LIMIT = 12;
export const GARAGE_VERSION = 1;
/** Hard budget for the serialised garage (the entry never stores a screenshot). */
export const GARAGE_MAX_BYTES = 4096;

/** `w` = cleared first try, `a` = avenged after a repair. */
export type GarageRound = 'w' | 'a';

export interface GarageEntry {
  readonly v: 1;
  /** V2 18-character challenge code: the machine itself. */
  readonly vsCode: string;
  /** Language-neutral model line: chassis id plus installed part ids joined by `+`. */
  readonly model: string;
  readonly chassis: ChassisId;
  /** Leading synergy of the machine, null when none is switched on. */
  readonly synergy: SynergyId | null;
  /** Integrity cells left at the factory gate. */
  readonly shield: number;
  /** Epoch milliseconds. */
  readonly at: number;
  readonly maxJoules: number;
  readonly totalJoules: number;
  readonly serial: string;
  /** Six chars of `w` / `a`, one per round. */
  readonly rounds: string;
}

export interface GarageEntryInput {
  readonly build: MachineBuild;
  readonly shield: number;
  readonly at: number;
  readonly maxJoules?: number;
  readonly totalJoules?: number;
  readonly serial?: string;
  readonly rounds?: string;
}

/** Highest synergy level wins, then more distinct parts, then canonical order. */
export function leadingSynergy(build: MachineBuild): SynergyId | null {
  const s = synergyOf(build);
  let best: SynergyId | null = null;
  for (const id of SYNERGY_IDS) {
    if (s.level[id] < 1) continue;
    if (
      best === null ||
      s.level[id] > s.level[best] ||
      (s.level[id] === s.level[best] && s.distinct[id] > s.distinct[best])
    ) {
      best = id;
    }
  }
  return best;
}

export function modelKey(build: MachineBuild): string {
  return [build.chassis, ...installedParts(build).map((p) => p.id)].join('+');
}

function finiteNonNegative(value: unknown, cap: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.min(Math.max(Math.round(n), 0), cap);
}

function cleanSerial(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9-]{1,24}$/.test(value) ? value : '';
}

function cleanRounds(value: unknown): string {
  return typeof value === 'string' && new RegExp(`^[wa]{${ROUND_COUNT}}$`).test(value) ? value : 'w'.repeat(ROUND_COUNT);
}

/** Rebuild a garage entry from validated fields; null when the machine is not a real V2 code. */
export function normalizeGarageEntry(raw: unknown): GarageEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== GARAGE_VERSION) return null;
  if (typeof r.vsCode !== 'string') return null;
  const code = r.vsCode.trim().toUpperCase();
  if (code.length !== V2_CODE_LENGTH) return null;
  const decoded = decodeVsCode(code);
  if (!decoded || decoded.version !== 2) return null;
  const at = typeof r.at === 'number' && Number.isFinite(r.at) && r.at >= 0 ? Math.floor(r.at) : 0;
  return {
    v: 1,
    vsCode: code,
    model: modelKey(decoded.build),
    chassis: decoded.build.chassis,
    synergy: leadingSynergy(decoded.build),
    shield: finiteNonNegative(r.shield, INTEGRITY_CELLS),
    at,
    maxJoules: finiteNonNegative(r.maxJoules, 999999),
    totalJoules: finiteNonNegative(r.totalJoules, 9999999),
    serial: cleanSerial(r.serial),
    rounds: cleanRounds(r.rounds),
  };
}

export function makeGarageEntry(input: GarageEntryInput): GarageEntry | null {
  return normalizeGarageEntry({
    v: GARAGE_VERSION,
    vsCode: encodeVsCode(input.build),
    shield: input.shield,
    at: input.at,
    maxJoules: input.maxJoules,
    totalJoules: input.totalJoules,
    serial: input.serial,
    rounds: input.rounds,
  });
}

/**
 * Oldest first, newest last. Bad rows are dropped, a repeated machine keeps
 * only its newest row, and the list is cut to the 12 newest (FIFO).
 */
export function normalizeGarage(raw: unknown): GarageEntry[] {
  if (!Array.isArray(raw)) return [];
  const byCode = new Map<string, GarageEntry>();
  for (const item of raw) {
    const entry = normalizeGarageEntry(item);
    if (!entry) continue;
    byCode.delete(entry.vsCode);
    byCode.set(entry.vsCode, entry);
  }
  return [...byCode.values()].slice(-GARAGE_LIMIT);
}

/** Append a freshly won machine; the oldest drops out beyond 12. */
export function addToGarage(list: readonly GarageEntry[], entry: GarageEntry): GarageEntry[] {
  return normalizeGarage([...list, entry]);
}

// ---------------------------------------------------------------------------
// UNIT CODEX lighting
// ---------------------------------------------------------------------------

export const CODEX_VERSION = 1;

export interface CodexProgress {
  readonly v: 1;
  /** Parts that sat on a launched machine at least once. */
  readonly usedPartIds: readonly PartId[];
  /** Parts that reached Lv.3 at least once. */
  readonly goldStarPartIds: readonly PartId[];
}

export const EMPTY_CODEX: CodexProgress = { v: 1, usedPartIds: [], goldStarPartIds: [] };

function partIdList(raw: unknown): PartId[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<PartId>();
  for (const item of raw) {
    if (typeof item === 'string' && (PART_IDS as readonly string[]).includes(item)) seen.add(item as PartId);
  }
  return PART_IDS.filter((id) => seen.has(id));
}

export function normalizeCodex(raw: unknown): CodexProgress {
  if (!raw || typeof raw !== 'object') return EMPTY_CODEX;
  const r = raw as Record<string, unknown>;
  if (r.v !== CODEX_VERSION) return EMPTY_CODEX;
  const used = partIdList(r.usedPartIds);
  const gold = partIdList(r.goldStarPartIds);
  // A Lv.3 part was obviously used too.
  const usedAll = partIdList([...used, ...gold]);
  return { v: 1, usedPartIds: usedAll, goldStarPartIds: gold };
}

/** Light up every part on a launched machine; a Lv.3 part also gets the gold frame. */
export function recordBuildInCodex(progress: CodexProgress, build: MachineBuild): CodexProgress {
  const parts = installedParts(build);
  return normalizeCodex({
    v: CODEX_VERSION,
    usedPartIds: [...progress.usedPartIds, ...parts.map((p) => p.id)],
    goldStarPartIds: [...progress.goldStarPartIds, ...parts.filter((p) => p.star === 3).map((p) => p.id)],
  });
}

export interface CodexCounts {
  readonly used: number;
  readonly gold: number;
  readonly total: number;
}

export function codexCounts(progress: CodexProgress): CodexCounts {
  return { used: progress.usedPartIds.length, gold: progress.goldStarPartIds.length, total: PART_IDS.length };
}

// ---------------------------------------------------------------------------
// Industrial QC badges
// ---------------------------------------------------------------------------

export const ACHIEVEMENT_VERSION = 1;

export const ACHIEVEMENT_IDS = [
  'david_stone',
  'supercritical_miracle',
  'flawless_factory',
  'star_craftsman',
  'bounty_hunter',
  'master_trickster',
  'master_juggernaut',
  'master_thermo',
  'master_toybox',
  'anti_predict_master',
] as const;
export type AchievementId = (typeof ACHIEVEMENT_IDS)[number];

/** Badges that are announced but cannot be earned before v0.2; excluded from the 9/9 count. */
export const PREVIEW_ACHIEVEMENT_IDS: readonly AchievementId[] = ['anti_predict_master'];
export const COUNTED_ACHIEVEMENT_IDS: readonly AchievementId[] = ACHIEVEMENT_IDS.filter(
  (id) => !PREVIEW_ACHIEVEMENT_IDS.includes(id),
);

export const DAVID_STONE_MASS_GAP_KG = 15;
export const BOUNTY_HUNTER_WINS = 2;
export const MASTER_BADGE: Readonly<Record<SynergyId, AchievementId>> = {
  trickster: 'master_trickster',
  juggernaut: 'master_juggernaut',
  thermo: 'master_thermo',
  toybox: 'master_toybox',
};

/** What one launched clash contributed to the run. */
export interface ClashRecord {
  readonly round: number;
  readonly won: boolean;
  /** Total player mass in kg at launch. */
  readonly playerMass: number;
  /** Opponent mass in kg; null against the debris wall. */
  readonly enemyMass: number | null;
  readonly overclock: number;
  /** Player parts shaken off during this clash. */
  readonly shakeoffs: number;
}

/** Everything the badge rules read, gathered by the entry over one run. */
export interface RunSummary {
  readonly outcome: 'factory' | 'scrap';
  readonly integrityLeft: number;
  readonly finalBuild: MachineBuild;
  readonly bountiesWon: number;
  /** A Lv.3 part sat on any launched machine of this run. */
  readonly reachedLv3: boolean;
  readonly clashes: readonly ClashRecord[];
  /** The run beat a Jev nemesis opponent (Batch 4A feeds this through `aiTag`). */
  readonly defeatedJevNemesis?: boolean;
}

/** True for the optional `aiTag` of a Jev nemesis ghost. */
export function isJevNemesisTag(tag: AiTag | null | undefined): boolean {
  return tag?.provider === 'jev' && tag?.mode === 'nemesis';
}

/** Every badge this run qualifies for, in canonical order. */
export function evaluateAchievements(summary: RunSummary): AchievementId[] {
  const earned = new Set<AchievementId>();
  const factory = summary.outcome === 'factory';
  for (const c of summary.clashes) {
    if (!c.won) continue;
    if (c.enemyMass !== null && c.enemyMass - c.playerMass >= DAVID_STONE_MASS_GAP_KG) earned.add('david_stone');
    if (c.overclock >= OVERCLOCK_RED_MIN - 1e-9 && c.shakeoffs === 0) earned.add('supercritical_miracle');
  }
  if (factory && summary.integrityLeft >= INTEGRITY_CELLS) earned.add('flawless_factory');
  if (summary.reachedLv3) earned.add('star_craftsman');
  if (summary.bountiesWon >= BOUNTY_HUNTER_WINS) earned.add('bounty_hunter');
  if (factory) {
    const s = synergyOf(summary.finalBuild);
    for (const id of SYNERGY_IDS) if (s.level[id] >= 2) earned.add(MASTER_BADGE[id]);
  }
  if (summary.defeatedJevNemesis === true) earned.add('anti_predict_master');
  return ACHIEVEMENT_IDS.filter((id) => earned.has(id));
}

export function normalizeAchievements(raw: unknown): AchievementId[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? (raw as { ids?: unknown }).ids : null;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  for (const item of list) if (typeof item === 'string') seen.add(item);
  return ACHIEVEMENT_IDS.filter((id) => seen.has(id));
}

/** Fold a run into the owned set; `fresh` lists the badges that were not owned before. */
export function settleAchievements(
  owned: readonly AchievementId[],
  summary: RunSummary,
): { readonly owned: AchievementId[]; readonly fresh: AchievementId[] } {
  const earned = evaluateAchievements(summary);
  const have = new Set(owned);
  const fresh = earned.filter((id) => !have.has(id));
  return { owned: normalizeAchievements([...owned, ...earned]), fresh };
}

export interface AchievementCounts {
  readonly done: number;
  readonly total: number;
}

/** `done / 9`: the v0.2 preview badge never counts toward the sweep. */
export function achievementCounts(owned: readonly AchievementId[]): AchievementCounts {
  return {
    done: COUNTED_ACHIEVEMENT_IDS.filter((id) => owned.includes(id)).length,
    total: COUNTED_ACHIEVEMENT_IDS.length,
  };
}
