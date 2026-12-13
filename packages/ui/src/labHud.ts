/**
 * Crash lab HUD (`?lab=1`): work-order list, brief, part-crate pager, DOM launch bar and overclock
 * slider, the rail readout during a clash, and the result panel. Thin string-rendered DOM; every
 * label comes from `MESSAGES[locale].lab`. Plan §3.4-§3.6.
 */
import { CLASH_TICK_HZ, HAMMER_KNOCK_MULT, TRACK_HALF } from '@core/clash';
import { formatMessage, LOCALES, MESSAGES, type Locale } from '@core/i18n';
import { labCapacity, type LabBeat, type LabClientId, type LabFail, type LabJudgement, type LabKind, type LabLevel, type StarRule } from '@core/lab';
import { OVERCLOCK_BLUE_MAX, OVERCLOCK_DETENTS, OVERCLOCK_RED_MIN, overclockFromIndex, overclockIndexOf } from '@core/parts';
import { PREP_OC_PX, PREP_STRIP_PX, SIDE_MARKER_GAP_PX, SIDE_MARKER_PX, TOPBAR_PX } from '@core/layout';
import { renderLangButton, renderLangSheet, renderMuteButton } from './brawlerHud';
import { getLocale, setLocale as setSharedLocale } from './locale';
import type { LabStars } from './labStorage';
import { actionOf, ensureStyles, esc, type HostElement } from './uiKit';

export interface LabOrderCard {
  readonly id: string;
  readonly client: LabClientId;
  readonly kind: LabKind;
  /** How many extra-request stars the order has (0-2). */
  readonly extras: number;
  readonly best: LabStars | undefined;
}

export interface LabPoint {
  readonly x: number;
  readonly y: number;
}

export interface LabShotView {
  readonly judgement: LabJudgement;
  /** Closest the rival came to the edge (m). */
  readonly closest: number;
}

export type LabHudState =
  | { readonly view: 'orders'; readonly cards: readonly LabOrderCard[]; readonly exportText: string | null; readonly copy: 'idle' | 'ok' | 'fail' }
  | {
      readonly view: 'build';
      readonly level: LabLevel;
      readonly best: LabStars | undefined;
      readonly mounted: number;
      readonly page: number;
      readonly pages: number;
      readonly left: number;
      readonly overclock: number;
      readonly consoleHeight: number;
    }
  | {
      readonly view: 'clash';
      readonly level: LabLevel;
      readonly playerX: number;
      readonly enemyX: number | null;
      readonly coreHp: number | null;
      /**
       * Opening of the clash (first ~1.5 s): the watching banner shows, and a name tag sits over each
       * car at its anchor (top centre of the car, page CSS px; null until the stage has placed it).
       * null afterwards: banner and tags fade out, the colour markers in the scene stay.
       */
      readonly intro?: { readonly you: LabPoint | null; readonly rival: LabPoint | null } | null;
    }
  | {
      readonly view: 'result';
      readonly level: LabLevel;
      readonly best: LabStars;
      readonly shot: LabShotView;
      readonly prev: LabShotView | null;
      readonly fail: LabFail | null;
      readonly timeline: readonly LabBeat[];
      readonly hasNext: boolean;
    };

export interface LabHudActions {
  onOpen?(levelId: string): void;
  onOrders?(): void;
  onPage?(delta: number): void;
  onOverclock?(value: number): void;
  onLaunch?(): void;
  onAgain?(): void;
  onNext?(): void;
  onExport?(): void;
  onCopy?(): void;
  onToggleMute?(): void;
  onLocaleChange?(locale: Locale): void;
}

const secs = (tick: number): string => (tick / CLASH_TICK_HZ).toFixed(2);
const starGlyphs = (stars: readonly boolean[]): string => stars.map((b) => (b ? '★' : '☆')).join('');

/** One extra request (★2 / ★3) in the client's words. */
export function labExtraText(locale: Locale, rule: StarRule): string {
  const L = MESSAGES[locale].lab.extra;
  switch (rule.kind) {
    case 'maxTick':
      return formatMessage(L.maxTick, { sec: secs(rule.tick) });
    case 'maxMass':
      return formatMessage(L.maxMass, { kg: rule.kg });
    case 'maxParts':
      return formatMessage(L.maxParts, { n: rule.n });
    case 'noPart':
      return formatMessage(L.noPart, { part: MESSAGES[locale].parts[rule.part].name });
    case 'noFamily':
      return L.noFamily;
  }
}

/** Stars shown on a card: ★1 plus one per extra request. */
export const labStarSlots = (extras: number): number => 1 + extras;

