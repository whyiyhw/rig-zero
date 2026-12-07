/** Sound on/off survives a reload. Storage failures (private mode, blocked) fall back to "on". */
export const SOUND_PREF_KEY = 'rig0.muted.v1';

export interface SoundPrefStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const defaultStorage = (): SoundPrefStorage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

export function readMuted(storage: SoundPrefStorage | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(SOUND_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeMuted(muted: boolean, storage: SoundPrefStorage | null = defaultStorage()): void {
  try {
    storage?.setItem(SOUND_PREF_KEY, muted ? '1' : '0');
  } catch {
    // not persisted; the toggle still works for this visit
  }
}
