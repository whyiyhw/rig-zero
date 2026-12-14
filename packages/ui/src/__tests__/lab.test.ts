import { describe, expect, it } from 'vitest';
import { LAB_LEVELS, labLevelById, labTimeline, playLab, type LabBeat, type LabJudgement } from '@core/index';
import { clampMarkerTipPx, sideMarkerSize } from '@core/layout';
import { MESSAGES } from '@core/i18n';
import {
  GOAL_CORE_FRAME_AT,
  GOAL_FRAME_AT,
  adviceIsTune,
  adviceText,
  goalAnimCss,
  labExtraText,
  powerTip,
  renderBoard,
  renderCompare,
  renderGoalStrip,
  renderOrderCard,
  renderResult,
  renderStarPop,
  renderTimeline,
  renderTrack,
} from '../labHud';
import { EMPTY_LAB_SAVE, LAB_STORAGE_KEY, REVISIT_GAP_MS, createLabStore, parseLabSave, revisitOf, type LabStorageLike } from '../labStorage';

const L1 = labLevelById('lab-01')!;
const L2 = labLevelById('lab-02')!;
const L4 = labLevelById('lab-04')!;

const memory = (): LabStorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};
const hasHan = (s: string): boolean => /\p{Script=Han}/u.test(s.replace(/<[^>]*>/g, ''));

