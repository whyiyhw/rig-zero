/** Deterministic Mulberry32 PRNG (pure TS, zero host dependencies). */
export interface Rng {
  next(): number;
  range(min: number, max: number): number;
  int(minInclusive: number, maxExclusive: number): number;
  fork(salt: number): Rng;
}

export function createRng(seed: number): Rng {
  let state = (seed | 0) >>> 0;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    range(min: number, max: number): number {
      return min + (max - min) * next();
    },
    int(minInclusive: number, maxExclusive: number): number {
      return minInclusive + Math.floor(next() * (maxExclusive - minInclusive));
    },
    fork(salt: number): Rng {
      const mixed = Math.imul((state ^ (salt >>> 0)) >>> 0, 0x9e3779b1) >>> 0;
      return createRng(mixed);
    },
  };
}
