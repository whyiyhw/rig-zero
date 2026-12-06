/**
 * Safe persistence for the v0.1.5 garage, codex lighting and badge set.
 *
 * Three keys, JSON only, every access wrapped in try/catch: private browsing
 * modes throw on read, on write and sometimes on merely touching
 * `localStorage`. Whatever is read passes through the pure `normalize*`
 * functions (which re-validate every `vsCode` with `decodeVsCode`); whatever
 * is written is the normalised, whitelisted shape, so a screenshot can never
 * reach storage. In `?test=1` the store is a plain in-memory object that never
 * resolves `localStorage` at all.
 */

import {
  normalizeAchievements,
  normalizeCodex,
  normalizeGarage,
  type AchievementId,
  type CodexProgress,
  type GarageEntry,
} from '@core/achievements';

export const GARAGE_STORAGE_KEY = 'rig0.garage.v1';
export const CODEX_STORAGE_KEY = 'rig0.codex.v1';
export const ACHIEVEMENTS_STORAGE_KEY = 'rig0.achievements.v1';

export interface GarageStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface GarageStoreOptions {
  /** `?test=1`: pure in-memory empty library, real storage is never touched. */
  readonly memoryOnly?: boolean;
  /** Defaults to `localStorage`, looked up lazily and defensively. */
  readonly storage?: GarageStorageLike | null;
}

export interface GarageStore {
  readonly memoryOnly: boolean;
  loadGarage(): GarageEntry[];
  saveGarage(list: readonly GarageEntry[]): boolean;
  loadCodex(): CodexProgress;
  saveCodex(progress: CodexProgress): boolean;
  loadAchievements(): AchievementId[];
  saveAchievements(ids: readonly AchievementId[]): boolean;
}

function defaultStorage(): GarageStorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** Last line of defence: nothing that looks like an image may be written. */
function looksLikeImage(payload: string): boolean {
  return /data:image|;base64,/i.test(payload);
}

export function createGarageStore(options: GarageStoreOptions = {}): GarageStore {
  const memoryOnly = options.memoryOnly === true;
  const memory = new Map<string, string>();
  const resolveStorage = (): GarageStorageLike | null => {
    if (memoryOnly) return null;
    if (options.storage !== undefined) return options.storage;
    return defaultStorage();
  };

  const read = (key: string): unknown => {
    try {
      const raw = memoryOnly ? (memory.get(key) ?? null) : (resolveStorage()?.getItem(key) ?? null);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  const write = (key: string, value: unknown): boolean => {
    try {
      const payload = JSON.stringify(value);
      if (looksLikeImage(payload)) return false;
      if (memoryOnly) {
        memory.set(key, payload);
        return true;
      }
      const storage = resolveStorage();
      if (!storage) return false;
      storage.setItem(key, payload);
      return true;
    } catch {
      return false;
    }
  };

  return {
    memoryOnly,
    loadGarage: () => normalizeGarage(read(GARAGE_STORAGE_KEY)),
    saveGarage: (list) => write(GARAGE_STORAGE_KEY, normalizeGarage(list)),
    loadCodex: () => normalizeCodex(read(CODEX_STORAGE_KEY)),
    saveCodex: (progress) => write(CODEX_STORAGE_KEY, normalizeCodex(progress)),
    loadAchievements: () => normalizeAchievements(read(ACHIEVEMENTS_STORAGE_KEY)),
    saveAchievements: (ids) => write(ACHIEVEMENTS_STORAGE_KEY, { v: 1, ids: normalizeAchievements(ids) }),
  };
}