describe('lab work-order cards', () => {
  const stars = (html: string): { on: number; all: number } => ({ on: (html.match(/lab-st is-on/g) ?? []).length, all: (html.match(/class="lab-st/g) ?? []).length });

  it('gives a teaching order one drawn star and a "Tutorial n/1" label', () => {
    const html = renderOrderCard('zh', { id: L2.id, client: L2.client, kind: L2.kind, rules: L2.stars, best: undefined }, 1);
    expect(stars(html)).toEqual({ on: 0, all: 1 });
    expect(html).toContain('教学 0/1');
    expect(html).not.toContain('lab-card__stamp');
    const done = renderOrderCard('en', { id: L2.id, client: L2.client, kind: L2.kind, rules: L2.stars, best: [true, false, false] }, 1);
    expect(stars(done)).toEqual({ on: 1, all: 1 });
    expect(done).toContain('Tutorial 1/1');
  });

  it('shows earned stars, best n/max, the stamp, and names the first open request once cleared', () => {
    const html = renderOrderCard('zh', { id: L4.id, client: L4.client, kind: L4.kind, rules: L4.stars, best: [true, false, true] }, 3);
    expect(stars(html)).toEqual({ on: 2, all: 3 });
    expect(html).toContain('最佳 2/3');
    expect(html).toContain('lab-card__stamp');
    expect(html).toContain(MESSAGES.zh.lab.clients.tank.name);
    expect(html).toContain(`还差：${labExtraText('zh', L4.stars[0]!)}`);
    const fresh = renderOrderCard('zh', { id: L4.id, client: L4.client, kind: L4.kind, rules: L4.stars, best: undefined, resume: true }, 3);
    expect(fresh).toContain(MESSAGES.zh.lab.clients.tank.line);
    expect(fresh).toContain('is-resume');
    expect(fresh).toContain('继续');
  });
});

describe('lab order board and extra requests', () => {
  it('words every star rule as a bonus condition in both languages', () => {
    expect(labExtraText('zh', { kind: 'maxTick', tick: 244 })).toBe('2.03 秒内搞定');
    expect(labExtraText('en', { kind: 'maxMass', kg: 37 })).toBe('Car weight ≤ 37 kg');
    expect(labExtraText('zh', { kind: 'maxParts', n: 1 })).toBe('最多装 1 件');
    expect(labExtraText('zh', { kind: 'noPart', part: 'inflatable_hammer' })).toBe(`不装「${MESSAGES.zh.parts.inflatable_hammer.name}」`);
    expect(labExtraText('en', { kind: 'noFamily', family: 'propulsion' })).toBe('No thrust parts');
  });

  it('board head names the rival and the client line, with a star badge', () => {
    const zh = renderBoard('zh', L1, [true, true, false], false);
    expect(zh).toContain('对手车 @DUCK_LORD');
    expect(zh).toContain(MESSAGES.zh.lab.clients.duck.line);
    expect(zh).toContain('最佳 2/2');
    expect(zh).toContain('data-act="stars"');
    expect(zh).toContain('aria-expanded="false"');
    const en = renderBoard('en', L2, undefined, true);
    expect(en).toContain('Tutorial 0/1');
    expect(en).toContain('aria-expanded="true"');
    expect(hasHan(en)).toBe(false);
  });

  it('star drop-down: one row per star, the main goal with the slot cap, bonus rows checked live', () => {
    const text = (html: string): string[] => [...html.matchAll(/<div class="lab-star[^"]*">(.*?)<\/div>/g)].map((m) => m[1]!.replace(/<[^>]*>/g, ''));
    const zh = renderStarPop('zh', L1, [true, false, false], ['over']);
    expect(text(zh)).toEqual(['过关把对手车推下轨道 · 车位上限 2 件', `加星最多装 1 件${MESSAGES.zh.lab.checkOver}`]);
    expect(zh.match(/lab-star is-got/g)).toHaveLength(1);
    expect(zh).toContain(MESSAGES.zh.lab.bonusLocked);
    const L4zh = renderStarPop('zh', L4, undefined, ['pending', 'ok']);
    expect(text(L4zh)).toHaveLength(1 + L4.stars.length);
    expect(L4zh).toContain('lab-check is-pending');
    expect(L4zh).toContain('lab-check is-ok');
    const teach = renderStarPop('en', L2, undefined, []);
    expect(teach).toContain(MESSAGES.en.lab.teachOnlyStar);
    expect(hasHan(teach)).toBe(false);
  });

  it('power tip: red warning first, then the teaching suggestion, else the plain hint', () => {
    expect(powerTip('zh', 2.1, { target: 1.1, steps: -20 })).toEqual({ cls: 'is-red', text: MESSAGES.zh.lab.ocRedTip });
    expect(powerTip('zh', 1, { target: 1.1, steps: 2 })).toEqual({ cls: 'is-nudge', text: '右调 2 格，试试 ×1.10' });
    expect(powerTip('en', 1.5, { target: 1.4, steps: -2 }).text).toBe('Slide 2 step(s) left, back to ×1.40');
    expect(powerTip('zh', 1.1, { target: 1.1, steps: 0 }).text).toBe('已调到 ×1.10，发车试试');
    expect(powerTip('en', 1, null)).toEqual({ cls: '', text: MESSAGES.en.lab.ocTip });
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
    const html = renderResult('en', { view: 'result', level: L1, best: j.stars, shot: view, prev: null, fail: null, timeline: [], hasNext: true, overclock: 1, advice: null });
    expect(html).toContain('Order cleared!');
    // a clear: "next order" leads, "retry" follows
    expect(html.indexOf('data-act="next"')).toBeLessThan(html.indexOf('data-act="again"'));
    expect(html).toContain('Next order');
    expect(html).toContain('Retry order');
    expect(html).toContain('Overdrive ×1.00');
    expect(hasHan(html)).toBe(false);
  });

  it('lights one star row per star earned this shot and keeps the best line', () => {
    const shotView = { judgement: { ...j, stars: [true, false, true] as const }, closest: 0 };
    const html = renderResult('zh', { view: 'result', level: L4, best: [true, true, true], shot: shotView, prev: null, fail: null, timeline: [], hasNext: false, overclock: 1.2, advice: null });
    expect(html.match(/class="lab-star[ "]/g)).toHaveLength(1 + L4.stars.length);
    expect(html.match(/lab-star is-got/g)).toHaveLength(2);
    expect(html).toContain('本次 2/3');
    expect(html).toContain('最佳 3/3');
    // stars light one after another (first at 400 ms, then +160 ms)
    expect(html).toContain('animation-delay:400ms');
    expect(html).toContain('animation-delay:560ms');
    // measured value next to each request; the last order goes back to the list
    expect(html).toContain(`实重 ${shotView.judgement.mass} kg`);
    expect(html).toContain('data-act="orders"');
    expect(html).not.toContain('data-act="next"');
  });

  it('locks the bonus rows behind a clear on a lost run and stars only the main row', () => {
    const miss = { judgement: { ...j, cleared: false, tick: null, stars: [false, false, false] as const }, closest: 0.8 };
    const html = renderResult('zh', { view: 'result', level: L4, best: [true, true, true], shot: miss, prev: null, fail: 'timeout' as never, timeline: [], hasNext: true, overclock: 1, advice: { kind: 'parts' } });
    expect(html).toContain('过关后才评加星');
    const lock = html.slice(html.indexOf('<div class="lab-lock">'));
    const lockBody = lock.slice(0, lock.indexOf('</div></div>'));
    expect(lockBody).not.toContain('lab-st'); // the locked box carries conditions, never stars
    const thisShot = html.match(/<span class="lab-result__this"[^>]*>(.*?)<\/span>/)![1]!;
    expect(thisShot.match(/class="lab-st/g)).toHaveLength(1); // main star only — no empty bonus stars this time
    expect(thisShot).not.toContain('is-on');
    expect(thisShot).toContain('lab-lock__ico'); // and the lock after it
    expect(html.match(/lab-lock__ico/g)!.length).toBeGreaterThanOrEqual(2); // box head + the "this shot" lock
    // the fail reason is the title; a miss never offers the next order
    expect(html).toContain(MESSAGES.zh.lab.fail.timeout);
    expect(html).not.toContain('data-act="next"');
    expect(html).toContain('最近距边 0.8 米');
    expect(html).toContain(MESSAGES.zh.lab.sugParts);
    // no bonus rows at all: no lock box (the "this shot" lock icon stays); a clear run: neither
    const noBonus = renderResult('zh', { view: 'result', level: { ...L4, stars: [] }, best: [true, false, false], shot: miss, prev: null, fail: 'timeout' as never, timeline: [], hasNext: false, overclock: 1, advice: { kind: 'parts' } });
    expect(noBonus).not.toContain('<div class="lab-lock">');
    const won = renderResult('zh', { view: 'result', level: L4, best: [true, true, true], shot: view, prev: null, fail: null, timeline: [], hasNext: false, overclock: 1, advice: null });
    expect(won).not.toContain('lab-lock');
  });

  it('a miss with an overclock suggestion leads with "Tune overdrive" and draws the slider sketch', () => {
    const L3 = labLevelById('lab-03')!;
    const miss = { judgement: { ...j, cleared: false, tick: null, stars: [false, false, false] as const }, closest: 0.01 };
    const advice = { kind: 'nudge' as const, nudge: { target: 1.1, steps: 2 } };
    const html = renderResult('zh', { view: 'result', level: L3, best: [false, false, false], shot: miss, prev: null, fail: 'timeout', timeline: [], hasNext: true, overclock: 1, advice });
    expect(html.indexOf('data-act="tune"')).toBeLessThan(html.indexOf('data-act="again"'));
    expect(html).toContain('调整超频');
    expect(html).toContain('右调 2 格，试试 ×1.10');
    expect(html).toContain('lab-advice__sketch');
    expect(html).toContain(MESSAGES.zh.lab.atEdge);
    expect(html).toContain('本次超频 ×1.00');
    expect(adviceIsTune(advice)).toBe(true);
    expect(adviceIsTune({ kind: 'parts' })).toBe(false);
    expect(adviceIsTune(null)).toBe(false);
    for (const loc of ['zh', 'en'] as const) {
      for (const a of [{ kind: 'red' }, { kind: 'core' }, { kind: 'almost' }, { kind: 'parts' }, advice, { kind: 'nudge', nudge: { target: 1.1, steps: 0 } }] as const) {
        expect(adviceText(loc, a).length).toBeGreaterThan(4);
      }
    }
    expect(adviceText('zh', { kind: 'nudge', nudge: { target: 1.1, steps: 0 } })).toContain('已调到 ×1.10');
    expect(hasHan(adviceText('en', advice))).toBe(false);
    // core-goal clash rail also carries the run's overclock
    const L8 = labLevelById('lab-08')!;
    const coreTrack = renderTrack('zh', { view: 'clash', level: L8, playerX: -1, enemyX: 1, coreHp: 0.5, overclock: 1.25 });
    expect(coreTrack).toContain('本次 ×1.25');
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
