import { describe, expect, it } from 'vitest';
import { LAB_LEVELS, labLevelById, labTimeline, playLab, type LabBeat, type LabJudgement } from '@core/index';
import { clampMarkerTipPx, sideMarkerSize } from '@core/layout';
import { MESSAGES } from '@core/i18n';
import { GOAL_CORE_FRAME_AT, GOAL_FRAME_AT, goalAnimCss, labExtraText, renderBrief, renderCompare, renderGoalStrip, renderOrderCard, renderResult, renderTimeline, renderTrack } from '../labHud';
import { EMPTY_LAB_SAVE, LAB_STORAGE_KEY, REVISIT_GAP_MS, createLabStore, parseLabSave, revisitOf, type LabStorageLike } from '../labStorage';

const L1 = labLevelById('lab-01')!;
const L2 = labLevelById('lab-02')!;
const L4 = labLevelById('lab-04')!;
const L6 = labLevelById('lab-06')!;

const memory = (): LabStorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};
const hasHan = (s: string): boolean => /\p{Script=Han}/u.test(s.replace(/<[^>]*>/g, ''));

describe('lab work-order cards', () => {
  it('shows a training tag and no stars on an order without extra requests', () => {
    const html = renderOrderCard('zh', { id: L2.id, client: L2.client, kind: L2.kind, extras: 0, best: undefined }, 1);
    expect(html).toContain('新手教学单');
    expect(html).not.toContain('☆');
    expect(html).not.toContain('lab-card__stamp');
  });

  it('shows earned stars and the stamp once cleared', () => {
    const html = renderOrderCard('zh', { id: L4.id, client: L4.client, kind: L4.kind, extras: 2, best: [true, false, true] }, 3);
    expect(html).toContain('★☆★');
    expect(html).toContain('lab-card__stamp');
    expect(html).toContain(MESSAGES.zh.lab.clients.tank.name);
  });
});