export function renderOrderCard(locale: Locale, card: LabOrderCard, index: number): string {
  const L = MESSAGES[locale].lab;
  const c = L.clients[card.client];
  const got = card.best ?? [false, false, false];
  const slots = labStarSlots(card.extras);
  const n = got.slice(0, slots).filter(Boolean).length;
  const tag = card.extras === 0 ? `<span class="lab-card__tag">${esc(L.teachOrder)}</span>` : `<span class="lab-card__stars" aria-label="${esc(formatMessage(L.starCount, { n, max: slots }))}">${starGlyphs(got.slice(0, slots))}</span>`;
  const stamp = got[0] ? `<span class="lab-card__stamp">${esc(L.stamp)}</span>` : '';
  return (
    `<button class="lab-card${got[0] ? ' is-done' : ''}" type="button" data-act="open" data-arg="${esc(card.id)}">` +
    `<span class="lab-card__no">${String(index + 1).padStart(2, '0')}</span>` +
    `<span class="lab-card__body"><span class="lab-card__client">${esc(c.name)}</span><span class="lab-card__line">${esc(c.line)}</span></span>` +
    `<span class="lab-card__side">${tag}${stamp}</span></button>`
  );
}

export function renderOrders(locale: Locale, s: Extract<LabHudState, { view: 'orders' }>): string {
  const L = MESSAGES[locale].lab;
  const cards = s.cards.map((c, i) => renderOrderCard(locale, c, i)).join('');
  const copyLabel = s.copy === 'ok' ? L.copied : s.copy === 'fail' ? L.copyFailed : L.copy;
  const exp =
    s.exportText === null
      ? `<button class="pb-btn" type="button" data-act="export">${esc(L.export)}</button>`
      : `<div class="lab-export"><button class="pb-btn pb-btn--primary" type="button" data-act="copy">${esc(copyLabel)}</button>` +
        `<textarea class="lab-export__text" readonly rows="6">${esc(s.exportText)}</textarea></div>`;
  return (
    `<div class="lab-orders__head"><div class="lab-orders__chapter">${esc(L.chapter)}</div><p class="lab-orders__tagline">${esc(L.tagline)}</p></div>` +
    `<div class="lab-orders__list">${cards}</div><div class="lab-orders__foot">${exp}</div>`
  );
}

/**
 * The star rows, one per star: ★ main goal (with the slot cap) then one ☆ bonus row per extra request.
 * `got` lights each row; the brief lights the best so far, the result panel this shot.
 */
export function renderStarRows(locale: Locale, level: LabLevel, got: readonly boolean[] | undefined): string {
  const L = MESSAGES[locale].lab;
  const row = (on: boolean, tag: string, text: string, extra = ''): string =>
    `<div class="lab-star${on ? ' is-got' : ''}"><i>${on ? '★' : '☆'}</i><span class="lab-star__tag">${esc(tag)}</span>${esc(text)}${extra}</div>`;
  const cap = `<span class="lab-star__cap"> · ${esc(formatMessage(L.slotCap, { n: labCapacity(level) }))}</span>`;
  return (
    `<div class="lab-stars">${row(!!got?.[0], L.mainGoal, L.goal[level.win], cap)}` +
    level.stars.map((rule, i) => row(!!got?.[i + 1], L.bonus, labExtraText(locale, rule))).join('') +
    `</div>`
  );
}

/** The brief strip of the build page: whose car it is and the client line, then the star rows. */
export function renderBrief(locale: Locale, level: LabLevel, best: LabStars | undefined): string {
  const L = MESSAGES[locale].lab;
  const c = L.clients[level.client];
  return `<div class="lab-brief__line"><b>${esc(L.rival)} ${esc(c.car)}</b> ${esc(c.line)}</div>` + renderStarRows(locale, level, best);
}

export function renderBeat(locale: Locale, beat: LabBeat): string {
  const L = MESSAGES[locale].lab;
  const text = formatMessage(L.beats[beat.atom], {
    part: beat.part ? MESSAGES[locale].parts[beat.part].name : '',
    mult: HAMMER_KNOCK_MULT,
  });
  return formatMessage(L.beatAt, { t: secs(beat.tick), beat: text });
}

/** Post-clash timeline; the deciding event closes it when the order was cleared. */
export function renderTimeline(locale: Locale, level: LabLevel, beats: readonly LabBeat[], judgement: LabJudgement): string {
  const L = MESSAGES[locale].lab;
  const lines = beats.map((b) => `<li>${esc(renderBeat(locale, b))}</li>`);
  if (judgement.cleared && judgement.tick !== null) {
    lines.push(`<li class="is-end">${esc(formatMessage(L.beatAt, { t: secs(judgement.tick), beat: level.win === 'out' ? L.endOut : L.endCore }))}</li>`);
  }
  if (lines.length === 0) lines.push(`<li>${esc(L.timelineEmpty)}</li>`);
  return `<ol class="lab-timeline">${lines.join('')}</ol>`;
}

const arrow = (now: number, prev: number): string => (now === prev ? '' : now < prev ? ' ↓' : ' ↑');

