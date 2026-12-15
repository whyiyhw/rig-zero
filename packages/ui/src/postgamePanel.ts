/**
 * After-the-run block of the certificate (v0.3): what this run unlocked, the daily result with its
 * server verdict, the play-again button (with the overload level) and the daily board.
 *
 * Pure markup builders; every label comes from `MESSAGES[locale].postgame`. Buttons carry
 * `data-act` / `data-arg`; the certificate modal forwards them to the entry:
 *
 *   again <level>   start a free run at that level        olpick <level>  choose the level
 *   daily           start (again) today's challenge       share / board   daily result actions
 */

import type { DailyResultStatus, PostgameView } from '@core/contracts';
import type { RunReportAnswer } from './statsClient';
import { formatMessage, MESSAGES, type Locale } from '@core/i18n';
import { overloadRuleOf } from '@core/overload';
import { STAGE_CLEARED } from '@core/daily';
import { diagnoseDefeat, threatClassOf, type DefeatDiagnosis } from '@core/guidance';
import type { MachineBuild, WinReason } from '@core/clashTypes';
import { esc } from './uiKit';

/** What went wrong and what fought it; enemy null = the junk wall (no trick class to name). */
export interface DefeatInput {
  readonly reason: WinReason | null;
  readonly build: MachineBuild;
  readonly enemy: MachineBuild | null;
  /** The lost round was the round-1 wall; omitted = "no foe known means the wall" (the bench knows the foe). */
  readonly wall?: boolean;
}

export function defeatDiagnosisOf(input: DefeatInput): DefeatDiagnosis | null {
  return input.reason ? diagnoseDefeat(input.reason, input.build, input.enemy, input.wall ?? input.enemy === null) : null;
}

/**
 * The verdict event that actually ended the round. `extra` rides on the same row (the repair
 * bench's fold/expand button), so the block never grows a line just to carry a control.
 */
export function renderDefeatCause(d: DefeatDiagnosis, locale: Locale, extra = '', cls = 'pb-diag__cause'): string {
  const R = MESSAGES[locale].repair;
  return (
    `<div class="${cls}" data-role="diagnosis-cause" data-cause="${d.cause}">` +
    `<span>${esc(formatMessage(R.causeLine, { title: R.fixTitle, cause: R.cause[d.cause] }))}</span>${extra}</div>`
  );
}

/** The one trade-off worth trying: a category of tuning, never a part name and never a promise. */
export function renderDefeatTip(d: DefeatDiagnosis, locale: Locale, cls = 'pb-diag__tip'): string {
  const R = MESSAGES[locale].repair;
  const axis = R.axis[d.axis];
  return `<div class="${cls}" data-role="diagnosis-tip" data-axis="${d.axis}">${esc(formatMessage(R.tradeoff, { tip: axis.tip, cost: axis.cost }))}</div>`;
}

/** What trick the opponent leaned on, and what that trick fears: one line of background, never the cause. */
export function renderDefeatBackground(d: DefeatDiagnosis, locale: Locale, cls = 'pb-diag__bg'): string {
  const cls4 = threatClassOf(d.threat);
  if (!cls4) return '';
  const R = MESSAGES[locale].repair;
  const T = MESSAGES[locale].threat;
  return `<div class="${cls}" data-role="diagnosis-bg" data-threat="${cls4}">${esc(formatMessage(R.background, { name: T.name[cls4], counter: T.counter[cls4] }))}</div>`;
}

/**
 * The full diagnosis block (repair bench, first defeat of a run): the verdict event that actually
 * ended the round, one trade-off worth trying, and - as a single line of background, never as the
 * cause - what trick the opponent leaned on and what that trick fears. The knob note rides that
 * same last line, so the block stays three lines tall inside the prep strip's budget.
 */
export function renderDefeatDiagnosis(input: DefeatInput, locale: Locale, extra = ''): string {
  const d = defeatDiagnosisOf(input);
  if (!d) return '';
  const R = MESSAGES[locale].repair;
  const T = MESSAGES[locale].threat;
  const cls = threatClassOf(d.threat);
  // Both notes ride one line: the strip is budgeted for three lines, never four.
  const notes = [
    cls ? formatMessage(R.background, { name: T.name[cls], counter: T.counter[cls] }) : '',
    d.hot ? R.hotNote : '',
  ].filter(Boolean);
  const noteLine = notes.length > 0 ? `<div class="pb-diag__bg" data-role="diagnosis-bg"${cls ? ` data-threat="${cls}"` : ''}>${esc(notes.join(' · '))}</div>` : '';
  return (
    `<div class="pb-diag pb-diag--full" data-axis="${d.axis}" data-cause="${d.cause}">` +
    renderDefeatCause(d, locale, extra) +
    renderDefeatTip(d, locale) +
    noteLine +
    `</div>`
  );
}

