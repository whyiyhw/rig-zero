import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClashSceneHandle, SceneCallbacks } from '@core/contracts';
import type { Locale } from '@core/i18n';
import { createInitialCampaignSave, type CampaignSave } from '@core/campaign';
import { createCampaignStore } from '@ui/campaignStorage';
import { mountCampaign } from '../campaign';
import type { AppShell, CampaignTestBridge } from '../testBridge';

class FakeClassList {
  private set = new Set<string>();
  add(...names: string[]): void {
    for (const n of names) this.set.add(n);
  }
  remove(...names: string[]): void {
    for (const n of names) this.set.delete(n);
  }
  toggle(name: string, force?: boolean): boolean {
    const on = force === undefined ? !this.set.has(name) : force;
    if (on) this.set.add(name);
    else this.set.delete(name);
    return on;
  }
  contains(name: string): boolean {
    return this.set.has(name);
  }
}

class FakeEl {
  tagName: string;
  className = '';
  innerHTML = '';
  textContent: string | null = '';
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  children: FakeEl[] = [];
  attrs: Record<string, string> = {};
  listeners: Record<string, Array<(ev: unknown) => void>> = {};
  id = '';
  value = '0';
  type = '';
  min = '';
  max = '';
  step = '';
  classList = new FakeClassList();
  parent: FakeEl | null = null;
  parentElement: FakeEl | null = null;
  constructor(
    public ownerDocument: FakeDoc,
    tag: string,
  ) {
    this.tagName = tag.toUpperCase();
  }
  appendChild(c: FakeEl): FakeEl {
    c.parent = this;
    c.parentElement = this;
    this.children.push(c);
    return c;
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
    this.parentElement = null;
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  getAttribute(k: string): string | null {
    return this.attrs[k] ?? null;
  }
  addEventListener(type: string, fn: (ev: unknown) => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn);
  }
  fire(type: string, ev: unknown): void {
    for (const fn of this.listeners[type] ?? []) fn(ev);
  }
  querySelector(): FakeEl | null {
    return null;
  }
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
    const h = this.style.display === 'none' ? 0 : this.className.includes('cmp-controls') ? 36 : this.className.includes('lab-oc') ? 116 : 48;
    return { left: 0, top: 0, right: 400, bottom: h, width: 400, height: h };
  }
}

class FakeDoc {
  head = new FakeEl(this, 'head');
  body = new FakeEl(this, 'body');
  documentElement = { clientWidth: 1280, clientHeight: 800 };
  activeElement: { tagName: string } | null = null;
  listeners: Record<string, Array<(ev: unknown) => void>> = {};
  defaultView: unknown = null;
  createElement(tag: string): FakeEl {
    return new FakeEl(this, tag);
  }
  getElementById(id: string): FakeEl | null {
    return this.head.children.find((c) => c.id === id) ?? null;
  }
  addEventListener(type: string, fn: (ev: unknown) => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn);
  }
}

function makeFakeClick(act: string, arg?: string): unknown {
  const btn = {
    dataset: { act, arg: arg ?? '' },
    getAttribute(k: string) {
      if (k === 'data-act') return act;
      if (k === 'data-arg') return arg ?? null;
      return null;
    },
    closest(sel: string) {
      return sel === '[data-act]' ? btn : null;
    },
  };
  return { target: btn };
}

function findChildByClass(root: FakeEl, cls: string): FakeEl | null {
  for (const c of root.children) {
    if (c.className.split(/\s+/).includes(cls) || c.classList.contains(cls)) return c;
    const hit = findChildByClass(c, cls);
    if (hit) return hit;
  }
  return null;
}