/** This shot next to the last one: time, mass, part count and, on a miss, how close the rival came to the edge. */
export function renderCompare(locale: Locale, now: LabShotView, prev: LabShotView | null): string {
  const L = MESSAGES[locale].lab;
  const U = MESSAGES[locale].units;
  const j = now.judgement;
  const p = prev?.judgement;
  const rows: string[] = [];
  const row = (label: string, value: string, mark: string): void => {
    rows.push(`<div class="lab-cmp__row"><span>${esc(label)}</span><b>${esc(value)}${esc(mark)}</b></div>`);
  };
  row(L.time, j.tick !== null ? `${secs(j.tick)}${U.seconds}` : '—', p && j.tick !== null && p.tick !== null ? arrow(j.tick, p.tick) : '');
  row(L.mass, `${j.mass} ${U.kg}`, p ? arrow(j.mass, p.mass) : '');
  row(L.parts, String(j.parts), p ? arrow(j.parts, p.parts) : '');
  // How close it came only matters on a miss (a cleared ring-out always reads 0).
  if (!j.cleared) row(L.closest, `${now.closest.toFixed(1)} ${L.meters}`, prev && !p?.cleared ? arrow(Number(now.closest.toFixed(1)), Number(prev.closest.toFixed(1))) : '');
  return `<div class="lab-cmp"><div class="lab-cmp__title">${esc(prev ? L.compare : L.compareFirst)}</div>${rows.join('')}</div>`;
}

export function renderResult(locale: Locale, s: Extract<LabHudState, { view: 'result' }>): string {
  const L = MESSAGES[locale].lab;
  const j = s.shot.judgement;
  const slots = labStarSlots(s.level.stars.length);
  const head = j.cleared
    ? `<div class="lab-result__verdict is-ok">${esc(L.cleared)}</div>`
    : `<div class="lab-result__verdict">${esc(L.notCleared)}</div><div class="lab-result__why">${esc(s.fail ? L.fail[s.fail] : '')}</div>`;
  const stars =
    renderStarRows(locale, s.level, j.stars) +
    `<div class="lab-result__stars"><span>${esc(L.thisShot)} <b>${starGlyphs(j.stars.slice(0, slots))}</b></span>` +
    `<span>${esc(L.total)} <b>${starGlyphs(s.best.slice(0, slots))}</b></span></div>`;
  const buttons =
    `<div class="lab-result__btns"><button class="pb-btn pb-btn--primary" type="button" data-act="again">${esc(L.again)}</button>` +
    (s.hasNext ? `<button class="pb-btn" type="button" data-act="next">${esc(L.next)}</button>` : '') +
    `<button class="pb-btn" type="button" data-act="orders">${esc(L.backToOrders)}</button></div>`;
  return (
    head +
    stars +
    `<div class="lab-result__cols"><div><div class="lab-cmp__title">${esc(L.timeline)}</div>${renderTimeline(locale, s.level, s.timeline, j)}</div>${renderCompare(locale, s.shot, s.prev)}</div>` +
    buttons
  );
}

/** Rail readout during the clash: both cars on the rail with a colour legend, distance to the edge or the core bar. */
export function renderTrack(locale: Locale, s: Extract<LabHudState, { view: 'clash' }>): string {
  const L = MESSAGES[locale].lab;
  const pos = (x: number): string => `${(((x + TRACK_HALF) / (2 * TRACK_HALF)) * 100).toFixed(1)}%`;
  const enemy = s.enemyX !== null ? `<span class="lab-track__car is-enemy" style="left:${pos(Math.max(-TRACK_HALF, Math.min(TRACK_HALF, s.enemyX)))}"></span>` : '';
  const rail =
    `<div class="lab-track__rail"><span class="lab-track__end is-l"></span><span class="lab-track__end is-r"></span>` +
    `<span class="lab-track__car is-player" style="left:${pos(Math.max(-TRACK_HALF, Math.min(TRACK_HALF, s.playerX)))}"></span>${enemy}</div>`;
  const legend =
    `<div class="lab-track__legend"><span class="lab-key is-player"><i></i><em>${esc(L.you)}</em></span>` +
    `<span class="lab-key is-enemy"><i></i><em>${esc(L.rival)}</em></span></div>`;
  if (s.level.win === 'core') {
    const hp = Math.max(0, Math.min(1, s.coreHp ?? 1));
    return `${rail}<div class="lab-track__row">${legend}<div class="lab-track__core"><span>${esc(L.coreBar)}</span><span class="lab-track__hp"><i style="width:${(hp * 100).toFixed(0)}%"></i></span></div></div>`;
  }
  const edge = s.enemyX === null ? 0 : Math.max(0, TRACK_HALF - Math.abs(s.enemyX));
  return `${rail}<div class="lab-track__row">${legend}<div class="lab-track__text">${esc(formatMessage(L.toEdge, { m: edge.toFixed(1) }))}</div></div>`;
}

/**
 * The goal as a picture (build page, no text nodes): your blue car pushes the orange one towards
 * the red end, which drops away; a `core` order shows a cracked core on the orange car instead.
 * `aria-label` carries the goal for screen readers.
 */
export function renderGoalStrip(locale: Locale, level: LabLevel): string {
  const L = MESSAGES[locale].lab;
  const core = level.win === 'core';
  return (
    `<div class="lab-goal__rail${core ? ' is-core' : ''}" role="img" aria-label="${esc(L.goal[level.win])}">` +
    `<span class="lab-goal__end is-l"></span><span class="lab-goal__car is-player"></span><span class="lab-goal__arrow"></span>` +
    `<span class="lab-goal__car is-enemy">${core ? '<span class="lab-goal__core"></span>' : ''}</span>` +
    `<span class="lab-goal__end is-r"></span>${core ? '' : '<span class="lab-goal__drop"></span>'}</div>`
  );
}