/** Later repairs in the same run fold to one quiet line; the toggle opens the full block again. */
export function renderDefeatHint(input: DefeatInput, locale: Locale, toggle = ''): string {
  const d = defeatDiagnosisOf(input);
  if (!d) return '';
  const R = MESSAGES[locale].repair;
  return (
    `<div class="pb-diag pb-diag--hint" data-role="diagnosis-hint" data-axis="${d.axis}" data-cause="${d.cause}">` +
    `<span>${esc(formatMessage(R.again, { cause: R.cause[d.cause] }))}</span>${toggle}</div>`
  );
}

/**
 * Settlement (scrap certificate): the cause, the trade-off and - when the run named an opponent -
 * the trick it leaned on, plus the knob warning. No fold state: this page is read once.
 */
export function renderDefeatSummary(input: DefeatInput, locale: Locale): string {
  const d = defeatDiagnosisOf(input);
  if (!d) return '';
  const R = MESSAGES[locale].repair;
  return (
    `<div class="pb-diag pb-diag--summary" data-axis="${d.axis}" data-cause="${d.cause}" data-role="defeat-summary">` +
    renderDefeatCause(d, locale, '', 'pb-note pb-diag__cause') +
    renderDefeatTip(d, locale, 'pb-note pb-diag__tip') +
    renderDefeatBackground(d, locale, 'pb-note pb-diag__bg') +
    (d.hot ? `<div class="pb-note pb-diag__bg" data-role="diagnosis-hot">${esc(R.hotNote)}</div>` : '') +
    `</div>`
  );
}

const SHARE_STATE_LABEL = (locale: Locale, pg: PostgameView): string => {
  const P = MESSAGES[locale].postgame;
  if (pg.share === 'copied') return P.shareCopied;
  if (pg.share === 'shared') return P.shareDone;
  if (pg.share === 'failed') return P.shareFailed;
  return P.share;
};

export function stageText(locale: Locale, stage: number): string {
  const P = MESSAGES[locale].postgame;
  return stage >= STAGE_CLEARED ? P.stageCleared : formatMessage(P.stageReached, { n: stage });
}

/** Unlock lines ("Overload 2 unlocked!", "New part unlocked: ..."). Empty when nothing new. */
export function renderUnlocks(pg: PostgameView, locale: Locale): string {
  const M = MESSAGES[locale];
  const P = M.postgame;
  const lines: string[] = [];
  if (pg.newOverload !== null) lines.push(`<span data-unlock="overload">🔓 ${esc(formatMessage(P.newOverload, { n: pg.newOverload }))}</span>`);
  for (const part of pg.newParts) lines.push(`<span data-unlock="part" data-part="${esc(part)}">🔓 ${esc(formatMessage(P.newPart, { part: M.parts[part].name }))}</span>`);
  if (lines.length === 0) return '';
  if (pg.newParts.length > 0) lines.push(`<small>${esc(P.newPartNote)}</small>`);
  return `<div class="pb-pg__unlock" role="status">${lines.join('')}</div>`;
}

function statusLine(pg: PostgameView, locale: Locale): string {
  const P = MESSAGES[locale].postgame;
  const d = pg.daily;
  if (!d) return '';
  const text =
    d.status === 'first'
      ? P.first
      : d.status === 'ranked'
        ? // "ahead of 0%" reads as a put-down: below 1% the card cheers instead
          d.percentile !== undefined && d.percentile > 0
          ? formatMessage(P.beat, { p: d.percentile })
          : P.keepGoing
        : d.status === 'sending'
          ? P.sending
          : d.status === 'offline'
            ? P.offline
            : P.unverified;
  return text ? `<div class="pb-pg__status" data-status="${d.status}" aria-live="polite">${esc(text)}</div>` : '';
}

