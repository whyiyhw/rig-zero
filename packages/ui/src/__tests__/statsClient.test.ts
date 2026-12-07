import { describe, expect, it, vi } from 'vitest';
import {
  CLIENT_ID_KEY,
  RUN_INDEX_KEY,
  TEST_CLIENT_ID,
  fetchLeaderboard,
  getClientId,
  nextRunIndex,
  reportRun,
  type RunReport,
} from '../statsClient';

const memory = () => {
  const m = new Map<string, string>();
  return { m, getItem: vi.fn((k: string) => m.get(k) ?? null), setItem: vi.fn((k: string, v: string) => void m.set(k, v)) };
};
const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const REPORT: RunReport = {
  runId: '00000000-0000-4000-8000-000000000001',
  clientId: '00000000-0000-4000-8000-000000000002',
  mode: 'daily',
  day: '2026-12-07',
  runIndex: 1,
  status: 'end',
  clashes: [{ round: 1, seed: 1, player: 'X', target: 'WALL', won: true }],
};

describe('statsClient in ?test=1', () => {
  it('sends nothing and touches no storage', async () => {
    const storage = memory();
    const fetchImpl = vi.fn();
    const beaconImpl = vi.fn(() => true);
    const o = { search: '?test=1&seed=3', storage, fetchImpl: fetchImpl as unknown as typeof fetch, beaconImpl };
    expect(getClientId(o)).toBe(TEST_CLIENT_ID);
    expect(nextRunIndex(o)).toBe(1);
    expect(await reportRun(REPORT, o)).toBeNull();
    expect(await reportRun(REPORT, { ...o, beacon: true })).toBeNull();
    expect(await fetchLeaderboard('2026-12-07', { stage: 3, j: 10 }, o)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(beaconImpl).not.toHaveBeenCalled();
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});

describe('statsClient', () => {
  it('keeps one random client id per browser and counts runs', () => {
    const storage = memory();
    const id = getClientId({ search: '', storage });
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(getClientId({ search: '', storage })).toBe(id);
    expect(storage.m.get(CLIENT_ID_KEY)).toBe(id);
    expect(nextRunIndex({ search: '', storage })).toBe(1);
    expect(nextRunIndex({ search: '', storage })).toBe(2);
    expect(storage.m.get(RUN_INDEX_KEY)).toBe('2');
    const broken = { getItem: () => { throw new Error('private'); }, setItem: () => { throw new Error('private'); } };
    expect(getClientId({ search: '', storage: broken })).toMatch(/^[0-9a-f-]{36}$/);
    expect(nextRunIndex({ search: '', storage: broken })).toBe(1);
  });

  it('beacon path posts the batched report as JSON', async () => {
    const beaconImpl = vi.fn((_url: string, _data: Blob) => true);
    const r = await reportRun({ ...REPORT, status: 'leave' }, { search: '', beacon: true, beaconImpl });
    expect(r).toEqual({ ok: true });
    const [url, blob] = beaconImpl.mock.calls[0];
    expect(url).toBe('/api/runs');
    const sent = JSON.parse(await blob.text());
    expect(sent).toMatchObject({ v: 1, status: 'leave', runId: REPORT.runId, clashes: REPORT.clashes });
  });

  it('fetch path returns the server answer; failures are silent', async () => {
    const answer = { ok: true, verified: true, stage: 4, j: 1234, percentile: 62, players: 40 };
    const fetchImpl = vi.fn(async () => jsonRes(answer));
    expect(await reportRun(REPORT, { search: '', fetchImpl: fetchImpl as unknown as typeof fetch })).toEqual(answer);
    const init = (fetchImpl.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.keepalive).toBe(true);
    const failing = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await reportRun(REPORT, { search: '', fetchImpl: failing as unknown as typeof fetch })).toBeNull();
    const html = vi.fn(async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
    expect(await reportRun(REPORT, { search: '', fetchImpl: html as unknown as typeof fetch })).toEqual({ ok: false });
  });

  it('end and share retry after 429 rate_limited (2.5 s, 5 s); start / leave and daily_cap do not', async () => {
    const limited = () => jsonRes({ ok: false, error: 'rate_limited' }, 429);
    const waits: number[] = [];
    const sleepImpl = async (ms: number) => void waits.push(ms);
    const answers = [limited(), limited(), jsonRes({ ok: true, verified: true, players: 3, percentile: 66 })];
    const fetchImpl = vi.fn(async () => answers.shift()!);
    const r = await reportRun(REPORT, { search: '', sleepImpl, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r).toMatchObject({ ok: true, percentile: 66 });
    expect(waits).toEqual([2500, 5000]);
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    const always = vi.fn(async () => limited());
    expect(await reportRun({ ...REPORT, status: 'share' }, { search: '', sleepImpl, fetchImpl: always as unknown as typeof fetch })).toMatchObject({ ok: false, error: 'rate_limited' });
    expect(always).toHaveBeenCalledTimes(3);

    const start = vi.fn(async () => limited());
    await reportRun({ ...REPORT, status: 'start' }, { search: '', sleepImpl, fetchImpl: start as unknown as typeof fetch });
    expect(start).toHaveBeenCalledTimes(1);
    const cap = vi.fn(async () => jsonRes({ ok: false, error: 'daily_cap' }, 429));
    await reportRun(REPORT, { search: '', sleepImpl, fetchImpl: cap as unknown as typeof fetch });
    expect(cap).toHaveBeenCalledTimes(1);
  });

  it('leaderboard: validated answer, null on timeout / non-JSON / no database', async () => {
    const board = { source: 'd1', day: '2026-12-07', total: 2, top: [{ rank: 1, name: 'P1', stage: 7, j: 900 }, { rank: 2, name: 'x'.repeat(40), stage: 5, j: 10 }], percentile: 50 };
    const ok = vi.fn(async (_u: string) => jsonRes(board));
    const r = await fetchLeaderboard('2026-12-07', { stage: 5, j: 10.4 }, { search: '', fetchImpl: ok as unknown as typeof fetch });
    expect(r).toMatchObject({ day: '2026-12-07', total: 2, percentile: 50 });
    expect(r?.top[1].name).toHaveLength(16);
    expect(ok.mock.calls[0][0]).toBe('/api/leaderboard?day=2026-12-07&stage=5&j=10');

    const unbound = vi.fn(async () => jsonRes({ source: 'unbound', day: '2026-12-07', total: 0, top: [] }));
    expect(await fetchLeaderboard('2026-12-07', null, { search: '', fetchImpl: unbound as unknown as typeof fetch })).toBeNull();
    const html = vi.fn(async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
    expect(await fetchLeaderboard('2026-12-07', null, { search: '', fetchImpl: html as unknown as typeof fetch })).toBeNull();
    const hang = vi.fn(() => new Promise<Response>(() => undefined));
    expect(await fetchLeaderboard('2026-12-07', null, { search: '', timeoutMs: 20, fetchImpl: hang as unknown as typeof fetch })).toBeNull();
  });
});