describe('lab brief and extra requests', () => {
  it('words every star rule as a bonus condition in both languages', () => {
    expect(labExtraText('zh', { kind: 'maxTick', tick: 244 })).toBe('2.03 秒内搞定');
    expect(labExtraText('en', { kind: 'maxMass', kg: 37 })).toBe('Car weight ≤ 37 kg');
    expect(labExtraText('zh', { kind: 'maxParts', n: 1 })).toBe('最多装 1 件');
    expect(labExtraText('zh', { kind: 'noPart', part: 'inflatable_hammer' })).toBe(`不装「${MESSAGES.zh.parts.inflatable_hammer.name}」`);
    expect(labExtraText('en', { kind: 'noFamily', family: 'propulsion' })).toBe('No thrust parts');
  });

  it('brief names the rival, then one star row per star: main goal with the slot cap, then bonus rows', () => {
    const zh = renderBrief('zh', L1, [true, true, false]);
    expect(zh).toContain(MESSAGES.zh.lab.clients.duck.line);
    expect(zh).toContain('对手车 @DUCK_LORD');
    const text = (html: string): string[] => [...html.matchAll(/<div class="lab-star[^"]*">(.*?)<\/div>/g)].map((m) => m[1]!.replace(/<[^>]*>/g, ''));
    // the slot cap and the bonus part count sit on different rows, each with its own star
    expect(text(zh)).toEqual(['★过关把对手车推下轨道 · 车位上限 2 件', '★加星最多装 1 件']);
    const L4zh = renderBrief('zh', L4, [true, false, true]);
    expect(text(L4zh)).toHaveLength(1 + L4.stars.length);
    expect(L4zh.match(/lab-star is-got/g)).toHaveLength(2);
    const en = renderBrief('en', L6, undefined);
    expect(en).toContain('Push the rival off the rail');
    expect(en).toContain('Bonus');
    expect(en).not.toContain('is-got');
    expect(hasHan(en)).toBe(false);
  });
});

describe('lab goal animation and rail legend', () => {
  const L8 = labLevelById('lab-08')!;
  const textOf = (html: string): string => html.replace(/<[^>]*>/g, '');

  it('draws the animated goal with no words: rival still, our car pushes it into the abyss', () => {
    const out = renderGoalStrip('zh', L1);
    expect(textOf(out)).toBe('');
    expect(out).not.toMatch(/<text[\s>]|<title[\s>]/);
    expect(out).toContain(`aria-label="${MESSAGES.zh.lab.goal.out}"`);
    // wide + narrow compositions of the same scene
    expect(out.match(/lg-svg--wide/g)).toHaveLength(1);
    expect(out.match(/lg-svg--narrow/g)).toHaveLength(1);
    // abyss pit, falling trace, contact flash, victory signal, identity marks on both cars
    expect(out.match(/lab-goal__pit/g)).toHaveLength(2);
    expect(out).toContain('lg-trace');
    expect(out).toContain('lg-flash');
    expect(out).toContain('lg-win');
    expect(out.match(/lab-goal__you/g)).toHaveLength(2);
    expect(out.match(/lab-goal__rival/g)).toHaveLength(2);
    // real-vehicle paint: white bodies with orange wheels — identity stays on the marks, not the body
    expect(out.match(/fill="#f4f4ef"/g)).toHaveLength(4); // two cars × two compositions
    expect(out.match(/fill="#2f6bff"/g)).toHaveLength(2); // the blue identity marks are the only blue
  });

  it('core order shows the pulsing core, the bounce-back with a pit-mouth ✗, and a green win check', () => {
    const core = renderGoalStrip('en', L8);
    expect(textOf(core)).toBe('');
    expect(core).toContain('#ffd000');
    expect(core).toContain('lg-pulse');
    expect(core).toContain('lg-core-ok');
    expect(core).toContain('lg-core-crack');
    expect(core).toContain('lg-nocount'); // red ✗ flashes at the pit mouth while the bump happens
    expect(core).toContain('lg-win-core'); // green check, not the settlement star (shape clash with the flash)
    expect(core).not.toContain('lab-goal__nofall');
    expect(core.match(/lg-svg--wide/g)).toHaveLength(1);
  });

  it('freezes timeline slices per variant and keeps the empty baseline', () => {
    // frame classes land on the .lab-goal container in paint(); the strip itself renders for all
    expect(renderGoalStrip('zh', L1, 'frame1')).toContain('lg-svg--wide');
    expect(renderGoalStrip('zh', L8, 'frame2')).toContain('lg-core-ok');
    expect(renderGoalStrip('zh', L1, 'none')).toBe('');
  });

  it('timeline tables drive the generated keyframes and the per-variant frozen slices', () => {
    const css = goalAnimCss();
    for (const name of ['lgFoeW', 'lgFoeN', 'lgCoreFoeW', 'lgCoreFoeN', 'lgMeW', 'lgMeN', 'lgCoreMeW', 'lgCoreMeN', 'lgNoCount', 'lgWinCore']) {
      expect(css).toContain(`@keyframes ${name}`);
    }
    // approach ends at 1.4s of 3.6s → its 38.89% stop exists in the four push sets + the flash
    expect(css.match(/38\.89%/g)!.length).toBeGreaterThanOrEqual(5);
    // frozen slices: push-off samples its timeline, core samples its own (per-variant delays)
    for (const at of [GOAL_FRAME_AT.frame1, GOAL_FRAME_AT.frame2, GOAL_FRAME_AT.frame3]) {
      expect(css).toContain(`animation-delay:-${at}s !important`);
    }
    for (const at of [GOAL_CORE_FRAME_AT.frame1, GOAL_CORE_FRAME_AT.frame2, GOAL_CORE_FRAME_AT.frame3]) {
      expect(css).toContain(`animation-delay:-${at}s !important`);
    }
    expect(css).toMatch(/is-core\.is-frame1 svg \*\{[^}]*animation-delay:-2\.6s/);
    // reduced-motion parks each variant on its own frame3; never resets to none
    expect(css).toMatch(/prefers-reduced-motion:reduce\)\{\.lab-goal svg \*\{animation-play-state:paused !important;animation-delay:-3\.2s !important;\}\.lab-goal\.is-core svg \*\{animation-play-state:paused !important;animation-delay:-5\.5s !important;\}\}/);
    expect(css).not.toMatch(/animation:\s*none/);
  });

  it('labels the legend with the identity icons and keeps a watch-only hint after the intro', () => {
    const html = renderTrack('zh', { view: 'clash', level: L1, playerX: -1, enemyX: 1, coreHp: null });
    expect(html).toMatch(/lab-key is-player"><svg[^>]*>.*?<em>你的车<\/em>/);
    expect(html).toMatch(/lab-key is-enemy"><svg[^>]*>.*?<em>对手车<\/em>/);
    expect(html).toMatch(/lab-key is-watch">.*?观看中/); // intro is null here: the eye stays
    expect(html.match(/lab-track__end/g)).toHaveLength(2);
    const en = renderTrack('en', { view: 'clash', level: L8, playerX: 0, enemyX: 1, coreHp: 0.5 });
    expect(hasHan(en)).toBe(false);
    expect(en).toContain('Watching');
    const intro = renderTrack('zh', { view: 'clash', level: L1, playerX: 0, enemyX: 1, coreHp: null, intro: { you: null, rival: null } });
    expect(intro).not.toContain('lab-key is-watch'); // the banner owns the moment
  });

  it('swaps the rail colours for the mirrored retest shots, legend stays identity', () => {
    const html = renderTrack('zh', { view: 'clash', level: L1, playerX: -1, enemyX: 1, coreHp: null }, true);
    expect(html).toMatch(/lab-track__car is-enemy" style="left:41\.1%"/);
    expect(html).toMatch(/lab-track__car is-player" style="left:58\.9%"/);
    expect(html).toMatch(/lab-key is-player"><svg[^>]*>.*?<em>你的车<\/em>/);
  });
});

describe('marker sizes and the build-page clamp', () => {
  it('keeps one breakpoint source for the scene and the HUD', () => {
    expect(sideMarkerSize(1280)).toEqual({ player: { w: 36, h: 44 }, rival: { w: 40, h: 42 } });
    expect(sideMarkerSize(480)).toEqual({ player: { w: 26, h: 32 }, rival: { w: 28, h: 30 } });
    expect(sideMarkerSize(320)).toEqual(sideMarkerSize(480));
  });

  it('clamps the marker tip so its top edge stays under the goal strip (Y only)', () => {
    expect(clampMarkerTipPx(100, 44, 50)).toBe(100); // room to spare: unchanged
    expect(clampMarkerTipPx(80, 44, 60)).toBe(104); // would poke above 60: pushed down
    expect(clampMarkerTipPx(80, 44, 36)).toBe(80); // boundary: top edge exactly at the limit
  });
});

describe('lab result panel', () => {
  const shot = playLab(L1, ['rocket', 'anvil'], 1, L1.seed, true)!;
  const j = shot.judgement;
  const view = { judgement: j, closest: shot.run.closest! };

  it('lists the timeline in tick order and closes with the deciding event', () => {
    const beats: LabBeat[] = [
      { tick: 42, atom: 'knock' },
      { tick: 120, atom: 'lift' },
      { tick: 200, atom: 'steal', part: 'rocket' },
    ];
    const cleared: LabJudgement = { cleared: true, tick: 288, mass: 40, parts: 2, stars: [true, false, false] };
    const html = renderTimeline('zh', L4, beats, cleared);
    const order = ['0.35秒 顶退 ×1.5', '1.00秒 挑飞对手车', `1.67秒 顺走对手车的${MESSAGES.zh.parts.rocket.name}`, '2.40秒 对手车掉下轨道'];
    let at = -1;
    for (const line of order) {
      const i = html.indexOf(line);
      expect(i).toBeGreaterThan(at);
      at = i;
    }
    expect(renderTimeline('en', L4, [], { ...cleared, cleared: false, tick: null })).toContain('Head-on push the whole way, nothing else fired');
  });

  it('times the real run and compares with the last shot', () => {
    expect(j.cleared).toBe(true);
    const beats = labTimeline(shot.run, j.tick!);
    for (let i = 1; i < beats.length; i++) expect(beats[i]!.tick).toBeGreaterThanOrEqual(beats[i - 1]!.tick);
    const first = renderCompare('zh', view, null);
    expect(first).toContain('第一次');
    const heavier = { judgement: { ...j, mass: j.mass + 5 }, closest: view.closest };
    expect(renderCompare('zh', view, heavier)).toContain('↓');
    expect(first).not.toContain('离轨道边最近');
    const miss = { judgement: { ...j, cleared: false, tick: null, stars: [false, false, false] as const }, closest: 0.8 };
    expect(renderCompare('zh', miss, { ...miss, closest: 1.6 })).toContain('0.8 米 ↓');
  });

  it('renders a full panel in English without Chinese', () => {
    const html = renderResult('en', { view: 'result', level: L1, best: j.stars, shot: view, prev: null, fail: null, timeline: [], hasNext: true });
    expect(html).toContain('Order cleared!');
    expect(html).toContain('Next order');
    expect(hasHan(html)).toBe(false);
  });

  it('lights one star row per star earned this shot and keeps the best line', () => {
    const shotView = { judgement: { ...j, stars: [true, false, true] as const }, closest: 0 };
    const html = renderResult('zh', { view: 'result', level: L4, best: [true, true, true], shot: shotView, prev: null, fail: null, timeline: [], hasNext: false });
    expect(html.match(/class="lab-star[ "]/g)).toHaveLength(1 + L4.stars.length);
    expect(html.match(/lab-star is-got/g)).toHaveLength(2);
    expect(html).toContain('本关最佳');
  });

  it('locks the bonus rows behind a clear on a lost run and stars only the main row', () => {
    const miss = { judgement: { ...j, cleared: false, tick: null, stars: [false, false, false] as const }, closest: 0.8 };
    const html = renderResult('zh', { view: 'result', level: L4, best: [true, true, true], shot: miss, prev: null, fail: 'timeout' as never, timeline: [], hasNext: false });
    expect(html).toContain('过关后才评加星');
    const lock = html.slice(html.indexOf('<div class="lab-lock">'));
    const lockBody = lock.slice(0, lock.indexOf('</div></div>'));
    expect(lockBody).not.toMatch(/[☆★]/); // the locked box carries conditions, never stars
    const thisShot = html.match(/这次 <b>(.*?)<\/b>/)![1]!;
    expect(thisShot.startsWith('☆')).toBe(true);
    expect(thisShot.match(/☆/g)).toHaveLength(1); // main star only — no empty bonus stars this time
    expect(thisShot).toContain('lab-lock__ico'); // and the lock after it
    expect(html.match(/lab-lock__ico/g)!.length).toBeGreaterThanOrEqual(2); // box head + the "this shot" lock
    // no bonus rows at all: no lock box (the "this shot" lock icon stays); a clear run: neither
    const noBonus = renderResult('zh', { view: 'result', level: { ...L4, stars: [] }, best: [true, false, false], shot: miss, prev: null, fail: 'timeout' as never, timeline: [], hasNext: false });
    expect(noBonus).not.toContain('<div class="lab-lock">');
    const won = renderResult('zh', { view: 'result', level: L4, best: [true, true, true], shot: view, prev: null, fail: null, timeline: [], hasNext: false });
    expect(won).not.toContain('lab-lock');
  });

  it('every work order has client copy in every language', () => {
    for (const l of LAB_LEVELS) for (const loc of ['zh', 'en'] as const) expect(MESSAGES[loc].lab.clients[l.client].line.length).toBeGreaterThan(4);
  });
});

describe('lab storage', () => {
  it('falls back to an empty save on bad data and drops bad records one by one', () => {
    expect(parseLabSave('{oops')).toEqual(EMPTY_LAB_SAVE);
    expect(parseLabSave(JSON.stringify({ v: 2 }))).toEqual(EMPTY_LAB_SAVE);
    const good = { levelId: 'lab-01', parts: ['rocket'], overclock: 1.2, stars: [true, true, false], cleared: true, tick: 300, at: 1, session: 1 };
    const save = parseLabSave(JSON.stringify({ v: 1, best: { 'lab-01': [true, 'x', false] }, shots: [good, { levelId: 3 }], sessions: 2 }));
    expect(save.shots).toEqual([good]);
    expect(save.best).toEqual({});
    expect(save.sessions).toBe(2);
  });

  it('records one shot per launch with every field, keeps best stars and counts sessions', () => {
    const storage = memory();
    const a = createLabStore({ storage });
    expect(a.session).toBe(1);
    a.record({ levelId: 'lab-04', parts: ['wedge', 'rocket'], overclock: 1, stars: [true, false, true], cleared: true, tick: 300, at: 1000 });
    a.record({ levelId: 'lab-04', parts: ['rocket'], overclock: 1.5, stars: [true, true, false], cleared: true, tick: 200, at: 2000 });
    const b = createLabStore({ storage });
    expect(b.session).toBe(2);
    const save = b.get();
    expect(save.best['lab-04']).toEqual([true, true, true]);
    expect(save.shots[0]).toEqual({ levelId: 'lab-04', parts: ['rocket', 'wedge'], overclock: 1, stars: [true, false, true], cleared: true, tick: 300, at: 1000, session: 1 });
    const exported = JSON.parse(b.exportJson(5000));
    expect(exported.exportedAt).toBe(5000);
    expect(exported.shots).toHaveLength(2);
    expect(storage.data.has(LAB_STORAGE_KEY)).toBe(true);
  });

  it('keeps test mode in memory only', () => {
    const storage = memory();
    const s = createLabStore({ storage, memoryOnly: true });
    s.record({ levelId: 'lab-01', parts: ['rocket'], overclock: 1, stars: [false, false, false], cleared: false, tick: null, at: 1 });
    expect(storage.data.size).toBe(0);
    expect(createLabStore({ storage, memoryOnly: true }).get().shots).toHaveLength(0);
  });
});

describe('revisitOf (plan §3.7)', () => {
  const H = 60 * 60 * 1000;
  const midnight = Date.UTC(2026, 11, 13, 16, 0, 0); // 00:00 UTC+8
  it('does not count a short session across midnight', () => {
    expect(revisitOf([{ at: midnight - 10 * 60 * 1000 }, { at: midnight + 10 * 60 * 1000 }], midnight + 48 * H)).toBe(false);
  });
  it('counts two adjacent shots 8 h apart, even in one page load', () => {
    expect(revisitOf([{ at: 0 }, { at: REVISIT_GAP_MS }], 10 * REVISIT_GAP_MS)).toBe(true);
    expect(revisitOf([{ at: 0 }, { at: REVISIT_GAP_MS - 1 }], 10 * REVISIT_GAP_MS)).toBe(false);
  });
  it('ignores shots after the export request, in device time', () => {
    const shots = [{ at: 0 }, { at: 9 * H }];
    expect(revisitOf(shots, 9 * H)).toBe(false);
    expect(revisitOf(shots, 9 * H + 1)).toBe(true);
    // device clock 2 h behind the organiser: T on the device is 2 h earlier
    expect(revisitOf(shots, 10 * H, 2 * H)).toBe(false);
  });
});
