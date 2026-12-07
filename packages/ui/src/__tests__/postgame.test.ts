import { describe, expect, it, vi } from 'vitest';
import type { CertificateParams, PostgameView } from '@core/contracts';
import { MESSAGES } from '@core/i18n';
import { EMPTY_META, META_STORAGE_KEY, defaultBoardName } from '@core/postgame';
import { renderCertificateHtml } from '../certificateModal';
import { renderActions, renderTopCard } from '../brawlerHud';
import { createMetaStore } from '../metaStorage';
import { dailyStatusOf, renderPostgame } from '../postgamePanel';

const base: PostgameView = { mode: 'free', overload: 0, unlocked: 0, pick: 0, newOverload: null, newParts: [], share: 'idle', board: null };

const cert = (postgame?: PostgameView, archived = false): CertificateParams => ({
  passed: true,
  chassis: 'standard',
  loadout: { back: 'rocket' },
  stars: {},
  overclock: 1,
  serial: 'RIG0-000001',
  vsCode: 'V2AAAAAAAAAAAAAAAA',
  link: 'https://example.test/?vs=V2',
  photo: '',
  maxJoules: 100,
  totalJoules: 300,
  roundStatus: ['won', 'won', 'won', 'won', 'won', 'won'],
  integrityLeft: 2,
  defeatReason: null,
  scrappedBy: null,
  locale: 'zh',
  archived,
  postgame,
});

describe('after-the-run block on the certificate', () => {
  it('first clear: unlock lines, the next level on the main button, the level chips and today\'s challenge', () => {
    const pg: PostgameView = { ...base, unlocked: 1, pick: 1, newOverload: 1, newParts: ['bumper_pad'] };
    const html = renderCertificateHtml(cert(pg));
    expect(html).toContain('解锁 过载 1！');
    expect(html).toContain('新零件解锁：碰碰车保险杠');
    expect(html).toContain('data-act="again" data-arg="1">再来一局·过载 1<');
    expect(html).toContain('data-act="olpick" data-arg="0"');
    expect(html).toContain('data-act="olpick" data-arg="1"');
    expect(html).toContain('过载 1：对手超频 +0.15');
    expect(html).toContain('data-act="daily"');
    // the old restart button gives way to the block
    expect(html).not.toContain('data-act="restart"');
    // the block sits above the certificate body
    expect(html.indexOf('data-role="postgame"')).toBeLessThan(html.indexOf('pb-cert__photo'));
  });

  it('plain player after a scrap: just "play again" and the daily, no chips', () => {
    const html = renderPostgame(base, 'zh');
    expect(html).toContain('data-act="again" data-arg="0">再来一局<');
    expect(html).not.toContain('olpick');
    expect(html).not.toContain('pb-pg__unlock');
  });

  it('daily result: first challenger, server J, share and board buttons, back to free play', () => {
    const pg: PostgameView = {
      ...base,
      mode: 'daily',
      daily: { day: '2026-12-07', cleared: 3, grid: '✅ ✅ ❌✅ ❌❌ ⬜ ⬜', j: 4321, status: 'first' },
    };
    const html = renderPostgame(pg, 'zh');
    expect(html).toContain('今日挑战 · 2026-12-07');
    expect(html).toContain('今天第一位挑战者！');
    expect(html).toContain('过关 3/6');
    expect(html).toContain('4321 J');
    expect(html).toContain('data-act="share"');
    expect(html).toContain('data-act="board"');
    expect(html).toContain('回到自由模式');
    const ranked = renderPostgame({ ...pg, daily: { ...pg.daily!, status: 'ranked', percentile: 62 } }, 'en');
    expect(ranked).toContain('Ahead of 62%');
    // unverified / offline never shows a rank and never an error code
    for (const status of ['offline', 'unverified'] as const) {
      const h = renderPostgame({ ...pg, daily: { ...pg.daily!, status } }, 'zh');
      expect(h).not.toMatch(/%|error|internal|rate_limited/);
    }
  });

  it('daily board: top rows, my own row marked, my share of the field', () => {
    const pg: PostgameView = {
      ...base,
      mode: 'daily',
      daily: { day: '2026-12-07', cleared: 6, grid: '✅ ✅ ✅ ✅ ✅ ✅', j: 9000, status: 'ranked', percentile: 50 },
      board: {
        status: 'ready',
        total: 2,
        rows: [
          { rank: 1, name: 'UNIT_1111', stage: 7, j: 9999, me: false },
          { rank: 2, name: 'UNIT_2222', stage: 6, j: 9000, me: true },
        ],
        percentile: 50,
      },
    };
    const html = renderPostgame(pg, 'zh');
    expect(html).toContain('今天 2 人上榜');
    expect(html).toContain('通关');
    expect(html).toContain('第 6 轮');
    expect((html.match(/is-me/g) ?? []).length).toBe(1);
    expect(html).toContain('我的位置：超过 50% 的挑战者');
    expect(renderPostgame({ ...pg, board: { status: 'offline', total: 0, rows: [] } }, 'zh')).toContain('排行榜暂时打不开');
  });

  it('a garage re-view never shows the block', () => {
    const html = renderCertificateHtml(cert({ ...base, newOverload: 1 }, true));
    expect(html).not.toContain('data-role="postgame"');
    expect(html).toContain('data-act="restart"');
  });

  it('every new label exists in both languages', () => {
    for (const key of Object.keys(MESSAGES.zh.postgame)) expect(Object.keys(MESSAGES.en.postgame)).toContain(key);
    expect(Object.keys(MESSAGES.en.postgame).length).toBe(Object.keys(MESSAGES.zh.postgame).length);
    for (const id of ['bumper_pad', 'jet_skates', 'party_horn'] as const) {
      expect(MESSAGES.zh.parts[id].name).not.toBe(MESSAGES.en.parts[id].name);
    }
  });
});

