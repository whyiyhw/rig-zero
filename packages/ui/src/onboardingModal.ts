/**
 * HOW TO PLAY: the three-screen explainer (design settled 2026-12-07 with the air codex).
 *
 * It opens once, on the very first prep page of a machine that has never read it, and after that
 * only from the menu's entry - a missed spotlight is never a lost rule. Three screens, one idea
 * each: the core loop, the integrity cells (a loss opens the repair bench, it does not end the run),
 * and reading the foe before tuning. Every word comes from `MESSAGES[locale].onboarding`; nothing
 * covers the codex, the ladder or the board, because none of them is this run.
 *
 * It is docked between the top bar and the machine, not laid over the page: the rig a player is
 * about to build, the belt, and the start button all stay visible and open to taps, so a first run
 * gains no new required click (there is no backdrop to hit and no launch key to press); Skip and ✕
 * fold it away at any point. The panel only takes the taps that land on itself.
 */

import { formatMessage, MESSAGES, type Locale } from '@core/i18n';
import { INTEGRITY_CELLS } from '@core/draft';
import { ROUND_COUNT } from '@core/parts';
import { actionOf, ensureStyles, esc, type HostElement } from './uiKit';

export type TourEnd = 'skip' | 'done';

export interface OnboardingModal {
  open(): void;
  /** The player closed it (✕, Skip, the last screen's button): the HUD records it as read. */
  close(): void;
  /** Taken off screen without a decision (the page turned to battle, the HUD was torn down). */
  hide(): void;
  isOpen(): boolean;
  setLocale(locale: Locale): void;
  /** Screen currently shown, 1-based (for tests and e2e). */
  step(): number;
  readonly element: HostElement;
}

export interface OnboardingOptions {
  readonly locale: Locale;
  /** Called once on every close, with how it ended; the HUD records it as read either way. */
  readonly onClose?: (how: TourEnd) => void;
}

/** Screens of the tour, in reading order (`MESSAGES[locale].onboarding.screens`). */
export const TOUR_SCREENS = 3;

export function onboardingStepText(locale: Locale, step: number): string {
  return formatMessage(MESSAGES[locale].onboarding.step, { n: step, total: TOUR_SCREENS });
}

export function renderOnboardingHtml(locale: Locale, step: number): string {
  const O = MESSAGES[locale].onboarding;
  const i = Math.min(TOUR_SCREENS, Math.max(1, Math.trunc(step) || 1)) - 1;
  const screen = O.screens[i];
  // the integrity screens quote the real numbers (cells from the draft rules, rounds from the run
  // length), never a literal typed into the text: changing the rules moves the words with it
  const lines = screen.lines.map((line) => formatMessage(line, { cells: INTEGRITY_CELLS, rounds: ROUND_COUNT }));
  const dots = O.screens
    .map((_, n) => `<span class="pb-tour__dot${n === i ? ' is-on' : ''}" data-screen="${n + 1}" aria-hidden="true"></span>`)
    .join('');
  const last = i + 1 === TOUR_SCREENS;
  return (
    `<div class="pb-tour__card" role="dialog" aria-label="${esc(O.title)}" data-screen="${i + 1}">` +
    `<div class="pb-tour__head"><div class="pb-tour__heading">` +
    `<div class="pb-tour__name">${esc(O.title)}</div>` +
    `<div class="pb-tour__step">${esc(O.subtitle)} · ${esc(onboardingStepText(locale, i + 1))}</div>` +
    `</div><button class="pb-btn pb-tour__close" type="button" data-act="tourSkip" aria-label="${esc(O.skip)}" title="${esc(O.skip)}">✕</button></div>` +
    `<div class="pb-tour__body" data-role="tour-screen">` +
    `<div class="pb-tour__title">${esc(screen.title)}</div>` +
    `<ol class="pb-tour__lines">${lines.map((line) => `<li>${esc(line)}</li>`).join('')}</ol>` +
    `</div>` +
    `<div class="pb-tour__foot">` +
    `<div class="pb-tour__dots">${dots}</div>` +
    `<div class="pb-tour__actions">` +
    `<button class="pb-btn pb-tour__btn${i > 0 ? '' : ' pb-btn--ghost'}" type="button" data-act="${i > 0 ? 'tourBack' : 'tourSkip'}" data-role="tour-skip">${esc(i > 0 ? O.back : O.skip)}</button>` +
    `<button class="pb-btn pb-btn--primary pb-tour__btn" type="button" data-act="tourNext" data-role="tour-next">${esc(last ? O.done : O.next)}</button>` +
    `</div></div>` +
    `</div>`
  );
}

export function createOnboardingModal(parent: HostElement, options: OnboardingOptions): OnboardingModal {
  ensureStyles(parent);
  const el = parent.ownerDocument.createElement('div');
  el.setAttribute('data-role', 'onboarding');
  let locale = options.locale;
  let open = false;
  let current = 1;
  let lastHtml = '';
  /** Skip / ✕ = skip; the last screen's primary button = done. */
  let ended: TourEnd = 'skip';

  const paint = (): void => {
    el.className = `pb-tour${open ? ' pb-tour--open' : ''}`;
    if (!open) {
      lastHtml = '';
      return;
    }
    const html = renderOnboardingHtml(locale, current);
    if (html !== lastHtml) {
      lastHtml = html;
      el.innerHTML = html;
    }
  };

  const hide = (): void => {
    if (!open) return;
    open = false;
    paint();
  };

  const close = (): void => {
    if (!open) return;
    hide();
    options.onClose?.(ended);
  };

  el.addEventListener('click', (ev: Event) => {
    const a = actionOf(ev);
    if (!a) return;
    switch (a.act) {
      case 'tourNext':
        if (current >= TOUR_SCREENS) {
          ended = 'done';
          close();
        } else {
          current += 1;
          paint();
        }
        break;
      case 'tourBack':
        current = Math.max(1, current - 1);
        paint();
        break;
      case 'tourSkip':
        ended = 'skip';
        close();
        break;
    }
  });
  parent.appendChild(el);
  paint();

  return {
    open() {
      open = true;
      current = 1;
      ended = 'skip';
      paint();
    },
    close,
    hide,
    isOpen: () => open,
    step: () => current,
    setLocale(next) {
      locale = next;
      paint();
    },
    element: el,
  };
}
