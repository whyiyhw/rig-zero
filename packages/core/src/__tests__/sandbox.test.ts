import { describe, expect, it } from 'vitest';
import { createClash } from '../clash';
import { makeBuild } from '../parts';
import { SANDBOX_PRESETS, randomSandboxBuild, summarizeSandboxClash } from '../sandbox';

function runSim(player = makeBuild({ back: 'firework', front: 'wedge' }), target = SANDBOX_PRESETS[1]!.target, seed = 42) {
  const c = createClash({ player, target, seed });
  const events = [];
  while (!c.isDone()) events.push(...c.step());
  return { result: c.getResult()!, events };
}

describe('sandbox core', () => {
  it('provides wall plus curated seed rival presets with legal builds', () => {
    expect(SANDBOX_PRESETS.length).toBeGreaterThanOrEqual(10);
    expect(SANDBOX_PRESETS[0]!.target.kind).toBe('wall');
    for (const preset of SANDBOX_PRESETS.slice(1)) {
      expect(preset.target.kind).toBe('ghost');
    }
  });

  it('randomSandboxBuild generates deterministic playable rigs with unique parts', () => {
    const a = randomSandboxBuild(77);
    const b = randomSandboxBuild(77);
    expect(a).toEqual(b);
    const parts = Object.values(a.loadout);
    expect(parts.length).toBeGreaterThanOrEqual(3);
    expect(new Set(parts).size).toBe(parts.length);
  });

  it('summarizeSandboxClash reports winner, seconds, firstBreak, and delta vs previous shot', () => {
    const first = runSim(makeBuild({ back: 'firework', front: 'wedge' }), SANDBOX_PRESETS[1]!.target, 42);
    const s1 = summarizeSandboxClash(first.result, first.events, null);
    expect(s1.seconds).toBeGreaterThan(0);
    expect(s1.deltaSeconds).toBeNull();

    const second = runSim(makeBuild({ back: 'warp_thruster', front: 'wedge' }), SANDBOX_PRESETS[1]!.target, 42);
    const s2 = summarizeSandboxClash(second.result, second.events, s1);
    if (s1.winner === s2.winner) {
      expect(s2.deltaSeconds).not.toBeNull();
    } else {
      expect(s2.deltaSeconds).toBeNull();
    }
  });
});