function zoneOf(locale: Locale, oc: number): { zone: 'blue' | 'yellow' | 'red'; text: string } {
  const M = MESSAGES[locale].lab;
  if (oc >= OVERCLOCK_RED_MIN) return { zone: 'red', text: M.zoneRed };
  if (oc > OVERCLOCK_BLUE_MAX + 0.025) return { zone: 'yellow', text: M.zoneYellow };
  return { zone: 'blue', text: M.zoneBlue };
}

export interface LabHud {
  readonly element: HostElement;
  render(state: LabHudState, muted: boolean): void;
  /** Short message under the top bar (refusals, locked parts); null clears it. */
  notice(text: string | null): void;
  /** Short bubble at a page point (a tap on the stage during the clash), gone after a moment. */
  bubble(text: string, x: number, y: number): void;
  setLocale(locale: Locale): void;
  isModalOpen(): boolean;
  /** Bottom px the result panel covers (0 when hidden), for the battle camera. */
  resultHeight(): number;
  topHeight(): number;
  dispose(): void;
}

export const LAB_CSS = `
.lab-hud { position: fixed; inset: 0; pointer-events: none; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: #1e1f22; z-index: 10; }
.lab-hud *, .lab-hud *::before { box-sizing: border-box; margin: 0; padding: 0; }
.lab-top { position: fixed; top: 0; left: 0; right: 0; min-height: 48px; padding: 2px 6px; display: flex; align-items: center; gap: 8px; background: rgba(237, 237, 235, 0.96); border-bottom: 2.5px solid #141416; pointer-events: auto; z-index: 120; }
.lab-top__title { flex: 1 1 auto; min-width: 0; font-weight: 900; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lab-top__title small { font-weight: 700; color: #55575c; margin-left: 6px; }
.lab-top__util { display: flex; gap: 8px; flex: none; }
.lab-orders { position: fixed; top: 48px; left: 0; right: 0; bottom: 0; overflow-y: auto; padding: 12px; background: #d9d9d3; pointer-events: auto; z-index: 30; display: none; }
.lab-orders__head, .lab-orders__list, .lab-orders__foot { max-width: 640px; margin: 0 auto; }
.lab-orders__chapter { font-weight: 900; font-size: 16px; margin-bottom: 4px; }
.lab-orders__tagline { font-size: 13px; line-height: 1.45; color: #3a3d43; margin-bottom: 10px; }
.lab-orders__list { display: flex; flex-direction: column; gap: 8px; }
.lab-orders__foot { margin-top: 14px; display: flex; flex-direction: column; gap: 8px; }
.lab-card { position: relative; display: flex; align-items: center; gap: 10px; width: 100%; min-height: 64px; padding: 8px 10px; text-align: left; cursor: pointer; font: inherit; color: inherit; background: #ededeb; border: 2.5px solid #141416; border-radius: 10px; box-shadow: 3px 3px 0 #141416; }
.lab-card:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #141416; }
.lab-card__no { flex: none; font-weight: 900; font-size: 18px; color: #8a8d93; }
.lab-card__body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.lab-card__client { font-weight: 900; font-size: 14px; }
.lab-card__line { font-size: 12px; line-height: 1.35; color: #3a3d43; }
.lab-card__side { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.lab-card__stars { color: #e0a800; font-size: 16px; letter-spacing: 1px; }
.lab-card__tag { font-size: 11px; font-weight: 800; padding: 1px 6px; border: 1.5px solid #141416; border-radius: 4px; background: #fff; }
.lab-card__stamp { font-size: 12px; font-weight: 900; color: #c0261b; border: 2px solid #c0261b; border-radius: 4px; padding: 0 6px; transform: rotate(-8deg); }
.lab-export { display: flex; flex-direction: column; gap: 6px; }
.lab-export__text { width: 100%; font: 11px ui-monospace, Menlo, monospace; border: 2px solid #141416; border-radius: 6px; padding: 6px; background: #fff; }
.lab-brief { position: fixed; left: 8px; right: 8px; margin: 0 auto; max-width: 640px; max-height: ${PREP_STRIP_PX}px; display: none; flex-direction: column; justify-content: center; gap: 3px; padding: 4px 8px; background: #ededeb; border: 2.5px solid #141416; border-radius: 10px; pointer-events: auto; z-index: 14; overflow: hidden; font-size: 12px; line-height: 1.35; }
.lab-stars { display: flex; flex-direction: column; gap: 1px; }
.lab-star { display: flex; align-items: baseline; gap: 5px; color: #3a3d43; }
.lab-star > i { font-style: normal; color: #9a9ca2; }
.lab-star.is-got { color: #141416; font-weight: 800; }
.lab-star.is-got > i { color: #e0a800; }
.lab-star__tag { flex: none; font-size: 11px; font-weight: 800; padding: 0 5px; border: 1.5px solid currentColor; border-radius: 4px; }
.lab-star__cap { color: #5a5d63; font-weight: 700; }
.lab-oc .pb-oc__label { display: flex; flex-direction: column; gap: 1px; line-height: 1.2; }
.lab-oc__hint { font-size: 10px; font-weight: 600; color: #b8bac0; white-space: normal; max-width: 160px; }
.lab-bar { position: fixed; left: 0; right: 0; bottom: 0; height: 76px; padding: 10px; display: none; align-items: stretch; gap: 8px; background: #1e1f22; border-top: 3px solid #141416; pointer-events: auto; z-index: 20; }
.lab-bar__page { flex: none; display: flex; align-items: center; gap: 6px; color: #ededeb; font-weight: 800; font-size: 12px; }
.lab-bar__page .pb-btn { min-width: 40px; padding: 0 8px; }
.lab-notice { position: fixed; top: 56px; left: 50%; transform: translateX(-50%); max-width: calc(100% - 24px); padding: 6px 12px; background: #1e1f22; color: #ffd000; font-weight: 800; font-size: 13px; border-radius: 8px; z-index: 125; display: none; text-align: center; }
.lab-track { position: fixed; top: 52px; left: 8px; right: 8px; max-width: 640px; margin: 0 auto; padding: 6px 10px; background: rgba(30, 31, 34, 0.88); color: #ededeb; border-radius: 10px; display: none; flex-direction: column; gap: 4px; z-index: 15; font-size: 13px; font-weight: 800; }
.lab-track__rail { position: relative; height: 10px; margin: 0 8px; background: #55575c; border-radius: 2px; }
.lab-track__end { position: absolute; top: -5px; width: 8px; height: 20px; background: repeating-linear-gradient(45deg, #ff4040 0 4px, #8a1010 4px 8px); border-radius: 2px; }
.lab-track__end.is-l { left: -10px; }
.lab-track__end.is-r { right: -10px; }
.lab-track__row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.lab-track__row > :last-child { flex: 1; text-align: right; }
.lab-track__legend { flex: none; display: flex; gap: 10px; font-size: 12px; }
.lab-key { display: inline-flex; align-items: center; gap: 4px; }
.lab-key i { width: 10px; height: 12px; border-radius: 2px; }
.lab-key.is-player i { background: #2f6bff; }
.lab-key.is-enemy i { background: #ff5a1f; }
.lab-key em { font-style: normal; }
.lab-track__car { position: absolute; top: -3px; width: 12px; height: 16px; margin-left: -6px; border-radius: 3px; }
.lab-track__car.is-player { background: #2f6bff; }
.lab-track__car.is-enemy { background: #ff5a1f; }
.lab-track__core { display: flex; align-items: center; gap: 8px; min-width: 0; }
.lab-track__hp { flex: 1; height: 10px; background: #55575c; border-radius: 3px; overflow: hidden; }
.lab-track__hp i { display: block; height: 100%; background: #ff5a1f; }
.lab-goal { position: fixed; top: ${TOPBAR_PX + 8}px; left: 50%; transform: translateX(-50%); width: min(320px, calc(100% - 24px)); height: 46px; display: none; padding: 0 18px; background: rgba(30, 31, 34, 0.9); border-radius: 10px; z-index: 13; pointer-events: none; }
.lab-goal__rail { position: relative; flex: 1; height: 100%; }
.lab-goal__rail::before { content: ''; position: absolute; left: 0; right: 0; top: 25px; height: 6px; background: #77797e; border-radius: 2px; }
.lab-goal__end { position: absolute; top: 18px; width: 9px; height: 20px; background: repeating-linear-gradient(45deg, #ff4040 0 4px, #8a1010 4px 8px); border-radius: 2px; }
.lab-goal__end.is-l { left: -11px; }
.lab-goal__end.is-r { right: -11px; }
.lab-goal__car { position: absolute; top: 9px; width: 28px; height: 16px; border-radius: 4px; }
.lab-goal__car.is-player { left: 16%; background: #2f6bff; }
.lab-goal__car.is-enemy { left: 68%; background: #ff5a1f; }
.lab-goal__arrow { position: absolute; left: 31%; top: 14px; width: 28%; height: 6px; background: linear-gradient(90deg, rgba(237, 237, 235, 0.15), #ededeb); }
.lab-goal__arrow::after { content: ''; position: absolute; right: -8px; top: -5px; border-left: 10px solid #ededeb; border-top: 8px solid transparent; border-bottom: 8px solid transparent; }
.lab-goal__drop { position: absolute; right: -14px; top: 8px; width: 4px; height: 12px; background: #ff4040; }
.lab-goal__drop::after { content: ''; position: absolute; left: -6px; top: 12px; border-top: 10px solid #ff4040; border-left: 8px solid transparent; border-right: 8px solid transparent; }
.lab-goal__rail.is-core .lab-goal__car.is-enemy { left: 64%; }
.lab-goal__core { position: absolute; left: 6px; top: -10px; width: 16px; height: 16px; border-radius: 50%; background: #ffd000; border: 2px solid #141416; overflow: hidden; }
.lab-goal__core::after { content: ''; position: absolute; left: 5px; top: -3px; width: 2px; height: 20px; background: #141416; transform: rotate(28deg); }
.lab-tag { position: fixed; display: none; transform: translate(-50%, -100%); padding: 2px 8px; border-radius: 6px; font-size: 12px; font-weight: 900; color: #fff; white-space: nowrap; z-index: 16; opacity: 0; transition: opacity 0.35s; }
.lab-tag.is-on { opacity: 1; }
.lab-tag.is-player { background: #2f6bff; }
.lab-tag.is-enemy { background: #ff5a1f; }
.lab-watch { position: fixed; display: none; left: 50%; transform: translateX(-50%); max-width: calc(100% - 24px); padding: 4px 12px; border-radius: 8px; background: #1e1f22; color: #ffd000; font-size: 13px; font-weight: 800; white-space: nowrap; z-index: 17; opacity: 0; transition: opacity 0.35s; }
.lab-watch.is-on { opacity: 1; }
.lab-bubble { position: fixed; display: none; transform: translate(-50%, calc(-100% - 10px)); padding: 5px 10px; border-radius: 8px; background: #141416; color: #ededeb; font-size: 12px; font-weight: 800; white-space: nowrap; z-index: 130; }
.lab--notext .lab-top__title, .lab--notext .lab-brief, .lab--notext .lab-tag, .lab--notext .lab-watch, .lab--notext .lab-key em,
.lab--notext .lab-track__text, .lab--notext .lab-track__core > span:first-child, .lab--notext .pb-oc__label { visibility: hidden !important; }
.lab--notext .lab-top__title .pb-btn { visibility: visible !important; }
.lab-result { position: fixed; left: 0; right: 0; bottom: 0; max-height: 62%; overflow-y: auto; padding: 10px 12px 12px; background: #ededeb; border-top: 3px solid #141416; display: none; flex-direction: column; gap: 8px; pointer-events: auto; z-index: 25; font-size: 13px; }
.lab-result > * { max-width: 640px; width: 100%; margin: 0 auto; }
.lab-result__verdict { font-size: 20px; font-weight: 900; color: #8a2f0c; }
.lab-result__verdict.is-ok { color: #0a8f3c; }
.lab-result__why { color: #3a3d43; font-weight: 700; }
.lab-result__stars { display: flex; gap: 16px; }
.lab-result__stars b { color: #e0a800; font-size: 16px; }
.lab-result__cols { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.lab-timeline { list-style: none; display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.lab-timeline .is-end { font-weight: 900; }
.lab-cmp { display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.lab-cmp__title { font-weight: 900; margin-bottom: 2px; }
.lab-cmp__row { display: flex; justify-content: space-between; gap: 6px; }
.lab-result__btns { display: flex; flex-wrap: wrap; gap: 8px; }
.lab-result__btns .pb-btn { flex: 1 1 auto; }
@media (max-width: 420px) { .lab-result__cols { grid-template-columns: 1fr; } }
`;

