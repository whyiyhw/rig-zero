/**
 * FIELD NOTES: the sheet behind the menu's "Field notes" entry - how a round is won, the four
 * tricks and what each fears, the synergy counters, the knob's zones, the bounty, and losing.
 *
 * Every rule-shaped number and pairing is read from core (the knob constants, the bounty rounds,
 * the integrity cells, the counter table, the threat lines), so the notes cannot drift from the
 * rules. Same shell as the release notes: opens only when asked, redraws in place on a language
 * switch, closes by its button or by a tap outside the card.
 */

import { BOUNTY_LAST_ROUND, BOUNTY_OPEN_ROUND, INTEGRITY_CELLS } from '@core/draft';
import { THREAT_CLASSES } from '@core/guidance';
import { formatMessage, MESSAGES, type Locale } from '@core/i18n';
import { OVERCLOCK_BLUE_MAX, OVERCLOCK_RED_MIN, OVERCLOCK_YELLOW_MIN } from '@core/parts';
import { COUNTER_TABLE } from '@core/synergy';
import { SYNERGY_IDS, type SynergyId } from '@core/clashTypes';
import { actionOf, ensureStyles, esc, type HostElement } from './uiKit';

export interface StrategyModal {
  open(): void;
  close(): void;
  isOpen(): boolean;
  setLocale(locale: Locale): void;
  readonly element: HostElement;
}

export interface StrategyOptions {
  readonly locale: Locale;
  readonly onClose?: () => void;
}

const knob = (n: number): string => n.toFixed(2);

const section = (key: string, title: string, lines: readonly string[]): string =>
  `<section class="pb-guide" data-section="${key}"><div class="pb-section">${esc(title)}</div>` +
  `<ul class="pb-guide__list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></section>`;

/** The sheet's markup, in one language; pure, so tests read it without a DOM. */
export function renderStrategyHtml(locale: Locale): string {
  const M = MESSAGES[locale];
  const S = M.strategy;
  const tricks = THREAT_CLASSES.map((c) =>
    formatMessage(S.trickRow, { name: M.threat.name[c], what: M.brief.threat[c], counter: M.threat.counter[c] }),
  );
  const quote = (id: SynergyId): string => formatMessage(S.cycleName, { n: M.synergy[id].name });
  const cycle = SYNERGY_IDS.map((a) => formatMessage(S.cycleRow, { a: quote(a), b: COUNTER_TABLE[a].map(quote).join(S.listSep) }));
  const knobLines = S.knobLines.map((l) =>
    formatMessage(l, { blue: knob(OVERCLOCK_BLUE_MAX), yellow: knob(OVERCLOCK_YELLOW_MIN), red: knob(OVERCLOCK_RED_MIN) }),
  );
  const bountyLines = S.bountyLines.map((l) =>
    formatMessage(l, { from: BOUNTY_OPEN_ROUND, to: BOUNTY_LAST_ROUND, reward: M.bounty.reward }),
  );
  const loseLines = S.loseLines.map((l) => formatMessage(l, { cells: INTEGRITY_CELLS }));
  return (
    `<div class="pb-modal__card pb-modal__card--rel" role="dialog" aria-modal="true" aria-label="${esc(S.title)}">` +
    `<div class="pb-modal__head"><div><div class="pb-modal__title">${esc(S.title)}</div><div class="pb-modal__sub">${esc(S.subtitle)}</div></div>` +
    `<button class="pb-btn" type="button" data-act="close">${esc(S.close)}</button></div>` +
    section('win', S.winTitle, S.winLines) +
    section('tricks', S.trickTitle, tricks) +
    section('cycle', S.cycleTitle, [...cycle, S.cycleNote]) +
    section('knob', S.knobTitle, knobLines) +
    section('bounty', S.bountyTitle, bountyLines) +
    section('lose', S.loseTitle, loseLines) +
    `</div>`
  );
}

export function createStrategyModal(parent: HostElement, options: StrategyOptions): StrategyModal {
  ensureStyles(parent);
  const el = parent.ownerDocument.createElement('div');
  el.setAttribute('data-role', 'strategy');
  let locale = options.locale;
  let open = false;
  let lastHtml = '';
  const paint = (): void => {
    el.className = `pb-modal pb-modal--rel${open ? ' pb-modal--open' : ''}`;
    if (!open) {
      lastHtml = '';
      return;
    }
    const html = renderStrategyHtml(locale);
    if (html !== lastHtml) {
      lastHtml = html;
      el.innerHTML = html;
    }
  };
  const close = (): void => {
    if (!open) return;
    open = false;
    paint();
    options.onClose?.();
  };
  el.addEventListener('click', (ev: Event) => {
    const a = actionOf(ev);
    if (a?.act === 'close' || (!a && ev.target === el)) {
      ev.stopPropagation?.();
      close();
    }
  });
  parent.appendChild(el);
  paint();
  return {
    open() {
      open = true;
      paint();
    },
    close,
    isOpen: () => open,
    setLocale(next) {
      locale = next;
      paint();
    },
    element: el,
  };
}