function setupCampaign(initialSave?: CampaignSave) {
  const doc = new FakeDoc();
  const winListeners: Record<string, Array<(ev: unknown) => void>> = {};
  const fakeWin = {
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener(type: string, fn: (ev: unknown) => void) {
      (winListeners[type] ??= []).push(fn);
    },
    removeEventListener(type: string, fn: (ev: unknown) => void) {
      winListeners[type] = (winListeners[type] ?? []).filter((f) => f !== fn);
    },
    __RIG0_TEST__: undefined as CampaignTestBridge | undefined,
  };
  doc.defaultView = fakeWin;
  vi.stubGlobal('window', fakeWin);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
    void cb;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});

  const canvas = doc.createElement('canvas');
  doc.body.appendChild(canvas);
  const hudRoot = doc.createElement('div');
  doc.body.appendChild(hudRoot);

  let sceneMode: 'build' | 'clash' = 'build';
  let sceneHubMode = true;
  let callbacks: SceneCallbacks | null = null;
  const BUILD_CONSOLE_H = 188;

  const refreshBuild = vi.fn(() => {
    sceneMode = 'build';
    sceneHubMode = Boolean(callbacks?.getBuild().hubMode);
  });
  const playClash = vi.fn(() => {
    sceneMode = 'clash';
  });
  const syncPrepReserve = vi.fn();
  const setBattleInsets = vi.fn();

  const scene: ClashSceneHandle = {
    refreshBuild,
    setPrediction: vi.fn(),
    playClash,
    flashSlots: vi.fn(),
    pulseSlot: vi.fn(),
    kick: vi.fn(),
    getScreenPoints: () => ({
      lever: { x: 0, y: 0 },
      knob: null,
      parts: {},
      slots: { front: { x: 0, y: 0 }, back: { x: 0, y: 0 }, top: { x: 0, y: 0 }, core: { x: 0, y: 0 }, ext_front: { x: 0, y: 0 }, ext_rear: { x: 0, y: 0 } },
    }),
    getConsoleHeight: () => (sceneMode === 'clash' || sceneHubMode ? 0 : BUILD_CONSOLE_H),
    getBuildConsoleHeight: () => BUILD_CONSOLE_H,
    syncPrepReserve,
    isPortrait: () => false,
    setBattleInsets,
    setLocale: vi.fn(),
    readyAssets: { readyExpected: 0, readyLoaded: 0, failedIds: [] },
    capturePortrait: () => '',
    dispose: vi.fn(),
  };

  let curLocale: Locale = 'zh';
  const localeSubs = new Set<(l: Locale) => void>();
  const localeStore = {
    get: () => curLocale,
    set: (l: Locale) => {
      curLocale = l;
      for (const fn of localeSubs) fn(l);
    },
    subscribe: (fn: (l: Locale) => void) => {
      localeSubs.add(fn);
      return () => localeSubs.delete(fn);
    },
  };

  const campaignStore = createCampaignStore({ memoryOnly: true });
  if (initialSave) campaignStore.save(initialSave);

  let meta = { v: 1 as const, overload: 0, parts: [], clears: 0, dailyRuns: 0 };
  const shell: AppShell = {
    canvas: canvas as unknown as HTMLCanvasElement,
    hudRoot: hudRoot as unknown as HTMLElement,
    scene,
    loader: { preloadReady: async () => {} } as unknown as AppShell['loader'],
    synth: {
      setMuted: vi.fn(),
      musicPhase: vi.fn(),
      resetOcZone: vi.fn(),
      setDrive: vi.fn(),
      play: vi.fn(),
      roar: vi.fn(),
      unlock: vi.fn(),
      resetToCueMusic: vi.fn(),
    } as unknown as AppShell['synth'],
    localeStore: localeStore as unknown as AppShell['localeStore'],
    metaStore: { load: () => meta, save: (next: typeof meta) => { meta = next; } } as unknown as AppShell['metaStore'],
    campaignStore,
    testMode: true,
    seed: 7,
    search: '',
    testDay: null,
    readMuted: () => false,
    writeMuted: vi.fn(),
    setSceneCallbacks(cb) {
      callbacks = cb;
    },
  };

  const onEnterRogue = vi.fn();
  const handle = mountCampaign(shell, { onEnterRogue });
  const hubHudEl = hudRoot.children.find((c) => c.attrs['data-role'] === 'hub-hud')!;
  const stageHudEl = hudRoot.children.find((c) => c.attrs['data-role'] === 'campaign-stage-hud')!;
  const bridge = fakeWin.__RIG0_TEST__!;

  return {
    handle,
    hubHudEl,
    stageHudEl,
    bridge,
    localeStore,
    refreshBuild,
    playClash,
    syncPrepReserve,
    setBattleInsets,
    onEnterRogue,
    getMeta: () => meta,
    getCallbacks: () => callbacks!,
    ocRow: () => findChildByClass(stageHudEl, 'lab-oc')!,
    controls: () => findChildByClass(stageHudEl, 'cmp-controls')!,
    resultEl: () => findChildByClass(stageHudEl, 'lab-result')!,
  };
}

