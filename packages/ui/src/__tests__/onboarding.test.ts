/**
 * The first-run explainer and its one-shot tips, tested without a browser: a tiny DOM stand-in,
 * the same fake document the HUD tests use, so the tour, the menu entry and the tip strip can be
 * driven by hand.
 */
import { describe, expect, it, vi } from 'vitest';
import { formatMessage, LOCALE_REGISTRY, MESSAGES, type Locale } from '@core/i18n';
import { INTEGRITY_CELLS } from '@core/draft';
import { ROUND_COUNT } from '@core/parts';
import type { HudState } from '@core/contracts';
import { createBrawlerHud, KNOB_TIP_LATE_ROUND, renderActions, renderTip, type HudViewExtras } from '../brawlerHud';
import { esc } from '../uiKit';
import { createOnboardingModal, renderOnboardingHtml, TOUR_SCREENS } from '../onboardingModal';
import {
  asksForTour,
  createSeenStore,
  isTestSearch,
  NOTHING_SEEN,
  ONBOARDING_STORAGE_KEY,
  parseSeen,
  readSeen,
  TIP_IDS,
  writeSeen,
  type SeenStore,
} from '../onboardingPref';

// ---------------------------------------------------------------- fake DOM
class FakeEl {
  tagName: string;
  className = '';
  innerHTML = '';
  textContent: string | null = '';
  style: Record<string, string> = {};
  children: FakeEl[] = [];
  attrs: Record<string, string> = {};
  listeners: Record<string, Array<(ev: unknown) => void>> = {};
  id = '';
  parent: FakeEl | null = null;
  constructor(public ownerDocument: FakeDoc, tag: string) {
    this.tagName = tag.toUpperCase();
  }
  appendChild(c: FakeEl): FakeEl {
    c.parent = this;
    this.children.push(c);
    return c;
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  addEventListener(type: string, fn: (ev: unknown) => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  fire(type: string, ev: unknown): void {
    for (const fn of this.listeners[type] ?? []) fn(ev);
  }
  contains(other: FakeEl): boolean {
    for (let n: FakeEl | null = other; n; n = n.parent) if (n === this) return true;
    return false;
  }
}
class FakeDoc {
  head = new FakeEl(this, 'head');
  activeElement: { tagName: string } | null = null;
  createElement(tag: string): FakeEl {
    return new FakeEl(this, tag);
  }
  getElementById(id: string): FakeEl | null {
    return this.head.children.find((c) => c.id === id) ?? null;
  }
  addEventListener(): void {
    /* the HUD's document-level pointerdown is a no-op here */
  }
  removeEventListener(): void {
    /* idempotent */
  }
}
function mount(): { doc: FakeDoc; el: HTMLElement } {
  const doc = new FakeDoc();
  return { doc, el: new FakeEl(doc, 'div') as unknown as HTMLElement };
}
/** A click carried by a `[data-act]` element inside the given host. */
function click(from: FakeEl, act: string, arg = ''): void {
  let stopped = false;
  const ev = {
    target: { closest: () => ({ dataset: { act, arg } }), classList: { contains: () => false } },
    stopPropagation: () => {
      stopped = true;
    },
  };
  for (let n: FakeEl | null = from; n && !stopped; n = n.parent) n.fire('click', ev);
}
const flat = (n: FakeEl): FakeEl[] => [n, ...n.children.flatMap(flat)];
const byClass = (root: FakeEl, cls: string): FakeEl => flat(root).find((c) => c.className.split(' ').includes(cls)) as FakeEl;
const html = (root: FakeEl): string => flat(root).map((c) => c.innerHTML).join('');

/** A store behind a fake localStorage: rememberable, so the tour may open by itself (real play). */
function testStore(seen?: { tour?: boolean; tips?: string[] }): SeenStore {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  const store = createSeenStore({ search: '', storage });
  if (seen) store.save(parseSeen(seen));
  return store;
}

const codes: Locale[] = LOCALE_REGISTRY.map((e) => e.code);

// ------------------------------------------------------------------- store
describe('onboardingPref', () => {
  it('persists what was read under one versioned key; a half-written blob reads as nothing', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(ONBOARDING_STORAGE_KEY).toBe('rig0.onboarding.v1');
    expect(TIP_IDS).toEqual(['overclock', 'repair', 'bounty']);
    expect(readSeen(storage)).toEqual(NOTHING_SEEN);
    expect(writeSeen({ tour: true, tips: ['overclock'] }, storage)).toBe(true);
    expect(JSON.parse(data.get(ONBOARDING_STORAGE_KEY) as string)).toEqual({ tour: true, tips: ['overclock'] });
    expect(readSeen(storage)).toEqual({ tour: true, tips: ['overclock'] });
    expect(parseSeen({ tour: 'yes', tips: ['overclock', 'nope'] })).toEqual({ tour: false, tips: ['overclock'] });
    expect(parseSeen(null)).toEqual(NOTHING_SEEN);
    expect(readSeen({ getItem: () => '{oops', setItem: () => undefined })).toEqual(NOTHING_SEEN);
    expect(readSeen(null)).toEqual(NOTHING_SEEN);
    expect(writeSeen({ tour: true, tips: [] }, { getItem: () => null, setItem: () => { throw new Error('denied'); } })).toBe(false);
  });
  it('opens by itself only where it can be remembered: a real store, or a test page that asked for it', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(createSeenStore({ search: '', storage }).allowed).toBe(true);
    expect(createSeenStore({ search: '', storage: null }).allowed).toBe(false);
    expect(createSeenStore({ search: '?test=1', storage }).allowed).toBe(false);
    expect(createSeenStore({ search: '?test=1', storage: null }).allowed).toBe(false);
    // the explicit opt-in gets the real store, so "skip once" can be proven across a reload
    const opted = createSeenStore({ search: '?test=1&onboarding=1', storage });
    expect(opted.allowed).toBe(true);
    opted.save({ tour: true, tips: [] });
    expect(opted.get().tour).toBe(true);
    expect(isTestSearch('?test=1&seed=3')).toBe(true);
    expect(asksForTour('?test=1&onboarding=1')).toBe(true);
    expect(asksForTour('?test=1')).toBe(false);
  });
  it('?test=1 keeps the read state in memory and never writes the storage it was handed', () => {
    let writes = 0;
    const storage = { getItem: () => null, setItem: () => void writes++ };
    const store = createSeenStore({ search: '?test=1', storage });
    store.save({ tour: true, tips: ['bounty'] });
    expect(store.get()).toEqual({ tour: true, tips: ['bounty'] });
    expect(writes).toBe(0);
  });
});

