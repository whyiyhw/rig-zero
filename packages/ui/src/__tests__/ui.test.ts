import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeVsCode, encodeVsCode } from '@core/codec';
import { SEED_GHOSTS } from '@core/draft';
import { MESSAGES, type Locale } from '@core/i18n';
import { makeBuild } from '@core/parts';
import type { AssetEntry, CertificateParams, HudState, ManifestV2 } from '@core/contracts';
import type { EnemyIntel, RoundStatus } from '@core/clashTypes';
import { createBrawlerHud } from '../brawlerHud';
import { createCertificateModal, renderCertificateHtml } from '../certificateModal';
import { createCodexModal, DEFAULT_MANIFEST, renderCodexHtml } from '../codexModal';
import { fetchGhostFeed, GHOST_TIMEOUT_MS, seedGhostsForRound, submitGhost } from '../ghostClient';
import { createLocaleStore } from '../locale';
import { BRAWLER_CSS } from '../uiKit';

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
}
function mount(): { doc: FakeDoc; host: FakeEl; el: HTMLElement } {
  const doc = new FakeDoc();
  const host = new FakeEl(doc, 'div');
  return { doc, host, el: host as unknown as HTMLElement };
}
/** Simulate a click that bubbles from `[data-act]` up through `from` and its ancestors. */
function click(from: FakeEl, act: string, arg = ''): void {
  let stopped = false;
  const ev = {
    target: { closest: () => ({ dataset: { act, arg } }) },
    stopPropagation: () => {
      stopped = true;
    },
  };
  for (let n: FakeEl | null = from; n && !stopped; n = n.parent) n.fire('click', ev);
}
const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

// ------------------------------------------------------------------ locale
describe('locale store', () => {
  const store = (v: string | null) => ({ getItem: () => v, setItem: vi.fn() });
  it('?lang= beats localStorage beats zh', () => {
    expect(createLocaleStore({ search: '?lang=en', storage: store('zh') }).get()).toBe('en');
    expect(createLocaleStore({ search: '', storage: store('en') }).get()).toBe('en');
    expect(createLocaleStore({ search: '?lang=xx', storage: store(null) }).get()).toBe('zh');
    expect(createLocaleStore({ search: '', storage: null }).get()).toBe('zh');
  });
  it('tolerates private-mode storage that throws on read and write', () => {
    const bad = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    const s = createLocaleStore({ search: '', storage: bad });
    expect(s.get()).toBe('zh');
    expect(() => s.set('en')).not.toThrow();
    expect(s.get()).toBe('en');
  });
  it('persists, notifies and unsubscribes', () => {
    const st = store(null);
    const s = createLocaleStore({ search: '', storage: st });
    const seen: Locale[] = [];
    const off = s.subscribe((l) => seen.push(l));
    s.set('en');
    s.set('en');
    off();
    s.set('zh');
    expect(seen).toEqual(['en']);
    expect(st.setItem).toHaveBeenCalledWith('rig0.lang', 'en');
  });
});