const LAB_STYLE_ID = 'lab-styles';
/** Tag bottom this far above the car top: just over the scene's identity triangle (32:36 cone). */
const TAG_LIFT_PX = Math.ceil(SIDE_MARKER_GAP_PX + (SIDE_MARKER_PX * 32) / 36 + 3);
const BUBBLE_MS = 1400;

export function createLabHud(
  parent: HostElement,
  options: {
    locale?: Locale;
    actions?: LabHudActions;
    persistLocale?: (l: Locale) => void;
    /** Retest control (`?test=1&labnotext=1` only): hide the tags, legend words and brief; colours and the goal picture stay. */
    noText?: boolean;
  } = {},
): LabHud {
  ensureStyles(parent);
  const doc = parent.ownerDocument;
  if (!doc.getElementById?.(LAB_STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = LAB_STYLE_ID;
    style.textContent = LAB_CSS;
    doc.head?.appendChild(style);
  }
  const actions = options.actions ?? {};
  const persist = options.persistLocale ?? setSharedLocale;
  let locale: Locale = options.locale ?? getLocale();
  let state: LabHudState | null = null;
  let muted = false;
  let langOpen = false;
  let noticeText: string | null = null;

  const root = doc.createElement('div');
  const rootClass = options.noText ? 'lab-hud lab--notext' : 'lab-hud';
  root.className = rootClass;
  root.setAttribute('data-role', 'lab-hud');
  const make = (cls: string): HTMLElement => {
    const el = doc.createElement('div');
    el.className = cls;
    root.appendChild(el);
    return el;
  };
  const top = make('lab-top');
  const orders = make('lab-orders');
  const goal = make('lab-goal');
  const brief = make('lab-brief');
  const ocRow = make('pb-oc');
  ocRow.classList.add('lab-oc');
  const ocLabel = doc.createElement('label');
  ocLabel.className = 'pb-oc__label';
  const ocRange = doc.createElement('input') as HTMLInputElement;
  ocRange.type = 'range';
  ocRange.className = 'pb-oc__range';
  ocRange.min = '0';
  ocRange.max = String(OVERCLOCK_DETENTS - 1);
  ocRange.step = '1';
  ocRange.value = '0';
  ocRow.appendChild(ocLabel);
  ocRow.appendChild(ocRange);
  const bar = make('lab-bar');
  const track = make('lab-track');
  const result = make('lab-result');
  const noticeEl = make('lab-notice');
  // Clash opening overlays; z-order bubble > banner > tags (see LAB_CSS).
  const tagYou = make('lab-tag is-player');
  const tagRival = make('lab-tag is-enemy');
  const watch = make('lab-watch');
  const bubbleEl = make('lab-bubble');
  let bubbleTimer: ReturnType<typeof setTimeout> | null = null;
  // A phone on its side cannot fit the build page: same "hold it upright" card as the main game.
  const upright = make('pb-upright');
  const langEl = make('pb-lang__sheet');

  const cache = new WeakMap<HTMLElement, string>();
  const put = (el: HTMLElement, html: string): void => {
    if (cache.get(el) === html) return;
    cache.set(el, html);
    el.innerHTML = html;
  };
  const show = (el: HTMLElement, on: boolean, display = 'flex'): void => {
    el.style.display = on ? display : 'none';
  };
  let ocDragging = false;

  /** Banner under the rail readout and one tag over each car; they fade (CSS) once `intro` goes null. */
  const paintIntro = (clash: Extract<LabHudState, { view: 'clash' }> | null, you: string, rival: string, watching: string): void => {
    const intro = clash?.intro ?? null;
    put(watch, esc(watching));
    put(tagYou, esc(you));
    put(tagRival, esc(rival));
    for (const el of [watch, tagYou, tagRival]) el.classList.toggle('is-on', !!intro);
    if (!clash) {
      for (const el of [watch, tagYou, tagRival]) el.style.display = 'none';
      return;
    }
    watch.style.display = 'block';
    if (intro) watch.style.top = `${Math.round(track.getBoundingClientRect().bottom + 6)}px`;
    const floor = intro ? watch.getBoundingClientRect().bottom + 4 : 0;
    const place = (el: HTMLElement, at: LabPoint | null): DOMRect | null => {
      el.style.display = at ? 'block' : 'none';
      if (!at) return null;
      el.style.left = `${Math.round(at.x)}px`;
      // over the car (and its marker), never up into the banner
      el.style.top = `${Math.round(Math.max(at.y - TAG_LIFT_PX, floor))}px`;
      return el.getBoundingClientRect();
    };
    if (!intro) return;
    const a = place(tagYou, intro.you);
    const b = place(tagRival, intro.rival);
    // cars in contact: push the two tags apart instead of stacking them
    if (a && b && a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top) {
      const [l, r, le, re] = a.left <= b.left ? [a, b, tagYou, tagRival] : [b, a, tagRival, tagYou];
      const shift = Math.ceil((l.right - r.left) / 2) + 3;
      le.style.left = `${Math.round(parseFloat(le.style.left) - shift)}px`;
      re.style.left = `${Math.round(parseFloat(re.style.left) + shift)}px`;
    }
  };

  const paint = (): void => {
    const s = state;
    const L = MESSAGES[locale].lab;
    const title =
      !s || s.view === 'orders'
        ? `${esc(L.title)}`
        : `<button class="pb-btn" type="button" data-act="orders" aria-label="${esc(L.backToOrders)}">◀</button> ${esc(L.clients[s.level.client].name)}<small>${esc(L.opponent)} ${esc(L.clients[s.level.client].car)}</small>`;
    put(top, `<div class="lab-top__title">${title}</div><div class="lab-top__util">${renderLangButton(locale, langOpen)}${renderMuteButton(locale, muted)}</div>`);
    put(langEl, langOpen ? renderLangSheet(locale) : '');
    langEl.className = `pb-lang__sheet${langOpen ? ' pb-lang__sheet--open' : ''}`;
    put(noticeEl, noticeText ? esc(noticeText) : '');
    show(noticeEl, !!noticeText, 'block');

    show(orders, s?.view === 'orders', 'block');
    if (s?.view === 'orders') put(orders, renderOrders(locale, s));

    const build = s?.view === 'build' ? s : null;
    root.className = `${rootClass}${build ? ' pb-hud--prep' : ''}`;
    put(upright, `<span class="pb-upright__icon" aria-hidden="true"></span><span>${esc(MESSAGES[locale].info.holdUpright)}</span>`);
    show(brief, !!build);
    show(goal, !!build);
    show(ocRow, !!build);
    show(bar, !!build);
    if (build) {
      const deck = Math.round(build.consoleHeight);
      put(brief, renderBrief(locale, build.level, build.best));
      brief.style.bottom = `${deck}px`;
      ocRow.style.bottom = `${deck + PREP_STRIP_PX}px`;
      ocRow.style.height = `${PREP_OC_PX}px`;
      put(goal, renderGoalStrip(locale, build.level));
      const z = zoneOf(locale, build.overclock);
      put(
        ocLabel,
        `<span>${esc(L.overclock)} <b>×${build.overclock.toFixed(2)}</b> <span class="pb-oc__zone pb-oc__zone--${z.zone}">${esc(z.text)}</span></span>` +
          `<small class="lab-oc__hint">${esc(L.ocHint)}</small>`,
      );
      const idx = String(overclockIndexOf(build.overclock));
      if (!ocDragging && ocRange.value !== idx) ocRange.value = idx;
      ocRange.setAttribute('aria-label', L.overclock);
      const pager =
        build.pages > 1
          ? `<div class="lab-bar__page"><button class="pb-btn" type="button" data-act="page" data-arg="-1" aria-label="◀">◀</button>${esc(formatMessage(L.binPage, { page: build.page + 1, pages: build.pages }))}<button class="pb-btn" type="button" data-act="page" data-arg="1" aria-label="▶">▶</button></div>`
          : build.left === 0
            ? `<div class="lab-bar__page">${esc(L.binEmpty)}</div>`
            : '';
      put(bar, `${pager}<button class="pb-bar__go" type="button" data-act="launch">▶ ${esc(L.launch)}</button>`);
    }

    const clash = s?.view === 'clash' ? s : null;
    show(track, !!clash);
    if (clash) put(track, renderTrack(locale, clash));
    paintIntro(clash, L.you, L.rival, L.watching);

    show(result, s?.view === 'result');
    if (s?.view === 'result') put(result, renderResult(locale, s));
  };

  root.addEventListener('click', (ev: Event) => {
    const a = actionOf(ev);
    if (!a) return;
    switch (a.act) {
      case 'langmenu':
        langOpen = !langOpen;
        paint();
        break;
      case 'closeLang':
        langOpen = false;
        paint();
        break;
      case 'lang': {
        const next = LOCALES.find((l) => l === a.arg);
        langOpen = false;
        if (next) {
          locale = next;
          persist(next);
          actions.onLocaleChange?.(next);
        }
        paint();
        break;
      }
      case 'mute':
        actions.onToggleMute?.();
        break;
      case 'open':
        actions.onOpen?.(a.arg);
        break;
      case 'orders':
        actions.onOrders?.();
        break;
      case 'page':
        actions.onPage?.(Number(a.arg) || 0);
        break;
      case 'launch':
        actions.onLaunch?.();
        break;
      case 'again':
        actions.onAgain?.();
        break;
      case 'next':
        actions.onNext?.();
        break;
      case 'export':
        actions.onExport?.();
        break;
      case 'copy':
        actions.onCopy?.();
        break;
    }
  });

  // Pointer drags drive the slider (same as the main HUD: a finger drag must not read as a scroll).
  let ocPointer: number | null = null;
  const ocFromPointer = (e: PointerEvent): void => {
    const box = ocRange.getBoundingClientRect();
    const thumb = 15;
    const k = Math.max(0, Math.min(1, (e.clientX - box.left - thumb) / Math.max(1, box.width - thumb * 2)));
    const idx = String(Math.round(k * (OVERCLOCK_DETENTS - 1)));
    if (ocRange.value === idx) return;
    ocRange.value = idx;
    actions.onOverclock?.(overclockFromIndex(Number(idx)));
  };
  ocRange.style.touchAction = 'none';
  ocRange.addEventListener('pointerdown', (e: PointerEvent) => {
    e.preventDefault();
    ocDragging = true;
    ocPointer = e.pointerId;
    try {
      ocRange.setPointerCapture(e.pointerId);
    } catch {
      // synthetic pointers may not be capturable
    }
    ocFromPointer(e);
  });
  ocRange.addEventListener('pointermove', (e: PointerEvent) => {
    if (ocPointer === e.pointerId) ocFromPointer(e);
  });
  const ocDone = (): void => {
    ocDragging = false;
    ocPointer = null;
  };
  ocRange.addEventListener('pointerup', ocDone);
  ocRange.addEventListener('pointercancel', ocDone);
  ocRange.addEventListener('input', () => actions.onOverclock?.(overclockFromIndex(Number(ocRange.value))));

  parent.appendChild(root);
  paint();

  const height = (el: HTMLElement): number => (el.style.display === 'none' ? 0 : Math.round(el.getBoundingClientRect?.().height ?? 0));
  return {
    element: root,
    render(next, m) {
      state = next;
      muted = m;
      paint();
    },
    notice(text) {
      noticeText = text;
      paint();
    },
    bubble(text, x, y) {
      put(bubbleEl, esc(text));
      bubbleEl.style.display = 'block';
      const w = bubbleEl.getBoundingClientRect().width;
      const vw = doc.defaultView?.innerWidth ?? 0;
      bubbleEl.style.left = `${Math.round(Math.max(8 + w / 2, Math.min(vw - 8 - w / 2, x)))}px`;
      bubbleEl.style.top = `${Math.round(y)}px`;
      if (bubbleTimer) clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(() => {
        bubbleEl.style.display = 'none';
        bubbleTimer = null;
      }, BUBBLE_MS);
    },
    setLocale(l) {
      locale = l;
      paint();
    },
    isModalOpen: () => langOpen,
    resultHeight: () => height(result),
    topHeight: () => height(top) + (track.style.display === 'none' ? 0 : height(track) + 4),
    dispose() {
      if (bubbleTimer) clearTimeout(bubbleTimer);
      root.remove();
    },
  };
}
