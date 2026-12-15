/**
 * Crash lab HUD (`?lab=1`): work-order list, order board, part-crate pager, DOM launch bar and power
 * slider, the rail readout during a clash, and the result panel. Thin string-rendered DOM; every
 * label comes from `MESSAGES[locale].lab`. Plan §3.4-§3.6.
 */
import { CLASH_TICK_HZ, HAMMER_KNOCK_MULT, TRACK_HALF } from '@core/clash';
import {
  SLOT_IDS,
  type ChassisId,
  type Loadout,
  type PartFamily,
  type PartId,
  type SlotId,
  type StarMap,
  type TrackMod,
} from '@core/clashTypes';
import {
  type CampaignRuleCheck,
  type CampaignSave,
  type CampaignStage,
  type PrototypeSourceId,
} from '@core/campaign';
import {
  labCapacity,
  type LabAdvice,
  type LabBeat,
  type LabClientId,
  type LabFail,
  type LabJudgement,
  type LabKind,
  type LabLevel,
  type LabOcNudge,
  type LabRuleCheck,
  type LabWin,
  type StarRule,
} from '@core/lab';
import { formatMessage, LOCALES, MESSAGES, type Locale } from '@core/i18n';
import { OVERCLOCK_BLUE_MAX, OVERCLOCK_DETENTS, OVERCLOCK_RED_MIN, overclockFromIndex, overclockIndexOf } from '@core/parts';
import {
  LAB_BOARD_H,
  LAB_BOARD_H_NARROW,
  LAB_GOAL_H,
  LAB_GOAL_H_NARROW,
  LAB_GOAL_NARROW_MAX,
  LAB_POWER_GAP_PX,
  LAB_POWER_PX,
  LAB_SHORT_MAX_H,
  SIDE_MARKER_GAP_PX,
  TOPBAR_PX,
  labPowerPx,
  sideMarkerSize,
} from '@core/layout';
import { renderLangButton, renderLangSheet, renderMuteButton } from './brawlerHud';
import { getLocale, setLocale as setSharedLocale } from './locale';
import type { LabStars } from './labStorage';
import { actionOf, ensureStyles, esc, type HostElement } from './uiKit';

export interface LabOrderCard {
  readonly id: string;
  readonly client: LabClientId;
  readonly kind: LabKind;
  /** The order's extra requests (★2/★3); empty on a teaching order. */
  readonly rules: readonly StarRule[];
  readonly best: LabStars | undefined;
  /** The first order not cleared yet: gets the "resume" mark. */
  readonly resume?: boolean;
}

/** Mode-neutral stage brief (shared between Crash Lab and Campaign stages). */
export interface StageBriefView {
  readonly id: string;
  readonly title: string;
  readonly rivalTag: string;
  readonly line: string;
  readonly win: LabWin;
  readonly stars: readonly StarRule[];
  readonly capacity: number;
  readonly trackMod?: TrackMod;
  readonly isConveyor?: boolean;
}

export function stageBriefFromLab(locale: Locale, level: LabLevel): StageBriefView {
  const c = MESSAGES[locale].lab.clients[level.client];
  return {
    id: level.id,
    title: c.name,
    rivalTag: c.car,
    line: c.line,
    win: level.win,
    stars: level.stars,
    capacity: labCapacity(level),
  };
}

export function stageBriefFromCampaign(locale: Locale, stage: CampaignStage, capacity = 4): StageBriefView {
  const C = MESSAGES[locale].campaign;
  const info = C.stages[stage.id];
  // The GATE-0 finale states its own red-zone rule in the brief line: the chip row is nowrap and
  // would clip it, and this is the one place a player is guaranteed to read.
  const door = stage.gatePhases?.[1];
  const rule = door?.minOverclock === undefined ? '' : ` · ${formatMessage(C.gatePhaseLocked, { oc: door.minOverclock.toFixed(2) })}`;
  return {
    id: stage.id,
    title: info?.name ?? stage.enemyName,
    rivalTag: stage.enemyName,
    line: (info?.line ?? '') + rule,
    win: stage.win,
    stars: stage.stars,
    capacity,
    trackMod: stage.trackMod,
    isConveyor: stage.mode === 'conveyor',
  };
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
      /** Live check of each extra request against the current build (index = `level.stars`). */
      readonly checks: readonly LabRuleCheck[];
      /** Teaching overclock suggestion for the current build, or null. */
      readonly nudge: LabOcNudge | null;
      /** Just back from "Tune overdrive": the power panel pulses once. */
      readonly focus?: boolean;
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
      /** Overclock of this run (rail readout). */
      readonly overclock?: number;
      /** Latest play-by-play line for the bottom ticker, or null. */
      readonly beat?: string | null;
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
      /** Overclock this shot ran at. */
      readonly overclock: number;
      /** Next step after a miss (null on a clear). */
      readonly advice: LabAdvice | null;
    };

export interface LabHudActions {
  onOpen?(levelId: string): void;
  onOrders?(): void;
  onPage?(delta: number): void;
  onOverclock?(value: number): void;
  onLaunch?(): void;
  onAgain?(): void;
  /** Failed result: back to the build page with the power panel in focus. */
  onTune?(): void;
  onNext?(): void;
  onExport?(): void;
  onCopy?(): void;
  onToggleMute?(): void;
  onLocaleChange?(locale: Locale): void;
}

const secs = (tick: number): string => (tick / CLASH_TICK_HZ).toFixed(2);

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

const STAR_PATH = 'M12 1.8l3.1 6.6 7.1.8-5.3 4.9 1.5 7.1L12 17.6l-6.4 3.6 1.5-7.1L1.8 9.2l7.1-.8Z';
/** One drawn star (filled = earned); real outlines instead of the tiny ★/☆ glyphs. */
export const starSvg = (on: boolean, px: number, extra = ''): string =>
  `<svg class="lab-st${on ? ' is-on' : ''}" width="${px}" height="${px}" viewBox="0 0 24 24" aria-hidden="true"${extra}><path d="${STAR_PATH}"/></svg>`;
const NO_STARS: LabStars = [false, false, false];
const countStars = (got: readonly boolean[], slots: number): number => got.slice(0, slots).filter(Boolean).length;
/** "Best 1/2" on an order with extra requests, "Tutorial 0/1" on a teaching order. */
function bestLabel(locale: Locale, rules: number, got: readonly boolean[]): string {
  const L = MESSAGES[locale].lab;
  const slots = labStarSlots(rules);
  return formatMessage(rules === 0 ? L.teachOf : L.bestOf, { n: countStars(got, slots), max: slots });
}

