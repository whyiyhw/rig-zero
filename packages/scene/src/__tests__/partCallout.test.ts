import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { PART_IDS } from '@core/clashTypes';
import { MESSAGES } from '@core/i18n';
import { CALLOUT_COOLDOWN, CALLOUT_LIFE, CALLOUT_MAX_ACTIVE, CalloutLimiter, PartCallouts } from '../partCallout';

describe('CalloutLimiter', () => {
  it('gives each key a cooldown', () => {
    const l = new CalloutLimiter();
    expect(l.tryShow('player:buzzsaw', 0)).toBe(true);
    expect(l.tryShow('player:buzzsaw', 0.3)).toBe(false);
    expect(l.tryShow('player:buzzsaw', CALLOUT_COOLDOWN + 0.01)).toBe(true);
  });
  it('a saw that fires every tick shows a handful of tags, not one per tick', () => {
    const l = new CalloutLimiter();
    let shown = 0;
    for (let i = 0; i < 360; i++) if (l.tryShow('player:buzzsaw', i / 60)) shown++;
    expect(shown).toBeLessThanOrEqual(Math.ceil(6 / CALLOUT_COOLDOWN));
  });
  it('caps concurrent tags and frees them when they expire', () => {
    const l = new CalloutLimiter(0, CALLOUT_MAX_ACTIVE, CALLOUT_LIFE, 0);
    let ok = 0;
    for (let i = 0; i < 10; i++) if (l.tryShow(`k${i}`, 0)) ok++;
    expect(ok).toBe(CALLOUT_MAX_ACTIVE);
    expect(l.tryShow('late', CALLOUT_LIFE + 0.01)).toBe(true);
  });
  it('has a minimum gap between any two tags', () => {
    const l = new CalloutLimiter();
    expect(l.tryShow('a', 0)).toBe(true);
    expect(l.tryShow('b', 0.01)).toBe(false);
    expect(l.tryShow('b', 0.2)).toBe(true);
  });
  it('reset clears cooldowns', () => {
    const l = new CalloutLimiter();
    l.tryShow('a', 0);
    l.reset();
    expect(l.tryShow('a', 0.01)).toBe(true);
  });
});

describe('PartCallouts', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => null }), visibilityState: 'visible' });
  });
  afterEach(() => vi.unstubAllGlobals());

  const make = (): { c: PartCallouts; scene: THREE.Scene } => {
    const scene = new THREE.Scene();
    const c = new PartCallouts(scene, 'zh', (_s, _slot, out) => out.set(0, 0, 0));
    return { c, scene };
  };

  it('caches one texture per (part, language) and reuses it', () => {
    const { c } = make();
    expect(c.show('buzzsaw', 'player', 'front', 0)).toBe(true);
    c.update(CALLOUT_LIFE + 0.01, 6);
    expect(c.show('buzzsaw', 'player', 'front', 2)).toBe(true);
    expect(c.cachedTextures).toBe(1);
    c.dispose();
  });

  it('a language switch frees the old language textures and uses the new dictionary', () => {
    const { c } = make();
    c.show('buzzsaw', 'player', null, 0);
    c.show('bomb', 'enemy', null, 0.5);
    expect(c.cachedTextures).toBe(2);
    c.setLocale('en');
    expect(c.activeCount).toBe(0);
    expect(c.cachedTextures).toBe(0);
    c.show('buzzsaw', 'player', null, 3);
    expect(c.cachedTextures).toBe(1);
    expect(MESSAGES.en.parts.buzzsaw.name).not.toBe(MESSAGES.zh.parts.buzzsaw.name);
    c.dispose();
    expect(c.cachedTextures).toBe(0);
  });

  it('every part has a name in every language (the tag text source)', () => {
    for (const l of ['zh', 'en'] as const) for (const id of PART_IDS) expect(MESSAGES[l].parts[id].name.length).toBeGreaterThan(0);
  });

  it('never has more tags up than the cap, and they all fade out', () => {
    const { c } = make();
    let t = 0;
    for (const id of PART_IDS) {
      c.show(id, 'player', null, t);
      t += 0.15;
      c.update(0.15, 6);
      expect(c.activeCount).toBeLessThanOrEqual(CALLOUT_MAX_ACTIVE);
    }
    c.update(CALLOUT_LIFE + 0.1, 6);
    expect(c.activeCount).toBe(0);
    c.dispose();
  });
});