// ------------------------------------------------------------------- markup
describe('the tour markup', () => {
  it('is 3 screens of one headline and 3 short bullets, in the current language', () => {
    for (const code of codes) {
      const O = MESSAGES[code].onboarding;
      expect(O.screens).toHaveLength(TOUR_SCREENS);
      for (let step = 1; step <= TOUR_SCREENS; step++) {
        const one = renderOnboardingHtml(code, step);
        expect(one).toContain(`data-screen="${step}"`);
        expect(one.match(/class="pb-tour__dot(?: is-on)?"/g)).toHaveLength(TOUR_SCREENS);
        expect(one.match(/<li>/g)).toHaveLength(3);
        expect(one).toContain(O.screens[step - 1].title);
        expect(one).toContain(`pb-tour__step`);
        expect(one).toContain(esc(formatMessage(O.screens[step - 1].lines[0], { cells: INTEGRITY_CELLS, rounds: ROUND_COUNT })));
      }
      // the first screen can be left at once; the last one is the way in
      expect(renderOnboardingHtml(code, 1)).toContain(`data-act="tourSkip"`);
      expect(renderOnboardingHtml(code, 1)).toContain(O.skip);
      expect(renderOnboardingHtml(code, TOUR_SCREENS)).toContain(O.done);
      // from screen 2 the escape is the ✕ and the "back" button, not a second Skip in the row
      expect(renderOnboardingHtml(code, 2)).toContain(`data-act="tourBack"`);
      expect(renderOnboardingHtml(code, 2)).not.toContain(`data-role="tour-skip">${O.skip}`);
    }
    expect(renderOnboardingHtml('en', 1)).not.toContain(MESSAGES.zh.onboarding.title);
  });
  it('explains the loop, the repair rule and reading the foe - and nothing about the codex or the board', () => {
    for (const code of codes) {
      const text = MESSAGES[code].onboarding.screens.map((s) => [s.title, ...s.lines].join(' ')).join(' ');
      const forbidden =
        code === 'zh' ? /图鉴|排行榜|解锁|过载|骰子|抽卡/ : /\b(codex|leaderboard|board|unlock|overload|gacha)\b/i;
      expect(text).not.toMatch(forbidden);
      // numbers are never typed into the prose: the screen that names the run length and the
      // integrity cells quotes them from the rules, so a rule change moves the words with it
      expect(text).toContain('{rounds}');
      expect(text).toContain('{cells}');
    }
  });
});

