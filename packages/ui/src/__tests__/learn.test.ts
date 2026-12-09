/**
 * Learning by playing: the round-1 lesson, the opponent sheet's "how it wins / how to beat it"
 * headline, and the field notes sheet. Every rule-shaped number or pairing on these surfaces is read
 * from core, so these tests pin the wiring, not the wording.
 */
import { describe, expect, it } from 'vitest';
import { BOUNTY_LAST_ROUND, BOUNTY_OPEN_ROUND, INTEGRITY_CELLS } from '@core/draft';
import { THREAT_CLASSES } from '@core/guidance';
import { LOCALE_REGISTRY, MESSAGES, type Locale } from '@core/i18n';
import { makeBuild, massOfBuild, OVERCLOCK_BLUE_MAX, OVERCLOCK_RED_MIN, OVERCLOCK_YELLOW_MIN } from '@core/parts';
import type { HudState } from '@core/contracts';
import { renderResult, type HudViewExtras } from '../brawlerHud';
import { renderFoeHow, renderOpponentCard } from '../partInfo';
import { renderStrategyHtml } from '../strategyModal';
import { esc } from '../uiKit';

const codes = LOCALE_REGISTRY.map((e) => e.code) as Locale[];
const CJK = /[一-鿿]/;

const resultState = (over: Partial<HudState & HudViewExtras>): HudState & HudViewExtras =>
  ({
    phase: 'roundEnd',
    round: 2,
    roundStatus: ['won', 'active', 'pending', 'pending', 'pending', 'pending'],
    integrity: 2,
    integrityMax: 2,
    muted: false,
    vsLabel: null,
    opponent: null,
    intel: null,
    bountyChosen: false,
    synergies: [],
    banner: { kind: 'clear', text: 'clear' },
    certificate: null,
    hint: null,
    consoleHeight: 120,
    locale: 'zh',
    canReturn: true,
    ...over,
  }) as HudState & HudViewExtras;

describe('round 1: the wall hands over the next idea', () => {
  it('after the wall, the result says to read the foe before picking - in every language', () => {
    for (const code of codes) {
      const html = renderResult(resultState({ locale: code, verdict: { who: '', reason: 'wall_cleared' } }), code);
      expect(html).toContain('data-role="lesson"');
      expect(html).toContain(esc(MESSAGES[code].learn.firstClear));
    }
  });
  it('says nothing extra after a real opponent, after a loss, or before the result can be left', () => {
    expect(renderResult(resultState({ verdict: { who: 'FOE', reason: 'out_of_bounds' } }), 'zh')).not.toContain('data-role="lesson"');
    expect(
      renderResult(resultState({ banner: { kind: 'repair', text: 'x' }, verdict: { who: 'FOE', reason: 'core_destroyed' } }), 'zh'),
    ).not.toContain('data-role="lesson"');
    expect(renderResult(resultState({ canReturn: false, verdict: { who: '', reason: 'wall_cleared' } }), 'zh')).not.toContain('data-role="lesson"');
  });
});

describe('the opponent sheet leads with how it wins and how to beat it', () => {
  const lifter = makeBuild({ front: 'spring', back: 'rocket' });
  const plain = makeBuild({ back: 'rocket' });
  it('names the trick, the threat line of the briefing, and what that trick fears', () => {
    for (const code of codes) {
      const M = MESSAGES[code];
      const html = renderFoeHow(lifter, code);
      expect(html).toContain('data-threat="lift"');
      expect(html).toContain(esc(M.threat.name.lift));
      expect(html).toContain(esc(M.brief.threat.lift));
      expect(html).toContain(esc(M.threat.counter.lift));
      if (code === 'en') expect(html).not.toMatch(CJK);
    }
  });
  it('a build without a trick gets the plain line and the plain answer', () => {
    const html = renderFoeHow(plain, 'zh');
    expect(html).toContain('data-threat="plain"');
    expect(html).toContain(esc(MESSAGES.zh.brief.threat.plain));
    expect(html).toContain(esc(MESSAGES.zh.learn.foePlainBeat));
  });
  it('shows both weights when the player machine is known, so "do not outweigh it" can be checked', () => {
    const mine = makeBuild({ back: 'rocket' });
    const html = renderFoeHow(lifter, 'zh', mine);
    expect(html).toContain('data-role="foe-weight"');
    expect(html).toContain(`${massOfBuild(mine)} kg`);
    expect(html).toContain(`${massOfBuild(lifter)} kg`);
    expect(renderFoeHow(lifter, 'zh')).not.toContain('data-role="foe-weight"');
  });
  it('sits at the top of the sheet, before the part table', () => {
    const card = renderOpponentCard('FOE', lifter, 'zh');
    expect(card.indexOf('data-role="foe-how"')).toBeGreaterThan(0);
    expect(card.indexOf('data-role="foe-how"')).toBeLessThan(card.indexOf('pb-foe-part'));
  });
});

describe('the field notes', () => {
  it('has the six sections, in order', () => {
    const html = renderStrategyHtml('zh');
    const order = ['win', 'tricks', 'cycle', 'knob', 'bounty', 'lose'].map((k) => html.indexOf(`data-section="${k}"`));
    for (const i of order) expect(i).toBeGreaterThan(0);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it('reads the numbers from the rules: knob zones, bounty rounds, integrity cells', () => {
    for (const code of codes) {
      const html = renderStrategyHtml(code);
      for (const n of [OVERCLOCK_BLUE_MAX, OVERCLOCK_YELLOW_MIN, OVERCLOCK_RED_MIN]) expect(html).toContain(`×${n.toFixed(2)}`);
      expect(html).toContain(String(BOUNTY_OPEN_ROUND));
      expect(html).toContain(String(BOUNTY_LAST_ROUND));
      expect(html).toContain(String(INTEGRITY_CELLS));
      expect(html).toContain(esc(MESSAGES[code].bounty.reward));
      expect(html).not.toMatch(/\{[a-z]+\}/);
    }
  });
  it('lists every trick with what it fears, and says synergies need 2 different parts', () => {
    for (const code of codes) {
      const M = MESSAGES[code];
      const html = renderStrategyHtml(code);
      for (const c of THREAT_CLASSES) {
        expect(html).toContain(esc(M.threat.name[c]));
        expect(html).toContain(esc(M.threat.counter[c]));
      }
      for (const l of M.strategy.cycleLines) expect(html).toContain(esc(l));
      if (code === 'en') expect(html).not.toMatch(CJK);
    }
    expect(MESSAGES.zh.strategy.cycleLines[0]).toMatch(/2 种不同/);
  });
  it('never claims what the clash does not do: no centre of mass, no sideways moves, lifters are not beaten by weight', () => {
    for (const code of codes) {
      const M = MESSAGES[code];
      const all = [renderStrategyHtml(code), ...Object.values(M.repair.axis).flatMap((a) => [a.tip, a.cost]), ...Object.values(M.threat.counter)].join('\n');
      expect(all).not.toMatch(code === 'zh' ? /重心|侧身|侧向/ : /\bcentre\b|\bcenter\b|sideways|angle/i);
    }
    // the wedge answer is weight off, the spring answer is durability - never "be heavy"
    expect(MESSAGES.zh.threat.counter.lift).toMatch(/别比它重/);
    expect(MESSAGES.zh.threat.counter.lift).toMatch(/耐久/);
    expect(MESSAGES.zh.brief.reason.light).toMatch(/铲/);
  });
});
