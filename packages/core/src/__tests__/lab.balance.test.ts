import { describe, expect, it } from 'vitest';
import {
  LAB_BLUE_MAX,
  LAB_LEVELS,
  LAB_OVERCLOCKS,
  LOCALES,
  MESSAGES,
  labFill,
  labSpoilers,
  playLab,
  type LabLevel,
} from '@core/index';
import { gateLab, solveLab } from '@core/labSolver';
import { PART_SPECS } from '@core/parts';
import type { PartId } from '@core/clashTypes';

/**
 * Ship gate for the crash lab (plan §3.2; G10 in the lab-polish plan §3.4): every work order of
 * chapter 1 must pass its gates.
 * A failing order prints its solver report; fix the bin/stars, never the gate.
 */
describe('crash lab gates', () => {
  it('every chapter 1 work order passes its gates', () => {
    const t0 = Date.now();
    const reports = LAB_LEVELS.map((level, i) => gateLab(solveLab(level), LAB_LEVELS.slice(0, i)));
    const ms = Date.now() - t0;
    const g10c = reports.map((r) => `${r.level.id} ${r.gates.find((g) => g.id === 'G10c')?.detail ?? '-'}`);
    console.log(`${reports.map((r) => r.summary).join('\n')}\nG10c random-fit clear rate:\n  ${g10c.join('\n  ')}\nlab gates: ${ms} ms`);
    expect(reports.filter((r) => !r.pass).map((r) => r.level.id)).toEqual([]);
    expect(ms).toBeLessThan(10_000);
  }, 120_000);
});

/**
 * The G10b fix is a *题面* change, so it needs its own regression: the two orders that used to
 * reward "take every heaviest part" must refuse it at both ends of the knob, while keeping at least
 * one blue-band answer a player can actually find. Without this the next person who edits a crate
 * or an enemy hull can silently reopen the monotone shortcut G10b exists to catch.
 */
describe('crash lab G10b regressions (lab-06 / lab-08)', () => {
  const ENDS = [LAB_OVERCLOCKS[0]!, LAB_OVERCLOCKS[LAB_OVERCLOCKS.length - 1]!] as const;

  /** What a player gets by taking every part in heaviest-first order (the shortcut under test). */
  const heaviestFill = (level: LabLevel): PartId[] =>
    labFill(level, [...level.bin].sort((a, b) => PART_SPECS[b].mass - PART_SPECS[a].mass));

  it('lab-06 refuses the heaviest-first fill at both knob ends and keeps its light lift', () => {
    const level = LAB_LEVELS.find((l) => l.id === 'lab-06')!;
    const pile = heaviestFill(level);
    expect(pile.length, 'lab-06 heaviest fill must still fill the car').toBeGreaterThan(0);
    for (const overclock of ENDS) {
      expect(playLab(level, pile, overclock)?.judgement.cleared, `lab-06 heaviest pile cleared at x${overclock}`).toBe(false);
    }
    // The lesson survives: a light lift still flips the 1.9x charger at the default detent.
    expect(playLab(level, ['spring', 'inflatable_hammer', 'gas_canister'], 1)?.judgement.cleared).toBe(true);
  });

  it('lab-08 refuses the heaviest-first fill at both knob ends and keeps its showcase answer', () => {
    const level = LAB_LEVELS.find((l) => l.id === 'lab-08')!;
    const pile = heaviestFill(level);
    expect(pile.length, 'lab-08 heaviest fill must still fill the car').toBeGreaterThan(0);
    for (const overclock of ENDS) {
      expect(playLab(level, pile, overclock)?.judgement.cleared, `lab-08 heaviest pile cleared at x${overclock}`).toBe(false);
    }
    const answer = playLab(level, ['buzzsaw', 'gas_canister', 'duck_head'], 1);
    expect(answer?.judgement.cleared, 'lab-08 lost its showcase answer').toBe(true);
    expect(answer!.build.overclock).toBeLessThanOrEqual(LAB_BLUE_MAX);
  });
});

describe('crash lab copy (G9)', () => {
  it('no client name, client line or goal names a part from the crate', () => {
    const hits: string[] = [];
    for (const level of LAB_LEVELS) {
      for (const locale of LOCALES) {
        const m = MESSAGES[locale];
        const c = m.lab.clients[level.client];
        const names = Object.fromEntries(level.bin.map((p) => [p, m.parts[p].name]));
        for (const text of [c.name, c.line, m.lab.goal[level.win]]) {
          const found = labSpoilers(text, level.bin, names, locale);
          if (found.length) hits.push(`${level.id} ${locale} "${text}": ${found.join(', ')}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
