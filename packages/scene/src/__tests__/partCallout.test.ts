import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { PART_IDS } from '@core/clashTypes';
import { MESSAGES } from '@core/i18n';
import { CALLOUT_COOLDOWN, CALLOUT_LIFE, CALLOUT_MAX_ACTIVE, CalloutLimiter, PartCallouts } from '../partCallout';

describe('CalloutLimiter', () => {
  it('gives each key a cooldown', () => {
    const l = new CalloutLimiter();
    expect(l.ready('player:buzzsaw', 0)).toBe(true);
    l.commit('player:buzzsaw', 0);
    expect(l.ready('player:buzzsaw', 0.3)).toBe(false);
    expect(l.ready('player:buzzsaw', CALLOUT_COOLDOWN + 0.01)).toBe(true);
    expect(l.ready('enemy:buzzsaw', 0.3)).toBe(true);
  });
  it('reset clears cooldowns', () => {
    const l = new CalloutLimiter();
    l.commit('a', 0);
    l.reset();
    expect(l.ready('a', 0.01)).toBe(true);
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

  it('a continuous effect (saw every tick for 6 s) shows a handful of tags, not one per tick', () => {
    const { c } = make();
    let shown = 0;
    for (let i = 0; i < 360; i++) if (c.show('buzzsaw', 'player', null, i / 60)) shown++;
    expect(shown).toBeLessThanOrEqual(Math.ceil(6 / CALLOUT_COOLDOWN));
    c.dispose();
  });

  it('two tags in the same instant both show (no global gap)', () => {
    const { c } = make();
    expect(c.show('wedge', 'player', 'front', 0, 2.5)).toBe(true);
    expect(c.show('anvil', 'enemy', 'front', 0, 2)).toBe(true);
    expect(c.activeCount).toBe(2);
    c.dispose();
  });

  it('when full, a higher priority replaces the lowest; an equal or lower one is dropped', () => {
    const { c } = make();
    const ids = ['anvil', 'bomb', 'spring', 'wedge', 'magnet'] as const;
    for (let i = 0; i < CALLOUT_MAX_ACTIVE; i++) expect(c.show(ids[i], 'enemy', null, 0, 1)).toBe(true);
    expect(c.show('magnet', 'enemy', null, 0, 1)).toBe(false);
    expect(c.show('magnet', 'player', null, 0, 2.5)).toBe(true);
    expect(c.activeCount).toBe(CALLOUT_MAX_ACTIVE);
    c.dispose();
  });

  it('a dedicated report of a part upgrades the rider tag already up instead of being lost', () => {
    const { c } = make();
    for (const [i, id] of (['bomb', 'spring', 'wedge'] as const).entries()) c.show(id, 'enemy', null, i * 0.01, 1);
    expect(c.show('buzzsaw', 'player', null, 0.05, 1.5)).toBe(true); // 4th tag: full now
    expect(c.show('buzzsaw', 'player', null, 0.06, 2.5)).toBe(false); // inside the cooldown, upgrades only
    expect(c.show('anvil', 'enemy', null, 0.07, 1)).toBe(false); // full, not important enough
    c.dispose();
  });

  it('clamps tag width on narrow portrait aspect ratios so tags never dwarf the machine', () => {
    const { c, scene } = make();
    c.show('spring', 'player', 'front', 0, 2);
    const camZ = 18;
    const aspect = 390 / 844;
    c.update(0.16, camZ, aspect);
    const group = scene.getObjectByName('part_callouts')!;
    const active = group.children.find((o) => o.visible) as THREE.Sprite;
    expect(active).toBeDefined();
    const visW = 2 * camZ * Math.tan((32 * Math.PI) / 360) * aspect;
    expect(active.scale.x / visW).toBeLessThanOrEqual(0.3);
    c.dispose();
  });
});