// --------------------------------------------------------------------- modal
describe('the tour modal', () => {
  it('walks forward and back, and ends as done on the last screen', () => {
    const onClose = vi.fn();
    const { el } = mount();
    const m = createOnboardingModal(el, { locale: 'zh', onClose });
    const node = m.element as unknown as FakeEl;
    expect(m.isOpen()).toBe(false);
    expect(node.className).not.toContain('pb-tour--open');
    m.open();
    expect(m.isOpen()).toBe(true);
    expect(m.step()).toBe(1);
    expect(node.innerHTML).toContain(MESSAGES.zh.onboarding.screens[0].title);
    click(node, 'tourNext');
    expect(m.step()).toBe(2);
    expect(node.innerHTML).toContain(MESSAGES.zh.onboarding.screens[1].title);
    click(node, 'tourBack');
    expect(m.step()).toBe(1);
    click(node, 'tourNext');
    click(node, 'tourNext');
    expect(m.step()).toBe(TOUR_SCREENS);
    click(node, 'tourNext');
    expect(m.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledWith('done');
    expect(node.className).not.toContain('pb-tour--open');
  });
  it('skip and the close button both end as skip, once', () => {
    const onClose = vi.fn();
    const { el } = mount();
    const a = createOnboardingModal(el, { locale: 'zh', onClose });
    a.open();
    click(a.element as unknown as FakeEl, 'tourSkip');
    expect(a.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith('skip');
    const b = createOnboardingModal(mount().el, { locale: 'zh', onClose });
    b.open();
    click(b.element as unknown as FakeEl, 'tourNext');
    click(b.element as unknown as FakeEl, 'tourSkip');
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenLastCalledWith('skip');
  });
  it('hide() takes it off screen without recording a decision (the page turned to battle)', () => {
    const onClose = vi.fn();
    const { el } = mount();
    const m = createOnboardingModal(el, { locale: 'zh', onClose });
    m.open();
    m.hide();
    expect(m.isOpen()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
  it('redraws in place on a language switch, keeping the screen', () => {
    const { el } = mount();
    const m = createOnboardingModal(el, { locale: 'zh' });
    m.open();
    click(m.element as unknown as FakeEl, 'tourNext');
    m.setLocale('en');
    const node = m.element as unknown as FakeEl;
    expect(m.step()).toBe(2);
    expect(node.innerHTML).toContain(MESSAGES.en.onboarding.screens[1].title);
    expect(node.innerHTML).not.toContain(MESSAGES.zh.onboarding.screens[1].title);
  });
});

// ----------------------------------------------------------------------- tips
describe('the one-shot tips', () => {
  it('weighs the choice instead of giving orders, and names both sides of it', () => {
    for (const code of codes) {
      const T = MESSAGES[code].tips;
      const weigh = code === 'zh' ? /可以试试/ : /\btry\b/i;
      // the knob tip shows on the first turn of the knob: it names the gain and the cost ("but")
      expect(T.overclock).toMatch(code === 'zh' ? /越狠.*但/ : /harder.*\bbut\b/);
      expect(T.bounty).toMatch(weigh);
      expect(T.overclock).toMatch(code === 'zh' ? /超临界/ : /supercritical/);
      expect(T.overclock).toMatch(code === 'zh' ? /装|零件/ : /part/i);
      expect(T.bounty).toMatch(code === 'zh' ? /扩展槽/ : /extension slot/i);
      expect(T.repairFull).toContain('{left}');
      expect(T.repairFull).toContain('{cells}');
      expect(T.repairFull).toMatch(code === 'zh' ? /不是|即可|继续/ : /rematch|goes on/);
    }
  });
  it('renders one line and one button, and fills the cell count for the first repair', () => {
    expect(renderTip(null, 'zh')).toBe('');
    const oc = renderTip({ kind: 'overclock' }, 'zh');
    expect(oc).toContain(MESSAGES.zh.tips.overclock);
    expect(oc).toContain('data-act="tipDismiss"');
    expect(oc.match(/pb-tip__btn/g)).toHaveLength(2);
    const full = renderTip({ kind: 'repair', full: true, left: 1, cells: 2 }, 'zh');
    expect(full).toContain('1 / 2');
    expect(full).not.toContain('{left}');
    expect(full).toContain(MESSAGES.zh.tips.dismiss);
    const short = renderTip({ kind: 'repair', full: false, left: 1, cells: 2 }, 'en');
    expect(short).toContain(MESSAGES.en.tips.repairShort);
    expect(short).toContain('data-act="tipExpand"');
    expect(short).not.toContain(MESSAGES.en.tips.repairFull.slice(0, 12));
  });
});

// ------------------------------------------------------------------------ HUD
const hudState = (over: Partial<HudState & HudViewExtras> = {}): HudState & HudViewExtras => ({
  phase: 'build',
  round: 1,
  roundStatus: ['active', 'pending', 'pending', 'pending', 'pending', 'pending'],
  integrity: 2,
  integrityMax: 2,
  muted: false,
  vsLabel: null,
  opponent: null,
  intel: null,
  bountyChosen: false,
  synergies: [],
  banner: null,
  certificate: null,
  hint: null,
  consoleHeight: 120,
  locale: 'zh',
  ...over,
});
function makeHud(seen: SeenStore) {
  const { el } = mount();
  const hud = createBrawlerHud(el, { locale: 'zh', seen, persistLocale: () => undefined });
  return { hud, root: hud.element as unknown as FakeEl };
}

describe('the HUD carries the tour and the tips', () => {
  it('never opens the tour by itself: the first run teaches by playing, the tour is a menu entry', () => {
    const seen = testStore();
    const { hud, root } = makeHud(seen);
    hud.render(hudState({ phase: 'build', round: 1 }));
    expect(hud.onboarding.isOpen()).toBe(false);
    // opened from the menu it is a panel over the page, not a modal to the game
    click(hud.element as unknown as FakeEl, 'menu');
    click(hud.element as unknown as FakeEl, 'tour');
    expect(hud.onboarding.isOpen()).toBe(true);
    expect(hud.isModalOpen()).toBe(false);
    expect((hud.onboarding.element as unknown as FakeEl).className).toContain('pb-tour--open');
    // the tip strip stays out of its way while it is up
    expect(byClass(root, 'pb-tip').style.display).toBe('none');
    click(hud.onboarding.element as unknown as FakeEl, 'tourSkip');
    expect(hud.onboarding.isOpen()).toBe(false);
    hud.render(hudState({ phase: 'build', round: 1 }));
    expect(hud.onboarding.isOpen()).toBe(false);
  });
  it('stays away on the battle page, and on a machine that has already read it', () => {
    const { hud } = makeHud(testStore({ tour: true, tips: [] }));
    hud.render(hudState());
    expect(hud.onboarding.isOpen()).toBe(false);
    hud.render(hudState({ phase: 'clash', round: 1 }));
    expect(hud.onboarding.isOpen()).toBe(false);
  });
  it('never opens by itself where it cannot be remembered (?test=1 without the opt-in)', () => {
    const { hud } = makeHud(createSeenStore({ search: '?test=1', storage: null }));
    hud.render(hudState());
    expect(hud.onboarding.isOpen()).toBe(false);
  });
  it('folds away when the page turns to the clash, and leaves no read mark', () => {
    const seen = testStore();
    const { hud } = makeHud(seen);
    hud.render(hudState());
    click(hud.element as unknown as FakeEl, 'menu');
    click(hud.element as unknown as FakeEl, 'tour');
    expect(hud.onboarding.isOpen()).toBe(true);
    hud.render(hudState({ phase: 'clash' }));
    expect(hud.onboarding.isOpen()).toBe(false);
    expect(seen.get().tour).toBe(false);
  });
  it('the menu has the entry once, in the menu language, and never on the battle page', () => {
    for (const code of codes) {
      const acts = renderActions(code);
      expect(acts.match(/data-act="tour"/g)).toHaveLength(1);
      expect(acts).toContain(MESSAGES[code].onboarding.menu);
      expect(acts.indexOf('data-act="tour"')).toBeLessThan(acts.indexOf('data-act="codex"'));
    }
    const { hud } = makeHud(testStore({ tour: true }));
    hud.render(hudState());
    click(hud.element as unknown as FakeEl, 'menu');
    click(hud.element as unknown as FakeEl, 'tour');
    expect(hud.onboarding.isOpen()).toBe(true);
    expect(hud.onboarding.step()).toBe(1);
    click(hud.onboarding.element as unknown as FakeEl, 'tourNext');
    expect(hud.onboarding.step()).toBe(2);
  });
  it('the knob tip waits for the first turn of the knob (round 2 belongs to the briefing), and shows once only', () => {
    const seen = testStore({ tour: true });
    const { hud, root } = makeHud(seen);
    hud.render(hudState({ round: 1, knobVisible: false }));
    expect(byClass(root, 'pb-tip').style.display).toBe('none');
    // round 2, knob untouched: nothing stacks on top of the briefing on the foe
    hud.render(hudState({ round: 2, knobVisible: true, overclock: 1 }));
    expect(byClass(root, 'pb-tip').style.display).toBe('none');
    // the first turn of the knob is the moment it is explained
    hud.render(hudState({ round: 2, knobVisible: true, overclock: 1.15 }));
    expect(byClass(root, 'pb-tip').style.display).toBe('flex');
    expect(html(root)).toContain(MESSAGES.zh.tips.overclock);
    click(root, 'tipDismiss', 'overclock');
    expect(byClass(root, 'pb-tip').style.display).toBe('none');
    expect(seen.get().tips).toContain('overclock');
    // round 3 keeps it away - its own first-time note is the bounty trade, not the knob again
    hud.render(hudState({ round: 3, knobVisible: true, overclock: 1.15 }));
    expect(html(root)).toContain(MESSAGES.zh.tips.bounty);
    expect(html(root)).not.toContain(MESSAGES.zh.tips.overclock);
  });
  it('round 3 explains the bounty first, even with a knob tip turned on and never dismissed', () => {
    const { hud, root } = makeHud(testStore({ tour: true }));
    hud.render(hudState({ round: 2, knobVisible: true, overclock: 1.3 }));
    expect(html(root)).toContain(MESSAGES.zh.tips.overclock);
    // the knob tip was ignored, the knob stays turned: round 3 still opens on the bounty trade
    hud.render(hudState({ round: 3, knobVisible: true, overclock: 1.3 }));
    expect(html(root)).toContain(MESSAGES.zh.tips.bounty);
    expect(html(root)).not.toContain(MESSAGES.zh.tips.overclock);
  });
  it('a knob left alone is still explained once, from round 4', () => {
    const { hud, root } = makeHud(testStore({ tour: true, tips: ['bounty'] }));
    hud.render(hudState({ round: 3, knobVisible: true, overclock: 1 }));
    expect(html(root)).not.toContain(MESSAGES.zh.tips.overclock);
    hud.render(hudState({ round: KNOB_TIP_LATE_ROUND, knobVisible: true, overclock: 1 }));
    expect(html(root)).toContain(MESSAGES.zh.tips.overclock);
  });
  it('the menu carries the field notes right after how-to-play, and they open as a sheet that locks the launch key', () => {
    for (const code of codes) {
      const acts = renderActions(code);
      expect(acts.match(/data-act="strategy"/g)).toHaveLength(1);
      expect(acts).toContain(MESSAGES[code].strategy.menu);
      expect(acts.indexOf('data-act="tour"')).toBeLessThan(acts.indexOf('data-act="strategy"'));
    }
    const { hud } = makeHud(testStore({ tour: true }));
    hud.render(hudState());
    click(hud.element as unknown as FakeEl, 'menu');
    click(hud.element as unknown as FakeEl, 'strategy');
    expect(hud.strategy.isOpen()).toBe(true);
    expect(hud.isModalOpen()).toBe(true);
    click(hud.strategy.element as unknown as FakeEl, 'close');
    expect(hud.strategy.isOpen()).toBe(false);
  });
  it('the repair rule is told in full the first time, then as a line that opens on demand', () => {
    const seen = testStore({ tour: true });
    const { hud, root } = makeHud(seen);
    hud.render(hudState({ phase: 'repair', round: 2, integrity: 1 }));
    expect(html(root)).toContain('1 / 2');
    expect(html(root)).toContain(MESSAGES.zh.tips.dismiss);
    click(root, 'tipDismiss', 'repair');
    expect(seen.get().tips).toContain('repair');
    hud.render(hudState({ phase: 'build', round: 2, integrity: 1 }));
    hud.render(hudState({ phase: 'repair', round: 3, integrity: 1 }));
    expect(html(root)).toContain(MESSAGES.zh.tips.repairShort);
    click(root, 'tipExpand', 'repair');
    expect(html(root)).toContain(MESSAGES.zh.tips.repairFull.replace('{left}', '1').replace('{cells}', '2') || '');
    expect(html(root)).toContain('1 / 2');
  });
  it('the first bounty round explains the trade before the choice is made', () => {
    const seen = testStore({ tour: true });
    const { hud, root } = makeHud(seen);
    hud.render(hudState({ round: 2, knobVisible: true }));
    hud.render(hudState({ round: 3, knobVisible: true }));
    expect(html(root)).toContain(MESSAGES.zh.tips.bounty);
    click(root, 'tipDismiss', 'bounty');
    expect(byClass(root, 'pb-tip').style.display).toBe('none');
  });
  it('keeps the existing round-2 advice and the older hints intact', () => {
    const { hud, root } = makeHud(testStore({ tour: true, tips: [...TIP_IDS] }));
    hud.render(hudState({ round: 2, knobVisible: true, hint: MESSAGES.zh.hint.refit }));
    expect(html(root)).toContain(MESSAGES.zh.hint.refit);
    expect(byClass(root, 'pb-tip').style.display).toBe('none');
  });
});
