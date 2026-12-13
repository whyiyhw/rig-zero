import { describe, expect, it } from 'vitest';
import { LAB_LEVELS, LOCALES, MESSAGES, labSpoilers } from '@core/index';
import { gateLab, solveLab } from '@core/labSolver';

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
