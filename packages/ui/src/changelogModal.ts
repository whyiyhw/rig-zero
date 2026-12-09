/**
 * RELEASE NOTES: the sheet behind the menu's entry (the version line itself is drawn by the HUD,
 * at the bottom of the menu panel).
 *
 * A small trust fixture that stays out of the way: the sheet opens only when asked, never on its
 * own, and lists the running version and the releases before it - a date and a few things a player
 * notices per entry. File names, tickets and commits never appear here; that record lives in the
 * repository changelog. Structure follows the codex modal: string-rendered, redrawn in place on a
 * language switch, closed by its button or by a tap outside the card.
 */

import { formatMessage, MESSAGES, type Locale } from '@core/i18n';
import { RELEASES, type Release, type ReleaseId } from '@core/version';
import { actionOf, ensureStyles, esc, type HostElement } from './uiKit';

export interface ChangelogModal {
  open(): void;
  close(): void;
  isOpen(): boolean;
  setLocale(locale: Locale): void;
  readonly element: HostElement;
}

export interface ChangelogOptions {
  readonly locale: Locale;
  readonly onClose?: () => void;
}

/** One entry of the sheet: version, date, the "current" tag when it is the running one, its notes. */
export function renderRelease(release: Release, current: boolean, locale: Locale): string {
  const C = MESSAGES[locale].changelog;
  const notes = C.releases[release.version as ReleaseId];
  return (
    `<section class="pb-rel${current ? ' pb-rel--current' : ''}" data-version="${esc(release.version)}">` +
    `<div class="pb-rel__head"><span class="pb-rel__v">${esc(formatMessage(C.versionTag, { v: release.version }))}</span>` +
    `<span class="pb-rel__date">${esc(release.date)}</span>` +
    (current ? `<span class="pb-rel__now">${esc(C.current)}</span>` : '') +
    `</div>` +
    `<ul class="pb-rel__list">${notes.changes.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>` +
    `</section>`
  );
}

export function renderChangelogHtml(locale: Locale): string {
  const C = MESSAGES[locale].changelog;
  return (
    `<div class="pb-modal__card pb-modal__card--rel" role="dialog" aria-modal="true" aria-label="${esc(C.title)}">` +
    `<div class="pb-modal__head"><div><div class="pb-modal__title">${esc(C.title)}</div><div class="pb-modal__sub">${esc(C.subtitle)}</div></div>` +
    `<button class="pb-btn" type="button" data-act="close">${esc(C.close)}</button></div>` +
    `<div class="pb-note">${esc(C.note)}</div>` +
    RELEASES.map((release, i) => renderRelease(release, i === 0, locale)).join('') +
    `</div>`
  );
}

export function createChangelogModal(parent: HostElement, options: ChangelogOptions): ChangelogModal {
  ensureStyles(parent);
  const el = parent.ownerDocument.createElement('div');
  el.setAttribute('data-role', 'changelog');
  let locale = options.locale;
  let open = false;
  let lastHtml = '';
  const paint = (): void => {
    el.className = `pb-modal pb-modal--rel${open ? ' pb-modal--open' : ''}`;
    if (!open) {
      lastHtml = '';
      return;
    }
    const html = renderChangelogHtml(locale);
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
