/**
 * Persistence of the after-the-run progress (v0.3): highest overload level, unlocked parts and
 * counters, one versioned key (`rig0.meta.v1`), JSON only, every access wrapped in try/catch.
 * Whatever is read passes through `parseMeta`; in `?test=1` the store lives in memory only and
 * never resolves `localStorage` (an e2e may seed it with `seed`).
 */

import { EMPTY_META, META_STORAGE_KEY, parseMeta, type MetaProgress } from '@core/postgame';

export interface MetaStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface MetaStoreOptions {
  readonly memoryOnly?: boolean;
  readonly storage?: MetaStorageLike | null;
  /** Starting progress of a memory-only store. */
  readonly seed?: MetaProgress;
}

export interface MetaStore {
  load(): MetaProgress;
  save(progress: MetaProgress): boolean;
}

function defaultStorage(): MetaStorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function createMetaStore(options: MetaStoreOptions = {}): MetaStore {
  if (options.memoryOnly) {
    let mem: MetaProgress = options.seed ? parseMeta(options.seed) : EMPTY_META;
    return {
      load: () => mem,
      save(progress) {
        mem = parseMeta(progress);
        return true;
      },
    };
  }
  const storage = (): MetaStorageLike | null => (options.storage === undefined ? defaultStorage() : options.storage);
  return {
    load() {
      try {
        const raw = storage()?.getItem(META_STORAGE_KEY);
        return raw ? parseMeta(JSON.parse(raw)) : EMPTY_META;
      } catch {
        return EMPTY_META;
      }
    },
    save(progress) {
      try {
        const s = storage();
        if (!s) return false;
        s.setItem(META_STORAGE_KEY, JSON.stringify(parseMeta(progress)));
        return true;
      } catch {
        return false;
      }
    },
  };
}
