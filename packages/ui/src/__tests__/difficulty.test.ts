/**
 * "Targeted" difficulty (v0.4), client side: the stored preference, the /api/counter client (never
 * throws, anything unexpected keeps the simulation pick) and the HUD pieces (menu toggle, target
 * mark on the opponent button, the intent line on the opponent card).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeVsCode, encodeVsCode } from '@core/codec';
import { counterIntentOptions } from '@core/counterPick';
import { MESSAGES, type Locale } from '@core/i18n';
import { makeBuild } from '@core/parts';
import { SEED_GHOSTS } from '@core/seedGhosts';
import type { HudState } from '@core/contracts';
import type { EnemyIntel } from '@core/clashTypes';
import { createBrawlerHud, renderActions, renderTopCard } from '../brawlerHud';
import { COUNTER_PATH, COUNTER_TIMEOUT_MS, requestCounter, settledLaunches, type CounterRequest, type SettledLaunch } from '../counterClient';
import { DIFFICULTY_PREF_KEY, readDifficulty, writeDifficulty } from '../difficultyPref';
import { renderOpponentCard } from '../partInfo';
import { BRAWLER_CSS } from '../uiKit';

const R2 = SEED_GHOSTS.filter((g) => g.round === 2);
const starter = makeBuild({ back: 'rocket' }, { overclock: 1 });
const req = (over: Partial<CounterRequest> = {}): CounterRequest => ({
  round: 2,
  history: [{ round: 1, won: true, vsCode: encodeVsCode(starter) }],
  defeats: 0,
  candidates: R2.map((g, i) => ({ name: g.name, vsCode: g.vsCode, winRate: [0, 0, 1, 1][i], hullLeft: 0.6 })),
  ...over,
});
/** The launches of a run as its log keeps them: every launch, the lost ones included. */
const launch = (round: number, won: boolean, i: number): SettledLaunch => ({ round, won, vsCode: `${R2[i % R2.length].vsCode.slice(0, 15)}${i % 10}` });

const jsonRes = (body: unknown, init: { ok?: boolean; status?: number; type?: string } = {}): Response =>
  ({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? (init.type ?? 'application/json; charset=utf-8') : null) },
    json: async () => body,
  }) as unknown as Response;

const jev = (over: Record<string, unknown> = {}) => jsonRes({ source: 'jev', index: 2, ghost: { name: R2[2].name, vsCode: R2[2].vsCode }, intent: 'anti_thermo', confidence: 0.71, ...over });

