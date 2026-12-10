/** Opponent difficulty of free play (v0.4) survives a reload. Storage failures fall back to "normal". */
import { isDifficulty, type Difficulty } from '@core/counterPick';

export const DIFFICULTY_PREF_KEY = 'rig0.difficulty.v1';

export interface DifficultyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const defaultStorage = (): DifficultyStorage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

export function readDifficulty(storage: DifficultyStorage | null = defaultStorage()): Difficulty {
  try {
    const raw = storage?.getItem(DIFFICULTY_PREF_KEY);
    return isDifficulty(raw) ? raw : 'normal';
  } catch {
    return 'normal';
  }
}

export function writeDifficulty(value: Difficulty, storage: DifficultyStorage | null = defaultStorage()): void {
  try {
    storage?.setItem(DIFFICULTY_PREF_KEY, value);
  } catch {
    // not persisted; the choice still holds for this visit
  }
}