describe('top bar and menu', () => {
  const hud = {
    phase: 'build',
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
    banner: null,
    certificate: null,
    hint: null,
    consoleHeight: 200,
    locale: 'zh',
  } as const;

  it('shows the overload level or the daily badge next to the round', () => {
    expect(renderTopCard({ ...hud, mode: { kind: 'overload', level: 2 } } as never, 'zh')).toContain('data-level="2">过载 2<');
    expect(renderTopCard({ ...hud, mode: { kind: 'daily' } } as never, 'zh')).toContain('data-mode="daily">今日<');
    expect(renderTopCard({ ...hud, mode: { kind: 'overload', level: 0 } } as never, 'zh')).not.toContain('data-mode');
  });

  it('the menu offers today\'s challenge', () => {
    expect(renderActions('zh')).toContain('data-act="daily">今日挑战<');
    expect(renderActions('en')).toContain('Daily challenge');
  });
});

describe('meta storage', () => {
  it('round-trips through one versioned key and survives garbage', () => {
    const m = new Map<string, string>();
    const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    const store = createMetaStore({ storage });
    expect(store.load()).toEqual(EMPTY_META);
    store.save({ v: 1, overload: 2, parts: ['jet_skates'], clears: 3, dailyRuns: 1 });
    expect(JSON.parse(m.get(META_STORAGE_KEY)!)).toEqual({ v: 1, overload: 2, parts: ['jet_skates'], clears: 3, dailyRuns: 1 });
    expect(createMetaStore({ storage }).load().overload).toBe(2);
    m.set(META_STORAGE_KEY, '{not json');
    expect(store.load()).toEqual(EMPTY_META);
    const throwing = { getItem: () => { throw new Error('private'); }, setItem: () => { throw new Error('private'); } };
    expect(createMetaStore({ storage: throwing }).load()).toEqual(EMPTY_META);
    expect(createMetaStore({ storage: throwing }).save(EMPTY_META)).toBe(false);
  });

  it('memory-only (test mode) never touches storage', () => {
    const getItem = vi.fn();
    const store = createMetaStore({ memoryOnly: true, storage: { getItem, setItem: getItem } });
    store.save({ ...EMPTY_META, overload: 1 });
    expect(store.load().overload).toBe(1);
    expect(getItem).not.toHaveBeenCalled();
  });
});

describe('board name', () => {
  // The server's `defaultName` (functions/api/runs.ts) is read as text: the functions bundle carries
  // Cloudflare-only types the browser build cannot import.
  const RAW_RUNS = import.meta.glob<string>('/functions/api/runs.ts', { query: '?raw', import: 'default', eager: true });

  it('marks my own board row with the same default name the server gives me', () => {
    const src = Object.values(RAW_RUNS)[0] ?? '';
    const body = /export function defaultName\(clientId: string\): string \{([\s\S]*?)\n\}/.exec(src)?.[1] ?? '';
    expect(body).toContain('let h = 0x811c9dc5;');
    expect(body).toContain('h = Math.imul(h ^ clientId.charCodeAt(i), 0x01000193);');
    expect(body).toContain('return `UNIT_${1000 + ((h >>> 0) % 9000)}`;');
    expect(defaultBoardName('00000000-0000-4000-8000-000000000002')).toMatch(/^UNIT_\d{4}$/);
  });
});

describe('daily end answer -> what the result card says', () => {
  it('never claims a rank it does not have, never shows an error', () => {
    expect(dailyStatusOf(null)).toEqual({ status: 'offline' });
    expect(dailyStatusOf({ ok: false, error: 'rate_limited' })).toEqual({ status: 'offline' });
    expect(dailyStatusOf({ ok: false, error: 'internal' })).toEqual({ status: 'offline' });
    expect(dailyStatusOf({ ok: false, error: 'daily_cap' })).toEqual({ status: 'unverified' });
    expect(dailyStatusOf({ ok: true, verified: false, reason: 'bad_seed' })).toEqual({ status: 'unverified' });
    expect(dailyStatusOf({ ok: true, verified: true, ranked: true, stage: 3, j: 900, players: 0 })).toEqual({ status: 'first', j: 900 });
    expect(dailyStatusOf({ ok: true, verified: true, ranked: true, stage: 3, j: 900, players: 4, percentile: 75 })).toEqual({ status: 'ranked', j: 900, percentile: 75 });
    // the board kept an earlier entry (duplicate log) or the network's write cap was hit: J and standing still show
    for (const reason of ['duplicate_log', 'network_cap']) {
      expect(dailyStatusOf({ ok: true, verified: true, ranked: false, reason, stage: 3, j: 900, players: 4, percentile: 50 } as never)).toEqual({ status: 'ranked', j: 900, percentile: 50 });
    }
  });
});
