import { describe, expect, it } from 'vitest';
import { BLUEPRINT_IDS, TIER_COUNT } from '../core';
import { DEFAULT_LOCALE, MESSAGES, resolveInitialLocale } from '../i18n';

describe('RIG-0 PROTO-A i18n', () => {
  it('defaults to Chinese when no query param or stored value is given', () => {
    expect(DEFAULT_LOCALE).toBe('zh');
    expect(resolveInitialLocale('', null)).toBe('zh');
    expect(resolveInitialLocale('?test=1&seed=42', null)).toBe('zh');
  });

  it('prefers ?lang query parameter over localStorage and ignores invalid values', () => {
    expect(resolveInitialLocale('?lang=en', 'zh')).toBe('en');
    expect(resolveInitialLocale('?lang=zh', 'en')).toBe('zh');
    expect(resolveInitialLocale('?lang=EN', null)).toBe('en');
    expect(resolveInitialLocale('?lang=fr', 'en')).toBe('en');
    expect(resolveInitialLocale('?lang=fr', 'invalid')).toBe('zh');
  });

  it('provides complete tier and blueprint dictionaries in both zh and en', () => {
    for (const locale of ['zh', 'en'] as const) {
      const m = MESSAGES[locale];
      expect(m.tiers).toHaveLength(TIER_COUNT);
      for (const t of m.tiers) {
        expect(t.trim().length).toBeGreaterThan(0);
      }
      for (const bpId of BLUEPRINT_IDS) {
        expect(m.blueprints[bpId].name.trim().length).toBeGreaterThan(0);
        expect(m.blueprints[bpId].effect.trim().length).toBeGreaterThan(0);
      }
    }
  });
});