/** Daily result card: day, per-round grid, rounds + J, and what the server made of it. */
export function renderDailyResult(pg: PostgameView, locale: Locale): string {
  const P = MESSAGES[locale].postgame;
  const d = pg.daily;
  if (pg.mode !== 'daily' || !d) return '';
  const stage = d.cleared >= 6 ? P.dailyCleared : formatMessage(P.dailyStage, { n: d.cleared });
  return (
    `<div class="pb-pg__daily" data-role="daily-result">` +
    `<div class="pb-pg__dtitle">${esc(formatMessage(P.dailyTitle, { day: d.day }))}</div>` +
    `<div class="pb-pg__rule">${esc(P.dailyNote)}</div>` +
    `<div class="pb-pg__grid" aria-hidden="true">${esc(d.grid)}</div>` +
    `<div class="pb-pg__score">${esc(stage)} · <span data-j="${d.j}">${d.j} J</span></div>` +
    statusLine(pg, locale) +
    `</div>`
  );
}

function renderBoard(pg: PostgameView, locale: Locale): string {
  const P = MESSAGES[locale].postgame;
  const b = pg.board;
  if (!b) return '';
  if (b.status === 'loading') return `<div class="pb-pg__board" data-role="board" data-status="loading">${esc(P.boardLoading)}</div>`;
  if (b.status === 'offline') return `<div class="pb-pg__board" data-role="board" data-status="offline">${esc(P.boardOffline)}</div>`;
  const rows = b.rows
    .map(
      (r) =>
        `<div class="pb-pg__row${r.me ? ' is-me' : ''}" data-rank="${r.rank}"><b>${r.rank}</b><span>${esc(r.name)}${r.me ? ` · ${esc(P.boardYou)}` : ''}</span>` +
        `<span>${esc(stageText(locale, r.stage))}</span><span>${r.j} J</span></div>`,
    )
    .join('');
  const head = `<div class="pb-section">${esc(P.board)} · ${esc(formatMessage(P.boardTotal, { n: b.total }))}</div>`;
  // My place: the rank when I am on the shown rows, the share of the field when it says something,
  // otherwise a nudge (never "ahead of 0%").
  const myRow = b.rows.find((r) => r.me);
  const mineText = myRow
    ? formatMessage(P.boardMineRank, { n: myRow.rank })
    : b.percentile !== undefined && b.percentile > 0
      ? formatMessage(P.boardMine, { p: b.percentile })
      : P.keepGoing;
  const mine = `<div class="pb-pg__status" data-role="board-mine">${esc(mineText)}</div>`;
  return `<div class="pb-pg__board" data-role="board" data-status="ready">${head}${rows || `<div class="pb-note">${esc(P.boardEmpty)}</div>`}${mine}</div>`;
}

/** Level chips 0..unlocked with the chosen level's rule (free play; hidden while only the plain run is open). */
export function renderLevelPicker(pg: PostgameView, locale: Locale): string {
  const P = MESSAGES[locale].postgame;
  if (pg.unlocked <= 0) return '';
  const chips = Array.from({ length: pg.unlocked + 1 }, (_, l) => {
    const label = l === 0 ? P.levelPlain : String(l);
    return `<button class="pb-pg__lv${l === pg.pick ? ' is-on' : ''}" type="button" data-act="olpick" data-arg="${l}" aria-pressed="${l === pg.pick}">${esc(label)}</button>`;
  }).join('');
  const rule = overloadRuleOf(pg.pick);
  const ruleLine = rule
    ? `<div class="pb-pg__rule" data-role="level-rule">${esc(formatMessage(P.ruleLine, { n: pg.pick, rule: P.rules[rule] }))}${pg.pick > 1 ? ` · ${esc(P.rulesUpTo)}` : ''}</div>`
    : '';
  return `<div class="pb-pg__levels" role="group" aria-label="${esc(P.levelLabel)}"><span>${esc(P.levelLabel)}</span>${chips}</div>${ruleLine}`;
}

/** The endless leg's own lines (free mode only): how far this ride went and the local best. */
export function renderEndlessResult(pg: PostgameView, locale: Locale): string {
  const P = MESSAGES[locale].postgame;
  const e = pg.endless;
  if (!e) return '';
  const lines = [
    e.topped ? `<span data-endless="top">${esc(P.endlessTopped)}</span>` : `<span data-endless="reached">${esc(formatMessage(P.endlessReached, { n: e.round }))}</span>`,
    e.newBest ? `<span data-endless="newbest">${esc(P.endlessNewBest)}</span>` : '',
    `<span data-endless="best">${esc(formatMessage(P.endlessBest, { n: e.best }))}</span>`,
  ].filter(Boolean);
  return `<div class="pb-pg__endless" data-role="endless-result">${lines.join('')}</div>`;
}