function makeResult(winner: 'player' | 'enemy') {
  return {
    winner,
    reason: 'out_of_bounds' as const,
    decideTick: 120,
    endTick: 150,
    blocksBroken: 0,
    maxHitEnergy: winner === 'player' ? 50 : 10,
    totalEnergy: winner === 'player' ? 50 : 10,
    maxCombo: 1,
  };
}

describe('mountCampaign retry & clash state machine', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps build consoleHeight non-zero after loss -> onAgain and onTune (no HUD collapse over conveyor)', () => {
    const ctx = setupCampaign();

    // Enter 1-1 from hub
    ctx.hubHudEl.fire('click', makeFakeClick('play', '1-1'));
    expect(ctx.bridge.getStatus().view).toBe('build');
    expect(ctx.ocRow().style.bottom).toBe('196px');
    expect(ctx.controls().style.bottom).toBe('316px');

    // Page to duck_head (starter page 2), mount it and launch (loses 1-1)
    ctx.stageHudEl.fire('click', makeFakeClick('nextPage'));
    ctx.getCallbacks().onInstall('cmp:duck_head', 'top');
    ctx.stageHudEl.fire('click', makeFakeClick('launch'));
    expect(ctx.bridge.getStatus().view).toBe('clash');

    // Finish clash as loss -> result (resultFromSalvage = false, scene stays in mode='clash' where getConsoleHeight()===0)
    ctx.getCallbacks().onClashDone(makeResult('enemy'), {} as never);
    expect(ctx.bridge.getStatus().view).toBe('result');

    // Click "回去改车" (again): ocRow & controls must stay at 196px / 316px, NOT 8px / 128px
    ctx.stageHudEl.fire('click', makeFakeClick('again'));
    expect(ctx.bridge.getStatus().view).toBe('build');
    expect(ctx.ocRow().style.bottom).toBe('196px');
    expect(ctx.controls().style.bottom).toBe('316px');
    expect(ctx.bridge.getStatus().loadout.top).toBe('duck_head');

    // Re-launch and lose again: prev comparison must be present (lastShot was preserved across onAgain!)
    ctx.stageHudEl.fire('click', makeFakeClick('launch'));
    ctx.getCallbacks().onClashDone(makeResult('enemy'), {} as never);
    expect(ctx.bridge.getStatus().view).toBe('result');
    expect(ctx.resultEl().innerHTML).toContain('lab-cmp');

    // Click "微调档位" (tune): ocRow & controls stay aligned and focus clears on overclock adjustment
    ctx.stageHudEl.fire('click', makeFakeClick('tune'));
    expect(ctx.bridge.getStatus().view).toBe('build');
    expect(ctx.ocRow().style.bottom).toBe('196px');
    expect(ctx.controls().style.bottom).toBe('316px');
    expect(ctx.ocRow().classList.contains('is-focus')).toBe(true);

    ctx.getCallbacks().onOverclockChange(1.1);
    expect(ctx.ocRow().classList.contains('is-focus')).toBe(false);

    ctx.handle.unmount();
  });

  it('handles conveyor trial (1-4) onTune vs onAgain and no-salvage onNext cleanly', () => {
    const base = createInitialCampaignSave();
    const save: CampaignSave = {
      ...base,
      stages: {
        ...base.stages,
        '1-1': { cleared: true, stars: [true, true, true], salvageClaimed: true },
        '1-2': { cleared: true, stars: [true, true, true], salvageClaimed: true },
        '1-3': { cleared: true, stars: [true, true, true], salvageClaimed: true },
      },
    };
    const ctx = setupCampaign(save);

    ctx.hubHudEl.fire('click', makeFakeClick('play', '1-4'));
    expect(ctx.bridge.getStatus().stageId).toBe('1-4');
    // Draft 2 conveyor parts
    ctx.getCallbacks().onInstall('conv:0:0:wedge', 'front');
    ctx.getCallbacks().onInstall('conv:1:0:gas_canister', 'back');
    expect(ctx.bridge.getStatus().conveyorStep).toBe(2);

    // Launch and lose -> tune keeps drafted parts so player can tweak OC and re-launch
    ctx.stageHudEl.fire('click', makeFakeClick('launch'));
    ctx.getCallbacks().onClashDone(makeResult('enemy'), {} as never);
    ctx.stageHudEl.fire('click', makeFakeClick('tune'));
    expect(ctx.bridge.getStatus().view).toBe('build');
    expect(ctx.bridge.getStatus().conveyorStep).toBe(2);
    expect(ctx.ocRow().style.bottom).toBe('196px');

    // Launch and lose again -> again resets conveyor draft cleanly and keeps HUD above conveyor
    ctx.stageHudEl.fire('click', makeFakeClick('launch'));
    ctx.getCallbacks().onClashDone(makeResult('enemy'), {} as never);
    ctx.stageHudEl.fire('click', makeFakeClick('again'));
    expect(ctx.bridge.getStatus().view).toBe('build');
    expect(ctx.bridge.getStatus().conveyorStep).toBe(0);
    expect(ctx.bridge.getStatus().loadout).toEqual({});
    expect(ctx.ocRow().style.bottom).toBe('196px');
    expect(ctx.controls().style.bottom).toBe('316px');

    // Draft winning combo, clear 1-4 (no salvage -> direct result), then click Next -> 1-5 HUD aligned
    ctx.getCallbacks().onInstall('conv:0:0:wedge', 'front');
    ctx.getCallbacks().onInstall('conv:1:0:gas_canister', 'back');
    ctx.stageHudEl.fire('click', makeFakeClick('launch'));
    ctx.getCallbacks().onClashDone(makeResult('player'), {} as never);
    expect(ctx.bridge.getStatus().view).toBe('result');
    ctx.stageHudEl.fire('click', makeFakeClick('next'));
    expect(ctx.bridge.getStatus().stageId).toBe('1-5');
    expect(ctx.bridge.getStatus().view).toBe('build');
    expect(ctx.ocRow().style.bottom).toBe('196px');
    expect(ctx.controls().style.bottom).toBe('316px');

    ctx.handle.unmount();
  });

  it('does not call scene.refreshBuild() or hardlock when switching locale mid-clash', () => {
    const ctx = setupCampaign();
    ctx.hubHudEl.fire('click', makeFakeClick('play', '1-1'));
    ctx.getCallbacks().onInstall('cmp:rocket', 'back');
    ctx.stageHudEl.fire('click', makeFakeClick('launch'));
    expect(ctx.bridge.getStatus().view).toBe('clash');

    const callsBefore = ctx.refreshBuild.mock.calls.length;
    ctx.localeStore.set('en');
    expect(ctx.refreshBuild.mock.calls.length).toBe(callsBefore);
    expect(ctx.bridge.getStatus().view).toBe('clash');

    // Clash still completes cleanly to result/salvage
    ctx.getCallbacks().onClashDone(makeResult('enemy'), {} as never);
    expect(ctx.bridge.getStatus().view).toBe('result');
    ctx.handle.unmount();
  });

  it('syncs gateBroken to MetaProgress.overload=5 and forwards picked overload level to rogue while leaving daily untouched', () => {
    const broken: CampaignSave = {
      ...createInitialCampaignSave(),
      prototypes: ['stage_1_1', 'zone_1_boss', 'zone_2_boss', 'zone_3_boss', 'zone_4_boss', 'zone_5_boss'],
      gateBroken: true,
    };
    const ctx = setupCampaign(broken);
    expect(ctx.getMeta().overload).toBe(5);
    expect(ctx.bridge.getStatus().overloadUnlocked).toBe(5);
    expect(ctx.bridge.getStatus().overloadPick).toBe(1);

    ctx.hubHudEl.fire('click', makeFakeClick('pickOverload', '4'));
    expect(ctx.bridge.getStatus().overloadPick).toBe(4);

    ctx.hubHudEl.fire('click', makeFakeClick('rogue', '4'));
    expect(ctx.onEnterRogue).toHaveBeenCalledWith('free', 4);

    ctx.hubHudEl.fire('click', makeFakeClick('daily'));
    expect(ctx.onEnterRogue).toHaveBeenLastCalledWith('daily');

    ctx.handle.unmount();
  });
});