describe('difficultyPref', () => {
  const memory = (seed: Record<string, string> = {}) => {
    const data = new Map(Object.entries(seed));
    return { data, getItem: vi.fn((k: string) => data.get(k) ?? null), setItem: vi.fn((k: string, v: string) => void data.set(k, v)) };
  };
  it('defaults to normal: nothing stored, garbage stored, or no storage at all', () => {
    expect(readDifficulty(memory())).toBe('normal');
    expect(readDifficulty(memory({ [DIFFICULTY_PREF_KEY]: 'targeted' }))).toBe('targeted');
    for (const bad of ['', 'hard', 'NORMAL', 'targeted ', 'null', '{}']) expect(readDifficulty(memory({ [DIFFICULTY_PREF_KEY]: bad })), JSON.stringify(bad)).toBe('normal');
    expect(readDifficulty(null)).toBe('normal');
  });
  it('survives private-mode storage that throws on read or write', () => {
    const deny = () => {
      throw new Error('denied');
    };
    expect(readDifficulty({ getItem: deny, setItem: deny })).toBe('normal');
    expect(() => writeDifficulty('targeted', { getItem: deny, setItem: deny })).not.toThrow();
    expect(() => writeDifficulty('targeted', null)).not.toThrow();
  });
  it('writes the choice under its own key and reads it back', () => {
    const st = memory();
    writeDifficulty('targeted', st);
    expect(st.setItem).toHaveBeenCalledWith(DIFFICULTY_PREF_KEY, 'targeted');
    expect(readDifficulty(st)).toBe('targeted');
    writeDifficulty('normal', st);
    expect(readDifficulty(st)).toBe('normal');
    expect(DIFFICULTY_PREF_KEY).toBe('rig0.difficulty.v1');
  });
  it('uses localStorage when there is one', () => {
    const st = memory({ [DIFFICULTY_PREF_KEY]: 'targeted' });
    vi.stubGlobal('localStorage', st);
    try {
      expect(readDifficulty()).toBe('targeted');
      writeDifficulty('normal');
      expect(st.data.get(DIFFICULTY_PREF_KEY)).toBe('normal');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('counterClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('folds the run log into one entry per settled round: the launch that decided the round, oldest first', () => {
    // rounds 1 and 2 cleared, round 3 lost then taken on the retry, round 4 cleared twice? (a run cannot: it would be over)
    const log = [launch(1, true, 0), launch(2, true, 1), launch(3, false, 2), launch(3, true, 3), launch(4, true, 4)];
    expect(settledLaunches(log, 5)).toEqual([launch(1, true, 0), launch(2, true, 1), launch(3, true, 3), launch(4, true, 4)]);
    // the round being picked is not settled yet, whatever its log says
    expect(settledLaunches(log, 3).map((l) => l.round)).toEqual([1, 2]);
    expect(settledLaunches(log, 1)).toEqual([]);
    expect(settledLaunches([], 4)).toEqual([]);
    // a lost launch stays the round's entry only while the round is still open: it is then not sent at all
    const open = [launch(1, true, 0), launch(2, true, 1), launch(3, false, 2)];
    expect(settledLaunches(open, 3).map((l) => l.round)).toEqual([1, 2]);
    // at most the last five rounds (a run has four at the very most before round 5)
    expect(settledLaunches([1, 2, 3, 4, 5, 6, 7].map((r) => launch(r, true, r)), 8).map((l) => l.round)).toEqual([3, 4, 5, 6, 7]);
    // the input log is left alone
    expect(log).toHaveLength(5);
  });

  it('a history of unique ascending rounds with the defeats counted beside it is what goes over the wire', async () => {
    const fetchImpl = vi.fn(async (_url: string, _init: RequestInit) => jev());
    const log = [launch(1, true, 0), launch(2, true, 1), launch(3, false, 2), launch(3, true, 3)];
    await requestCounter(req({ round: 4, history: settledLaunches(log, 4), defeats: 1 }), { fetchImpl: fetchImpl as unknown as typeof fetch });
    const sent = JSON.parse(fetchImpl.mock.calls[0][1].body as string);
    expect(sent.history.map((h: { round: number }) => h.round)).toEqual([1, 2, 3]);
    expect(sent.defeats).toBe(1);
    for (let i = 1; i < sent.history.length; i++) expect(sent.history[i].round).toBeGreaterThan(sent.history[i - 1].round);
  });

  it('?test=1 rule: not live means no network at all', async () => {
    const fetchImpl = vi.fn();
    expect(await requestCounter(req(), { live: false, fetchImpl: fetchImpl as unknown as typeof fetch })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('asks nothing without a launch to counter or without a candidate', async () => {
    const fetchImpl = vi.fn();
    expect(await requestCounter(req({ history: [] }), { fetchImpl: fetchImpl as unknown as typeof fetch })).toBeNull();
    expect(await requestCounter(req({ candidates: [] }), { fetchImpl: fetchImpl as unknown as typeof fetch })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('posts the last five settled builds and the four best candidates, and reads back Jev choice of that shortlist', async () => {
    const many = [1, 2, 3, 4, 5, 6, 7].map((round) => ({ round, won: round % 2 === 0, vsCode: encodeVsCode(starter) }));
    const five = [0, 1, 2, 3, 4].map((i) => ({ name: `@C${i}`, vsCode: `${R2[i % R2.length].vsCode}${i}`, winRate: 0.5 * (i % 2), hullLeft: 0.25 }));
    const fetchImpl = vi.fn(async (_url: string, _init: RequestInit) => jev({ ghost: { name: '@C2', vsCode: five[2].vsCode } }));
    const answer = await requestCounter(req({ history: many, candidates: five }), { fetchImpl: fetchImpl as unknown as typeof fetch, endpoint: '/x/counter' });
    expect(answer).toEqual({ index: 2, vsCode: five[2].vsCode, intent: 'anti_thermo', confidence: 0.71 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('/x/counter');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json', accept: 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({ v: 1, round: 2, history: many.slice(-5), defeats: 0, candidates: five.slice(0, 4) });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    // the ghost block is checked against the candidate at the index, so a stale answer cannot slip another machine in
    const stale = vi.fn(async () => jev({ ghost: { name: '@X', vsCode: five[1].vsCode } }));
    expect(await requestCounter(req({ history: many, candidates: five }), { fetchImpl: stale as unknown as typeof fetch })).toBeNull();
  });

  it('takes an answer without a ghost block or without a confidence', async () => {
    const bare = jsonRes({ source: 'jev', index: 0, intent: 'balanced_rival' });
    expect(await requestCounter(req(), { fetchImpl: vi.fn(async () => bare) as unknown as typeof fetch })).toEqual({ index: 0, vsCode: R2[0].vsCode, intent: 'balanced_rival', confidence: 0 });
  });

  it('keeps the simulation pick on anything unexpected', async () => {
    const bad: [string, Response | Promise<Response>][] = [
      ['sim fallback from the server', jsonRes({ source: 'sim', reason: 'disabled' })],
      ['rate limited', jsonRes({ source: 'sim', reason: 'rate_limited' })],
      ['a 400', jsonRes({ error: 'bad_payload' }, { status: 400, ok: false })],
      ['a 500', jsonRes({ source: 'jev', index: 0, intent: 'anti_thermo' }, { status: 500, ok: false })],
      ['an SPA html fallback', jsonRes('<!doctype html><title>RIG-0</title>', { type: 'text/html; charset=utf-8' })],
      ['no content type', jsonRes({ source: 'jev', index: 0, intent: 'anti_thermo' }, { type: '' })],
      ['empty body', jsonRes(null)],
      ['not an object', jsonRes('jev')],
      ['index out of the shortlist', jev({ index: 4 })],
      ['negative index', jev({ index: -1 })],
      ['fractional index', jev({ index: 1.5 })],
      ['index as text', jev({ index: '2' })],
      ['no index', jev({ index: undefined })],
      ['unknown intent', jev({ intent: 'made_up' })],
      ['no intent', jev({ intent: undefined })],
      ['a ghost that is not the candidate at the index', jev({ ghost: { name: '@X', vsCode: R2[0].vsCode } })],
      ['broken json', new Response('{', { status: 200, headers: { 'content-type': 'application/json' } })],
      ['a network error', Promise.reject(new TypeError('fetch failed'))],
    ];
    for (const [what, res] of bad) {
      const fetchImpl = vi.fn(async () => res);
      expect(await requestCounter(req(), { fetchImpl: fetchImpl as unknown as typeof fetch }), what).toBeNull();
    }
  });

  it('is cut off at the deadline (3.5s in production, a little after the server own 2.5s) and aborts the call', async () => {
    expect(COUNTER_TIMEOUT_MS).toBe(3500);
    expect(COUNTER_PATH).toBe('/api/counter');
    const signals: AbortSignal[] = [];
    const hanging = vi.fn((_url: string, init: RequestInit) => {
      const signal = init.signal as AbortSignal;
      signals.push(signal);
      return new Promise<Response>((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    });
    const answer = await requestCounter(req(), { fetchImpl: hanging as unknown as typeof fetch, timeoutMs: 40 });
    expect(answer).toBeNull();
    expect(hanging).toHaveBeenCalledTimes(1);
    expect(signals[0].aborted).toBe(true);
  });

  it('a fetch without fetch (very old browser) keeps the pick', async () => {
    vi.stubGlobal('fetch', undefined);
    expect(await requestCounter(req())).toBeNull();
  });
});

// ---------------------------------------------------------------- fake DOM (same stand-in as ui.test.ts)
class FakeEl {
  tagName: string;
  className = '';
  innerHTML = '';
  style: Record<string, string> = {};
  children: FakeEl[] = [];
  dataset: Record<string, string> = {};
  parent: FakeEl | null = null;
  constructor(public ownerDocument: FakeDoc, tag: string) {
    this.tagName = tag.toUpperCase();
  }
  appendChild(c: FakeEl): FakeEl {
    c.parent = this;
    this.children.push(c);
    return c;
  }
  setAttribute(k: string, v: string): void {
    this.dataset[k] = v;
  }
  addEventListener(type: string, fn: (ev: unknown) => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  listeners: Record<string, Array<(ev: unknown) => void>> = {};
  fire(type: string, ev: unknown): void {
    for (const fn of this.listeners[type] ?? []) fn(ev);
  }
}
class FakeDoc {
  head = new FakeEl(this, 'head');
  activeElement: { tagName: string } | null = null;
  createElement(tag: string): FakeEl {
    return new FakeEl(this, tag);
  }
  getElementById(id: string): FakeEl | null {
    return this.head.children.find((c) => c.dataset.id === id) ?? null;
  }
}
const mount = () => {
  const doc = new FakeDoc();
  const host = new FakeEl(doc, 'div');
  return { doc, host, el: host as unknown as HTMLElement };
};
const flat = (n: FakeEl): FakeEl[] => [n, ...n.children.flatMap(flat)];
const byClass = (root: FakeEl, cls: string): FakeEl => flat(root).find((c) => c.className.split(' ').includes(cls)) as FakeEl;
/** A click that bubbles from `[data-act]` up through the element and its ancestors. */
function click(from: FakeEl, act: string, arg = ''): void {
  const ev = { target: { closest: () => ({ dataset: { act, arg } }) } };
  for (let n: FakeEl | null = from; n; n = n.parent) n.fire('click', ev);
}
const D = (locale: Locale) => MESSAGES[locale].difficulty;
const intel = (aiTag?: EnemyIntel['aiTag']): EnemyIntel => ({
  name: '@TURBO_GRANDMA',
  build: makeBuild({ back: 'rocket', front: 'spring', top: 'duck_head' }, { chassis: 'crawler' }),
  bounty: false,
  weakness: [],
  family: 'toybox',
  ...(aiTag ? { aiTag } : {}),
});
const state = (over: Partial<HudState> & { difficulty?: 'normal' | 'targeted' | null } = {}): HudState =>
  ({
    phase: 'build',
    round: 4,
    roundStatus: ['won', 'won', 'won', 'active', 'pending', 'pending'],
    integrity: 2,
    integrityMax: 2,
    muted: false,
    vsLabel: null,
    opponent: '@TURBO_GRANDMA',
    intel: intel(),
    bountyChosen: false,
    synergies: [],
    banner: null,
    certificate: null,
    hint: null,
    consoleHeight: 120,
    locale: 'zh',
    ...over,
  }) as HudState;

describe('menu: the opponent difficulty toggle (free play)', () => {
  it('is one item naming the current setting, in every language of the registry', () => {
    for (const locale of ['zh', 'en'] as Locale[]) {
      const normal = renderActions(locale, 'normal');
      expect(normal).toContain('data-act="difficulty" data-difficulty="normal" aria-pressed="false"');
      expect(normal).toContain(`>${D(locale).menuItem.replace('{mode}', D(locale).normal)}<`);
      expect(normal).toContain(`title="${D(locale).label} · ${D(locale).normalNote}"`);
      const targeted = renderActions(locale, 'targeted');
      expect(targeted).toContain('data-act="difficulty" data-difficulty="targeted" aria-pressed="true"');
      expect(targeted).toContain(`>${D(locale).menuItem.replace('{mode}', D(locale).targeted)}<`);
      expect(targeted).toContain(`title="${D(locale).label} · ${D(locale).targetedNote}"`);
      expect(targeted.match(/data-act="difficulty"/g)).toHaveLength(1);
    }
  });

  it('has no item on a daily (the same run for everyone) and when nothing is passed', () => {
    for (const none of [null, undefined]) expect(renderActions('zh', none)).not.toContain('data-act="difficulty"');
    expect(renderActions('zh')).not.toContain('data-act="difficulty"');
    expect(renderActions('zh', null)).toContain('data-act="daily"');
  });

  it('lives in the menu panel, flips through the action and stays open so the new label is seen', () => {
    const onToggleDifficulty = vi.fn();
    const { el } = mount();
    const hud = createBrawlerHud(el, { locale: 'zh', persistLocale: () => undefined, actions: { onToggleDifficulty } });
    const root = hud.element as unknown as FakeEl;
    hud.render(state({ difficulty: 'normal' }));
    const util = byClass(root, 'pb-util-row');
    // the panel is markup inside the utility row: the toggle sits between today's challenge and the restart
    const panel = (): string => util.innerHTML.slice(util.innerHTML.indexOf('pb-menu__panel'));
    expect(panel()).toContain('data-act="difficulty" data-difficulty="normal" aria-pressed="false"');
    expect(panel().indexOf('data-act="daily"')).toBeLessThan(panel().indexOf('data-act="difficulty"'));
    expect(panel().indexOf('data-act="difficulty"')).toBeLessThan(panel().indexOf('data-act="restart"'));
    expect(byClass(root, 'pb-top').innerHTML).not.toContain('data-act="difficulty"');
    // the item relabels in place once the entry reports the new setting
    hud.render(state({ difficulty: 'targeted' }));
    expect(panel()).toContain('data-difficulty="targeted" aria-pressed="true"');
    click(util, 'difficulty');
    expect(onToggleDifficulty).toHaveBeenCalledOnce();
    click(util, 'difficulty');
    expect(onToggleDifficulty).toHaveBeenCalledTimes(2);
    // the menu still shows the item right after a tap (it is not dismissed by the toggle)
    expect(panel()).toContain('data-act="difficulty"');
    // a daily: the item is gone
    hud.render(state({ difficulty: null }));
    expect(byClass(root, 'pb-util-row').innerHTML).not.toContain('data-act="difficulty"');
  });

  it('is optional: a HUD without the action still works', () => {
    const { el } = mount();
    const hud = createBrawlerHud(el, { locale: 'zh', persistLocale: () => undefined });
    hud.render(state({ difficulty: 'targeted' }));
    expect(() => click(hud.element as unknown as FakeEl, 'difficulty')).not.toThrow();
  });

  it('wraps a long label inside its button instead of spilling out of the menu', () => {
    const rule = new RegExp('(?:^|\\n)\\.pb-menu__panel \\.pb-btn--difficulty \\{([^}]*)\\}').exec(BRAWLER_CSS)?.[1] ?? '';
    expect(rule).toContain('white-space: normal');
    expect(rule).toContain('text-align: left');
    expect(BRAWLER_CSS).toMatch(/\.pb-btn--difficulty\[aria-pressed="true"\] \{[^}]*background/);
  });
});

describe('a targeted opponent is marked on its own button, never by a second chip', () => {
  it('swaps the crossed swords for a target mark and carries the intent', () => {
    const sim = renderTopCard(state({ intel: intel({ provider: 'sim', mode: 'counter', intentKey: 'anti_heavy' }) }), 'zh');
    expect(sim).toContain('class="pb-foe pb-foe--counter"');
    expect(sim).toContain('data-act="opponent" data-intent="anti_heavy"');
    expect(sim).toContain('<span aria-hidden="true">🎯</span><span class="pb-foe__name">@TURBO_G…</span>');
    expect(sim).not.toContain('pb-badge--ai');
    const jevPick = renderTopCard(state({ intel: intel({ provider: 'jev', mode: 'counter', intentKey: 'anti_overclock' }) }), 'en');
    expect(jevPick).toContain('pb-foe--counter');
    expect(jevPick).toContain('data-intent="anti_overclock"');
    expect(jevPick).not.toContain('pb-badge--ai');
    // a plain opponent is unchanged, and a Jev matchmaker / nemesis pick keeps its badge
    const plain = renderTopCard(state(), 'zh');
    expect(plain).toContain('<span aria-hidden="true">⚔</span>');
    expect(plain).not.toContain('pb-foe--counter');
    expect(plain).not.toContain('pb-badge--ai');
    for (const mode of ['matchmaker', 'nemesis']) {
      const tagged = renderTopCard(state({ intel: intel({ provider: 'jev', mode, intentKey: 'anti_heavy' }) }), 'zh');
      expect(tagged).toContain('pb-badge--ai');
      expect(tagged).not.toContain('pb-foe--counter');
    }
    expect(BRAWLER_CSS).toMatch(/\.pb-foe--counter \{[^}]*background/);
  });

  it('names the intent and who picked it on the opponent card, in both languages', () => {
    const build = intel().build;
    const sim = renderOpponentCard('@X', build, 'zh', null, { provider: 'sim', mode: 'counter', intentKey: 'anti_thermo' });
    expect(sim).toContain(`class="pb-note pb-foe-intent" data-intent="anti_thermo" data-by="sim"`);
    expect(sim).toContain(`🎯 ${D('zh').intent.anti_thermo} · ${D('zh').bySim}`);
    const jevPick = renderOpponentCard('@X', build, 'en', null, { provider: 'jev', mode: 'counter', intentKey: 'balanced_rival' });
    expect(jevPick).toContain(`data-intent="balanced_rival" data-by="jev"`);
    expect(jevPick).toContain(`🎯 ${D('en').intent.balanced_rival} · ${D('en').byJev}`);
    // only a targeted opponent gets the line
    expect(renderOpponentCard('@X', build, 'zh')).not.toContain('pb-foe-intent');
    expect(renderOpponentCard('@X', build, 'zh', null, { provider: 'jev', mode: 'nemesis', intentKey: 'anti_heavy' })).not.toContain('pb-foe-intent');
    expect(renderOpponentCard('@X', build, 'zh', null, { provider: 'jev', mode: 'counter', intentKey: 'made_up' })).not.toContain('pb-foe-intent');
    // every label Jev may answer has its line in both languages
    const options = counterIntentOptions(decodeVsCode(encodeVsCode(makeBuild({ back: 'rocket', front: 'anvil' }, { overclock: 1.6 })))!.build);
    expect(options).toEqual(['anti_heavy', 'anti_overclock', 'balanced_rival']);
    for (const locale of ['zh', 'en'] as Locale[]) {
      for (const key of options) expect(renderOpponentCard('@X', build, locale, null, { provider: 'jev', mode: 'counter', intentKey: key })).toContain(D(locale).intent[key]);
    }
  });

  it('opens the opponent card with the intent line from the HUD', () => {
    const { el } = mount();
    const hud = createBrawlerHud(el, { locale: 'zh', persistLocale: () => undefined });
    const root = hud.element as unknown as FakeEl;
    hud.render(state({ phase: 'build', intel: intel({ provider: 'jev', mode: 'counter', intentKey: 'anti_toybox' }) }));
    click(byClass(root, 'pb-top'), 'opponent');
    expect(byClass(root, 'pb-modal').className).toContain('pb-modal--open');
    expect(byClass(root, 'pb-modal').innerHTML).toContain(`data-intent="anti_toybox" data-by="jev"`);
    expect(hud.isModalOpen()).toBe(true);
  });
});
