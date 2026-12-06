/**
 * Locale store for the v2 UI. Priority: `?lang=zh|en` > localStorage > `zh`.
 *
 * Storage access is wrapped on both sides: private browsing modes throw on
 * read, on write, and sometimes on merely touching `localStorage`.
 */

import { LOCALE_STORAGE_KEY, resolveInitialLocale, type Locale } from '@core/i18n';

export interface LocaleStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface LocaleStoreOptions {
  /** Defaults to `location.search`. */
  readonly search?: string;
  /** Defaults to `localStorage` (looked up lazily and defensively). */
  readonly storage?: LocaleStorageLike | null;
}

export type LocaleListener = (locale: Locale) => void;

export interface LocaleStore {
  get(): Locale;
  set(locale: Locale): void;
  subscribe(listener: LocaleListener): () => void;
}

function defaultSearch(): string {
  try {
    return typeof location !== 'undefined' ? location.search : '';
  } catch {
    return '';
  }
}

function defaultStorage(): LocaleStorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function readStoredLocale(storage: LocaleStorageLike | null): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeStoredLocale(storage: LocaleStorageLike | null, locale: Locale): boolean {
  if (!storage) return false;
  try {
    storage.setItem(LOCALE_STORAGE_KEY, locale);
    return true;
  } catch {
    return false;
  }
}

export function createLocaleStore(options: LocaleStoreOptions = {}): LocaleStore {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const search = options.search ?? defaultSearch();
  let current: Locale = resolveInitialLocale(search, readStoredLocale(storage));
  const listeners = new Set<LocaleListener>();
  return {
    get: () => current,
    set(next) {
      if (next === current) return;
      current = next;
      writeStoredLocale(storage, next);
      for (const fn of [...listeners]) fn(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

let shared: LocaleStore | null = null;

function sharedStore(): LocaleStore {
  if (!shared) shared = createLocaleStore();
  return shared;
}

export const getLocale = (): Locale => sharedStore().get();
export const setLocale = (locale: Locale): void => sharedStore().set(locale);
export const subscribeLocale = (listener: LocaleListener): (() => void) => sharedStore().subscribe(listener);
/** Test hook: drop the shared store so the next call re-reads URL and storage. */
export function resetSharedLocale(): void {
  shared = null;
}
