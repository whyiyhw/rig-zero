/**
 * What the player has already read survives a reload: the three-screen explainer opens exactly
 * once, and a mechanic is explained the round it first appears and then stays quiet.
 *
 * Same shape as `soundPref`: one key (`rig0.onboarding.v1`), JSON, every access wrapped in
 * try/catch, and a lost write only means the explainer shows again. Under a plain `?test=1` the
 * store lives in memory and never resolves `localStorage`, so a test run leaves nothing in a real
 * browser - and the tour never opens there by itself. A page may ask for it explicitly
 * (`?test=1&onboarding=1`, the e2e's switch): that page then uses the real store, so "skip once,
 * never again" is provable across a reload. Only pages that opt in ever write it.
 */

export const ONBOARDING_STORAGE_KEY = 'rig0.onboarding.v1';

/** The one-shot explanations that stop once they have been read. */
export const TIP_IDS = ['overclock', 'repair', 'bounty'] as const;
export type TipId = (typeof TIP_IDS)[number];

export interface SeenState {
  /** The tour was read or skipped on this machine. */
  readonly tour: boolean;
  readonly tips: readonly TipId[];
}

export const NOTHING_SEEN: SeenState = { tour: false, tips: [] };

export interface OnboardingStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SeenStoreOptions {
  /** Defaults to `location.search` (looked up lazily and defensively). */
  readonly search?: string;
  /** Defaults to `localStorage`; `null` = a store that cannot remember anything. */
  readonly storage?: OnboardingStorageLike | null;
}

export interface SeenStore {
  get(): SeenState;
  save(seen: SeenState): void;
  /**
   * True when the explainer and its tips may show here: real play with a usable store, or a test
   * page that asked for the tour (`&onboarding=1`). A browser that refuses storage never gets an
   * unskippable reappearing sheet, and a plain `?test=1` run never sees one at all.
   */
  readonly allowed: boolean;
}

function defaultSearch(): string {
  try {
    return typeof location !== 'undefined' ? location.search : '';
  } catch {
    return '';
  }
}

function defaultStorage(): OnboardingStorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** `?test=1`: memory only, exactly like the ghost feed and the meta store. */
export function isTestSearch(search: string): boolean {
  return new URLSearchParams(search).get('test') === '1';
}

/** The e2e's opt-in: `?test=1&onboarding=1` shows the tour without ever writing real storage. */
export function asksForTour(search: string): boolean {
  return new URLSearchParams(search).get('onboarding') === '1';
}

/** Whatever is read passes through here: a half-written or stale blob is simply "nothing seen". */
export function parseSeen(raw: unknown): SeenState {
  if (!raw || typeof raw !== 'object') return NOTHING_SEEN;
  const v = raw as { tour?: unknown; tips?: unknown };
  const tips = Array.isArray(v.tips)
    ? TIP_IDS.filter((id) => (v.tips as unknown[]).includes(id))
    : [];
  return { tour: v.tour === true, tips };
}

export function readSeen(storage: OnboardingStorageLike | null): SeenState {
  if (!storage) return NOTHING_SEEN;
  try {
    const raw = storage.getItem(ONBOARDING_STORAGE_KEY);
    return raw ? parseSeen(JSON.parse(raw)) : NOTHING_SEEN;
  } catch {
    return NOTHING_SEEN;
  }
}

export function writeSeen(seen: SeenState, storage: OnboardingStorageLike | null): boolean {
  if (!storage) return false;
  try {
    storage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(parseSeen(seen)));
    return true;
  } catch {
    return false;
  }
}

export function createSeenStore(options: SeenStoreOptions = {}): SeenStore {
  const search = options.search ?? defaultSearch();
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const testRun = isTestSearch(search);
  const optIn = asksForTour(search);
  // A plain test run remembers nothing; the explicit opt-in uses the real store so a reload proves it.
  const memoryOnly = testRun && !optIn;
  let mem: SeenState = NOTHING_SEEN;
  return {
    get: () => (memoryOnly ? mem : readSeen(storage)),
    save(seen) {
      const next = parseSeen(seen);
      if (memoryOnly) {
        mem = next;
        return;
      }
      writeSeen(next, storage);
    },
    // A plain test run never sees the tour or its tips (existing e2e flows stay as they were); both
    // show for real players with a store, and for a test page that asked for them.
    allowed: (optIn || !testRun) && storage !== null,
  };
}