export function renderOrderCard(locale: Locale, card: LabOrderCard, index: number): string {
  const L = MESSAGES[locale].lab;
  const c = L.clients[card.client];
  const got = card.best ?? NO_STARS;
  const slots = labStarSlots(card.rules.length);
  const stars = got.slice(0, slots).map((on) => starSvg(on, 22)).join('');
  const label = bestLabel(locale, card.rules.length, got);
  const stamp = got[0] ? `<span class="lab-card__stamp">${esc(L.stamp)}</span>` : '';
  // cleared but not full: the second line names the first request still open
  const open = got[0] ? card.rules.findIndex((_, i) => !got[i + 1]) : -1;
  const line = open >= 0 ? `<span class="lab-card__line is-next">${esc(formatMessage(L.nextReq, { req: labExtraText(locale, card.rules[open]!) }))}</span>` : `<span class="lab-card__line">${esc(c.line)}</span>`;
  const resume = card.resume ? `<span class="lab-card__resume">${esc(L.resume)}</span>` : '';
  return (
    `<button class="lab-card${got[0] ? ' is-done' : ''}${card.resume ? ' is-resume' : ''}" type="button" data-act="open" data-arg="${esc(card.id)}">` +
    `<span class="lab-card__no">${String(index + 1).padStart(2, '0')}</span>` +
    `<span class="lab-card__body"><span class="lab-card__client">${esc(c.name)}${resume}</span>${line}</span>` +
    `<span class="lab-card__side"><span class="lab-card__stars" aria-hidden="true">${stars}</span><span class="lab-card__best">${esc(label)}</span>${stamp}</span></button>`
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
 * The star rows, one per star: ★ main goal (with the slot cap) then one bonus row per extra request.
 * `got` lights each row; `tail` adds a per-row note (live check on the build page, measured value
 * on the result panel).
 */
export function renderStarRows(locale: Locale, level: LabLevel, got: readonly boolean[] | undefined, tail: readonly string[] = []): string {
  return renderBriefStarRows(locale, stageBriefFromLab(locale, level), got, tail);
}

export function renderBriefStarRows(locale: Locale, brief: StageBriefView, got: readonly boolean[] | undefined, tail: readonly string[] = []): string {
  const L = MESSAGES[locale].lab;
  const row = (on: boolean, tag: string, text: string, extra = ''): string =>
    `<div class="lab-star${on ? ' is-got' : ''}">${starSvg(on, 18)}<span class="lab-star__tag">${esc(tag)}</span><span class="lab-star__text">${esc(text)}${extra}</span></div>`;
  const cap = `<span class="lab-star__cap"> · ${esc(formatMessage(L.slotCap, { n: brief.capacity }))}</span>`;
  return (
    `<div class="lab-stars">${row(!!got?.[0], L.mainGoal, L.goal[brief.win], cap)}` +
    brief.stars.map((rule, i) => row(!!got?.[i + 1], L.bonus, labExtraText(locale, rule), tail[i] ?? '')).join('') +
    `</div>`
  );
}

/** Order-board head: who the rival is and what the client says, with the star badge on the right. */
export function renderBoard(locale: Locale, level: LabLevel, best: LabStars | undefined, open: boolean): string {
  return renderBriefBoard(locale, stageBriefFromLab(locale, level), best, open);
}

export function renderBriefBoard(locale: Locale, brief: StageBriefView, best: LabStars | undefined, open: boolean, extraChipsHtml = ''): string {
  const L = MESSAGES[locale].lab;
  const got = best ?? NO_STARS;
  const slots = labStarSlots(brief.stars.length);
  const label = bestLabel(locale, brief.stars.length, got);
  const tags = extraChipsHtml ? `<span class="cmp-tags">${extraChipsHtml}</span>` : '';
  return (
    `<div class="lab-board__row"><span class="lab-board__rival">${iconSvg(RIVAL_ICON)}<b>${esc(L.rival)} ${esc(brief.rivalTag)}</b></span>` +
    tags +
    `<button class="lab-badge" type="button" data-act="stars" aria-expanded="${open}" aria-label="${esc(`${L.starsTitle} ${label}`)}">` +
    `<span class="lab-badge__stars">${got.slice(0, slots).map((on) => starSvg(on, 20)).join('')}</span><em>${esc(label)}</em><i aria-hidden="true">${open ? '▴' : '▾'}</i></button></div>` +
    `<div class="lab-board__quote">${esc(brief.line)}</div>`
  );
}

/** The star badge's drop-down: every star with its rule, extra requests checked against the current build. */
export function renderStarPop(locale: Locale, level: LabLevel, best: LabStars | undefined, checks: readonly LabRuleCheck[]): string {
  return renderBriefStarPop(locale, stageBriefFromLab(locale, level), best, checks);
}

export function renderBriefStarPop(locale: Locale, brief: StageBriefView, best: LabStars | undefined, checks: readonly LabRuleCheck[]): string {
  const L = MESSAGES[locale].lab;
  const note = (c: LabRuleCheck | undefined): string =>
    c ? `<span class="lab-check is-${c}">${esc(c === 'ok' ? L.checkOk : c === 'over' ? L.checkOver : L.checkPending)}</span>` : '';
  return (
    `<div class="lab-pop__title">${esc(L.starsTitle)}</div>` +
    renderBriefStarRows(locale, brief, best, brief.stars.map((_, i) => note(checks[i]))) +
    `<div class="lab-pop__foot">${esc(brief.stars.length === 0 ? L.teachOnlyStar : L.bonusLocked)}</div>`
  );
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
  return renderBriefTimeline(locale, stageBriefFromLab(locale, level), beats, judgement);
}

export function renderBriefTimeline(locale: Locale, brief: StageBriefView, beats: readonly LabBeat[], judgement: LabJudgement): string {
  const L = MESSAGES[locale].lab;
  const lines = beats.map((b) => `<li>${esc(renderBeat(locale, b))}</li>`);
  if (judgement.cleared && judgement.tick !== null) {
    lines.push(`<li class="is-end">${esc(formatMessage(L.beatAt, { t: secs(judgement.tick), beat: brief.win === 'out' ? L.endOut : L.endCore }))}</li>`);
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

const LOCK_SVG = '<svg class="lab-lock__ico" viewBox="0 0 12 14" aria-hidden="true"><path d="M3 6V4.5A3 3 0 0 1 9 4.5V6M2 6h8v7H2Z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="6" cy="9.4" r="1.1" fill="currentColor"/></svg>';
const EYE_SVG = '<svg class="lab-eye" viewBox="0 0 16 12" aria-hidden="true"><path d="M1 6C3 2.7 5.4 1.2 8 1.2S13 2.7 15 6C13 9.3 10.6 10.8 8 10.8S3 9.3 1 6Z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="6" r="2.2" fill="currentColor"/></svg>';
/** Small cliff for the track-rail ends: same edge language as the goal picture. */
const CLIFF_SVG = '<svg viewBox="0 0 8 20" aria-hidden="true"><path d="M0 0H6V9Q6 12 3.5 13V20H0Z" fill="#77797e"/></svg>';

/** Star fill on the result panel: first star at 400 ms, one every 160 ms (the synth chimes on the same beat). */
export const LAB_STAR_FILL_MS = { first: 400, gap: 160 } as const;

/** Small slider sketch for an overclock suggestion: knob at the current detent, arrows to the target. */
function nudgeSketch(n: LabOcNudge): string {
  const k = Math.max(1, Math.min(4, Math.abs(n.steps)));
  const dir = n.steps > 0 ? 1 : -1;
  const x0 = dir > 0 ? 30 : 30 + k * 26;
  let arrows = '';
  for (let i = 0; i < k; i++) {
    const a = x0 + dir * i * 26;
    const b = a + dir * 26;
    arrows += `<path d="M${a + dir * 3} 13Q${(a + b) / 2} 2 ${b - dir * 3} 13" fill="none" stroke="#141416" stroke-width="2"/><path d="M${b - dir * 3} 13l${-dir * 5} -2l${dir * 1} -4Z" fill="#141416"/>`;
  }
  const marks = Array.from({ length: k }, (_, i) => `<rect x="${x0 + dir * (i + 1) * 26 - 2}" y="18" width="4" height="12" rx="1.5" fill="#2f6bff"/>`).join('');
  return (
    `<svg class="lab-advice__sketch" viewBox="0 0 ${60 + k * 26 + 20} 36" aria-hidden="true">` +
    `<rect x="8" y="21" width="${44 + k * 26 + 20}" height="6" rx="3" fill="#ffffff" stroke="#141416" stroke-width="1.5"/>${marks}${arrows}` +
    `<circle cx="${x0}" cy="24" r="8" fill="#ffffff" stroke="#141416" stroke-width="2.5"/></svg>`
  );
}

/** One-line next step after a miss (the advice box text). */
export function adviceText(locale: Locale, advice: LabAdvice): string {
  const L = MESSAGES[locale].lab;
  switch (advice.kind) {
    case 'red':
      return L.sugRed;
    case 'core':
      return L.sugCore;
    case 'almost':
      return L.sugAlmost;
    case 'parts':
      return L.sugParts;
    case 'nudge': {
      const v = advice.nudge.target.toFixed(2);
      if (advice.nudge.steps === 0) return formatMessage(L.ocNudgeHere, { v });
      return formatMessage(advice.nudge.steps > 0 ? L.ocNudgeUp : L.ocNudgeDown, { n: Math.abs(advice.nudge.steps), v });
    }
  }
}

/** Advice that is about the overclock: the failed panel's main button becomes "Tune overdrive". */
export const adviceIsTune = (a: LabAdvice | null): boolean => !!a && (a.kind === 'red' || a.kind === 'nudge' || a.kind === 'almost');

export function renderResult(locale: Locale, s: Extract<LabHudState, { view: 'result' }>): string {
  const L = MESSAGES[locale].lab;
  const U = MESSAGES[locale].units;
  const j = s.shot.judgement;
  const slots = labStarSlots(s.level.stars.length);
  const ocText = formatMessage(L.readOc, { v: s.overclock.toFixed(2) });
  // ---- head: verdict (the fail reason is the title on a miss), this run's stars on the right ----
  const thisN = j.cleared ? countStars(j.stars, slots) : 0;
  const thisStars = j.cleared
    ? j.stars.slice(0, slots).map((on, i) => starSvg(on, 34, on ? ` style="animation-delay:${LAB_STAR_FILL_MS.first + LAB_STAR_FILL_MS.gap * countStars(j.stars, i)}ms"` : '')).join('')
    : `${starSvg(false, 34)}${LOCK_SVG}`;
  const head =
    `<div class="lab-result__head"><div class="lab-result__verdict${j.cleared ? ' is-ok' : ''}">${esc(j.cleared ? L.cleared : s.fail ? L.fail[s.fail] : L.notCleared)}</div>` +
    `<div class="lab-result__stars"><span class="lab-result__this" aria-hidden="true">${thisStars}</span>` +
    `<span class="lab-result__n">${esc(formatMessage(L.thisOf, { n: thisN, max: slots }))}</span>` +
    `<span class="lab-result__best">${esc(bestLabel(locale, s.level.stars.length, s.best))}</span></div></div>`;
  // ---- readouts: how close it came, the overclock used ----
  const chips: string[] = [];
  if (!j.cleared && s.level.win === 'out') {
    chips.push(formatMessage(L.readEdge, { d: s.shot.closest.toFixed(1) }) + (s.shot.closest < 0.05 ? ` · ${L.atEdge}` : ''));
  }
  if (j.cleared && j.tick !== null) chips.push(`${L.time} ${secs(j.tick)}${U.seconds}`);
  chips.push(ocText);
  const reads = `<div class="lab-result__reads">${chips.map((c) => `<span class="lab-read">${esc(c)}</span>`).join('')}</div>`;
  // ---- the next step after a miss ----
  const advice = s.advice
    ? `<div class="lab-advice${s.advice.kind === 'red' ? ' is-red' : ''}">${s.advice.kind === 'nudge' ? nudgeSketch(s.advice.nudge) : ''}<div class="lab-advice__text">${esc(adviceText(locale, s.advice))}</div></div>`
    : '';
  // ---- star rows: measured values on a clear; a locked grey box on a miss ----
  const actual = (rule: StarRule): string => {
    switch (rule.kind) {
      case 'maxParts':
        return formatMessage(L.actualParts, { n: j.parts });
      case 'noPart':
      case 'noFamily':
        return '';
      case 'maxMass':
        return formatMessage(L.actualMass, { kg: j.mass });
      case 'maxTick':
        return j.tick !== null ? formatMessage(L.actualTime, { sec: secs(j.tick) }) : '';
    }
  };
  const cap = `<span class="lab-star__cap"> · ${esc(formatMessage(L.slotCap, { n: labCapacity(s.level) }))}</span>`;
  const mainRow = `<div class="lab-stars"><div class="lab-star">${starSvg(false, 18)}<span class="lab-star__tag">${esc(L.mainGoal)}</span><span class="lab-star__text">${esc(L.goal[s.level.win])}${cap}</span></div></div>`;
  const lock =
    !j.cleared && s.level.stars.length > 0
      ? `<div class="lab-lock"><div class="lab-lock__head">${LOCK_SVG}${esc(L.bonusLocked)}</div>` +
        s.level.stars.map((rule) => `<div class="lab-lock__row">${esc(labExtraText(locale, rule))}</div>`).join('') +
        `</div>`
      : '';
  const rows = j.cleared
    ? renderStarRows(locale, s.level, j.stars, s.level.stars.map((rule) => { const a = actual(rule); return a ? `<span class="lab-check">${esc(a)}</span>` : ''; }))
    : mainRow + lock;
  const tune = adviceIsTune(s.advice);
  const buttons = j.cleared
    ? `<div class="lab-result__btns">` +
      (s.hasNext
        ? `<button class="pb-btn pb-btn--primary" type="button" data-act="next">${esc(L.next)}</button>`
        : `<button class="pb-btn pb-btn--primary" type="button" data-act="orders">${esc(L.backToOrders)}</button>`) +
      `<button class="pb-btn" type="button" data-act="again">${esc(L.retry)}</button>` +
      (s.hasNext ? `<button class="pb-btn" type="button" data-act="orders">${esc(L.backToOrders)}</button>` : '') +
      `</div>`
    : `<div class="lab-result__btns">` +
      (tune
        ? `<button class="pb-btn pb-btn--primary" type="button" data-act="tune">${esc(L.tune)}</button><button class="pb-btn" type="button" data-act="again">${esc(L.again)}</button>`
        : `<button class="pb-btn pb-btn--primary" type="button" data-act="again">${esc(L.again)}</button>`) +
      `<button class="pb-btn" type="button" data-act="orders">${esc(L.backToOrders)}</button></div>`;
  return (
    head +
    reads +
    advice +
    rows +
    buttons +
    `<details class="lab-result__more"><summary>${esc(L.timeline)}</summary><div class="lab-result__cols"><div>${renderTimeline(locale, s.level, s.timeline, j)}</div>${renderCompare(locale, s.shot, s.prev)}</div></details>`
  );
}

/** Rail readout during the clash: both cars on the rail with an identity legend, distance to the edge or the core bar. */
export function renderTrack(locale: Locale, s: Extract<LabHudState, { view: 'clash' }>, swap = false): string {
  return renderBriefTrack(locale, s.level.win, s, swap);
}

export function renderBriefTrack(
  locale: Locale,
  win: LabWin,
  s: {
    readonly playerX: number;
    readonly enemyX: number | null;
    readonly coreHp: number | null;
    readonly intro?: unknown;
    readonly overclock?: number;
    /** Half-rail the clash runs on (`shortTrack` shrinks it); defaults to the stock rail. */
    readonly railHalf?: number;
  },
  swap = false,
): string {
  const L = MESSAGES[locale].lab;
  const half = s.railHalf ?? TRACK_HALF;
  const pos = (x: number): string => `${(((x + half) / (2 * half)) * 100).toFixed(1)}%`;
  const playerCls = swap ? 'is-enemy' : 'is-player';
  const enemyCls = swap ? 'is-player' : 'is-enemy';
  const enemy =
    s.enemyX !== null
      ? `<span class="lab-track__car ${enemyCls}" style="left:${pos(Math.max(-half, Math.min(half, s.enemyX)))}"></span>`
      : '';
  const rail =
    `<div class="lab-track__rail"><span class="lab-track__end is-l">${CLIFF_SVG}</span><span class="lab-track__end is-r">${CLIFF_SVG}</span>` +
    `<span class="lab-track__car ${playerCls}" style="left:${pos(Math.max(-half, Math.min(half, s.playerX)))}"></span>${enemy}</div>`;
  // The legend is identity, not position: it keeps meaning the player icon / rival icon whatever the
  // `swap` retest shots do to the rail colours. After the intro banner fades the watch-only eye stays.
  const legend =
    `<div class="lab-track__legend"><span class="lab-key is-player">${iconSvg(PLAYER_ICON)}<em>${esc(L.you)}</em></span>` +
    `<span class="lab-key is-enemy">${iconSvg(RIVAL_ICON)}<em>${esc(L.rival)}</em></span>` +
    (!s.intro ? `<span class="lab-key is-watch">${EYE_SVG}<em>${esc(L.watchingShort)}</em></span>` : '') +
    `</div>`;
  const ocLabel = s.overclock !== undefined ? formatMessage(L.ocUsed, { v: s.overclock.toFixed(2) }) : '';
  if (win === 'core') {
    const hp = Math.max(0, Math.min(1, s.coreHp ?? 1));
    const ocTag = ocLabel ? `<span class="lab-track__oc">${esc(ocLabel)}</span>` : '';
    return `${rail}<div class="lab-track__row">${legend}<div class="lab-track__core"><span>${esc(L.coreBar)}</span><span class="lab-track__hp"><i style="width:${(hp * 100).toFixed(0)}%"></i></span>${ocTag}</div></div>`;
  }
  const edge = s.enemyX === null ? 0 : Math.max(0, half - Math.abs(s.enemyX));
  const oc = ocLabel ? ` · ${ocLabel}` : '';
  return `${rail}<div class="lab-track__row">${legend}<div class="lab-track__text">${esc(formatMessage(L.toEdge, { m: edge.toFixed(1) }) + oc)}</div></div>`;
}

// ---- shared mini identity marks (goal picture + clash legend) ----------------
// Same shapes as the scene's marker sprites: blue drop with a person (player), orange diamond with
// a car silhouette (rival). Pure shapes — no <text>/<title>, the wordless e2e asserts none.
const PLAYER_ICON = '<path d="M5 0.6A3.9 3.9 0 0 1 8.9 4.5C8.9 6.6 7.4 8.1 5 11.4 2.6 8.1 1.1 6.6 1.1 4.5A3.9 3.9 0 0 1 5 0.6Z" fill="#2f6bff" stroke="#101216"/>' +
  '<circle cx="5" cy="3.7" r="1.5" fill="#ffffff"/><path d="M2.6 7.2A2.4 2.4 0 0 1 7.4 7.2Z" fill="#ffffff"/>';
const RIVAL_ICON = '<path d="M5 0.4L9.6 5 5 9.6 0.4 5Z" fill="#ff5a1f" stroke="#101216"/>' +
  '<path d="M3.5 4.6L4.3 3.2H6.2L7 4.6H8.1V6.2H2.2V4.6Z" fill="#ffffff"/>' +
  '<circle cx="3.7" cy="6.2" r="0.8" fill="#ffffff"/><circle cx="6.4" cy="6.2" r="0.8" fill="#ffffff"/>';
const playerIconAt = (x: number, y: number, s = 1.35): string => `<g class="lab-goal__you" transform="translate(${x},${y}) scale(${s})">${PLAYER_ICON}</g>`;
const rivalIconAt = (x: number, y: number, s = 1.35): string => `<g class="lab-goal__rival" transform="translate(${x},${y}) scale(${s})">${RIVAL_ICON}</g>`;
const iconSvg = (inner: string): string => `<svg viewBox="0 0 10 12" aria-hidden="true">${inner}</svg>`;

/** A goal-picture car: real-vehicle paint (white body, orange wheels) + black outline. */
const goalCar = (x: number, y: number, w: number, h: number, extra = ''): string =>
  `<g transform="translate(${x},${y})">` +
  `<rect x="0" y="0" width="${w}" height="${h}" rx="4" fill="#f4f4ef" stroke="#141416" stroke-width="2"/>` +
  `<circle cx="${(w * 0.24).toFixed(1)}" cy="${h}" r="4" fill="#ff5a1f" stroke="#141416" stroke-width="1.5"/>` +
  `<circle cx="${(w * 0.76).toFixed(1)}" cy="${h}" r="4" fill="#ff5a1f" stroke="#141416" stroke-width="1.5"/>${extra}</g>`;

/** Contact-point star burst, drawn inside the moving group (local coords, shared keyframes). */
const contactFlash = (x: number, y: number): string =>
  `<g transform="translate(${x},${y})"><g class="lg-flash"><path d="M0 -9L2.4 -2.4L9 0L2.4 2.4L0 9L-2.4 2.4L-9 0L-2.4 -2.4Z" fill="#ffd000" stroke="#141416" stroke-width="1.4"/></g></g>`;
/** Wordless victory signal (the settlement's star language), above the player car. */
const victorySignal = (x: number, y: number): string =>
  `<g transform="translate(${x},${y})"><g class="lg-win">` +
  `<path d="M0 -10L2.6 -3L10 -2.6L4.4 2.2L6 9.6L0 5.6L-6 9.6L-4.4 2.2L-10 -2.6L-2.6 -3Z" fill="#ffd000" stroke="#141416" stroke-width="1.6"/>` +
  `<circle cx="16" cy="-6" r="1.8" fill="#ffd000" stroke="#141416"/><circle cx="-15" cy="-4" r="1.4" fill="#ffd000" stroke="#141416"/></g></g>`;

/** The power core of a `core` order: #ffd000 solid so it stays loud on the white body. */
const hexCore = {
  ok: (cx: number, cy: number): string =>
    `<g class="lg-core-ok"><path transform="translate(${cx},${cy})" d="M5 0L2.5 4.33L-2.5 4.33L-5 0L-2.5 -4.33L2.5 -4.33Z" fill="#ffd000" stroke="#141416" stroke-width="1.5"/></g>`,
  crack: (cx: number, cy: number): string =>
    `<g class="lg-core-crack">` +
    `<path transform="translate(${cx - 0.9},${cy}) rotate(-4)" d="M0 -4.8L-2.4 -4.2L-4.8 0L-2.4 4.2L0 4.8L-0.7 0Z" fill="#ffd000" stroke="#141416" stroke-width="1.3"/>` +
    `<path transform="translate(${cx + 0.9},${cy}) rotate(5)" d="M0 -4.8L2.4 -4.2L4.8 0L2.4 4.2L0 4.8L0.7 0Z" fill="#ffd000" stroke="#141416" stroke-width="1.3"/>` +
    `<path d="M${cx + 7} ${cy + 4}l2.6 0.9l-1.9 1.5Z" fill="#ffd000" stroke="#141416"/>` +
    `<path d="M${cx + 10} ${cy - 1}l2.2 -0.6l-0.5 2Z" fill="#ffd000" stroke="#141416"/></g>`,
  pulse: (cx: number, cy: number): string =>
    `<circle class="lg-pulse" cx="${cx}" cy="${cy}" r="11" fill="none" stroke="#ffd000" stroke-width="2"/>`,
};

// ---- goal area v2: animated main visual (timeline tables → generated CSS) ---------------------
/** Beat table of the push-off goal animation; CSS keyframe percentages derive from it. */
export const GOAL_TIMELINE = { idleEnd: 0.5, approachEnd: 1.4, contactEnd: 1.7, pushEnd: 2.3, fallEnd: 2.8, total: 3.6 };
/** Beat table of the `core` variant: two beats on a longer timeline (video sampling needs room). */
export const GOAL_CORE_TIMELINE = { pushEnd: 2.2, bounceEnd: 3.0, pulseEnd: 4.0, crackEnd: 5.0, total: 6.0 };
/** Frozen slices (`labgoal=frame*`, reduced-motion), per variant. */
export const GOAL_FRAME_AT = { frame1: 1.5, frame2: 2.4, frame3: 3.2 } as const;
export const GOAL_CORE_FRAME_AT = { frame1: 2.6, frame2: 4.5, frame3: 5.5 } as const;
const GOAL_PCT = (total: number, t: number): string => `${((t / total) * 100).toFixed(2)}%`;

interface GoalGeom {
  readonly w: number; readonly h: number; readonly railY: number;
  readonly railX0: number; readonly railX1: number;
  readonly carW: number; readonly carH: number;
  readonly foeX: number; readonly foeY: number; readonly meX: number; readonly meY: number;
  readonly travel: number; readonly fallDX: number; readonly fallY: number; readonly foeTilt: number;
}
const GOAL_GEO_WIDE: GoalGeom = {
  w: 640, h: 160, railY: 104, railX0: 30, railX1: 470,
  carW: 40, carH: 15, foeX: 330, foeY: 85, meX: 286, meY: 85, travel: 130, fallDX: 42, fallY: 52, foeTilt: 9,
};
const GOAL_GEO_NARROW: GoalGeom = {
  w: 420, h: 132, railY: 86, railX0: 16, railX1: 306,
  carW: 34, carH: 13, foeX: 216, foeY: 70, meX: 194, meY: 70, travel: 76, fallDX: 32, fallY: 40, foeTilt: 9,
};

const kf = (total: number, name: string, stops: Array<[number, string, string]>): string =>
  `@keyframes ${name}{` + stops.map(([t, ease, body]) => `${GOAL_PCT(total, t)}{animation-timing-function:${ease};${body}}`).join('') + '}';

/** Generated keyframes + freeze/reduced-motion rules for the goal animation (pure, unit-tested). */
export function goalAnimCss(): string {
  const T = GOAL_TIMELINE;
  const C = GOAL_CORE_TIMELINE;
  const parts: string[] = [];
  for (const [suffix, g] of [['W', GOAL_GEO_WIDE], ['N', GOAL_GEO_NARROW]] as const) {
    // relative translations only: the base position lives on the inner attribute-positioning
    // group (CSS transform on the same element would stack on it and fling the cars off-canvas)
    const off = `translate(-${g.travel + g.carW + 20}px,0)`;
    const foeFall = `translate(${g.travel + g.fallDX}px,${g.fallY}px) rotate(38deg)`;
    parts.push(kf(T.total, `lgFoe${suffix}`, [
      [0, 'linear', 'transform:translate(0px,0px)'],
      [T.idleEnd, 'linear', 'transform:translate(1px,0px)'],
      [T.approachEnd, 'linear', 'transform:translate(0px,0px)'],
      [T.contactEnd, 'ease-out', 'transform:translate(6px,0px) rotate(-3deg)'],
      [T.pushEnd, 'ease-in', `transform:translate(${g.travel}px,0px) rotate(-${g.foeTilt}deg)`],
      [T.fallEnd, 'ease-in', foeFall],
      [T.total, 'linear', foeFall],
    ]));
    parts.push(kf(T.total, `lgMe${suffix}`, [
      [0, 'linear', `transform:${off}`],
      [T.idleEnd, 'linear', `transform:${off}`],
      [T.approachEnd, 'ease-out', 'transform:translate(0px,0px)'],
      [T.contactEnd, 'linear', 'transform:translate(0px,0px)'],
      [T.pushEnd, 'ease-out', `transform:translate(${g.travel}px,0px)`],
      [T.total, 'linear', `transform:translate(${g.travel}px,0px)`],
    ]));
    parts.push(kf(C.total, `lgCoreFoe${suffix}`, [
      [0, 'linear', 'transform:translate(0px,0px)'],
      [T.contactEnd, 'ease-out', 'transform:translate(6px,0px) rotate(-3deg)'],
      [C.pushEnd, 'ease-in', foeFall],
      [C.bounceEnd, 'ease-out', 'transform:translate(0px,0px)'],
      [C.total, 'linear', 'transform:translate(0px,0px)'],
    ]));
    parts.push(kf(C.total, `lgCoreMe${suffix}`, [
      [0, 'linear', `transform:${off}`],
      [T.approachEnd, 'ease-out', 'transform:translate(0px,0px)'],
      [C.bounceEnd, 'linear', 'transform:translate(0px,0px)'],
      [C.crackEnd, 'ease-out', 'transform:translate(36px,0px)'],
      [C.total, 'linear', 'transform:translate(36px,0px)'],
    ]));
  }
  parts.push(kf(T.total, 'lgFlash', [
    [0, 'linear', 'opacity:0;transform:scale(0.5)'],
    [T.approachEnd, 'linear', 'opacity:0;transform:scale(0.5)'],
    [T.contactEnd, 'ease-out', 'opacity:1;transform:scale(1.1)'],
    [T.pushEnd, 'ease-in', 'opacity:0;transform:scale(1.4)'],
    [T.total, 'linear', 'opacity:0;transform:scale(0.5)'],
  ]));
  parts.push(kf(T.total, 'lgTrace', [
    [0, 'linear', 'opacity:0'],
    [T.pushEnd, 'linear', 'opacity:0'],
    [T.fallEnd, 'linear', 'opacity:0.45'],
    [T.total, 'linear', 'opacity:0.45'],
  ]));
  for (const suffix of ['W', 'N']) {
    // core-variant trace on its own 6s timeline (a 3.6s trace would drift against the 6s loop)
    parts.push(kf(C.total, `lgTraceCore${suffix}`, [
      [0, 'linear', 'opacity:0'],
      [C.pushEnd - 0.4, 'linear', 'opacity:0'],
      [C.pushEnd, 'linear', 'opacity:0.45'],
      [C.bounceEnd, 'linear', 'opacity:0'],
      [C.total, 'linear', 'opacity:0'],
    ]));
  }
  parts.push(kf(T.total, 'lgWin', [
    [0, 'linear', 'opacity:0;transform:scale(0.5)'],
    [T.fallEnd, 'linear', 'opacity:0;transform:scale(0.5)'],
    [T.fallEnd + 0.3, 'ease-out', 'opacity:1;transform:scale(1.05)'],
    [T.total, 'linear', 'opacity:1;transform:scale(1)'],
  ]));
  parts.push(kf(C.total, 'lgNoCount', [
    [0, 'linear', 'opacity:0'],
    [C.pushEnd, 'linear', 'opacity:0'],
    [C.pushEnd + 0.3, 'ease-out', 'opacity:1'],
    [C.bounceEnd, 'ease-in', 'opacity:0'],
    [C.total, 'linear', 'opacity:0'],
  ]));
  parts.push(kf(C.total, 'lgPulse', [
    [0, 'linear', 'opacity:0;transform:scale(0.6)'],
    [C.bounceEnd, 'linear', 'opacity:0;transform:scale(0.6)'],
    [C.pulseEnd, 'ease-out', 'opacity:0.9;transform:scale(1.15)'],
    [C.crackEnd, 'ease-in', 'opacity:0;transform:scale(1.3)'],
    [C.total, 'linear', 'opacity:0;transform:scale(0.6)'],
  ]));
  parts.push(kf(C.total, 'lgCoreOk', [
    [0, 'linear', 'opacity:1'],
    [C.crackEnd - 0.15, 'linear', 'opacity:1'],
    [C.crackEnd, 'linear', 'opacity:0'],
    [C.total, 'linear', 'opacity:0'],
  ]));
  parts.push(kf(C.total, 'lgCoreCrack', [
    [0, 'linear', 'opacity:0'],
    [C.crackEnd - 0.15, 'linear', 'opacity:0'],
    [C.crackEnd, 'linear', 'opacity:1'],
    [C.total, 'linear', 'opacity:1'],
  ]));
  parts.push(kf(C.total, 'lgWinCore', [
    [0, 'linear', 'opacity:0;transform:scale(0.5)'],
    [C.crackEnd, 'linear', 'opacity:0;transform:scale(0.5)'],
    [C.crackEnd + 0.4, 'ease-out', 'opacity:1;transform:scale(1.05)'],
    [C.total, 'linear', 'opacity:1;transform:scale(1)'],
  ]));
  const dur = (total: number): string => `animation-duration:${total}s;animation-iteration-count:infinite;animation-timing-function:linear;`;
  return (
    parts.join('') +
    `.lg-animated{${dur(GOAL_TIMELINE.total)}}` +
    `.lab-goal.is-core .lg-animated{${dur(C.total)}}` +
    `.lg-foe{animation-name:lgFoeW}.lg-me{animation-name:lgMeW}` +
    `.lab-goal.is-core .lg-foe{animation-name:lgCoreFoeW}.lab-goal.is-core .lg-me{animation-name:lgCoreMeW}` +
    `.lg-flash{animation:lgFlash ${T.total}s linear infinite}` +
    `.lg-trace{animation:lgTrace ${T.total}s linear infinite}` +
    `.lab-goal.is-core .lg-trace{animation:lgTraceCoreW ${C.total}s linear infinite}` +
    `.lg-win{animation:lgWin ${T.total}s linear infinite}` +
    `.lg-nocount{animation:lgNoCount ${C.total}s linear infinite}` +
    `.lg-pulse{animation:lgPulse ${C.total}s linear infinite}` +
    `.lg-core-ok{animation:lgCoreOk ${C.total}s linear infinite}` +
    `.lg-core-crack{animation:lgCoreCrack ${C.total}s linear infinite}` +
    `.lg-win-core{animation:lgWinCore ${C.total}s linear infinite}` +
    `@media (max-width:${LAB_GOAL_NARROW_MAX}px){` +
    `.lab-goal .lg-foe{animation-name:lgFoeN}.lab-goal .lg-me{animation-name:lgMeN}` +
    `.lab-goal.is-core .lg-foe{animation-name:lgCoreFoeN}.lab-goal.is-core .lg-me{animation-name:lgCoreMeN}` +
    `.lab-goal .lg-trace{animation-name:lgTraceN}.lab-goal.is-core .lg-trace{animation-name:lgTraceCoreN}}` +
    `.lab-goal.is-frame1 svg *{animation-play-state:paused !important;animation-delay:-${GOAL_FRAME_AT.frame1}s !important;}` +
    `.lab-goal.is-frame2 svg *{animation-play-state:paused !important;animation-delay:-${GOAL_FRAME_AT.frame2}s !important;}` +
    `.lab-goal.is-frame3 svg *{animation-play-state:paused !important;animation-delay:-${GOAL_FRAME_AT.frame3}s !important;}` +
    `.lab-goal.is-core.is-frame1 svg *{animation-play-state:paused !important;animation-delay:-${GOAL_CORE_FRAME_AT.frame1}s !important;}` +
    `.lab-goal.is-core.is-frame2 svg *{animation-play-state:paused !important;animation-delay:-${GOAL_CORE_FRAME_AT.frame2}s !important;}` +
    `.lab-goal.is-core.is-frame3 svg *{animation-play-state:paused !important;animation-delay:-${GOAL_CORE_FRAME_AT.frame3}s !important;}` +
    `@media (prefers-reduced-motion:reduce){` +
    `.lab-goal svg *{animation-play-state:paused !important;animation-delay:-${GOAL_FRAME_AT.frame3}s !important;}` +
    `.lab-goal.is-core svg *{animation-play-state:paused !important;animation-delay:-${GOAL_CORE_FRAME_AT.frame3}s !important;}}`
  );
}

/**
 * The goal as an animated main visual (build page, no text nodes): the rival car sits still, our
 * car drives in alone, a contact flash pops and the rival is bumped over the cliff into the abyss
 * (dashed trajectory), then the wordless victory signal confirms this is the good ending. A `core`
 * order plays two beats instead: the bumped car bounces back out of the pit (pushing off does not
 * count — a red ✗ flashes at the pit mouth while it happens), then the pulsing core gets cracked.
 * Frozen slices (`labgoal=frame*`) and reduced-motion sample each variant's own timeline. `none`
 * draws nothing (retest baseline).
 */
export function renderGoalStrip(locale: Locale, level: LabLevel, variant: 'a' | 'frame1' | 'frame2' | 'frame3' | 'none' = 'a'): string {
  return renderBriefGoalStrip(locale, level.win, variant);
}

export function renderBriefGoalStrip(locale: Locale, winGoal: LabWin, variant: 'a' | 'frame1' | 'frame2' | 'frame3' | 'none' = 'a'): string {
  if (variant === 'none') return '';
  const L = MESSAGES[locale].lab;
  const core = winGoal === 'core';
  const scene = (g: GoalGeom, cls: string): string => {
    const coreBits = core
      ? { ok: hexCore.ok(g.carW / 2, g.carH / 2), crack: hexCore.crack(g.carW / 2, g.carH / 2), pulse: hexCore.pulse(g.carW / 2, g.carH / 2), nocount: `<g class="lg-nocount" transform="translate(${g.railX1 + 26},${g.railY - 10})"><path d="M-8 -8L8 8M8 -8L-8 8" stroke="#c0261b" stroke-width="4" stroke-linecap="round"/></g>` }
      : { ok: '', crack: '', pulse: '', nocount: '' };
    const flash = core ? '' : contactFlash(g.carW + 2, g.carH / 2);
    const win = core
      ? `<g transform="translate(${g.carW / 2},-30)"><g class="lg-win-core"><circle r="10" fill="#0a8f3c" stroke="#141416" stroke-width="2"/><path d="M-4.5 0.5L-1.5 3.5L5 -3" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g></g>`
      : victorySignal(g.carW / 2, -30);
    const duck = `<g transform="translate(${g.carW - 6},-10)"><circle r="5.5" fill="#ffd000" stroke="#141416" stroke-width="1.5"/><path d="M4.5 -1.5l6 1.5l-6 1.5Z" fill="#ff9a2a" stroke="#141416" stroke-width="1"/><circle cx="1.6" cy="-1.8" r="1" fill="#141416"/></g>`;
    return (
      `<svg class="lg-svg ${cls}" viewBox="0 0 ${g.w} ${g.h}" role="img" aria-label="${esc(L.goal[winGoal])}">` +
      `<g transform="translate(10,10)"><path d="M0 0V14" stroke="#55575c" stroke-width="2"/><path d="M0 0h11l-3.5 4.5L11 9H0Z" fill="#55575c"/></g>` +
      `<rect x="${g.railX0}" y="${g.railY}" width="${g.railX1 - g.railX0}" height="6" rx="2" fill="#77797e"/>` +
      `<rect class="lab-goal__pit" x="${g.railX1}" y="${g.railY + 4}" width="${g.w - g.railX1 - 6}" height="${g.h - g.railY - 12}" fill="#050607" stroke="#6a6e76" stroke-width="2"/>` +
      `<path class="lg-trace" d="M${g.railX1 + 4} ${g.railY - 2}Q${g.railX1 + 26} ${g.railY + 26} ${g.railX1 + 48} ${g.h - 14}" fill="none" stroke="#ff5a1f" stroke-width="2" stroke-dasharray="5 5"/>` +
      `<g class="lg-animated lg-foe"><g transform="translate(${g.foeX},${g.foeY})">` +
      goalCar(0, 0, g.carW, g.carH) +
      rivalIconAt(g.carW / 2 - 12, -18, 2.35) +
      duck +
      coreBits.pulse + coreBits.ok + coreBits.crack +
      `</g></g>` +
      `<g class="lg-animated lg-me"><g transform="translate(${g.meX},${g.meY})">` +
      goalCar(0, 0, g.carW, g.carH) +
      playerIconAt(g.carW / 2 - 12, -32, 2.35) +
      flash + win +
      `</g></g>` +
      (core ? `<g class="lg-nocount-holder">${coreBits.nocount}</g>` : '') +
      `</svg>`
    );
  };
  const cls = core ? 'is-core ' : '';
  // bare svgs: the .lab-goal container already carries role/aria (a nested .lab-goal wrapper would
  // eat the class's display:none default and hide the whole strip — that bug shipped once)
  return scene(GOAL_GEO_WIDE, `${cls}lg-svg--wide`) + scene(GOAL_GEO_NARROW, `${cls}lg-svg--narrow`);
}

function zoneOf(locale: Locale, oc: number): { zone: 'blue' | 'yellow' | 'red'; text: string } {
  const M = MESSAGES[locale].lab;
  if (oc >= OVERCLOCK_RED_MIN - 1e-9) return { zone: 'red', text: M.zoneRed };
  if (oc > OVERCLOCK_BLUE_MAX + 0.025) return { zone: 'yellow', text: M.zoneYellow };
  return { zone: 'blue', text: M.zoneBlue };
}

/** Tip line under the power slider: red warning, the teaching suggestion, or the plain hint. */
export function powerTip(locale: Locale, overclock: number, nudge: LabOcNudge | null): { cls: '' | 'is-nudge' | 'is-red'; text: string } {
  const L = MESSAGES[locale].lab;
  if (overclock >= OVERCLOCK_RED_MIN - 1e-9) return { cls: 'is-red', text: L.ocRedTip };
  if (nudge) {
    const v = nudge.target.toFixed(2);
    if (nudge.steps > 0) return { cls: 'is-nudge', text: formatMessage(L.ocNudgeUp, { n: nudge.steps, v }) };
    if (nudge.steps < 0) return { cls: 'is-nudge', text: formatMessage(L.ocNudgeDown, { n: -nudge.steps, v }) };
    return { cls: 'is-nudge', text: formatMessage(L.ocNudgeHere, { v }) };
  }
  return { cls: '', text: L.ocTip };
}

export interface LabHud {
  readonly element: HostElement;
  render(state: LabHudState, muted: boolean): void;
  /** Short message under the top bar (refusals, locked parts); null clears it. */
  notice(text: string | null): void;
  /** Brief amber blink on the slot pips (order capacity hit); the lab's socket-flash replacement. */
  flashPips(): void;
  /** Short bubble at a page point (a tap on the stage during the clash), gone after a moment. */
  bubble(text: string, x: number, y: number): void;
  setLocale(locale: Locale): void;
  isModalOpen(): boolean;
  /** Bottom px the result panel covers (0 when hidden), for the battle camera. */
  resultHeight(): number;
  topHeight(): number;
  dispose(): void;
}

/** Slider thumb (px) of the power panel; pointer maths and the target mark use the same number. */
const OC_THUMB_PX = 34;
/** Track colour stops sit on detent boundaries, measured along the thumb's travel (not the track box). */
const ocStop = (detent: number): string => `calc(${OC_THUMB_PX / 2}px + (100% - ${OC_THUMB_PX}px) * ${(detent / (OVERCLOCK_DETENTS - 1)).toFixed(4)})`;
const BLUE_END = overclockIndexOf(OVERCLOCK_BLUE_MAX) + 0.5;
const RED_START = overclockIndexOf(OVERCLOCK_RED_MIN) - 0.5;
const OC_TRACK_BG =
  `repeating-linear-gradient(45deg, transparent 0 5px, rgba(20, 20, 22, 0.35) 5px 8px) no-repeat right / calc(100% - ${ocStop(RED_START)}) 100%, ` +
  `linear-gradient(90deg, #358bff 0, #358bff ${ocStop(BLUE_END)}, #ffd32a ${ocStop(BLUE_END)}, #ffd32a ${ocStop(RED_START)}, #ef4245 ${ocStop(RED_START)}, #ef4245 100%)`;

export const LAB_CSS = `
.lab-hud { position: fixed; inset: 0; pointer-events: none; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: #1e1f22; z-index: 10; }
.lab-hud *, .lab-hud *::before { box-sizing: border-box; margin: 0; padding: 0; }
.lab-top { position: fixed; top: 0; left: 0; right: 0; min-height: 48px; padding: 2px 6px; display: flex; align-items: center; gap: 8px; background: rgba(237, 237, 235, 0.96); border-bottom: 2.5px solid #141416; pointer-events: auto; z-index: 120; }
.lab-top__title { flex: 1 1 auto; min-width: 0; font-weight: 900; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lab-top__util { display: flex; gap: 8px; flex: none; }
.lab-st { flex: none; display: inline-block; vertical-align: middle; }
.lab-st path { fill: #ffffff; stroke: #141416; stroke-width: 1.8; stroke-linejoin: round; }
.lab-st.is-on path { fill: #ffcf24; }
.lab-orders { position: fixed; top: 48px; left: 0; right: 0; bottom: 0; overflow-y: auto; padding: 12px; background: #d9d9d3; pointer-events: auto; z-index: 30; display: none; }
.lab-orders__head, .lab-orders__list, .lab-orders__foot { max-width: 720px; margin: 0 auto; }
.lab-orders__chapter { font-weight: 900; font-size: 17px; margin-bottom: 4px; }
.lab-orders__tagline { font-size: 13px; line-height: 1.45; color: #3a3d43; margin-bottom: 10px; }
.lab-orders__list { display: flex; flex-direction: column; gap: 8px; }
.lab-orders__foot { margin-top: 14px; display: flex; flex-direction: column; gap: 8px; }
.lab-orders__foot .pb-btn { min-height: 44px; background: transparent; }
.lab-card { position: relative; display: flex; align-items: center; gap: 10px; width: 100%; min-height: 76px; padding: 10px 12px; text-align: left; cursor: pointer; font: inherit; color: inherit; background: #fffefa; border: 2.5px solid #141416; border-radius: 12px; box-shadow: 3px 4px 0 #141416; }
.lab-card:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #141416; }
.lab-card.is-resume { box-shadow: inset 6px 0 0 #ff601f, 3px 4px 0 #141416; }
.lab-card__no { flex: none; width: 32px; font-weight: 900; font-size: 18px; color: #8a8d93; }
.lab-card__body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.lab-card__client { display: flex; align-items: center; gap: 8px; font-weight: 900; font-size: 16px; }
.lab-card__resume { font-size: 11px; font-weight: 900; color: #fff; background: #ff601f; border: 1.5px solid #141416; border-radius: 4px; padding: 0 6px; }
.lab-card__line { font-size: 13px; line-height: 1.35; color: #3a3d43; }
.lab-card__line.is-next { color: #8a2f0c; font-weight: 800; }
.lab-card__side { flex: none; width: 104px; display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
.lab-card__stars { display: flex; gap: 3px; }
.lab-card__best { font-size: 12px; font-weight: 900; color: #3a3d43; }
.lab-card__stamp { font-size: 12px; font-weight: 900; color: #c0261b; border: 2px solid #c0261b; border-radius: 4px; padding: 0 6px; transform: rotate(-8deg); }
@media (max-width: 420px) { .lab-card__side { width: 84px; } .lab-card .lab-st { width: 19px; height: 19px; } .lab-card__client { font-size: 15px; } }
.lab-export { display: flex; flex-direction: column; gap: 6px; }
.lab-export__text { width: 100%; font: 11px ui-monospace, Menlo, monospace; border: 2px solid #141416; border-radius: 6px; padding: 6px; background: #fff; }
.lab-boardwrap { position: fixed; top: ${TOPBAR_PX + 8}px; left: 50%; transform: translateX(-50%); width: min(640px, calc(100% - 24px)); display: none; flex-direction: column; z-index: 13; pointer-events: none; filter: drop-shadow(3px 3px 0 #141416); }
.lab-board { position: relative; height: ${LAB_BOARD_H}px; padding: 4px 8px 4px 10px; display: flex; flex-direction: column; justify-content: center; gap: 1px; background: #fffefa; border: 2.5px solid #141416; border-bottom: 1.5px dashed #9a9ca2; border-radius: 10px 10px 0 0; pointer-events: auto; overflow: hidden; }
.lab-board__row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.lab-board__rival { display: inline-flex; align-items: center; gap: 6px; min-width: 0; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lab-board__rival svg { flex: none; width: 18px; height: 20px; }
.lab-board__quote { font-size: 12px; line-height: 1.3; color: #3a3d43; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lab-badge { flex: none; display: inline-flex; align-items: center; gap: 5px; min-height: 26px; padding: 1px 6px; cursor: pointer; font: inherit; color: #141416; background: #fff6d0; border: 2px solid #141416; border-radius: 8px; }
.lab-badge__stars { display: inline-flex; gap: 2px; }
.lab-badge em { font-style: normal; font-size: 12px; font-weight: 900; }
.lab-badge i { font-style: normal; font-size: 10px; }
.lab-goal { position: relative; width: 100%; height: ${LAB_GOAL_H}px; display: block; background: #ededeb; border: 2.5px solid #141416; border-top: none; border-radius: 0 0 10px 10px; pointer-events: none; }
.lab-goal .lg-svg { display: block; width: 100%; height: 100%; }
.lab-goal .lg-svg--narrow { display: none; }
.lab-goalcap { position: absolute; top: ${LAB_BOARD_H + 5}px; left: 32px; max-width: calc(100% - 44px); padding: 1px 8px; font-size: 14px; font-weight: 900; color: #141416; background: rgba(255, 254, 250, 0.9); border-radius: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.lab-pop { position: absolute; top: ${LAB_BOARD_H - 2}px; right: 0; width: min(380px, 100%); padding: 8px 10px; display: none; flex-direction: column; gap: 5px; background: #fffefa; border: 2.5px solid #141416; border-radius: 10px; box-shadow: 3px 4px 0 #141416; pointer-events: auto; z-index: 2; font-size: 12px; }
.lab-pop.is-open { display: flex; }
.lab-pop__title { font-weight: 900; font-size: 13px; }
.lab-pop__foot { color: #5a5d63; font-size: 11px; }
@media (max-width: ${LAB_GOAL_NARROW_MAX}px) {
  .lab-boardwrap { width: min(420px, calc(100% - 24px)); }
  .lab-board { height: ${LAB_BOARD_H_NARROW}px; gap: 0; }
  .lab-board__quote { font-size: 11px; line-height: 1.2; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .lab-badge { min-height: 22px; padding: 0 6px; }
  .lab-board__rival { font-size: 14px; }
  .lab-goal { height: ${LAB_GOAL_H_NARROW}px; }
  .lab-goal .lg-svg--wide { display: none; } .lab-goal .lg-svg--narrow { display: block; }
  .lab-goalcap { top: ${LAB_BOARD_H_NARROW + 4}px; left: 26px; font-size: 13px; }
  .lab-pop { top: ${LAB_BOARD_H_NARROW - 2}px; }
}
.lab-stars { display: flex; flex-direction: column; gap: 3px; }
.lab-star { display: flex; align-items: center; gap: 6px; color: #3a3d43; }
.lab-star.is-got { color: #141416; font-weight: 800; }
.lab-star__tag { flex: none; font-size: 11px; font-weight: 800; padding: 0 5px; border: 1.5px solid currentColor; border-radius: 4px; }
.lab-star__text { min-width: 0; }
.lab-star__cap { color: #5a5d63; font-weight: 700; }
.lab-check { margin-left: 6px; font-weight: 800; color: #3a3d43; }
.lab-check.is-ok { color: #0a7a35; }
.lab-check.is-over { color: #c0261b; }
.lab-check.is-pending { color: #8a8d93; }
.lab-oc.pb-oc { height: ${LAB_POWER_PX}px; max-width: 720px; margin: 0 auto; padding: 6px 12px; flex-direction: column; align-items: stretch; justify-content: space-between; gap: 2px; background: #fffefa; color: #141416; border: 3px solid #141416; border-radius: 12px; box-shadow: 3px 4px 0 #141416; z-index: 14; }
.lab-oc.is-focus { animation: labFocus 0.6s ease-in-out 2; }
@keyframes labFocus { 50% { box-shadow: 0 0 0 6px #ffcf24, 3px 4px 0 #141416; } }
.lab-oc__head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; white-space: nowrap; line-height: 1.1; }
.lab-oc__title { display: inline-flex; align-items: baseline; min-width: 0; font-size: 15px; font-weight: 900; }
.lab-oc__title b { flex: none; font-size: 22px; margin: 0 4px; }
.lab-oc__title .pb-oc__zone { min-width: 0; font-size: 14px; font-weight: 900; overflow: hidden; text-overflow: ellipsis; }
.lab-oc .pb-oc__zone--blue { color: #1f62d6; }
.lab-oc .pb-oc__zone--yellow { color: #9a6a00; }
.lab-oc .pb-oc__zone--red { color: #c0261b; }
.lab-oc__warn { flex: none; font-size: 13px; font-weight: 900; color: #c0261b; }
.lab-oc__rail { position: relative; height: 40px; }
.lab-oc .pb-oc__range { position: absolute; inset: 0; width: 100%; height: 40px; }
.lab-oc .pb-oc__range::-webkit-slider-runnable-track { height: 16px; border-radius: 8px; border: 2px solid #141416; background: ${OC_TRACK_BG}; }
.lab-oc .pb-oc__range::-moz-range-track { height: 16px; border-radius: 8px; border: 2px solid #141416; background: ${OC_TRACK_BG}; }
.lab-oc .pb-oc__range::-webkit-slider-thumb { -webkit-appearance: none; width: ${OC_THUMB_PX}px; height: ${OC_THUMB_PX}px; margin-top: -11px; border-radius: 50%; background: #ffffff; border: 3px solid #141416; box-shadow: 0 2px 0 #141416; }
.lab-oc .pb-oc__range::-moz-range-thumb { width: 28px; height: 28px; border-radius: 50%; background: #ffffff; border: 3px solid #141416; }
.lab-oc__mark { position: absolute; top: 31px; width: 0; height: 0; display: none; pointer-events: none; }
.lab-oc__mark.is-on { display: block; }
.lab-oc__mark::after { content: ''; position: absolute; left: -7px; top: 0; border: 7px solid transparent; border-bottom: 9px solid #141416; border-top: none; }
.lab-oc__mark::before { content: ''; position: absolute; left: -2px; top: 8px; width: 4px; height: 6px; background: #141416; border-radius: 1px; }
.lab-oc__mark.is-on { animation: labMark 0.6s ease-in-out 2; }
@keyframes labMark { 50% { transform: translateY(-4px); } }
.lab-oc__tip { min-height: 24px; line-height: 20px; padding: 2px 8px; font-size: 13px; font-weight: 800; color: #3a3d43; border-radius: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lab-oc__tip.is-nudge { color: #141416; font-size: 15px; font-weight: 900; background: #ffea91; border: 2px solid #141416; }
.lab-oc__tip.is-red { color: #ffffff; background: #c0261b; }
@media (max-height: ${LAB_SHORT_MAX_H}px) { .lab-oc.pb-oc { padding: 4px 12px; } .lab-oc__title b { font-size: 20px; } .lab-oc__rail { height: 36px; } .lab-oc .pb-oc__range { height: 36px; } .lab-oc__mark { top: 28px; } .lab-oc__tip { min-height: 22px; line-height: 18px; } }
@media (max-width: 420px) { .lab-oc__title { font-size: 13px; } .lab-oc__title b { font-size: 20px; } .lab-oc__title .pb-oc__zone { font-size: 12px; } .lab-oc__warn { font-size: 11px; } .lab-oc__tip { font-size: 11.5px; } .lab-oc__tip.is-nudge { font-size: 13.5px; } }
.lab-bar { position: fixed; left: 0; right: 0; bottom: 0; height: 76px; padding: 10px; display: none; align-items: stretch; gap: 8px; background: #1e1f22; border-top: 3px solid #141416; pointer-events: auto; z-index: 20; }
.lab-bar__page { flex: none; display: flex; align-items: center; gap: 6px; color: #ededeb; font-weight: 800; font-size: 12px; }
.lab-bar__page .pb-btn { min-width: 40px; padding: 0 8px; }
.lab-pips { flex: none; display: flex; align-items: center; gap: 5px; padding: 0 4px; }
.lab-pips__n { margin-left: 3px; color: #ededeb; font-size: 13px; font-weight: 900; }
.lab-pip { width: 13px; height: 13px; border-radius: 50%; border: 2.5px solid #55575c; }
.lab-pip.is-full { border-color: #e0a800; background: #e0a800; }
@keyframes labPipFlash { 0%, 40%, 80% { background: #ffa000; border-color: #ffa000; } 20%, 60%, 100% { background: transparent; border-color: #55575c; } }
.lab-pips--flash .lab-pip { animation: labPipFlash 0.72s linear; }
@media (max-width: 420px) {
  .lab-bar__page { gap: 4px; font-size: 11px; }
  .lab-bar__pagetext { max-width: 4.6em; line-height: 1.15; text-align: center; }
  .lab-bar__page .pb-btn { min-width: 34px; padding: 0 6px; }
  .lab-pips { gap: 3px; padding: 0 2px; }
  .lab-pip { width: 11px; height: 11px; }
}
.lab-notice { position: fixed; top: 56px; left: 50%; transform: translateX(-50%); max-width: calc(100% - 24px); padding: 6px 12px; background: #1e1f22; color: #ffd000; font-weight: 800; font-size: 13px; border-radius: 8px; z-index: 125; display: none; text-align: center; }
.lab-track { position: fixed; top: 52px; left: 8px; right: 8px; max-width: 640px; margin: 0 auto; padding: 6px 10px; background: rgba(30, 31, 34, 0.88); color: #ededeb; border-radius: 10px; display: none; flex-direction: column; gap: 4px; z-index: 15; font-size: 13px; font-weight: 800; }
.lab-track__rail { position: relative; height: 10px; margin: 0 8px; background: #55575c; border-radius: 2px; }
.lab-track__end { position: absolute; top: -5px; width: 8px; height: 20px; }
.lab-track__end svg { display: block; width: 8px; height: 20px; }
.lab-track__end.is-l svg { transform: scaleX(-1); }
.lab-track__end.is-l { left: -10px; }
.lab-track__end.is-r { right: -10px; }
.lab-track__row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.lab-track__row > :last-child { flex: 1; text-align: right; }
.lab-track__legend { flex: none; display: flex; align-items: center; gap: 10px; font-size: 12px; }
.lab-key { display: inline-flex; align-items: center; gap: 4px; }
.lab-key svg { width: 14px; height: 14px; }
.lab-key.is-watch { color: #ffd000; }
.lab-key.is-watch svg { width: 16px; height: 12px; }
.lab-key em { font-style: normal; }
@media (max-width: 420px) { .lab-track__legend { gap: 6px; } }
@media (max-width: 340px) { .lab-key.is-watch em { display: none; } }
.lab-track__car { position: absolute; top: -3px; width: 12px; height: 16px; margin-left: -6px; border-radius: 3px; }
.lab-track__car.is-player { background: #2f6bff; }
.lab-track__car.is-enemy { background: #ff5a1f; }
.lab-track__core { display: flex; align-items: center; gap: 8px; min-width: 0; }
.lab-track__hp { flex: 1; height: 10px; background: #55575c; border-radius: 3px; overflow: hidden; }
.lab-track__hp i { display: block; height: 100%; background: #ff5a1f; }
.lab-track__oc { flex: none; white-space: nowrap; }
.lab-ticker { position: fixed; left: 50%; bottom: 32px; transform: translateX(-50%); width: min(420px, calc(100% - 48px)); min-height: 44px; padding: 6px 14px; display: none; align-items: center; justify-content: center; text-align: center; background: #141416; color: #ffffff; font-size: 15px; font-weight: 900; border-radius: 10px; z-index: 16; pointer-events: none; }
@media (max-width: 420px) { .lab-ticker { bottom: calc(48px + env(safe-area-inset-bottom, 0px)); font-size: 14px; } }
.lab-tag { position: fixed; display: none; transform: translate(-50%, -100%); padding: 2px 8px; border-radius: 6px; font-size: 12px; font-weight: 900; color: #fff; white-space: nowrap; z-index: 16; opacity: 0; transition: opacity 0.35s; }
.lab-tag.is-on { opacity: 1; }
.lab-tag.is-player { background: #2f6bff; }
.lab-tag.is-enemy { background: #ff5a1f; }
.lab-watch { position: fixed; display: none; left: 50%; transform: translateX(-50%); max-width: calc(100% - 24px); padding: 4px 12px; border-radius: 8px; background: #1e1f22; color: #ffd000; font-size: 13px; font-weight: 800; white-space: nowrap; z-index: 17; opacity: 0; transition: opacity 0.35s; }
.lab-watch.is-on { opacity: 1; }
.lab-bubble { position: fixed; display: none; transform: translate(-50%, calc(-100% - 10px)); padding: 5px 10px; border-radius: 8px; background: #141416; color: #ededeb; font-size: 12px; font-weight: 800; white-space: nowrap; z-index: 130; }
${goalAnimCss()}
.lab--notext .lab-top__title, .lab--notext .lab-board, .lab--notext .lab-goalcap, .lab--notext .lab-tag, .lab--notext .lab-watch, .lab--notext .lab-key em,
.lab--notext .lab-lock__head, .lab--notext .lab-track__text, .lab--notext .lab-track__core > span:first-child, .lab--notext .lab-track__oc, .lab--notext .lab-oc__head, .lab--notext .lab-oc__tip,
.lab--notext .lab-pips__n, .lab--notext .lab-ticker, .lab--notext .pb-bar__go-word { visibility: hidden !important; }
.lab--notext .lab-top__title .pb-btn { visibility: visible !important; }
.lab-result { position: fixed; left: 0; right: 0; bottom: 0; max-height: 66%; overflow-y: auto; padding: 12px 12px 14px; background: #fffefa; border-top: 3px solid #141416; display: none; flex-direction: column; gap: 8px; pointer-events: auto; z-index: 25; font-size: 13px; }
.lab-result > * { max-width: 960px; width: 100%; margin: 0 auto; }
.lab-result__head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.lab-result__verdict { font-size: 22px; font-weight: 900; color: #8a2f0c; }
.lab-result__verdict.is-ok { color: #0a8f3c; }
.lab-result__stars { display: flex; align-items: center; gap: 8px; }
.lab-result__this { display: inline-flex; align-items: center; gap: 3px; }
.lab-result__n { font-size: 15px; font-weight: 900; }
.lab-result__best { font-size: 12px; font-weight: 800; color: #5a5d63; }
.lab-result__this .lab-lock__ico { width: 15px; height: 17px; color: #55575c; }
.lab-result__this .lab-st.is-on { animation: labStarPop 0.12s ease-out both; }
.lab-result__this .lab-st.is-on path { animation: labStarFill 0.12s ease-out both; animation-delay: inherit; }
@keyframes labStarPop { 0% { transform: scale(0.85); } 70% { transform: scale(1.12); } 100% { transform: scale(1); } }
@keyframes labStarFill { 0% { fill: #ffffff; } 100% { fill: #ffcf24; } }
@media (prefers-reduced-motion: reduce) { .lab-result__this .lab-st.is-on, .lab-result__this .lab-st.is-on path, .lab-oc.is-focus, .lab-oc__mark.is-on { animation: none !important; } }
.lab-result__reads { display: flex; flex-wrap: wrap; gap: 8px; }
.lab-read { padding: 3px 10px; font-size: 15px; font-weight: 900; border: 2px solid #141416; border-radius: 8px; background: #ffffff; }
.lab-advice { display: flex; align-items: center; gap: 12px; min-height: 64px; padding: 8px 12px; background: #ffea91; border: 2.5px solid #141416; border-radius: 10px; }
.lab-advice.is-red { background: #ffd2cc; }
.lab-advice__sketch { flex: none; height: 36px; width: auto; }
.lab-advice__text { font-size: 18px; font-weight: 900; color: #141416; }
@media (max-width: 420px) { .lab-advice__text { font-size: 16px; } .lab-result__verdict { font-size: 19px; } }
.lab-lock { border: 2px solid #9a9ca2; border-radius: 8px; background: #ededeb; padding: 4px 8px; display: flex; flex-direction: column; gap: 2px; }
.lab-lock__head { display: flex; align-items: center; gap: 5px; font-weight: 800; font-size: 12px; color: #55575c; }
.lab-lock__ico { width: 12px; height: 14px; flex: none; }
.lab-lock__row { font-size: 12px; color: #3a3d43; }
.lab-result__btns { display: flex; flex-wrap: wrap; gap: 8px; }
.lab-result__btns .pb-btn { flex: 1 1 30%; min-height: 48px; }
@media (max-width: 420px) { .lab-result__btns .pb-btn--primary { flex-basis: 100%; } }
.lab-result__more summary { cursor: pointer; font-weight: 900; padding: 2px 0; }
.lab-result__cols { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 4px; }
.lab-timeline { list-style: none; display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.lab-timeline .is-end { font-weight: 900; }
.lab-cmp { display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.lab-cmp__title { font-weight: 900; margin-bottom: 2px; }
.lab-cmp__row { display: flex; justify-content: space-between; gap: 6px; }
@media (max-width: 420px) { .lab-result__cols { grid-template-columns: 1fr; } }
`;

const LAB_STYLE_ID = 'lab-styles';
/** Name tags sit just above the player marker; same breakpoint source as the scene's sprites. */
const tagLiftPx = (): number => {
  const h = sideMarkerSize(document.documentElement.clientWidth).player.h;
  return Math.ceil(SIDE_MARKER_GAP_PX + h + 3);
};
const BUBBLE_MS = 1400;

export function createLabHud(
  parent: HostElement,
  options: {
    locale?: Locale;
    actions?: LabHudActions;
    persistLocale?: (l: Locale) => void;
    /** Retest control (`?test=1&labnotext=1` only): hide the tags, legend words and brief; colours and the goal picture stay. */
    noText?: boolean;
    /** Retest control (`?test=1&labswap=1`): rail colours swap — markers follow the cars, not the sides. */
    swap?: boolean;
    /** Retest control (`?test=1&labgoal=frame1|frame2|frame3|none`): freeze a timeline slice or hide the strip. */
    goalVariant?: 'a' | 'frame1' | 'frame2' | 'frame3' | 'none';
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
  // Order board: head (rival + star badge), the wordless goal animation, a short caption over the
  // animation's empty top band, and the star drop-down.
  const boardWrap = make('lab-boardwrap');
  const sub = (host: HTMLElement, tag: string, cls: string): HTMLElement => {
    const el = doc.createElement(tag);
    el.className = cls;
    host.appendChild(el);
    return el;
  };
  const board = sub(boardWrap, 'div', 'lab-board');
  const goal = sub(boardWrap, 'div', 'lab-goal');
  const goalCap = sub(boardWrap, 'div', 'lab-goalcap');
  const starPop = sub(boardWrap, 'div', 'lab-pop');
  // Power panel: head (title, value, zone, red warning), the slider with the suggestion mark, the tip.
  const ocRow = make('pb-oc');
  ocRow.classList.add('lab-oc');
  const ocHead = sub(ocRow, 'div', 'lab-oc__head');
  const ocRail = sub(ocRow, 'div', 'lab-oc__rail');
  const ocRange = doc.createElement('input') as HTMLInputElement;
  ocRange.type = 'range';
  ocRange.className = 'pb-oc__range';
  ocRange.min = '0';
  ocRange.max = String(OVERCLOCK_DETENTS - 1);
  ocRange.step = '1';
  ocRange.value = '0';
  ocRail.appendChild(ocRange);
  const ocMark = sub(ocRail, 'span', 'lab-oc__mark');
  const ocTip = sub(ocRow, 'div', 'lab-oc__tip');
  const bar = make('lab-bar');
  const track = make('lab-track');
  const ticker = make('lab-ticker');
  const result = make('lab-result');
  const noticeEl = make('lab-notice');
  // Clash opening overlays; z-order bubble > banner > tags (see LAB_CSS).
  const tagYou = make('lab-tag is-player');
  const tagRival = make('lab-tag is-enemy');
  const watch = make('lab-watch');
  const bubbleEl = make('lab-bubble');
  let bubbleTimer: ReturnType<typeof setTimeout> | null = null;
  let pipTimer: ReturnType<typeof setTimeout> | null = null;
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
  let starsOpen = false;
  /** Board identity the drop-down belongs to: a new order (or leaving the page) closes it. */
  let starsFor: string | null = null;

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
      el.style.top = `${Math.round(Math.max(at.y - tagLiftPx(), floor))}px`;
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
        : `<button class="pb-btn" type="button" data-act="orders" aria-label="${esc(L.backToOrders)}">◀</button> ${esc(L.clients[s.level.client].name)}`;
    put(top, `<div class="lab-top__title">${title}</div><div class="lab-top__util">${renderLangButton(locale, langOpen)}${renderMuteButton(locale, muted)}</div>`);
    put(langEl, langOpen ? renderLangSheet(locale) : '');
    langEl.className = `pb-lang__sheet${langOpen ? ' pb-lang__sheet--open' : ''}`;
    put(noticeEl, noticeText ? esc(noticeText) : '');
    show(noticeEl, !!noticeText, 'block');

    show(orders, s?.view === 'orders', 'block');
    if (s?.view === 'orders') put(orders, renderOrders(locale, s));

    const build = s?.view === 'build' ? s : null;
    root.className = `${rootClass}${build ? ' pb-hud--prep' : ''}`;
    // the goal panel's frame class rides on the container (frozen timeline slices / reduced-motion)
    goal.className = `lab-goal${options.goalVariant && options.goalVariant.startsWith('frame') ? ` is-${options.goalVariant}` : ''}`;
    put(upright, `<span class="pb-upright__icon" aria-hidden="true"></span><span>${esc(MESSAGES[locale].info.holdUpright)}</span>`);
    if (!build || starsFor !== build.level.id) starsOpen = false;
    starsFor = build ? build.level.id : null;
    show(boardWrap, !!build);
    show(ocRow, !!build);
    show(bar, !!build);
    if (build) {
      const deck = Math.round(build.consoleHeight);
      put(board, renderBoard(locale, build.level, build.best, starsOpen));
      put(goal, renderGoalStrip(locale, build.level, options.goalVariant ?? 'a'));
      put(goalCap, esc(L.goalShort[build.level.win]));
      show(goalCap, options.goalVariant !== 'none', 'block');
      put(starPop, starsOpen ? renderStarPop(locale, build.level, build.best, build.checks) : '');
      starPop.classList.toggle('is-open', starsOpen);
      ocRow.style.bottom = `${deck + LAB_POWER_GAP_PX}px`;
      ocRow.style.height = `${labPowerPx(doc.defaultView?.innerHeight ?? 1000)}px`;
      ocRow.classList.toggle('is-focus', !!build.focus);
      const z = zoneOf(locale, build.overclock);
      put(
        ocHead,
        `<span class="lab-oc__title">${esc(L.overclock)}<b>×${build.overclock.toFixed(2)}</b><span class="pb-oc__zone pb-oc__zone--${z.zone}">${esc(z.text)}</span></span>` +
          `<span class="lab-oc__warn">⚠ ${esc(L.ocWarn)}</span>`,
      );
      const tip = powerTip(locale, build.overclock, build.nudge);
      ocTip.className = `lab-oc__tip${tip.cls ? ` ${tip.cls}` : ''}`;
      put(ocTip, esc(tip.text));
      const mark = build.nudge && build.nudge.steps !== 0 && build.overclock < OVERCLOCK_RED_MIN - 1e-9 ? overclockIndexOf(build.nudge.target) : null;
      ocMark.classList.toggle('is-on', mark !== null);
      if (mark !== null) ocMark.style.left = `calc(${OC_THUMB_PX / 2}px + (100% - ${OC_THUMB_PX}px) * ${(mark / (OVERCLOCK_DETENTS - 1)).toFixed(4)})`;
      const idx = String(overclockIndexOf(build.overclock));
      if (!ocDragging && ocRange.value !== idx) ocRange.value = idx;
      ocRange.setAttribute('aria-label', L.overclock);
      ocRange.setAttribute('aria-valuetext', `×${build.overclock.toFixed(2)} ${z.text}`);
      const pager =
        build.pages > 1
          ? `<div class="lab-bar__page"><button class="pb-btn" type="button" data-act="page" data-arg="-1" aria-label="◀">◀</button><span class="lab-bar__pagetext">${esc(formatMessage(L.binPage, { page: build.page + 1, pages: build.pages }))}</span><button class="pb-btn" type="button" data-act="page" data-arg="1" aria-label="▶">▶</button></div>`
          : build.left === 0
            ? `<div class="lab-bar__page">${esc(L.binEmpty)}</div>`
            : '';
      // Slot pips sit on the launch-button row, left of it: capacity as rings, filled when mounted.
      const cap = labCapacity(build.level);
      const pips = Array.from({ length: cap }, (_, i) => `<span class="lab-pip${i < build.mounted ? ' is-full' : ''}"></span>`).join('');
      put(
        bar,
        `${pager}<div class="lab-pips" role="img" aria-label="${esc(formatMessage(L.slotPips, { n: build.mounted, cap }))}">${pips}<span class="lab-pips__n" aria-hidden="true">${build.mounted}/${cap}</span></div>` +
          `<button class="pb-bar__go" type="button" data-act="launch">▶ <span class="pb-bar__go-word">${esc(L.launch)}</span></button>`,
      );
    }

    const clash = s?.view === 'clash' ? s : null;
    show(track, !!clash);
    if (clash) put(track, renderTrack(locale, clash, options.swap ?? false));
    paintIntro(clash, L.you, L.rival, L.watching);
    const beat = clash?.beat ?? null;
    show(ticker, !!beat);
    put(ticker, beat ? esc(beat) : '');

    show(result, s?.view === 'result');
    if (s?.view === 'result') put(result, renderResult(locale, s));
  };

  // Pointer taps on the canvas (outside .lab-hud's pointer-events:none shell) or Escape close the star drop-down.
  const onDocPointerDown = (ev: Event): void => {
    if (!starsOpen) return;
    const target = ev.target as Node | null;
    if (target && boardWrap.contains(target)) return;
    starsOpen = false;
    paint();
  };
  const onDocKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape' && starsOpen) {
      starsOpen = false;
      paint();
    }
  };
  doc.addEventListener('pointerdown', onDocPointerDown);
  doc.addEventListener('keydown', onDocKeyDown);

  root.addEventListener('click', (ev: Event) => {
    const a = actionOf(ev);
    // any other tap closes the star drop-down
    if (starsOpen && a?.act !== 'stars' && !starPop.contains(ev.target as Node)) {
      starsOpen = false;
      paint();
    }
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
      case 'tune':
        actions.onTune?.();
        break;
      case 'stars':
        starsOpen = !starsOpen;
        paint();
        return;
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
    const thumb = OC_THUMB_PX / 2;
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
    flashPips() {
      const pips = bar.querySelector('.lab-pips');
      if (!pips) return;
      pips.classList.remove('lab-pips--flash');
      void (pips as HTMLElement).offsetWidth; // restart the CSS animation even if it was just on
      pips.classList.add('lab-pips--flash');
      if (pipTimer) clearTimeout(pipTimer);
      pipTimer = setTimeout(() => {
        pips.classList.remove('lab-pips--flash');
        pipTimer = null;
      }, 750);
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
      if (pipTimer) clearTimeout(pipTimer);
      doc.removeEventListener('pointerdown', onDocPointerDown);
      doc.removeEventListener('keydown', onDocKeyDown);
      root.remove();
    },
  };
}

// ---------------------------------------------------------------------------
// Campaign stage HUD (reuses LAB_CSS + StageBriefView with filter/chassis/star-step/rewards)
// ---------------------------------------------------------------------------

export type CampaignPartFilter = 'all' | PartFamily;

export type CampaignStageHudState =
  | {
      readonly view: 'build';
      readonly stage: CampaignStage;
      readonly brief: StageBriefView;
      readonly best: LabStars | undefined;
      readonly save: CampaignSave;
      readonly chassisId: ChassisId;
      readonly loadout: Loadout;
      readonly slotStars: StarMap;
      readonly checks: readonly CampaignRuleCheck[];
      readonly filter: CampaignPartFilter;
      readonly page: number;
      readonly pages: number;
      readonly mounted: number;
      readonly overclock: number;
      readonly consoleHeight: number;
      readonly enemyNewParts: readonly PartId[];
      readonly canLaunch: boolean;
      readonly focus?: boolean;
      readonly conveyorStep?: number;
      readonly conveyorPicks?: readonly PartId[];
    }
  | {
      readonly view: 'clash';
      readonly stage: CampaignStage;
      readonly brief: StageBriefView;
      readonly playerX: number;
      readonly enemyX: number | null;
      readonly coreHp: number | null;
      readonly intro?: { readonly you: LabPoint | null; readonly rival: LabPoint | null } | null;
      readonly overclock?: number;
      readonly beat?: string | null;
      /** Half-rail this clash runs on (`shortTrack` shrinks it). */
      readonly railHalf?: number;
    }
  | {
      readonly view: 'result';
      readonly stage: CampaignStage;
      readonly brief: StageBriefView;
      readonly best: LabStars;
      readonly shot: LabShotView;
      readonly prev: LabShotView | null;
      readonly fail: LabFail | null;
      readonly timeline: readonly LabBeat[];
      readonly overclock: number;
      readonly hasNext: boolean;
      readonly advice: LabAdvice | null;
      readonly settlement?: {
        readonly scrapGained: number;
        readonly prototypeAdded: PrototypeSourceId | null;
        readonly chassisAdded: ChassisId | null;
        readonly phase1CertifiedNow: boolean;
        readonly phase2CertifiedNow: boolean;
        readonly unlockableAdded: PartId | null;
        /** GATE-0 finale: this clear broke the seal and issued the official factory certificate. */
        readonly gateBrokenNow?: boolean;
      } | null;
    };

export interface CampaignStageHudActions {
  onBackToHub?(): void;
  onSetFilter?(filter: CampaignPartFilter): void;
  onSelectChassis?(chassis: ChassisId): void;
  onStepSlotStar?(slot: SlotId): void;
  onPage?(delta: number): void;
  onOverclock?(value: number): void;
  onLaunch?(): void;
  onAgain?(): void;
  onTune?(): void;
  onNext?(): void;
  onToggleMute?(): void;
  onLocaleChange?(locale: Locale): void;
}

export interface CampaignStageHud {
  readonly element: HTMLElement;
  render(state: CampaignStageHudState, muted: boolean): void;
  notice(text: string | null): void;
  flashPips(): void;
  bubble(text: string, x: number, y: number): void;
  setLocale(locale: Locale): void;
  isModalOpen(): boolean;
  reserveHeight(): number;
  topHeight(): number;
  resultHeight(): number;
  dispose(): void;
}

const CMP_STYLE_ID = 'cmp-stage-styles';
const LAB_CTRL_GAP_PX = 4;
const CMP_CSS = `
.cmp-stitle { margin-left: 8px; font-weight: 900; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
[data-role="campaign-stage-hud"] .lab-board__rival { flex: 0 1 auto; }
.cmp-tags { display: inline-flex; flex-wrap: nowrap; align-items: center; gap: 4px; flex: 1 1 auto; min-width: 0; overflow: hidden; }
.cmp-tag { display: inline-block; flex: 0 1 auto; min-width: 0; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 900; border: 1.5px solid #141416; background: #fff7cf; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cmp-tag.is-gatephase {
  flex: 0 0 auto;
  background: #fff1e2;
  border-color: #ff5a1f;
}
.cmp-tag.is-mod { flex: 0 0 auto; background: #ffe0b2; }
.cmp-tag.is-conv { flex: 0 0 auto; background: #dcedc8; }
.cmp-tag.is-new { flex: 0 1 auto; background: #ffd000; }
.cmp-controls {
  position: fixed;
  left: 8px;
  right: 8px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 3px 6px;
  background: rgba(244, 244, 239, 0.95);
  border: 2px solid #141416;
  border-radius: 9px;
  pointer-events: auto;
  z-index: 15;
}
.cmp-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.cmp-pillbtn {
  min-height: 24px;
  padding: 1px 7px;
  border-radius: 7px;
  border: 1.5px solid #141416;
  background: #ffffff;
  font-size: 11px;
  font-weight: 800;
  color: #141416;
  cursor: pointer;
}
.cmp-pillbtn.is-on { background: #141416; color: #ffd000; }
.cmp-pillbtn.is-star { background: #fff2b2; }
.cmp-convline { font-size: 12px; font-weight: 800; color: #141416; }
.cmp-rewards { display: flex; flex-wrap: wrap; gap: 6px; }
.cmp-rew { padding: 4px 10px; border-radius: 8px; border: 2px solid #141416; background: #fff2b2; font-size: 12px; font-weight: 900; }
.cmp-rew.is-cert { width: 100%; background: #dcedc8; }
@media (max-width: 520px) {
  [data-role="campaign-stage-hud"] .lab-board { height: auto; padding-top: 4px; padding-bottom: 4px; }
  [data-role="campaign-stage-hud"] .lab-board__row { flex-wrap: wrap; row-gap: 2px; }
  [data-role="campaign-stage-hud"] .lab-board__quote { font-size: 11px; line-height: 1.25; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  [data-role="campaign-stage-hud"] .lab-goalcap { top: calc(100% - ${LAB_GOAL_H_NARROW}px + 4px); }
  [data-role="campaign-stage-hud"] .lab-pop { top: calc(100% - ${LAB_GOAL_H_NARROW}px - 2px); }
  .cmp-tags { order: 3; flex: 1 1 100%; }
}
@media (max-width: 440px) {
  .cmp-controls { left: 6px; right: 6px; padding: 4px 6px; gap: 4px; }
  .cmp-pillbtn { min-height: 26px; padding: 1px 6px; font-size: 10px; }
  .lab-board__rival { min-width: 0; font-size: 13px; overflow: hidden; }
  .lab-board__rival b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lab-bar .pb-btn--primary { padding: 0 12px; white-space: nowrap; flex: none; }
}
`;

export function renderCampaignStageResult(locale: Locale, s: Extract<CampaignStageHudState, { view: 'result' }>): string {
  const M = MESSAGES[locale];
  const L = M.lab;
  const C = M.campaign;
  const U = M.units;
  const j = s.shot.judgement;
  const slots = labStarSlots(s.brief.stars.length);
  const thisCount = countStars(j.stars, slots);
  const verdict = j.cleared ? L.cleared : s.fail ? L.fail[s.fail] : L.notCleared;
  const stepMs = (i: number): number => LAB_STAR_FILL_MS.first + i * LAB_STAR_FILL_MS.gap;
  const starRow = j.cleared
    ? Array.from({ length: slots }, (_, i) => {
        const delay = j.stars[i] ? ` style="animation-delay:${stepMs(i)}ms"` : '';
        return starSvg(!!j.stars[i], 26, delay);
      }).join('')
    : `${LOCK_SVG}${starSvg(false, 26)}`;
  const bestLabelText = s.brief.stars.length === 0 ? '' : formatMessage(L.bestOf, { n: countStars(s.best ?? NO_STARS, slots), max: slots });
  const head =
    `<div class="lab-result__head"><div class="lab-result__verdict${j.cleared ? ' is-ok' : ''}">${esc(verdict)}</div>` +
    `<div class="lab-result__stars"><span class="lab-result__this">${starRow}</span>` +
    `<span class="lab-result__n">${esc(formatMessage(L.thisOf, { n: thisCount, max: slots }))}</span>` +
    (bestLabelText ? `<span class="lab-result__best">${esc(bestLabelText)}</span>` : '') +
    `</div></div>`;

  const rewParts: string[] = [];
  if (s.settlement) {
    if (s.settlement.scrapGained > 0) rewParts.push(`<span class="cmp-rew">${esc(formatMessage(C.scrapRewardChip, { n: s.settlement.scrapGained }))}</span>`);
    if (s.settlement.prototypeAdded) {
      rewParts.push(`<span class="cmp-rew">${esc(formatMessage(C.protoRewardBanner, { name: C.protoNames[s.settlement.prototypeAdded] }))}</span>`);
    }
    if (s.settlement.chassisAdded) {
      rewParts.push(`<span class="cmp-rew">${esc(formatMessage(C.chassisRewardBanner, { name: M.chassis[s.settlement.chassisAdded].name }))}</span>`);
    }
    if (s.settlement.phase1CertifiedNow) {
      rewParts.push(`<div class="cmp-rew is-cert"><b>${esc(C.phase1CertTitle)}</b> · ${esc(C.phase1CertDesc)}</div>`);
    }
    if (s.settlement.phase2CertifiedNow) {
      rewParts.push(`<div class="cmp-rew is-cert"><b>${esc(C.phase2CertTitle)}</b> · ${esc(C.phase2CertDesc)}</div>`);
    }
    if (s.settlement.unlockableAdded) {
      rewParts.push(`<span class="cmp-rew">${esc(formatMessage(C.unlockableRewardBanner, { name: M.parts[s.settlement.unlockableAdded].name }))}</span>`);
    }
    if (s.settlement.gateBrokenNow) {
      rewParts.push(`<div class="cmp-rew is-cert"><b>${esc(C.gateResultTitle)}</b> · ${esc(C.gateResultDesc)}</div>`);
    }
  }
  const rewHtml = rewParts.length > 0 ? `<div class="cmp-rewards">${rewParts.join('')}</div>` : '';

  const reads =
    `<div class="lab-result__reads"><span class="lab-read">${esc(formatMessage(L.readOc, { v: s.overclock.toFixed(2) }))}</span>` +
    (!j.cleared ? `<span class="lab-read">${esc(s.shot.closest <= 0.15 ? L.atEdge : formatMessage(L.readEdge, { d: s.shot.closest.toFixed(1) }))}</span>` : '') +
    `</div>`;
  const adv = !j.cleared && s.advice ? s.advice : null;
  const advSketch = adv && adv.kind === 'nudge' ? nudgeSketch(adv.nudge) : adv && adv.kind === 'almost' ? nudgeSketch({ steps: 1, target: 0 }) : '';
  const advice = adv ? `<div class="lab-advice${adv.kind === 'red' ? ' is-red' : ''}">${advSketch}<span class="lab-advice__text">${esc(adviceText(locale, adv))}</span></div>` : '';
  const rows = renderBriefStarRows(locale, s.brief, j.cleared ? j.stars : undefined);
  const tune = adviceIsTune(s.advice ?? null);
  const buttons = j.cleared
    ? `<div class="lab-result__btns">` +
      (s.hasNext ? `<button class="pb-btn pb-btn--primary" type="button" data-act="next">${esc(L.next)}</button>` : '') +
      `<button class="pb-btn${s.hasNext ? '' : ' pb-btn--primary'}" type="button" data-act="again">${esc(L.retry)}</button>` +
      `<button class="pb-btn" type="button" data-act="hub">${esc(C.backToHub)}</button></div>`
    : `<div class="lab-result__btns">` +
      (tune
        ? `<button class="pb-btn pb-btn--primary" type="button" data-act="tune">${esc(L.tune)}</button><button class="pb-btn" type="button" data-act="again">${esc(L.again)}</button>`
        : `<button class="pb-btn pb-btn--primary" type="button" data-act="again">${esc(L.again)}</button>`) +
      `<button class="pb-btn" type="button" data-act="hub">${esc(C.backToHub)}</button></div>`;
  const more =
    `<details class="lab-result__more"><summary>${esc(L.timeline)}</summary>` +
    `<div class="lab-result__reads"><span class="lab-read">${esc(formatMessage(L.actualMass, { kg: j.mass }))}</span><span class="lab-read">${esc(formatMessage(L.actualParts, { n: j.parts }))}</span><span class="lab-read">${esc(j.tick !== null ? `${secs(j.tick)}${U.seconds}` : '—')}</span></div>` +
    `<div class="lab-result__cols">${renderBriefTimeline(locale, s.brief, s.timeline, j)}${renderCompare(locale, s.shot, s.prev)}</div></details>`;
  return `${head}${rewHtml}${reads}${advice}${rows}${buttons}${more}`;
}

export function ensureCampaignStageStyles(doc: Document): void {
  if (!doc.getElementById?.(LAB_STYLE_ID)) {
    const s1 = doc.createElement('style');
    s1.id = LAB_STYLE_ID;
    s1.textContent = LAB_CSS;
    doc.head?.appendChild(s1);
  }
  if (!doc.getElementById?.(CMP_STYLE_ID)) {
    const s2 = doc.createElement('style');
    s2.id = CMP_STYLE_ID;
    s2.textContent = CMP_CSS;
    doc.head?.appendChild(s2);
  }
}

export function createCampaignStageHud(
  parent: HostElement,
  options: {
    readonly locale?: Locale;
    readonly actions?: CampaignStageHudActions;
    readonly persistLocale?: (l: Locale) => void;
  } = {},
): CampaignStageHud {
  ensureStyles(parent);
  const doc = parent.ownerDocument;
  ensureCampaignStageStyles(doc);
  const actions = options.actions ?? {};
  const persist = options.persistLocale ?? setSharedLocale;
  let locale: Locale = options.locale ?? getLocale();
  let state: CampaignStageHudState | null = null;
  let muted = false;
  let langOpen = false;
  let starsOpen = false;
  let starsFor: string | null = null;
  let noticeText: string | null = null;

  const root = doc.createElement('div');
  root.className = 'lab-hud';
  root.setAttribute('data-role', 'campaign-stage-hud');
  const make = (cls: string): HTMLElement => {
    const el = doc.createElement('div');
    el.className = cls;
    root.appendChild(el);
    return el;
  };
  const sub = (host: HTMLElement, tag: string, cls: string): HTMLElement => {
    const el = doc.createElement(tag);
    el.className = cls;
    host.appendChild(el);
    return el;
  };
  const top = make('lab-top');
  const boardWrap = make('lab-boardwrap');
  const board = sub(boardWrap, 'div', 'lab-board');
  const goal = sub(boardWrap, 'div', 'lab-goal');
  const goalCap = sub(boardWrap, 'div', 'lab-goalcap');
  const starPop = sub(boardWrap, 'div', 'lab-pop');
  const controls = make('cmp-controls');
  const ocRow = make('pb-oc');
  ocRow.classList.add('lab-oc');
  const ocHead = sub(ocRow, 'div', 'lab-oc__head');
  const ocRail = sub(ocRow, 'div', 'lab-oc__rail');
  const ocRange = doc.createElement('input') as HTMLInputElement;
  ocRange.type = 'range';
  ocRange.className = 'pb-oc__range';
  ocRange.min = '0';
  ocRange.max = String(OVERCLOCK_DETENTS - 1);
  ocRange.step = '1';
  ocRange.value = '0';
  ocRail.appendChild(ocRange);
  sub(ocRail, 'span', 'lab-oc__mark');
  const ocTip = sub(ocRow, 'div', 'lab-oc__tip');
  const bar = make('lab-bar');
  const track = make('lab-track');
  const ticker = make('lab-ticker');
  const result = make('lab-result');
  const noticeEl = make('lab-notice');
  const tagYou = make('lab-tag is-player');
  const tagRival = make('lab-tag is-enemy');
  const watch = make('lab-watch');
  const bubbleEl = make('lab-bubble');
  const upright = make('pb-upright');
  const langEl = make('pb-lang__sheet');

  let bubbleTimer: ReturnType<typeof setTimeout> | null = null;
  let pipTimer: ReturnType<typeof setTimeout> | null = null;
  let ocDragging = false;

  const cache = new WeakMap<HTMLElement, string>();
  const put = (el: HTMLElement, html: string): void => {
    if (cache.get(el) === html) return;
    cache.set(el, html);
    el.innerHTML = html;
  };
  const show = (el: HTMLElement, on: boolean, display = 'flex'): void => {
    el.style.display = on ? display : 'none';
  };

  const renderControlsHtml = (s: Extract<CampaignStageHudState, { view: 'build' }>): string => {
    const M = MESSAGES[locale];
    const C = M.campaign;
    if (s.stage.mode === 'conveyor') {
      const done = (s.conveyorStep ?? 0) >= 2;
      const line = done
        ? C.conveyorReady
        : formatMessage(C.conveyorPrompt, { parts: (s.conveyorPicks ?? []).map((p) => M.parts[p].name).join(' / ') });
      return `<div class="cmp-convline">${esc(line)}</div>`;
    }
    const families: readonly CampaignPartFilter[] = ['all', 'propulsion', 'front', 'core', 'toy'];
    const filterBtns = families
      .map((f) => {
        const lbl = f === 'all' ? C.filterAll : C.filterLabels[f];
        return `<button class="cmp-pillbtn${s.filter === f ? ' is-on' : ''}" type="button" data-act="filter" data-arg="${f}">${esc(lbl)}</button>`;
      })
      .join('');
    const chassisBtns = s.save.chassis
      .map((cid) => `<button class="cmp-pillbtn${s.chassisId === cid ? ' is-on' : ''}" type="button" data-act="chassis" data-arg="${cid}">${esc(M.chassis[cid].name)}</button>`)
      .join('');
    const starBtns = SLOT_IDS.flatMap((slot) => {
      const part = s.loadout[slot];
      const maxStar = part ? (s.save.inventory[part]?.star ?? 1) : 1;
      if (!part || maxStar <= 1) return [];
      const curStar = Math.min(maxStar, s.slotStars[slot] ?? maxStar);
      return [
        `<button class="cmp-pillbtn is-star" type="button" data-act="stepStar" data-arg="${slot}" title="${esc(formatMessage(C.starOverrideHint, { max: maxStar }))}">` +
          `${esc(formatMessage(C.slotStarBtn, { slot: M.slot[slot], star: curStar }))}</button>`,
      ];
    }).join('');
    return `<div class="cmp-row">${filterBtns}</div><div class="cmp-row">${chassisBtns}${starBtns}</div>`;
  };

  const paintIntro = (clash: CampaignStageHudState | null): void => {
    const M = MESSAGES[locale];
    const intro = clash?.view === 'clash' ? (clash.intro ?? null) : null;
    put(watch, esc(M.lab.watching));
    put(tagYou, esc(M.lab.you));
    put(tagRival, esc(M.lab.rival));
    for (const el of [watch, tagYou, tagRival]) el.classList.toggle('is-on', !!intro);
    if (!clash || clash.view !== 'clash') {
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
      el.style.top = `${Math.round(Math.max(at.y - tagLiftPx(), floor))}px`;
      return el.getBoundingClientRect();
    };
    if (!intro) return;
    const a = place(tagYou, intro.you);
    const b = place(tagRival, intro.rival);
    if (a && b && a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top) {
      const [l, r, le, re] = a.left <= b.left ? [a, b, tagYou, tagRival] : [b, a, tagRival, tagYou];
      const shift = Math.ceil((l.right - r.left) / 2) + 3;
      le.style.left = `${Math.round(parseFloat(le.style.left) - shift)}px`;
      re.style.left = `${Math.round(parseFloat(re.style.left) + shift)}px`;
    }
  };

  const paint = (): void => {
    const s = state;
    const M = MESSAGES[locale];
    const L = M.lab;
    const C = M.campaign;
    const title = s
      ? `<button class="pb-btn" type="button" data-act="hub" aria-label="${esc(C.backToHub)}">◀</button><span class="cmp-stitle">${esc(s.brief.id)} · ${esc(s.brief.title)}</span>`
      : '';
    put(top, `<div class="lab-top__title">${title}</div><div class="lab-top__util">${renderLangButton(locale, langOpen)}${renderMuteButton(locale, muted)}</div>`);
    put(langEl, langOpen ? renderLangSheet(locale) : '');
    langEl.className = `pb-lang__sheet${langOpen ? ' pb-lang__sheet--open' : ''}`;
    put(noticeEl, noticeText ? esc(noticeText) : '');
    show(noticeEl, !!noticeText, 'block');

    const build = s?.view === 'build' ? s : null;
    root.className = `lab-hud${build ? ' pb-hud--prep' : ''}`;
    goal.className = build?.brief.win === 'core' ? 'lab-goal is-core' : 'lab-goal';
    put(upright, `<span class="pb-upright__icon" aria-hidden="true"></span><span>${esc(M.info.holdUpright)}</span>`);
    if (!build || starsFor !== build.stage.id) starsOpen = false;
    starsFor = build ? build.stage.id : null;

    show(boardWrap, !!build);
    show(controls, !!build);
    show(ocRow, !!build);
    show(bar, !!build);

    if (build) {
      const deck = Math.round(build.consoleHeight);
      const chips: string[] = [];
      if (build.brief.trackMod) {
        chips.push(`<span class="cmp-tag is-mod" title="${esc(C.trackMods[build.brief.trackMod].desc)}">${esc(C.trackMods[build.brief.trackMod].name)}</span>`);
      }
      if (build.stage.mode === 'conveyor') {
        chips.push(`<span class="cmp-tag is-conv">${esc(formatMessage(C.conveyorPickStep, { step: Math.min(2, (build.conveyorStep ?? 0) + 1) }))}</span>`);
      }
      if (build.enemyNewParts.length > 0) {
        const names = build.enemyNewParts.map((p) => M.parts[p].name).join(' / ');
        chips.push(`<span class="cmp-tag is-new">${esc(formatMessage(C.enemyNewHint, { parts: names }))}</span>`);
      }
      // GATE-0 finale: one short chip names the flow; the red-zone rule lives in `brief.line`
      // (see `stageBriefFromCampaign`) because this chip row is nowrap + ellipsis and would clip it.
      if (build.stage.gatePhases) {
        chips.push(`<span class="cmp-tag is-gatephase">${esc(C.gateFlowChip)}</span>`);
      }
      put(board, renderBriefBoard(locale, build.brief, build.best, starsOpen, chips.join('')));
      put(goal, renderBriefGoalStrip(locale, build.brief.win, 'a'));
      put(goalCap, esc(L.goalShort[build.brief.win]));
      put(starPop, starsOpen ? renderBriefStarPop(locale, build.brief, build.best, build.checks as unknown as readonly LabRuleCheck[]) : '');
      starPop.classList.toggle('is-open', starsOpen);

      const ocH = labPowerPx(doc.defaultView?.innerHeight ?? 1000);
      ocRow.style.bottom = `${deck + LAB_POWER_GAP_PX}px`;
      ocRow.style.height = `${ocH}px`;
      ocRow.classList.toggle('is-focus', !!build.focus);
      const z = zoneOf(locale, build.overclock);
      put(
        ocHead,
        `<span class="lab-oc__title">${esc(L.overclock)}<b>×${build.overclock.toFixed(2)}</b><span class="pb-oc__zone pb-oc__zone--${z.zone}">${esc(z.text)}</span></span>` +
          `<span class="lab-oc__warn">⚠ ${esc(L.ocWarn)}</span>`,
      );
      const ocIdx = String(overclockIndexOf(build.overclock));
      if (!ocDragging && ocRange.value !== ocIdx) ocRange.value = ocIdx;
      ocRange.setAttribute('aria-label', L.overclock);
      ocRange.setAttribute('aria-valuetext', `×${build.overclock.toFixed(2)}`);
      put(ocTip, esc(build.overclock >= OVERCLOCK_RED_MIN ? L.ocRedTip : L.ocTip));

      put(controls, renderControlsHtml(build));
      controls.style.bottom = `${deck + LAB_POWER_GAP_PX + ocH + LAB_CTRL_GAP_PX}px`;

      const pips = Array.from({ length: build.brief.capacity }, (_, i) => `<i class="lab-pip${i < build.mounted ? ' is-full' : ''}"></i>`).join('');
      const hidePager = build.stage.mode === 'conveyor' || build.pages <= 1;
      const pageLabel = formatMessage(L.binPage, { page: build.page + 1, pages: build.pages });
      put(
        bar,
        `<div class="lab-pips" aria-label="${esc(formatMessage(L.slotPips, { n: build.mounted, cap: build.brief.capacity }))}">${pips}<span class="lab-pips__n">${build.mounted}/${build.brief.capacity}</span></div>` +
          `<div class="lab-bar__page"${hidePager ? ' style="visibility:hidden"' : ''}>` +
          `<button class="pb-btn pb-btn--icon" type="button" data-act="prev" aria-label="◀"${hidePager ? ' disabled' : ''}>◀</button>` +
          `<span class="lab-bar__pagetext">${esc(pageLabel)}</span>` +
          `<button class="pb-btn pb-btn--icon" type="button" data-act="nextPage" aria-label="▶"${hidePager ? ' disabled' : ''}>▶</button>` +
          `</div>` +
          `<button class="pb-btn pb-btn--primary" type="button" data-act="launch"${build.canLaunch ? '' : ' disabled'}>${esc(L.launch)}</button>`,
      );
    }

    const clash = s?.view === 'clash' ? s : null;
    show(track, !!clash);
    show(ticker, !!clash && !!clash.beat, 'block');
    if (clash) {
      put(track, renderBriefTrack(locale, clash.brief.win, clash));
      if (clash.beat) put(ticker, esc(clash.beat));
    }
    paintIntro(s);

    const res = s?.view === 'result' ? s : null;
    show(result, !!res);
    if (res) put(result, renderCampaignStageResult(locale, res));
  };

  root.addEventListener('click', (ev) => {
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
        if (!next) {
          paint();
          return;
        }
        locale = next;
        persist(next);
        paint();
        actions.onLocaleChange?.(next);
        break;
      }
      case 'mute':
        actions.onToggleMute?.();
        break;
      case 'stars':
        starsOpen = !starsOpen;
        paint();
        break;
      case 'hub':
        actions.onBackToHub?.();
        break;
      case 'filter':
        if (a.arg) actions.onSetFilter?.(a.arg as CampaignPartFilter);
        break;
      case 'chassis':
        if (a.arg) actions.onSelectChassis?.(a.arg as ChassisId);
        break;
      case 'stepStar':
        if (a.arg) actions.onStepSlotStar?.(a.arg as SlotId);
        break;
      case 'prev':
        actions.onPage?.(-1);
        break;
      case 'nextPage':
        actions.onPage?.(1);
        break;
      case 'launch':
        actions.onLaunch?.();
        break;
      case 'again':
        actions.onAgain?.();
        break;
      case 'tune':
        actions.onTune?.();
        break;
      case 'next':
        actions.onNext?.();
        break;
    }
  });

  const onDocPointerDown = (e: PointerEvent): void => {
    if (!starsOpen) return;
    const t = e.target as Element | null;
    if (t?.closest('[data-act="stars"], .lab-pop')) return;
    starsOpen = false;
    paint();
  };
  const onDocKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    if (langOpen) {
      langOpen = false;
      paint();
    } else if (starsOpen) {
      starsOpen = false;
      paint();
    }
  };
  doc.addEventListener('pointerdown', onDocPointerDown);
  doc.addEventListener('keydown', onDocKeyDown);

  let ocPointer: number | null = null;
  const ocFromPointer = (e: PointerEvent): void => {
    const box = ocRange.getBoundingClientRect();
    const thumb = OC_THUMB_PX / 2;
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
    flashPips() {
      const pips = bar.querySelector('.lab-pips');
      if (!pips) return;
      pips.classList.remove('lab-pips--flash');
      void (pips as HTMLElement).offsetWidth;
      pips.classList.add('lab-pips--flash');
      if (pipTimer) clearTimeout(pipTimer);
      pipTimer = setTimeout(() => {
        pips.classList.remove('lab-pips--flash');
        pipTimer = null;
      }, 750);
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
    reserveHeight: () => {
      if (state?.view !== 'build') return 0;
      const ocH = height(ocRow) || labPowerPx(doc.defaultView?.innerHeight ?? 1000);
      const ctrlH = height(controls) || 64;
      return LAB_POWER_GAP_PX + ocH + LAB_CTRL_GAP_PX + ctrlH + 2;
    },
    topHeight: () => height(top) + (track.style.display === 'none' ? 0 : height(track) + 4),
    resultHeight: () => height(result),
    dispose() {
      if (bubbleTimer) clearTimeout(bubbleTimer);
      if (pipTimer) clearTimeout(pipTimer);
      doc.removeEventListener('pointerdown', onDocPointerDown);
      doc.removeEventListener('keydown', onDocKeyDown);
      root.remove();
    },
  };
}