/** The action rows: free play = level picker + play again + today's challenge; daily = share + board + again. */
export function renderPostgameActions(pg: PostgameView, locale: Locale): string {
  const P = MESSAGES[locale].postgame;
  const againLabel = pg.pick > 0 ? formatMessage(P.againLevel, { n: pg.pick }) : P.again;
  if (pg.mode === 'daily') {
    return (
      `<div class="pb-row"><button class="pb-btn pb-btn--primary" type="button" data-act="share" data-share="${pg.share ?? 'idle'}">${esc(SHARE_STATE_LABEL(locale, pg))}</button>` +
      `<button class="pb-btn" type="button" data-act="board" aria-expanded="${!!pg.board}">${esc(pg.board ? P.close : P.board)}</button></div>` +
      renderBoard(pg, locale) +
      `<div class="pb-row"><button class="pb-btn" type="button" data-act="daily">${esc(P.dailyAgain)}</button>` +
      `<button class="pb-btn" type="button" data-act="again" data-arg="${pg.pick}">${esc(P.backFree)}</button></div>`
    );
  }
  // Before the first level is open (a first run that fell short), today's challenge stands next to
  // "play again" as a second main button: it is the other thing to do right now.
  const dailyClass = pg.unlocked === 0 ? 'pb-btn pb-btn--primary pb-btn--daily' : 'pb-btn';
  // The endless leg just ended: back to the plain ladder loop.
  if (pg.endless) {
    return (
      renderEndlessResult(pg, locale) +
      renderLevelPicker(pg, locale) +
      `<div class="pb-row"><button class="pb-btn pb-btn--primary" type="button" data-act="again" data-arg="${pg.pick}">${esc(againLabel)}</button>` +
      `<button class="${dailyClass}" type="button" data-act="daily">${esc(P.daily)}</button></div>`
    );
  }
  // A story clear keeps the machine on the field: the endless ladder is the primary next step.
  if (pg.endlessReady) {
    return (
      renderLevelPicker(pg, locale) +
      `<div class="pb-row"><button class="pb-btn pb-btn--primary" type="button" data-act="endless" data-role="endless-go">${esc(P.endlessGo)}</button>` +
      `<button class="pb-btn" type="button" data-act="again" data-arg="${pg.pick}">${esc(againLabel)}</button></div>` +
      `<div class="pb-row"><button class="${dailyClass}" type="button" data-act="daily">${esc(P.daily)}</button></div>`
    );
  }
  return (
    renderLevelPicker(pg, locale) +
    `<div class="pb-row"><button class="pb-btn pb-btn--primary" type="button" data-act="again" data-arg="${pg.pick}">${esc(againLabel)}</button>` +
    `<button class="${dailyClass}" type="button" data-act="daily">${esc(P.daily)}</button></div>`
  );
}

/** Everything above the certificate body. */
export function renderPostgame(pg: PostgameView, locale: Locale): string {
  return `<div class="pb-pg" data-role="postgame" data-mode="${pg.mode}">${renderUnlocks(pg, locale)}${renderDailyResult(pg, locale)}${renderPostgameActions(pg, locale)}</div>`;
}

/**
 * What the board made of a daily run's `end` report; anything unexpected reads as "not sent", never
 * as an error. A verified run shows the server's J and standing even when it did not (re)enter the
 * board (`ranked: false` with `duplicate_log` / `network_cap`): the labels say "ahead of X%", never
 * "on the board". The daily write cap (`daily_cap`) is quiet: the run simply did not count.
 */
export function dailyStatusOf(a: RunReportAnswer | null): { status: DailyResultStatus; j?: number; percentile?: number } {
  if (!a) return { status: 'offline' };
  if (!a.ok) return { status: a.error === 'daily_cap' ? 'unverified' : 'offline' };
  if (!a.verified) return { status: 'unverified' };
  const j = typeof a.j === 'number' ? a.j : undefined;
  if (a.players === 0) return { status: 'first', j };
  if (typeof a.percentile === 'number') return { status: 'ranked', j, percentile: a.percentile };
  return { status: 'unverified', j };
}
