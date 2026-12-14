/**
 * Persistent garage & campaign save (`rig0.campaign.v1`), wrapped in try/catch.
 * In `?test=1` (`memoryOnly: true`), storage stays strictly in memory and never touches `localStorage`.
 */
import {
  CAMPAIGN_STORAGE_KEY,
  createInitialCampaignSave,
  migrateLegacySaves,
  parseCampaignSave,
  type CampaignSave,
} from '@core/campaign';
import { META_STORAGE_KEY } from '@core/postgame';
import { LAB_STORAGE_KEY } from './labStorage';

export interface CampaignStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface CampaignStoreOptions {
  readonly memoryOnly?: boolean;
  readonly storage?: CampaignStorageLike | null;
  /** Optional starting state for `?test=1` memory-only mode. */
  readonly seed?: unknown;
}

export interface CampaignStore {
  get(): CampaignSave;
  save(next: CampaignSave): CampaignSave;
  update(fn: (current: CampaignSave) => CampaignSave): CampaignSave;
}

function defaultStorage(): CampaignStorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function safeJson(raw: string | null | undefined): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function createCampaignStore(options: CampaignStoreOptions = {}): CampaignStore {
  if (options.memoryOnly) {
    let mem: CampaignSave = options.seed ? parseCampaignSave(options.seed) : createInitialCampaignSave();
    return {
      get: () => mem,
      save(next) {
        mem = parseCampaignSave(next);
        return mem;
      },
      update(fn) {
        mem = parseCampaignSave(fn(mem));
        return mem;
      },
    };
  }

  const storage = (): CampaignStorageLike | null => (options.storage === undefined ? defaultStorage() : options.storage);

  const persist = (next: CampaignSave): CampaignSave => {
    const clean = parseCampaignSave(next);
    try {
      storage()?.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Blocked or full storage: keep running with the validated in-memory save.
    }
    return clean;
  };

  let current: CampaignSave = (() => {
    try {
      const s = storage();
      const raw = s?.getItem(CAMPAIGN_STORAGE_KEY);
      const parsedRaw = safeJson(raw);
      if (parsedRaw && typeof parsedRaw === 'object' && (parsedRaw as { v?: unknown }).v === 1) {
        return parseCampaignSave(parsedRaw);
      }
      const initial = createInitialCampaignSave();
      const labRaw = s?.getItem(LAB_STORAGE_KEY);
      const metaRaw = s?.getItem(META_STORAGE_KEY);
      const migrated = migrateLegacySaves(
        initial,
        safeJson(labRaw),
        safeJson(metaRaw),
      );
      if (s && (migrated !== initial || labRaw || metaRaw || raw)) {
        s.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(migrated));
      }
      return migrated;
    } catch {
      return createInitialCampaignSave();
    }
  })();

  return {
    get: () => current,
    save(next) {
      current = persist(next);
      return current;
    },
    update(fn) {
      current = persist(fn(current));
      return current;
    },
  };
}
