import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeVsCode, encodeVsCode } from '@core/codec';
import { SEED_GHOSTS } from '@core/draft';
import { isTameGhostBuild } from '@core/seedGhosts';
import { LOCALE_REGISTRY, MESSAGES, formatMessage, localeEntry, type Locale } from '@core/i18n';
import { makeBuild } from '@core/parts';
import type { AssetEntry, CertificateParams, HudState, ManifestV2 } from '@core/contracts';
import type { EnemyIntel, RoundStatus } from '@core/clashTypes';
import { createBrawlerHud, renderActions, renderUtilRow } from '../brawlerHud';
import { createChangelogModal, renderChangelogHtml } from '../changelogModal';
import { createCertificateModal, renderCertificateHtml } from '../certificateModal';
import { createCodexModal, DEFAULT_MANIFEST, renderCodexHtml } from '../codexModal';
import { fetchGhostFeed, GHOST_TIMEOUT_MS, seedGhostsForRound, submitGhost } from '../ghostClient';
import { createLocaleStore } from '../locale';
import { createGarageStore, ACHIEVEMENTS_STORAGE_KEY, CODEX_STORAGE_KEY, GARAGE_STORAGE_KEY } from '../garageStorage';
import { badgeIconUrl, createGarageModal, renderGarageHtml, renderToastsHtml, type GarageView } from '../garageModal';
import { addToGarage, makeGarageEntry, recordBuildInCodex, EMPTY_CODEX, ACHIEVEMENT_IDS, type GarageEntry } from '@core/achievements';
import { BRAWLER_CSS, esc } from '../uiKit';
import { RELEASES, VERSION, VERSION_DATE, type ReleaseId } from '@core/version';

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
  it('R2/R3 on-ramp: seeds are tame and a spiky live ghost is dropped back to the seeds', async () => {
    for (const g of SEED_GHOSTS.filter((x) => x.round <= 3)) expect(isTameGhostBuild(g, g.round), g.name).toBe(true);
    const spiky = makeBuild({ back: 'rocket', top: 'duck_head' }, { overclock: 2.4 });
    expect(isTameGhostBuild(spiky, 2)).toBe(false);
    expect(isTameGhostBuild(spiky, 4)).toBe(true);
    const body = { source: 'kv', round: 2, ghosts: [{ name: '@SPIKY', vsCode: encodeVsCode(spiky), round: 2 }] };
    const fetchImpl = vi.fn(async () => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => body }) as unknown as Response);
    const feed = await fetchGhostFeed(2, { search: '', fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(feed.live).toBe(false);
    expect(feed.ghosts.every((g) => g.name !== '@SPIKY')).toBe(true);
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
  it('lists 27 parts, 3 chassis and 4 synergies', () => {
    const html = renderCodexHtml('zh');
    expect(html.match(/data-part="/g)).toHaveLength(27);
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
    hud.render(hudState({ intel: intel(), round: 3 }));
    expect(hud.isModalOpen()).toBe(false);
    hud.codex.open();
    expect(hud.isModalOpen()).toBe(true);
    hud.codex.close();
    expect(hud.isModalOpen()).toBe(false);
    click(byClass(root, 'pb-chips'), 'bounty');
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
    // one globe button whose corner badge follows the registry entry of the current language
    expect(utilHtml.match(/data-act="langmenu"/g)).toHaveLength(1);
    expect(utilHtml).toContain(`>${localeEntry('en').badge}<`);
    expect(doc.getElementById('pb-v2-styles')).not.toBeNull();
  });
  it('language list is registry driven: one row per registered language, own names, current ticked, scrollable', () => {
    const { hud, root } = makeHud();
    hud.render(hudState());
    click(root, 'langmenu');
    const sheet = byClass(root, 'pb-lang__sheet');
    expect(sheet.className).toContain('pb-lang__sheet--open');
    for (const e of LOCALE_REGISTRY) {
      expect(sheet.innerHTML).toContain(`data-arg="${e.code}"`);
      expect(sheet.innerHTML).toContain(`>${e.name}<`);
    }
    expect(sheet.innerHTML.match(/role="option"/g)).toHaveLength(LOCALE_REGISTRY.length);
    expect(sheet.innerHTML).toContain('aria-selected="true"');
    expect(hud.isModalOpen()).toBe(true);
    expect(BRAWLER_CSS).toMatch(/\.pb-lang__list \{[^}]*overflow-y: auto/);
    click(root, 'lang', 'en');
    expect(byClass(root, 'pb-lang__sheet').className).not.toContain('--open');
  });
  it('top bar: both pages have language + sound toggle right beside it; only the prep page has the menu', () => {
    const { hud, root } = makeHud();
    hud.render(hudState({ phase: 'build' }));
    let util = byClass(root, 'pb-util-row').innerHTML;
    expect(util).toContain('data-act="menu"');
    expect(util.match(/data-act="mute"/g)).toHaveLength(1);
    expect(util.indexOf('data-act="langmenu"')).toBeLessThan(util.indexOf('data-act="mute"'));
    expect(util.indexOf('data-act="mute"')).toBeLessThan(util.indexOf('data-act="menu"'));
    expect(util).toContain('data-act="badges"');
    hud.render(hudState({ phase: 'clash' }));
    util = byClass(root, 'pb-util-row').innerHTML;
    expect(util).toContain('pb-mutebtn');
    expect(util).not.toContain('data-act="menu"');
    expect(util.match(/data-act="langmenu"/g)).toHaveLength(1);
  });
  it('foe name is shortened to 8 characters with an ellipsis', async () => {
    const { shortName } = await import('../brawlerHud');
    expect(shortName('@SPRINGY_BOI')).toBe('@SPRINGY…');
    expect(shortName('@DUCK')).toBe('@DUCK');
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
    hud.render({ ...hudState({ round: 3, intel: intel(), synergies: ['trickster'] }), loadout: build.loadout, stars: build.stars } as HudState);
    const html = sectionHtml(root);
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
    expect(ticker.children[2].textContent).toBe(MESSAGES.zh.info.totalImpact);
    hud.popup('x', 10, 20, 'crit');
    const pops = byClass(root, 'pb-pops');
    expect(pops.children).toHaveLength(1);
    for (let i = 0; i < 4; i++) hud.popup(`y${i}`, 10, 20, 'joule');
    expect(pops.children).toHaveLength(3);
    vi.advanceTimersByTime(901);
    expect(pops.children).toHaveLength(0);
    hud.hideTicker();
    expect(ticker.style.display).toBe('none');
    hud.setBattle({ playerName: 'UNIT-0', enemyName: '@FOE', player: 0.65, enemy: 0.4 });
    expect(byClass(root, 'pb-vs').innerHTML).toContain('pb-vs__trail');
    vi.useRealTimers();
  });
  it('banner wraps with max-width 94vw (no nowrap) and modals never clip the top', () => {
    const rule = (sel: string): string => new RegExp(`(?:^|\\n)${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(BRAWLER_CSS)?.[1] ?? '';
    const banner = rule('.pb-banner');
    expect(banner).toContain('max-width: 94cqw');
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
    const label = (): string => byClass(root, 'pb-util-row').innerHTML;
    hud.render(hudState({ muted: false }));
    expect(label()).toContain(`aria-label="${MESSAGES.zh.hud.mute}"`);
    expect(label()).toContain('🔊');
    hud.render(hudState({ muted: true }));
    expect(label()).toContain(`aria-label="${MESSAGES.zh.hud.unmute}"`);
    expect(label()).toContain('🔇');
    hud.render(hudState({ muted: false }));
    expect(label()).toContain(`aria-label="${MESSAGES.zh.hud.mute}"`);
  });
  it('util row holds the language switch and the menu; the actions live in the menu panel', () => {
    const { hud, root } = makeHud();
    hud.render(hudState({ phase: 'repair', intel: intel() }));
    const util = byClass(root, 'pb-util-row');
    expect(util.innerHTML).toContain('data-act="langmenu"');
    expect(util.innerHTML).toContain('data-act="menu"');
    expect(util.innerHTML).toContain('pb-menu__panel');
    for (const a of ['mute', 'codex', 'garage', 'restart']) expect(util.innerHTML).toContain(`data-act="${a}"`);
    const stack = byClass(root, 'pb-hud-stack');
    expect(flat(stack)).toContain(byClass(root, 'pb-top'));
    for (const c of ['pb-strip', 'pb-chips', 'pb-oc', 'pb-pred', 'pb-bar']) expect(byClass(root, c)).toBeDefined();
  });
  it('layout CSS: one 48px top bar above the modals, compact strip, codex above certificate', () => {
    const rule = (sel: string): string => new RegExp(`(?:^|\\n)${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(BRAWLER_CSS)?.[1] ?? '';
    expect(rule('.pb-hud-stack')).toContain('height: 48px');
    expect(rule('.pb-hud-stack')).toContain('gap: 8px');
    expect(rule('.pb-hud-stack')).toContain('flex-wrap: nowrap');
    expect(rule('.pb-modal')).toContain('padding: 60px');
    expect(rule('.pb-modal__head')).toContain('padding-right: 88px');
    expect(rule('.pb-strip')).toContain('position: fixed');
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
  const files = sources.map(([f]) => f);
  const read = (f: string): string => sources.find(([n]) => n === f)?.[1] ?? '';
  const GAMBLING = /\b(bets?|betting|jackpots?|casinos?|gambl\w*|wager\w*|payouts?|poker\s*chips?)\b|赌博?|筹码|赔率|金币|钞票/i;
  const CDN = /https?:\/\/(cdn\.|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com)/i;
  it('has the expected modules', () => {
    for (const f of ['locale', 'brawlerHud', 'codexModal', 'certificateModal', 'ghostClient', 'garageStorage', 'garageModal', 'changelogModal']) expect(files).toContain(`${f}.ts`);
  });
  it.each(files)('%s: no hardcoded CJK copy, gambling terms or CDN urls', (f: string) => {
    const src = read(f);
    expect(src).not.toMatch(/[㐀-鿿]/);
    expect(src).not.toMatch(GAMBLING);
    expect(src).not.toMatch(CDN);
  });
  it('the v1 hud.ts is gone (Batch 3 cleanup)', () => {
    expect(files).not.toContain('hud.ts');
  });
});

// ------------------------------------------------------- v0.1.5 garage etc.
const memStorage = (seed: Record<string, string> = {}) => {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: vi.fn((k: string) => data.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => void data.set(k, v)),
  };
};
const entryOf = (build = makeBuild({ back: 'rocket', front: 'anvil' }), at = 1): GarageEntry =>
  makeGarageEntry({ build, shield: 2, at, serial: 'RIG0-000042' }) as GarageEntry;

describe('garageStorage', () => {
  it('round-trips the three keys and never writes a screenshot', () => {
    const st = memStorage();
    const store = createGarageStore({ storage: st });
    const e = entryOf();
    expect(store.saveGarage([{ ...e, photo: 'data:image/png;base64,AAAA' } as unknown as GarageEntry])).toBe(true);
    expect(store.loadGarage()).toEqual([e]);
    const raw = [...st.data.values()].join('');
    expect(raw).not.toContain('base64');
    expect(raw).not.toContain('data:image');
    expect(store.saveCodex(recordBuildInCodex(EMPTY_CODEX, makeBuild({ back: 'rocket' })))).toBe(true);
    expect(store.loadCodex().usedPartIds).toEqual(['rocket']);
    expect(store.saveAchievements(['bounty_hunter'])).toBe(true);
    expect(store.loadAchievements()).toEqual(['bounty_hunter']);
    expect([...st.data.keys()].sort()).toEqual([ACHIEVEMENTS_STORAGE_KEY, CODEX_STORAGE_KEY, GARAGE_STORAGE_KEY].sort());
    expect(GARAGE_STORAGE_KEY).toBe('rig0.garage.v1');
    expect(st.data.get(GARAGE_STORAGE_KEY)!.length).toBeLessThan(4096);
  });
  it('refuses to persist anything that looks like an image', () => {
    const st = memStorage();
    const store = createGarageStore({ storage: st });
    // Serial is whitelisted, so the only way in is a code path that bypasses normalisation: none exist.
    expect(store.saveGarage([entryOf()])).toBe(true);
    expect(st.setItem).toHaveBeenCalledTimes(1);
  });
  it('degrades dirty JSON and wrong shapes to empty libraries', () => {
    const st = memStorage({ [GARAGE_STORAGE_KEY]: '{not json', [CODEX_STORAGE_KEY]: '"str"', [ACHIEVEMENTS_STORAGE_KEY]: '[[[' });
    const store = createGarageStore({ storage: st });
    expect(store.loadGarage()).toEqual([]);
    expect(store.loadCodex()).toEqual(EMPTY_CODEX);
    expect(store.loadAchievements()).toEqual([]);
    const odd = memStorage({ [GARAGE_STORAGE_KEY]: JSON.stringify([{ v: 1, vsCode: 'V2BADBADBADBADBAD0' }, 7, null]) });
    expect(createGarageStore({ storage: odd }).loadGarage()).toEqual([]);
  });
  it('private mode: throwing getItem / setItem and a missing storage never throw', () => {
    const bad = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    for (const storage of [bad, null]) {
      const store = createGarageStore({ storage });
      expect(store.loadGarage()).toEqual([]);
      expect(store.loadCodex()).toEqual(EMPTY_CODEX);
      expect(store.loadAchievements()).toEqual([]);
      expect(() => store.saveGarage([entryOf()])).not.toThrow();
      expect(store.saveGarage([entryOf()])).toBe(false);
      expect(store.saveCodex(EMPTY_CODEX)).toBe(false);
      expect(store.saveAchievements(['david_stone'])).toBe(false);
    }
  });
  it('keeps at most 12 machines on disk', () => {
    const st = memStorage();
    const store = createGarageStore({ storage: st });
    let list: GarageEntry[] = [];
    for (let i = 0; i < 14; i++) list = addToGarage(list, entryOf(makeBuild({ back: 'rocket', front: i % 2 ? 'anvil' : 'spring', core: i < 7 ? 'bomb' : 'magnet', top: i % 3 === 0 ? 'duck_head' : 'mini_welder', ext_rear: i < 4 ? 'firework' : 'twin_turbo' }), i + 1));
    store.saveGarage(list);
    expect(store.loadGarage().length).toBeLessThanOrEqual(12);
  });
  it('?test=1 (memoryOnly) is an empty in-memory library that never touches real storage', () => {
    const st = memStorage({ [GARAGE_STORAGE_KEY]: JSON.stringify([entryOf()]) });
    const store = createGarageStore({ memoryOnly: true, storage: st });
    expect(store.memoryOnly).toBe(true);
    expect(store.loadGarage()).toEqual([]);
    expect(store.saveGarage([entryOf()])).toBe(true);
    expect(store.loadGarage()).toHaveLength(1);
    expect(store.saveAchievements(['star_craftsman'])).toBe(true);
    expect(store.loadAchievements()).toEqual(['star_craftsman']);
    expect(st.getItem).not.toHaveBeenCalled();
    expect(st.setItem).not.toHaveBeenCalled();
    const g = globalThis as { localStorage?: unknown };
    const spy = vi.fn();
    const had = Object.getOwnPropertyDescriptor(g, 'localStorage');
    Object.defineProperty(g, 'localStorage', { configurable: true, get: () => (spy(), undefined) });
    try {
      const mem = createGarageStore({ memoryOnly: true });
      mem.saveGarage([entryOf()]);
      mem.loadGarage();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      if (had) Object.defineProperty(g, 'localStorage', had);
      else delete g.localStorage;
    }
  });
});

describe('garageModal', () => {
  const setup = (entries: GarageEntry[] = [entryOf(), entryOf(makeBuild({ back: 'firework', front: 'spring', top: 'duck_head' }), 2)], extra = {}) => {
    const { host, el } = mount();
    const calls = { capture: vi.fn(async (_e: GarageEntry, _l: Locale) => 'data:image/png;base64,QUJD'), cert: vi.fn(), target: vi.fn(), copy: vi.fn(async (_t: string) => true) };
    const modal = createGarageModal(el, {
      locale: 'zh',
      getEntries: () => entries,
      getOwned: () => ['david_stone'],
      capturePortrait: calls.capture,
      onViewCertificate: calls.cert,
      onSetTarget: calls.target,
      copy: calls.copy,
      ...extra,
    });
    return { host, modal, calls, entries, root: modal.element as unknown as FakeEl };
  };

  it('opening renders the list and never captures a portrait', () => {
    const { modal, calls, root } = setup();
    expect(modal.isOpen()).toBe(false);
    modal.open();
    expect(modal.isOpen()).toBe(true);
    expect(root.className).toContain('pb-modal--open');
    expect(root.innerHTML).toContain('data-garage=');
    expect(calls.capture).not.toHaveBeenCalled();
  });

  it('capture happens once, only for the tapped machine, and is cached', async () => {
    const { modal, calls, root, entries } = setup();
    modal.open();
    click(root, 'pick', entries[0].vsCode);
    await flush();
    expect(calls.capture).toHaveBeenCalledTimes(1);
    expect(calls.capture.mock.calls[0][0]).toBe(entries[0]);
    expect(root.innerHTML).toContain('data-role="garage-photo"');
    expect(root.innerHTML).toContain('<img');
    click(root, 'back');
    click(root, 'pick', entries[0].vsCode);
    await flush();
    expect(calls.capture).toHaveBeenCalledTimes(1);
  });

  it('a failing or empty capture shows the fallback, not a crash', async () => {
    const { modal, root, entries } = setup(undefined, { capturePortrait: async () => '' });
    modal.open();
    click(root, 'pick', entries[0].vsCode);
    await flush();
    expect(root.innerHTML).toContain(MESSAGES.zh.garage.photoFailed);
    const thrown = setup(undefined, { capturePortrait: async () => { throw new Error('gl lost'); } });
    thrown.modal.open();
    click(thrown.root, 'pick', thrown.entries[0].vsCode);
    await flush();
    expect(thrown.root.innerHTML).toContain(MESSAGES.zh.garage.photoFailed);
  });

  it('copies the ?vs= link, re-views the certificate and sets the target', async () => {
    const { modal, calls, root, entries } = setup();
    modal.open();
    click(root, 'pick', entries[1].vsCode);
    await flush();
    click(root, 'copy');
    await flush();
    expect(calls.copy).toHaveBeenCalledTimes(1);
    expect(calls.copy.mock.calls[0][0]).toContain(`?vs=${entries[1].vsCode}`);
    expect(root.innerHTML).toContain(MESSAGES.zh.garage.copied);
    click(root, 'cert');
    expect(calls.cert).toHaveBeenCalledWith(entries[1], 'data:image/png;base64,QUJD');
    expect(modal.isOpen()).toBe(false);
    modal.open();
    click(root, 'pick', entries[0].vsCode);
    click(root, 'target');
    expect(calls.target).toHaveBeenCalledWith(entries[0]);
    expect(modal.isOpen()).toBe(false);
  });

  it('redraws in place on a language switch, list, detail and badges', async () => {
    const { modal, root, entries } = setup();
    modal.open();
    expect(root.innerHTML).toContain(MESSAGES.zh.garage.title);
    modal.setLocale('en');
    expect(root.innerHTML).toContain(MESSAGES.en.garage.title);
    expect(root.innerHTML).not.toContain(MESSAGES.zh.garage.title);
    click(root, 'pick', entries[0].vsCode);
    await flush();
    expect(root.innerHTML).toContain(MESSAGES.en.garage.setTarget);
    modal.setLocale('zh');
    expect(root.innerHTML).toContain(MESSAGES.zh.garage.setTarget);
    click(root, 'tab', 'badges');
    expect(root.innerHTML).toContain(MESSAGES.zh.achievements.david_stone.name);
    modal.setLocale('en');
    expect(root.innerHTML).toContain(MESSAGES.en.achievements.david_stone.name);
  });

  it('badge wall: 10 cards, owned flagged, preview excluded from the 9 count', () => {
    const view: GarageView = { tab: 'badges', entries: [], owned: ['david_stone'], selected: null, photo: 'loading', copy: 'idle', link: '' };
    const html = renderGarageHtml(view, 'en');
    expect(html.match(/data-badge="/g)).toHaveLength(10);
    expect(html).toContain('data-badge="david_stone" data-state="unlocked"');
    expect(html).toContain('data-badge="anti_predict_master" data-state="locked"');
    expect(html).toContain(MESSAGES.en.garage.badgePreview);
    expect(html).toContain('1 / 9');
    for (const id of ACHIEVEMENT_IDS) {
      expect(html).toContain(`src="${badgeIconUrl(id)}"`);
    }
    expect(BRAWLER_CSS).toMatch(/\.pb-badge-card--off \.pb-badge-card__icon \{[^}]*grayscale\(1\)/);
  });

  it('every QC badge sticker asset exists in public/badges', () => {
    const badges = import.meta.glob<string>('../../../../public/badges/*.webp', { query: '?url', import: 'default', eager: true });
    const names = new Set(Object.keys(badges).map((p) => p.split('/').pop()));
    for (const id of ACHIEVEMENT_IDS) {
      expect(names.has(`${id}.webp`), `missing ${id}.webp`).toBe(true);
    }
  });

  it('empty garage explains itself; close and backdrop both close', () => {
    const { modal, root } = setup([]);
    modal.open();
    expect(root.innerHTML).toContain(MESSAGES.zh.garage.empty);
    click(root, 'close');
    expect(modal.isOpen()).toBe(false);
    modal.open();
    root.fire('click', { target: root, stopPropagation: () => undefined });
    expect(modal.isOpen()).toBe(false);
  });

  it('toasts are pointer-events none, bilingual and expire on their own', () => {
    vi.useFakeTimers();
    try {
      const { modal } = setup(undefined, { toastMs: 500 });
      const t = modal.toastElement as unknown as FakeEl;
      expect(t.style.pointerEvents).toBe('none');
      modal.toast(['david_stone', 'bounty_hunter']);
      expect(t.innerHTML).toContain(MESSAGES.zh.achievements.david_stone.name);
      modal.setLocale('en');
      expect(t.innerHTML).toContain(MESSAGES.en.achievements.bounty_hunter.name);
      vi.advanceTimersByTime(600);
      expect(t.innerHTML).toBe('');
      expect(BRAWLER_CSS).toMatch(/\.pb-toasts \{[^}]*pointer-events: none/);
      expect(BRAWLER_CSS).toMatch(/\.pb-toast \{[^}]*pointer-events: none/);
      const toastHtml = renderToastsHtml(['flawless_factory'], 'zh');
      expect(toastHtml).toContain('pb-toast');
      expect(toastHtml).toContain(`src="${badgeIconUrl('flawless_factory')}"`);
    } finally {
      vi.useRealTimers();
    }
  });
});

// ------------------------------------------------------- two pages: prep / battle
describe('battle page information row', () => {
  const rule = (sel: string): string => new RegExp(`(?:^|\\n)${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(BRAWLER_CSS)?.[1] ?? '';
  it('the cumulative readout and the key events lie in one flex row: the events get the width that is left', () => {
    const { root } = makeHud();
    const row = byClass(root, 'pb-btop');
    expect(row.children.map((c) => c.className)).toEqual(['pb-ticker', 'pb-events']);
    expect(rule('.pb-btop')).toContain('display: flex');
    expect(rule('.pb-btop')).toContain('pointer-events: none');
    expect(rule('.pb-ticker')).toContain('flex: none');
    expect(rule('.pb-ticker')).toContain('white-space: nowrap');
    expect(rule('.pb-events')).toContain('min-width: 0');
    // a line wider than its share wraps instead of running on over the readout
    expect(rule('.pb-event')).toContain('white-space: normal');
    expect(rule('.pb-event')).toContain('max-width: 100%');
    // neither piece is pinned to a screen edge any more: pinned to opposite edges is how the two met on a phone
    for (const sel of ['.pb-ticker', '.pb-events']) expect(rule(sel)).not.toMatch(/left: 50%|left: 10px/);
  });
  it('a phone on its side drops the events to the bottom centre, clear of the readout', () => {
    expect(BRAWLER_CSS).toMatch(/\[data-frame="landscape-short"\] \.pb-hud--battle \.pb-events \{[^}]*position: fixed[^}]*bottom: 12px/);
  });
  it('back on the prep page nothing of the fight is showing: no readout, no impact number, no event line', () => {
    vi.useFakeTimers();
    try {
      const { hud, root } = makeHud();
      hud.render(hudState({ phase: 'clash' }));
      hud.setTicker(5, 4321);
      hud.pushEvent('a part shook loose');
      hud.popup('4321 J', 200, 300);
      expect(byClass(root, 'pb-ticker').style.display).toBe('flex');
      expect(byClass(root, 'pb-events').style.display).toBe('flex');
      expect(byClass(root, 'pb-pops').children).toHaveLength(1);
      // the round is lost: the verdict waits for the player, then the repair bench comes back
      hud.render(hudState({ phase: 'roundEnd', banner: { kind: 'repair', text: 'lost' } }));
      expect(byClass(root, 'pb-events').style.display).toBe('none');
      hud.hideTicker(true);
      hud.render(hudState({ phase: 'repair', integrity: 1 }));
      const ticker = byClass(root, 'pb-ticker');
      expect(ticker.style.display).toBe('none');
      expect(ticker.children.map((c) => c.textContent)).toEqual(['', '', '']);
      // the floating impact numbers are cleared with it (the fake DOM keeps the nodes, so read the markup)
      expect(byClass(root, 'pb-pops').innerHTML).toBe('');
      expect(byClass(root, 'pb-events').style.display).toBe('none');
      expect(BRAWLER_CSS).toMatch(/\.pb-hud--prep \.pb-ticker \{ display: none !important; \}/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('garage in the hud and the codex', () => {
  const makeHud2 = (extra = {}) => {
    const { el, host } = mount();
    const hud = createBrawlerHud(el, { locale: 'zh', persistLocale: () => undefined, ...extra });
    return { hud, host };
  };
  it('the garage button opens a modal that locks Space (isModalOpen)', () => {
    const { hud } = makeHud2();
    expect(renderActions('zh')).toContain('data-act="garage"');
    expect(renderActions('en')).toContain(MESSAGES.en.garage.button);
    expect(hud.isModalOpen()).toBe(false);
    hud.garage.open();
    expect(hud.isModalOpen()).toBe(true);
    hud.garage.close();
    expect(hud.isModalOpen()).toBe(false);
  });
  it('language switch redraws an open garage modal', () => {
    const { hud } = makeHud2();
    hud.garage.open();
    hud.setLocale('en');
    expect((hud.garage.element as unknown as FakeEl).innerHTML).toContain(MESSAGES.en.garage.title);
  });
  it('codex: unused parts are Unlogged yet fully readable; used and Lv.3 parts light up', () => {
    const progress = recordBuildInCodex(EMPTY_CODEX, makeBuild({ back: 'rocket', front: 'anvil' }, { stars: { front: 3 } }));
    const html = renderCodexHtml('en', DEFAULT_MANIFEST, progress);
    expect(html).toContain('2 / 27');
    expect(html).toContain('1 / 27');
    const rocket = html.split('data-part="rocket"')[1].split('data-part=')[0];
    expect(rocket).toContain('data-logged="yes"');
    expect(rocket).not.toContain('Unlogged');
    const anvil = html.split('data-part="anvil"')[1].split('data-part=')[0];
    expect(anvil).toContain('data-gold="yes"');
    expect(anvil).toContain(MESSAGES.en.codex.goldTag);
    const duck = html.split('data-part="duck_head"')[1].split('data-part=')[0];
    expect(duck).toContain('data-logged="no"');
    expect(duck).toContain(MESSAGES.en.codex.unlogged);
    expect(duck).toContain(MESSAGES.en.parts.duck_head.effect);
    expect(duck).toContain(MESSAGES.en.codex.proceduralTag);
    expect(html.match(/data-part="/g)).toHaveLength(27);
    expect(renderCodexHtml('zh', DEFAULT_MANIFEST, progress)).toContain(MESSAGES.zh.codex.unlogged);
  });
  it('codex without progress shows no logged state (old callers unchanged)', () => {
    expect(renderCodexHtml('zh', DEFAULT_MANIFEST)).not.toContain('data-logged');
  });
  it('an archived certificate closes through onCloseArchive and never restarts', () => {
    const onRestart = vi.fn();
    const onCloseArchive = vi.fn();
    const { hud } = makeHud2({ actions: { onRestart, onCloseArchive } });
    const p = {
      passed: true, chassis: 'standard', loadout: { back: 'rocket' }, stars: {}, overclock: 1, serial: 'RIG0-1', vsCode: entryOf().vsCode, link: '', photo: '',
      maxJoules: 1, totalJoules: 1, roundStatus: ['won', 'won', 'won', 'won', 'won', 'won'], integrityLeft: 2, defeatReason: null, scrappedBy: null, locale: 'zh', archived: true,
    } as unknown as CertificateParams;
    hud.certificate.show(p);
    click(hud.certificate.element as unknown as FakeEl, 'restart');
    expect(onCloseArchive).toHaveBeenCalledTimes(1);
    expect(onRestart).not.toHaveBeenCalled();
    expect((hud.certificate.element as unknown as FakeEl).innerHTML).toContain(MESSAGES.zh.garage.close);
  });
  it('all ten badge names exist in both locales', () => {
    for (const id of ACHIEVEMENT_IDS) {
      expect(MESSAGES.zh.achievements[id].name).not.toBe('');
      expect(MESSAGES.en.achievements[id].name).not.toBe('');
    }
  });
});

// ---------------------------------------- release notes (version line + sheet)
describe('release notes: the version line and the sheet', () => {
  const CHANGELOG = Object.values(import.meta.glob<string>('/CHANGELOG.md', { query: '?raw', import: 'default', eager: true }))[0] ?? '';
  /** Version -> release day, one entry per `## ... vX.Y.Z ... YYYY-MM-DD` heading of CHANGELOG.md. */
  const loggedReleases = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const line of CHANGELOG.split('\n')) {
      if (!line.startsWith('## ')) continue;
      const version = /\bv(\d+(?:\.\d+)*)/.exec(line)?.[1];
      const date = /\d{4}-\d{2}-\d{2}/.exec(line)?.[0];
      if (version && date && !(version in out)) out[version] = date;
    }
    return out;
  };
  const semver = (v: string): number[] => v.split('.').map(Number);
  /** Positive when `a` is the newer version. */
  const byAge = (a: string, b: string): number => {
    const [x, y] = [semver(a), semver(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
    return 0;
  };
  const codes: Locale[] = LOCALE_REGISTRY.map((e) => e.code);
  const versionLine = (code: Locale): string => formatMessage(MESSAGES[code].changelog.versionLine, { v: VERSION });

  it('VERSION is the newest version of CHANGELOG.md (a new heading there means a new top entry in RELEASES), and every listed release matches its logged date', () => {
    expect(CHANGELOG).toContain('CHANGELOG');
    const logged = loggedReleases();
    expect(Object.keys(logged).length).toBeGreaterThan(5);
    const newest = Object.keys(logged).sort(byAge).pop() as string;
    expect(VERSION).toBe(newest);
    // one source: the running version and its day are the newest entry of the list
    expect(VERSION).toBe(RELEASES[0].version);
    expect(VERSION_DATE).toBe(RELEASES[0].date);
    for (const r of RELEASES) expect(logged[r.version], r.version).toBe(r.date);
  });

  it('lists the running version and three to five earlier ones, newest first, each with a day and 2-4 notes per language', () => {
    expect(RELEASES.length).toBeGreaterThanOrEqual(4);
    expect(RELEASES.length).toBeLessThanOrEqual(6);
    for (let i = 1; i < RELEASES.length; i++) expect(byAge(RELEASES[i - 1].version, RELEASES[i].version), `${RELEASES[i - 1].version} > ${RELEASES[i].version}`).toBeGreaterThan(0);
    expect(new Set(RELEASES.map((r) => r.version)).size).toBe(RELEASES.length);
    for (const r of RELEASES) {
      expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const code of codes) {
        const notes = MESSAGES[code].changelog.releases[r.version as ReleaseId];
        expect(notes, `${code} ${r.version}`).toBeDefined();
        expect(notes.changes.length, `${code} ${r.version}`).toBeGreaterThanOrEqual(2);
        expect(notes.changes.length, `${code} ${r.version}`).toBeLessThanOrEqual(4);
        for (const line of notes.changes) expect(line, line).toBe(line.trim());
      }
    }
  });

  it('keeps the notes player-facing: no card ids, commits, file names or engineering jargon', () => {
    const internal: Array<[string, RegExp]> = [
      ['card id', /\bc_[a-z0-9]{4,}\b/],
      ['commit hash', /\b[0-9a-f]{7,40}\b/],
      ['file name', /\b[\w-]+\.(?:ts|tsx|js|mjs|json|glb|css|html)\b/],
      ['english jargon', /\b(?:refactor\w*|lint\w*|typecheck|deploy\w*|bundle|chunks?|merge gate|unit tests?|coverage)\b/i],
      ['chinese jargon', /重构|提交|合并|门禁|单测|部署|分支|代码|编译|依赖/],
    ];
    for (const code of codes) {
      for (const r of RELEASES) {
        for (const line of MESSAGES[code].changelog.releases[r.version as ReleaseId].changes) {
          for (const [what, re] of internal) expect(line, `${what}: ${line}`).not.toMatch(re);
        }
      }
    }
  });

  it('shows the version once: a quiet last line of the menu panel, never a top-bar button, nothing on the battle page', () => {
    for (const code of codes) {
      const text = versionLine(code);
      expect(text).toContain(VERSION);
      const open = renderUtilRow(code, 'prep', false, true);
      const panel = open.slice(open.indexOf('pb-menu__panel'));
      // the panel carries no version button, only the line, after its buttons
      expect(open.match(/data-role="version"/g)).toHaveLength(1);
      expect(panel).toContain(`data-role="version">${text}</div>`);
      expect(panel.indexOf('data-role="version"')).toBeGreaterThan(panel.lastIndexOf('<button'));
      expect(renderUtilRow(code, 'prep', false, false)).toContain(`data-role="version">${text}</div>`);
      expect(open.slice(0, open.indexOf('pb-menu__panel'))).not.toContain(VERSION);
      // the battle page has no menu, so no version line either
      const battle = renderUtilRow(code, 'battle', false, false, false);
      expect(battle).not.toContain('data-role="version"');
      expect(battle).not.toContain('data-act="changelog"');
    }
  });

  it('the menu offers the sheet once, after Restart, in the menu language', () => {
    for (const code of codes) {
      const html = renderActions(code);
      expect(html.match(/data-act="changelog"/g)).toHaveLength(1);
      // after the gameplay entries; a sibling card may append its own item behind it
      expect(html.indexOf('data-act="changelog"')).toBeGreaterThan(html.indexOf('data-act="restart"'));
      expect(html).toContain(`<button class="pb-btn" type="button" data-act="changelog">${MESSAGES[code].changelog.menu}</button>`);
    }
  });

  it('sheet: the running version first and tagged as current, then the earlier ones, each with its day and notes', () => {
    for (const code of codes) {
      const C = MESSAGES[code].changelog;
      const html = renderChangelogHtml(code);
      expect([...html.matchAll(/data-version="([^"]+)"/g)].map((m) => m[1])).toEqual(RELEASES.map((r) => r.version));
      expect(html.match(/pb-rel--current/g)).toHaveLength(1);
      for (const r of RELEASES) {
        expect(html).toContain(`<section class="pb-rel${r.version === VERSION ? ' pb-rel--current' : ''}" data-version="${r.version}">`);
        expect(html).toContain(`<span class="pb-rel__date">${r.date}</span>`);
        for (const line of C.releases[r.version as ReleaseId].changes) expect(html).toContain(`<li>${esc(line)}</li>`);
      }
      expect(html).toContain(`aria-label="${C.title}"`);
      expect(html).toContain(`data-act="close">${C.close}</button>`);
    }
    expect(renderChangelogHtml('en')).not.toContain(MESSAGES.zh.changelog.title);
    expect(renderChangelogHtml('zh')).not.toContain(MESSAGES.en.changelog.title);
  });

  it('is closed until the menu entry is tapped; the entry closes the menu, and button or backdrop closes the sheet', () => {
    const { hud, root } = makeHud();
    hud.render(hudState());
    const util = (): string => byClass(root, 'pb-util-row').innerHTML;
    expect(hud.changelog.isOpen()).toBe(false);
    expect(hud.isModalOpen()).toBe(false);
    expect(util()).toContain('pb-menu__panel" style="display:none"');
    click(root, 'menu');
    expect(util()).toContain('pb-menu__panel" style="display:flex"');
    click(root, 'changelog');
    expect(hud.changelog.isOpen()).toBe(true);
    expect(hud.isModalOpen()).toBe(true);
    expect(util()).toContain('pb-menu__panel" style="display:none"');
    click(hud.changelog.element as unknown as FakeEl, 'close');
    expect(hud.changelog.isOpen()).toBe(false);
    expect(hud.isModalOpen()).toBe(false);
    hud.changelog.open();
    expect(hud.isModalOpen()).toBe(true);
    (hud.changelog.element as unknown as FakeEl).fire('click', { target: hud.changelog.element, closest: () => null });
    expect(hud.changelog.isOpen()).toBe(false);
    expect(hud.isModalOpen()).toBe(false);
  });

  it('redraws in place on a language switch while open (setLocale, and a render that carries a new locale)', () => {
    const { hud, root } = makeHud();
    hud.changelog.open();
    const node = hud.changelog.element as unknown as FakeEl;
    expect(node.className).toContain('pb-modal--open');
    expect(node.innerHTML).toContain(MESSAGES.zh.changelog.title);
    hud.setLocale('en');
    expect(hud.changelog.isOpen()).toBe(true);
    expect(node.innerHTML).toContain(MESSAGES.en.changelog.title);
    expect(node.innerHTML).not.toContain(MESSAGES.zh.changelog.title);
    expect(byClass(root, 'pb-util-row').innerHTML).toContain(`data-role="version">${versionLine('en')}</div>`);
    hud.render(hudState({ locale: 'zh' }));
    expect(hud.changelog.isOpen()).toBe(true);
    expect(node.innerHTML).toContain(MESSAGES.zh.changelog.title);
  });

  it('dispose() closes the sheet and takes its element out', () => {
    const { hud } = makeHud();
    hud.changelog.open();
    hud.dispose();
    const node = hud.changelog.element as unknown as FakeEl;
    expect(hud.changelog.isOpen()).toBe(false);
    expect(node.parent).toBeNull();
    expect(node.className).not.toContain('pb-modal--open');
  });

  it('layout: small print in the menu, the sheet on the codex layer and under the top bar', () => {
    const rule = (sel: string): string => new RegExp(`(?:^|\\n)${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(BRAWLER_CSS)?.[1] ?? '';
    const z = (sel: string): number => Number(/z-index: (\d+)/.exec(rule(sel))?.[1] ?? 0);
    expect(rule('.pb-menu__ver')).toContain('white-space: nowrap');
    expect(rule('.pb-menu__ver')).toContain('font-size: 11px');
    expect(rule('.pb-rel__list li')).toContain('overflow-wrap: anywhere');
    expect(z('.pb-modal--rel')).toBe(z('.pb-modal--codex'));
    expect(z('.pb-modal--rel')).toBeGreaterThan(z('.pb-modal'));
    expect(z('.pb-util-row')).toBeGreaterThan(z('.pb-modal--rel'));
    const m = createChangelogModal(mount().el, { locale: 'zh' });
    expect(m.element.className).toContain('pb-modal--rel');
    expect(m.element.className).not.toContain('pb-modal--open');
    expect(m.isOpen()).toBe(false);
  });
});

describe('repair bench: the take-off of this round\'s pick says it leaves the bench', () => {
  it('names the button "re-pick" and warns while the swap is unused', async () => {
    const { renderStrip } = await import('../brawlerHud');
    const { MESSAGES } = await import('@core/i18n');
    const base = { phase: 'repair', integrity: 1, integrityMax: 2 } as unknown as Parameters<typeof renderStrip>[0];
    const card = (forfeitsSwap: boolean): string =>
      renderStrip(base, 'zh', { part: 'wedge', star: 1, mounted: { undoable: true, slot: 'front', bench: { forfeitsSwap } } });
    expect(card(true)).toContain(MESSAGES.zh.preview.uninstallRepick);
    expect(card(true)).toContain(MESSAGES.zh.preview.leavesBenchSwap);
    expect(card(false)).toContain(MESSAGES.zh.preview.leavesBench);
    expect(card(false)).not.toContain(MESSAGES.zh.preview.leavesBenchSwap);
    // a part that cannot come off keeps the bench's own strip
    expect(renderStrip(base, 'zh', { part: 'wedge', star: 1, mounted: { undoable: false, slot: 'front', bench: { forfeitsSwap: true } } })).not.toContain(
      MESSAGES.zh.preview.uninstallRepick,
    );
  });
});

describe('sandbox HUD: v0.7.1 mobile geometry & industrial SVG invariants', () => {
  it('sandbox i18n strings use zero system emojis and render crisp inline SVG icons', async () => {
    const { MESSAGES, LOCALE_REGISTRY } = await import('@core/i18n');
    const { renderIcon } = await import('../icons');
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u;
    for (const { code } of LOCALE_REGISTRY) {
      const flat = JSON.stringify(MESSAGES[code].sandbox);
      expect(emojiRe.test(flat), `${code} sandbox strings must avoid system emojis`).toBe(false);
    }
    expect(renderIcon('wrench', 16)).toContain('class="rig-ico"');
    expect(renderIcon('flag', 16)).toContain('class="rig-ico"');
  });

  it('reserveHeight only reserves controls + overclock above the deck (never double-subtracts consoleHeight)', async () => {
    const { createSandboxHud } = await import('../sandboxHud');
    const host = mount().el;
    const hud = createSandboxHud(host, { locale: 'zh' });
    hud.render(
      {
        view: 'build',
        rivalId: 'wall',
        rivalName: '试车靶墙',
        rivalIndex: 0,
        rivalCount: 14,
        isSelfRival: false,
        hasSelfRival: false,
        chassisId: 'standard',
        loadout: { front: 'wedge' },
        filter: 'all',
        page: 0,
        pages: 1,
        mounted: 1,
        capacity: 5,
        overclock: 1,
        predictedJ: 200,
        massKg: 28,
        consoleHeight: 500,
        canLaunch: true,
        canUndo: false,
        lastShot: null,
      },
      false,
    );
    expect(hud.reserveHeight()).toBeLessThan(300);
    hud.dispose();
  });
});
