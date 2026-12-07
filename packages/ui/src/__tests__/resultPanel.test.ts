import { describe, expect, it } from 'vitest';
import { MESSAGES } from '@core/i18n';
import type { HudState } from '@core/contracts';
import { renderResult, type HudViewExtras } from '../brawlerHud';

const base = { banner: { kind: 'clear', text: 'R2 clear' }, canReturn: true } as unknown as HudState & HudViewExtras;

describe('result panel names the machine the verdict camera shows', () => {
  it('a beaten ghost: its name and the reason', () => {
    const html = renderResult({ ...base, verdict: { who: '@SPRINGY_BOI', reason: 'out_of_bounds' } } as HudState, 'zh');
    expect(html).toContain('@SPRINGY_BOI');
    expect(html).toContain(MESSAGES.zh.certificate.reasons.out_of_bounds);
  });
  it('the player knocked about: "you" in the current language', () => {
    const html = renderResult({ ...base, verdict: { who: null, reason: 'core_destroyed' } } as HudState, 'en');
    expect(html).toContain(MESSAGES.en.info.you);
    expect(html).toContain(MESSAGES.en.certificate.reasons.core_destroyed);
  });
  it('a wall round: just the reason', () => {
    const html = renderResult({ ...base, verdict: { who: '', reason: 'wall_cleared' } } as HudState, 'zh');
    expect(html).toContain(`<div class="pb-result__why">${MESSAGES.zh.certificate.reasons.wall_cleared}</div>`);
  });
  it('no verdict, no line', () => {
    expect(renderResult(base, 'zh')).not.toContain('pb-result__why');
  });
});
