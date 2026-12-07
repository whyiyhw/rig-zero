import { describe, expect, it } from 'vitest';
import { SEED_GHOSTS, adaptivePool, ghostHeft, lossesBefore, makeBuild, pickFromPool } from '../index';

describe('matchmaker (deterministic opponent director)', () => {
  const r4 = SEED_GHOSTS.filter((g) => g.round === 4);

  it('heft grows with hull, parts and overclock', () => {
    const light = makeBuild({ back: 'rocket' });
    expect(ghostHeft(makeBuild({ back: 'rocket', front: 'anvil' }))).toBeGreaterThan(ghostHeft(light));
    expect(ghostHeft(makeBuild({ back: 'rocket' }, { chassis: 'crawler' }))).toBeGreaterThan(ghostHeft(light));
    expect(ghostHeft(makeBuild({ back: 'rocket' }, { overclock: 2 }))).toBeGreaterThan(ghostHeft(light));
  });

  it('only counts rounds lost before the current one (a retry keeps its opponent)', () => {
    const h = [
      { round: 2, won: false },
      { round: 2, won: true },
      { round: 3, won: false },
    ];
    expect(lossesBefore(h, 3)).toBe(1);
    expect(lossesBefore(h, 4)).toBe(2);
  });

  it('a clean run sees the whole pool sorted by heft; a scarred one only the lighter half', () => {
    const clean = adaptivePool(r4, 0);
    expect(clean).toHaveLength(r4.length);
    const hefts = clean.map(ghostHeft);
    expect([...hefts].sort((a, b) => a - b)).toEqual(hefts);
    const scarred = adaptivePool(r4, 1);
    expect(scarred).toEqual(clean.slice(0, Math.ceil(r4.length / 2)));
  });

  it('pickFromPool is deterministic and stays inside the shortlist', () => {
    for (let seed = 0; seed < 20; seed++) {
      expect(pickFromPool(r4, seed, 4, 0)).toBe(pickFromPool(r4, seed, 4, 0));
      expect(adaptivePool(r4, 1)).toContain(pickFromPool(r4, seed, 4, 1));
    }
    expect(pickFromPool([], 1, 4, 0)).toBeNull();
  });
});
