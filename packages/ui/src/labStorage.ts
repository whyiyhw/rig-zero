/**
 * Crash lab save (`rig0.lab.v1`): best stars per work order and one record per shot, for the
 * playtest export. `?test=1` keeps everything in memory. Plan §3.6 / §3.7.
 */
import type { PartId } from '@core/clashTypes';

export const LAB_STORAGE_KEY = 'rig0.lab.v1';

export type LabStars = readonly [boolean, boolean, boolean];

export interface LabShotRecord {
  readonly levelId: string;
  /** Mounted parts (locked ones excluded), sorted. */
  readonly parts: readonly PartId[];
  readonly overclock: number;
  readonly stars: LabStars;
  readonly cleared: boolean;
  /** Deciding tick (120 Hz) when cleared, else null. */
  readonly tick: number | null;
  /** Epoch ms of the launch (device clock). */
  readonly at: number;
  /** Which page load of this browser the shot came from (1-based). */
  readonly session: number;
}

export interface LabSave {
  readonly v: 1;
  readonly best: Readonly<Record<string, LabStars>>;
  readonly shots: readonly LabShotRecord[];
  readonly sessions: number;
}

export const EMPTY_LAB_SAVE: LabSave = { v: 1, best: {}, shots: [], sessions: 0 };

export interface LabStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const isStars = (v: unknown): v is LabStars => Array.isArray(v) && v.length === 3 && v.every((b) => typeof b === 'boolean');

function parseShot(v: unknown): LabShotRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.levelId !== 'string' || !Array.isArray(r.parts) || !r.parts.every((p) => typeof p === 'string')) return null;
  if (typeof r.overclock !== 'number' || !isStars(r.stars) || typeof r.cleared !== 'boolean') return null;
  if (!(r.tick === null || typeof r.tick === 'number') || typeof r.at !== 'number' || typeof r.session !== 'number') return null;
  return {
    levelId: r.levelId,
    parts: r.parts as PartId[],
    overclock: r.overclock,
    stars: r.stars,
    cleared: r.cleared,
    tick: r.tick as number | null,
    at: r.at,
    session: r.session,
  };
}

/** Anything unreadable falls back to an empty save (bad records are dropped one by one). */
export function parseLabSave(raw: string | null): LabSave {
  if (!raw) return EMPTY_LAB_SAVE;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (!o || o.v !== 1) return EMPTY_LAB_SAVE;
    const best: Record<string, LabStars> = {};
    if (o.best && typeof o.best === 'object') {
      for (const [k, v] of Object.entries(o.best as Record<string, unknown>)) if (isStars(v)) best[k] = v;
    }
    const shots = Array.isArray(o.shots) ? o.shots.map(parseShot).filter((x): x is LabShotRecord => x !== null) : [];
    const sessions = typeof o.sessions === 'number' && o.sessions >= 0 ? Math.floor(o.sessions) : 0;
    return { v: 1, best, shots, sessions };
  } catch {
    return EMPTY_LAB_SAVE;
  }
}

export const mergeStars = (a: LabStars | undefined, b: LabStars): LabStars => [!!a?.[0] || b[0], !!a?.[1] || b[1], !!a?.[2] || b[2]];

export interface LabStore {
  get(): LabSave;
  /** This page load's session number. */
  readonly session: number;
  record(shot: Omit<LabShotRecord, 'session'>): LabSave;
  /** The playtest log as pretty JSON, stamped with `exportedAt` (epoch ms). */
  exportJson(now?: number): string;
}

function defaultStorage(): LabStorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function createLabStore(options: { memoryOnly?: boolean; storage?: LabStorageLike | null } = {}): LabStore {
  const storage = options.memoryOnly ? null : options.storage !== undefined ? options.storage : defaultStorage();
  let save: LabSave = EMPTY_LAB_SAVE;
  try {
    save = parseLabSave(storage?.getItem(LAB_STORAGE_KEY) ?? null);
  } catch {
    save = EMPTY_LAB_SAVE;
  }
  const write = (): void => {
    try {
      storage?.setItem(LAB_STORAGE_KEY, JSON.stringify(save));
    } catch {
      // full or blocked storage: keep playing from memory
    }
  };
  save = { ...save, sessions: save.sessions + 1 };
  write();
  const session = save.sessions;
  return {
    get: () => save,
    session,
    record(shot) {
      const rec: LabShotRecord = { ...shot, parts: [...shot.parts].sort(), session };
      save = {
        ...save,
        best: { ...save.best, [shot.levelId]: mergeStars(save.best[shot.levelId], shot.stars) },
        shots: [...save.shots, rec],
      };
      write();
      return save;
    },
    exportJson(now = Date.now()) {
      return JSON.stringify({ ...save, exportedAt: now }, null, 2);
    },
  };
}

/** Two shots this far apart count as a return visit (plan §3.7). */
export const REVISIT_GAP_MS = 8 * 60 * 60 * 1000;

/**
 * Did this player come back on their own? True when, among the shots before the export request
 * `T` (organiser clock, epoch ms), two adjacent ones are at least 8 h apart. `clockOffsetMs` is
 * organiser clock minus device clock; the cut-off on the device clock is `T - clockOffsetMs`.
 */
export function revisitOf(shots: readonly Pick<LabShotRecord, 'at'>[], T: number, clockOffsetMs = 0): boolean {
  const cut = T - clockOffsetMs;
  const at = shots.map((s) => s.at).filter((t) => t < cut).sort((a, b) => a - b);
  for (let i = 1; i < at.length; i++) if (at[i]! - at[i - 1]! >= REVISIT_GAP_MS) return true;
  return false;
}