// ------------------------------------------------------------------- ghost
function jsonRes(body: unknown, init: { ok?: boolean; type?: string } = {}): Response {
  return {
    ok: init.ok ?? true,
    headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? (init.type ?? 'application/json; charset=utf-8') : null) },
    json: async () => body,
  } as unknown as Response;
}
describe('ghostClient', () => {
  afterEach(() => vi.useRealTimers());
  const seeds3 = SEED_GHOSTS.filter((g) => g.round === 3);
  it('?test=1 never touches the network and returns round-matched seeds', async () => {
    const fetchImpl = vi.fn();
    const feed = await fetchGhostFeed(3, { search: '?test=1&seed=42', fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(feed.live).toBe(false);
    expect(feed.ghosts.length).toBeGreaterThan(0);
    expect(feed.ghosts.every((g) => g.round === 3)).toBe(true);
    expect(feed.ghosts[0]).toBe(SEED_GHOSTS.find((g) => g.round === 3));
  });
  it('seed pool reuses core SEED_GHOSTS and covers rounds 2..6', () => {
    for (let r = 2; r <= 6; r++) expect(seedGhostsForRound(r).length).toBeGreaterThan(0);
    expect(seedGhostsForRound(1)).toEqual([]);
  });
  it('aborts after 900ms and falls back to seeds', async () => {
    vi.useFakeTimers();
    expect(GHOST_TIMEOUT_MS).toBe(900);
    let aborted = false;
    const fetchImpl = vi.fn((_u: string, init?: RequestInit) => {
      init?.signal?.addEventListener('abort', () => {
        aborted = true;
      });
      return new Promise<Response>(() => undefined);
    });
    const p = fetchGhostFeed(3, { search: '', fetchImpl: fetchImpl as unknown as typeof fetch });
    await vi.advanceTimersByTimeAsync(899);
    expect(aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    const feed = await p;
    expect(aborted).toBe(true);
    expect(feed.live).toBe(false);
    expect(feed.ghosts).toEqual(seeds3);
  });
  it('rejects an HTML 200 (SPA fallback) without parsing it', async () => {
    const res = jsonRes('<html>', { type: 'text/html; charset=utf-8' });
    const json = vi.spyOn(res, 'json');
    const feed = await fetchGhostFeed(3, { search: '', fetchImpl: (async () => res) as typeof fetch });
    expect(json).not.toHaveBeenCalled();
    expect(feed.live).toBe(false);
    expect(feed.ghosts).toEqual(seeds3);
  });
  it('falls back on non-ok and thrown fetches', async () => {
    expect((await fetchGhostFeed(3, { search: '', fetchImpl: (async () => jsonRes({}, { ok: false })) as typeof fetch })).live).toBe(false);
    expect((await fetchGhostFeed(3, { search: '', fetchImpl: (async () => { throw new Error('net'); }) as typeof fetch })).live).toBe(false);
  });
  it.each(['kv', 'jev'] as const)('passes through a %s feed with legal ghosts', async (source) => {
    const ghosts = seeds3.slice(0, 2);
    const feed = await fetchGhostFeed(3, { search: '', fetchImpl: (async () => jsonRes({ source, round: 3, ghosts })) as typeof fetch });
    expect(feed.live).toBe(true);
    expect(feed.source).toBe(source);
    expect(feed.ghosts).toEqual(ghosts);
  });
  it('drops illegal server ghosts and falls back when none survive', async () => {
    const poison = { ...seeds3[0], vsCode: 'V2ZZZZZZZZZZZZZZZZ' };
    const feed = await fetchGhostFeed(3, { search: '', fetchImpl: (async () => jsonRes({ source: 'kv', round: 3, ghosts: [poison] })) as typeof fetch });
    expect(feed.live).toBe(false);
    expect(feed.ghosts).toEqual(seeds3);
  });
  it.each(['empty', 'unbound', 'disabled'] as const)('%s feed falls back to SEED_GHOSTS and keeps the reason', async (source) => {
    const feed = await fetchGhostFeed(3, { search: '', fetchImpl: (async () => jsonRes({ source, round: 3, ghosts: [] })) as typeof fetch });
    expect(feed.live).toBe(false);
    expect(feed.source).toBe(source);
    expect(feed.ghosts).toEqual(seeds3);
  });
  it('sends round, limit and a sanitised history summary', async () => {
    const fetchImpl = vi.fn(async () => jsonRes({ source: 'empty', round: 4, ghosts: [] }));
    await fetchGhostFeed(4, {
      search: '',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      historySummary: [{ round: 2, won: true, vsCode: 'V2ABC' }, { round: 99, won: true }, { round: 3, won: false, vsCode: '<script>' }],
    });
    const url = new URL(String((fetchImpl.mock.calls[0] as unknown[])[0]), 'http://x');
    expect(url.searchParams.get('round')).toBe('4');
    expect(url.searchParams.get('limit')).toBe('6');
    expect(JSON.parse(url.searchParams.get('history') ?? '[]')).toEqual([{ round: 2, won: true }, { round: 3, won: false }]);
  });
  it('submitGhost posts JSON, skips in test mode and never throws', async () => {
    const payload = { vsCode: encodeVsCode(makeBuild({ back: 'rocket' })), name: 'ABC', round: 2, final: false };
    const fetchImpl = vi.fn(async () => jsonRes({}));
    expect(await submitGhost(payload, { search: '', fetchImpl: fetchImpl as unknown as typeof fetch })).toBe(true);
    expect((fetchImpl.mock.calls[0] as unknown[])[1]).toMatchObject({ method: 'POST', body: JSON.stringify(payload) });
    expect(await submitGhost(payload, { search: '?test=1', fetchImpl: fetchImpl as unknown as typeof fetch })).toBe(false);
    expect(await submitGhost(payload, { search: '', fetchImpl: (async () => { throw new Error('x'); }) as typeof fetch })).toBe(false);
  });
});

// ------------------------------------------------------------------- codex
const tripoEntry = (id: string, over: Partial<AssetEntry> = {}): AssetEntry => ({
  ...(DEFAULT_MANIFEST.assets.find((a) => a.id === id) as AssetEntry),
  assetOrigin: 'tripo',
  status: 'ready',
  sizeBytes: 51200,
  tripoMeta: { prompt: 'a chunky toy rocket', modelVersion: 'v3.0-test', tris: 4321, genSeconds: 42 },
  ...over,
});
const withEntries = (...entries: AssetEntry[]): ManifestV2 => ({
  ...DEFAULT_MANIFEST,
  assets: DEFAULT_MANIFEST.assets.map((a) => entries.find((e) => e.id === a.id) ?? a),
});
describe('codexModal', () => {
  it('lists 24 parts, 3 chassis and 4 synergies', () => {
    const html = renderCodexHtml('zh');
    expect(html.match(/data-part="/g)).toHaveLength(24);
    expect(html.match(/data-chassis="/g)).toHaveLength(3);
    expect(html.match(/data-synergy="/g)).toHaveLength(4);
  });
  it('shows no Tripo data when nothing is a verified Tripo model', () => {
    const html = renderCodexHtml('en');
    expect(html).not.toContain('data-origin="tripo"');
    expect(html).not.toContain(MESSAGES.en.codex.tripoTag);
    expect(html).not.toContain(MESSAGES.en.codex.modelVersion);
    expect(html).toContain(MESSAGES.en.codex.proceduralTag);
  });
  it('renders tripoMeta only for tripo + ready + tripoMeta', () => {
    const ready = renderCodexHtml('en', withEntries(tripoEntry('rocket')));
    expect(ready).toContain('data-origin="tripo"');
    expect(ready).toContain('a chunky toy rocket');
    expect(ready).toContain('v3.0-test');
    expect(ready).toContain('4321');
    expect(ready.match(/data-origin="tripo"/g)).toHaveLength(1);
    for (const over of [{ status: 'placeholder' as const }, { tripoMeta: null }, { assetOrigin: 'procedural' as const }]) {
      const html = renderCodexHtml('en', withEntries(tripoEntry('rocket', over)));
      expect(html).not.toContain('data-origin="tripo"');
      expect(html).not.toContain('a chunky toy rocket');
    }
  });
  it('redraws live on setLocale while open and closes cleanly', () => {
    const { el } = mount();
    const onClose = vi.fn();
    const m = createCodexModal(el, { locale: 'zh', onClose });
    expect(m.isOpen()).toBe(false);
    m.open();
    expect(m.isOpen()).toBe(true);
    expect((m.element as unknown as FakeEl).innerHTML).toContain(MESSAGES.zh.parts.rocket.name);
    m.setLocale('en');
    expect((m.element as unknown as FakeEl).innerHTML).toContain(MESSAGES.en.parts.rocket.name);
    click(m.element as unknown as FakeEl, 'close');
    expect(m.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

// ------------------------------------------------------------- certificate
const build = makeBuild({ back: 'rocket', front: 'anvil', core: 'bomb' }, { stars: { front: 3 }, overclock: 1.5 });
const cert = (over: Partial<CertificateParams> = {}): CertificateParams => ({
  passed: true,
  chassis: build.chassis,
  loadout: build.loadout,
  stars: build.stars,
  overclock: 1.5,
  serial: 'UNIT-0042',
  vsCode: encodeVsCode(build),
  link: '',
  photo: 'data:image/png;base64,AAAA',
  maxJoules: 1234.4,
  totalJoules: 5678.9,
  roundStatus: ['won', 'won', 'avenged', 'won', 'won', 'won'],
  integrityLeft: 1,
  defeatReason: null,
  scrappedBy: null,
  locale: 'zh',
  ...over,
});
describe('certificateModal', () => {
  it('computes the challenge url from vsCode and decodes back', () => {
    vi.stubGlobal('location', { origin: 'https://rig.test', pathname: '/', search: '' });
    const html = renderCertificateHtml(cert());
    vi.unstubAllGlobals();
    const url = /value="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(url).toBe(`https://rig.test/?vs=${encodeVsCode(build)}`);
    expect(decodeVsCode(url.split('?vs=')[1])?.build.loadout).toEqual(build.loadout);
  });
  it('uses scrap wording and defeat reason for a failed run', () => {
    const html = renderCertificateHtml(cert({ passed: false, defeatReason: 'core_destroyed', scrappedBy: '@GHOST', link: 'https://x/?vs=1' }));
    expect(html).toContain(MESSAGES.zh.certificate.scrapTitle);
    expect(html).toContain(MESSAGES.zh.certificate.reasons.core_destroyed);
    expect(html).toContain('@GHOST');
  });
  it('redraws bilingually while open and keeps photo src', () => {
    const { el } = mount();
    const m = createCertificateModal(el, {});
    expect(m.isOpen()).toBe(false);
    m.show(cert());
    const node = m.element as unknown as FakeEl;
    expect(m.isOpen()).toBe(true);
    expect(node.innerHTML).toContain(MESSAGES.zh.certificate.factoryTitle);
    expect(node.innerHTML).toContain('src="data:image/png;base64,AAAA"');
    m.setLocale('en');
    expect(m.isOpen()).toBe(true);
    expect(node.innerHTML).toContain(MESSAGES.en.certificate.factoryTitle);
    expect(node.innerHTML).not.toContain(MESSAGES.zh.certificate.factoryTitle);
    m.show(cert({ locale: 'en', photo: 'data:image/png;base64,BBBB' }));
    expect(node.innerHTML).toContain('BBBB');
    m.hide();
    expect(m.isOpen()).toBe(false);
  });
  it('rejects non-image photo urls', () => {
    expect(renderCertificateHtml(cert({ photo: 'javascript:alert(1)' }))).not.toContain('javascript:');
  });
  it('copies the link with one click and reports success / failure', async () => {
    const { el } = mount();
    const copy = vi.fn(async () => true);
    const m = createCertificateModal(el, { copy, resetCopyMs: 5 });
    m.show(cert({ link: 'https://x/?vs=ABC' }));
    click(m.element as unknown as FakeEl, 'copy');
    await flush();
    expect(copy).toHaveBeenCalledWith('https://x/?vs=ABC');
    expect((m.element as unknown as FakeEl).innerHTML).toContain(MESSAGES.zh.certificate.copied);
    const bad = createCertificateModal(mount().el, { copy: async () => false });
    bad.show(cert({ link: 'https://x/?vs=ABC' }));
    click(bad.element as unknown as FakeEl, 'copy');
    await flush();
    expect((bad.element as unknown as FakeEl).innerHTML).toContain(MESSAGES.zh.certificate.copyFailed);
  });
});

// --------------------------------------------------------------------- HUD
const intel = (over: Partial<EnemyIntel> = {}): EnemyIntel => ({
  name: '@UNIT_00_PRIME',
  build: makeBuild({ back: 'rocket', front: 'wedge' }),
  bounty: true,
  weakness: ['oil', 'wedge', 'steal', 'saw', 'blast'],
  family: 'trickster',
  ...over,
});
const hudState = (over: Partial<HudState> = {}): HudState => ({
  phase: 'build',
  round: 3,
  roundStatus: ['won', 'avenged', 'active', 'pending', 'pending', 'pending'],
  integrity: 1,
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
function makeHud(actions = {}, locale: Locale = 'zh') {
  const { doc, host, el } = mount();
  const hud = createBrawlerHud(el, { locale, actions, persistLocale: () => undefined });
  return { doc, host, hud, root: hud.element as unknown as FakeEl };
}
const flat = (n: FakeEl): FakeEl[] => [n, ...n.children.flatMap(flat)];
const byClass = (root: FakeEl, cls: string): FakeEl => flat(root).find((c) => c.className.split(' ').includes(cls)) as FakeEl;
const sectionHtml = (root: FakeEl): string => flat(root).map((c) => c.innerHTML).join('');

describe('brawlerHud', () => {
  it('renders six round dots with every status and the 2-cell shield', () => {
    const { hud, root } = makeHud();
    const statuses: RoundStatus[] = ['won', 'avenged', 'failed', 'active', 'pending', 'pending'];
    hud.render(hudState({ roundStatus: statuses }));
    const html = sectionHtml(root);
    for (const [i, s] of statuses.entries()) expect(html).toContain(`data-round="${i + 1}" data-status="${s}"`);
    expect(html.match(/pb-cell"/g)).toHaveLength(1);
    expect(html.match(/pb-cell pb-cell--lost/g)).toHaveLength(1);
  });
  it('isModalOpen tracks codex, certificate, overlays and focused inputs', () => {
    const { doc, hud, root } = makeHud();
    hud.render(hudState({ intel: intel() }));
    expect(hud.isModalOpen()).toBe(false);
    hud.codex.open();
    expect(hud.isModalOpen()).toBe(true);
    hud.codex.close();
    expect(hud.isModalOpen()).toBe(false);
    click(byClass(root, 'pb-pills'), 'bounty');
    expect(hud.isModalOpen()).toBe(true);
    click(root, 'closeOverlay');
    expect(hud.isModalOpen()).toBe(false);
    doc.activeElement = { tagName: 'INPUT' };
    expect(hud.isModalOpen()).toBe(true);
    doc.activeElement = null;
    hud.render(hudState({ phase: 'certificate', certificate: cert() }));
    expect(hud.isModalOpen()).toBe(true);
    hud.render(hudState({ phase: 'build' }));
    expect(hud.isModalOpen()).toBe(false);
  });
  it('shows the bounty capsule only from round 3, with 2-char badges and one row', () => {
    const { hud, root } = makeHud();
    hud.render(hudState({ round: 2, intel: intel() }));
    expect(sectionHtml(root)).not.toContain('pb-bounty"');
    hud.render(hudState({ round: 3, intel: intel() }));
    const html = sectionHtml(root);
    expect(html).toContain('class="pb-bounty"');
    for (const w of ['oil', 'wedge', 'steal', 'saw', 'blast'] as const) {
      expect(html).toContain(`data-weak="${w}">${MESSAGES.zh.bounty.weakness[w]}<`);
      expect(MESSAGES.zh.bounty.weakness[w]).toHaveLength(2);
    }
    expect(BRAWLER_CSS).toMatch(/\.pb-bounty \{[^}]*flex-wrap: nowrap[^}]*overflow: hidden/);
  });
  it('lang toggle redraws instantly, persists and notifies; stays above modals', () => {
    const onLocaleChange = vi.fn();
    const persist = vi.fn();
    const { doc, el } = mount();
    const hud = createBrawlerHud(el, { locale: 'zh', persistLocale: persist, actions: { onLocaleChange } });
    hud.render(hudState());
    hud.codex.open();
    click(hud.element as unknown as FakeEl, 'lang', 'en');
    expect(hud.getLocale()).toBe('en');
    expect(persist).toHaveBeenCalledWith('en');
    expect(onLocaleChange).toHaveBeenCalledWith('en');
    expect((hud.codex.element as unknown as FakeEl).innerHTML).toContain(MESSAGES.en.parts.rocket.name);
    const utilHtml = byClass(hud.element as unknown as FakeEl, 'pb-util-row').innerHTML;
    expect(utilHtml).toContain(MESSAGES.zh.lang.toggle);
    expect(utilHtml).toContain(MESSAGES.en.lang.toggle);
    expect(doc.getElementById('pb-v2-styles')).not.toBeNull();
  });
  it('setLocale re-renders an open certificate', () => {
    const { hud } = makeHud();
    hud.render(hudState({ phase: 'certificate', certificate: cert() }));
    hud.setLocale('en');
    expect((hud.certificate.element as unknown as FakeEl).innerHTML).toContain(MESSAGES.en.certificate.factoryTitle);
  });
  it('renders star pills, synergy pills, refit button and forwards actions', () => {
    const onPickChassis = vi.fn();
    const onChooseBounty = vi.fn();
    const onRestart = vi.fn();
    const { hud, root } = makeHud({ onPickChassis, onChooseBounty, onRestart });
    hud.render({ ...hudState({ intel: intel(), synergies: ['trickster'] }), loadout: build.loadout, stars: build.stars } as HudState);
    const html = sectionHtml(root);
    expect(html).toContain(`data-star="3"`);
    expect(html).toContain(`data-synergy="trickster"`);
    expect(html).toContain('data-act="refit"');
    click(root, 'refit');
    expect(sectionHtml(root)).toContain('data-act="pickChassis" data-arg="crawler"');
    click(root, 'pickChassis', 'crawler');
    expect(onPickChassis).toHaveBeenCalledWith('crawler');
    click(root, 'bounty');
    click(root, 'chooseBounty', 'bounty');
    expect(onChooseBounty).toHaveBeenCalledWith('bounty');
    click(root, 'restart');
    expect(onRestart).toHaveBeenCalledOnce();
  });
  it('renders repair panel and aiTag badge through safe narrowing', () => {
    const onRepairRetry = vi.fn();
    const { hud, root } = makeHud({ onRepairRetry });
    const ai = { provider: 'jev', mode: 'nemesis', intentKey: 'counter' };
    hud.render(hudState({ phase: 'repair', intel: { ...intel(), aiTag: ai } as EnemyIntel }));
    const html = sectionHtml(root);
    expect(html).toContain('data-act="retry"');
    expect(html).toContain('pb-badge--ai');
    expect(html).toContain('JEV');
    click(root, 'retry');
    expect(onRepairRetry).toHaveBeenCalledOnce();
  });
  it('ticker and popups', () => {
    vi.useFakeTimers();
    const { hud, root } = makeHud();
    hud.setTicker(3, 1234.6);
    const ticker = byClass(root, 'pb-ticker');
    expect(ticker.style.display).toBe('flex');
    expect(ticker.children[1].textContent).toBe('1235 J');
    hud.popup('x', 10, 20, 'crit');
    const pops = byClass(root, 'pb-pops');
    expect(pops.children).toHaveLength(1);
    vi.advanceTimersByTime(901);
    expect(pops.children).toHaveLength(0);
    hud.hideTicker();
    expect(ticker.style.display).toBe('none');
    vi.useRealTimers();
  });
  it('banner wraps with max-width 94vw (no nowrap) and modals never clip the top', () => {
    const rule = (sel: string): string => new RegExp(`(?:^|\\n)${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(BRAWLER_CSS)?.[1] ?? '';
    const banner = rule('.pb-banner');
    expect(banner).toContain('max-width: 94vw');
    expect(banner).not.toContain('nowrap');
    expect(banner).toContain('white-space: normal');
    expect(rule('.pb-modal')).toContain('align-items: flex-start');
    expect(rule('.pb-modal__card')).toContain('margin: auto');
    const z = (sel: string): number => Number(/z-index: (\d+)/.exec(rule(sel))?.[1] ?? 0);
    expect(z('.pb-util-row')).toBeGreaterThan(z('.pb-modal'));
    expect(BRAWLER_CSS).not.toMatch(/\.pb-banner[^{]*\{[^}]*nowrap/);
  });
});


// ------------------------------------------------------- review hardening
describe('review fixes', () => {
  afterEach(() => vi.useRealTimers());
  it('mute label follows state on the very same render', () => {
    const { hud, root } = makeHud();
    const label = (): string => byClass(root, 'pb-actions').innerHTML;
    hud.render(hudState({ muted: false }));
    expect(label()).toContain(`data-act="mute">${MESSAGES.zh.hud.mute}<`);
    hud.render(hudState({ muted: true }));
    expect(label()).toContain(`data-act="mute">${MESSAGES.zh.hud.unmute}<`);
    hud.render(hudState({ muted: false }));
    expect(label()).toContain(`data-act="mute">${MESSAGES.zh.hud.mute}<`);
  });
  it('only the language switch lives in the fixed util row; actions sit in the HUD flow', () => {
    const { hud, root } = makeHud();
    hud.render(hudState({ phase: 'repair', intel: intel() }));
    const util = byClass(root, 'pb-util-row').innerHTML;
    expect(util).toContain('data-act="lang"');
    for (const a of ['mute', 'codex', 'restart']) {
      expect(util).not.toContain(`data-act="${a}"`);
      expect(byClass(root, 'pb-actions').innerHTML).toContain(`data-act="${a}"`);
    }
    const stack = byClass(root, 'pb-hud-stack');
    for (const c of ['pb-top', 'pb-pills', 'pb-repair']) expect(flat(stack)).toContain(byClass(root, c));
    expect(flat(byClass(root, 'pb-top'))).toContain(byClass(root, 'pb-actions'));
  });
  it('layout CSS: util row reservation, flow stack, codex above certificate', () => {
    const rule = (sel: string): string => new RegExp(`(?:^|\\n)${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(BRAWLER_CSS)?.[1] ?? '';
    expect(Number(/max-width: (\d+)px/.exec(rule('.pb-util-row'))?.[1])).toBeLessThanOrEqual(88);
    expect(rule('.pb-hud-stack')).toContain('padding-right: 88px');
    expect(rule('.pb-modal__head')).toContain('padding-right: 88px');
    expect(rule('.pb-hud-stack')).toContain('flex-direction: column');
    expect(rule('.pb-pills')).not.toMatch(/position: absolute|top:/);
    expect(rule('.pb-repair')).not.toMatch(/position: absolute|top:/);
    const z = (sel: string): number => Number(/z-index: (\d+)/.exec(rule(sel))?.[1] ?? 0);
    expect(z('.pb-modal--codex')).toBeGreaterThan(z('.pb-modal'));
    expect(z('.pb-modal')).toBeGreaterThan(10);
    expect(z('.pb-util-row')).toBeGreaterThan(z('.pb-modal--codex'));
    expect(createCodexModal(mount().el, { locale: 'zh' }).element.className).toContain('pb-modal--codex');
  });
  it('round 6 bounty detail never offers the regular/bounty choice', () => {
    const { hud, root } = makeHud();
    hud.render(hudState({ round: 5, intel: intel() }));
    click(root, 'bounty');
    expect(sectionHtml(root)).toContain('data-act="chooseBounty"');
    hud.render(hudState({ round: 6, intel: intel() }));
    expect(sectionHtml(root)).not.toContain('data-act="chooseBounty"');
  });
  it('ghost records are hydrated from vsCode, overriding tampered fields', async () => {
    const real = SEED_GHOSTS.filter((g) => g.round === 3)[0];
    const tampered = { ...real, chassis: 'crawler', loadout: { front: 'anvil' }, stars: { front: 3 }, overclock: 2.5, round: 6, aiTag: { provider: 'jev' } };
    const feed = await fetchGhostFeed(3, { search: '', fetchImpl: (async () => jsonRes({ source: 'jev', round: 3, ghosts: [tampered] })) as typeof fetch });
    expect(feed.live).toBe(true);
    const g = feed.ghosts[0] as typeof real & { aiTag?: unknown };
    expect(g.chassis).toBe(real.chassis);
    expect(g.loadout).toEqual(real.loadout);
    expect(g.stars).toEqual(real.stars);
    expect(g.overclock).toBe(real.overclock);
    expect(g.round).toBe(3);
    expect(g.vsCode).toBe(real.vsCode);
    expect(g.aiTag).toEqual({ provider: 'jev' });
  });
  it('certificate: show() resets copy state and hide() mid-copy is inert', async () => {
    vi.useFakeTimers();
    let release: (v: boolean) => void = () => undefined;
    const m = createCertificateModal(mount().el, { copy: () => new Promise<boolean>((r) => (release = r)), resetCopyMs: 50 });
    const node = m.element as unknown as FakeEl;
    m.show(cert({ link: 'https://x/?vs=A' }));
    click(node, 'copy');
    m.hide();
    release(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(m.isOpen()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    m.show(cert({ link: 'https://x/?vs=A' }));
    expect(node.innerHTML).toContain(MESSAGES.zh.certificate.copyLink);
    expect(node.innerHTML).not.toContain(MESSAGES.zh.certificate.copied);
    // a completed copy then reopen: label is back to idle
    release = () => undefined;
    const quick = createCertificateModal(mount().el, { copy: async () => true, resetCopyMs: 1000 });
    quick.show(cert());
    click(quick.element as unknown as FakeEl, 'copy');
    await vi.advanceTimersByTimeAsync(0);
    expect((quick.element as unknown as FakeEl).innerHTML).toContain(MESSAGES.zh.certificate.copied);
    quick.hide();
    quick.show(cert());
    expect((quick.element as unknown as FakeEl).innerHTML).toContain(MESSAGES.zh.certificate.copyLink);
  });
  it('dispose() clears copy and popup timers and closes modals', async () => {
    vi.useFakeTimers();
    const { hud, root } = makeHud();
    hud.render(hudState({ phase: 'certificate', certificate: cert({ link: 'https://x/?vs=A' }) }));
    click(hud.certificate.element as unknown as FakeEl, 'copy');
    await vi.advanceTimersByTimeAsync(0);
    hud.popup('x', 1, 1);
    hud.codex.open();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    hud.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(hud.codex.isOpen()).toBe(false);
    expect(hud.certificate.isOpen()).toBe(false);
    expect(root.parent).toBeNull();
  });
});

// --------------------------------------------------- source hygiene guards
describe('ui source hygiene', () => {
  const raw = import.meta.glob<string>('../*.ts', { query: '?raw', import: 'default', eager: true });
  const sources = Object.entries(raw).map(([p, src]) => [p.split('/').pop() as string, src] as const);
  const files = sources.map(([f]) => f).filter((f) => f !== 'hud.ts');
  const read = (f: string): string => sources.find(([n]) => n === f)?.[1] ?? '';
  const GAMBLING = /\b(bets?|betting|jackpots?|casinos?|gambl\w*|wager\w*|payouts?|poker\s*chips?)\b|赌博?|筹码|赔率|金币|钞票/i;
  const CDN = /https?:\/\/(cdn\.|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com)/i;
  it('has the expected modules', () => {
    for (const f of ['locale', 'brawlerHud', 'codexModal', 'certificateModal', 'ghostClient']) expect(files).toContain(`${f}.ts`);
  });
  it.each(files)('%s: no hardcoded CJK copy, gambling terms or CDN urls', (f: string) => {
    const src = read(f);
    expect(src).not.toMatch(/[㐀-鿿]/);
    expect(src).not.toMatch(GAMBLING);
    expect(src).not.toMatch(CDN);
  });
  it('the legacy hud.ts stays untouched', () => {
    expect(read('hud.ts')).toContain('export interface HudActions');
  });
});
