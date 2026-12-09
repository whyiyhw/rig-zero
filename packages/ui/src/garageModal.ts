/**
 * Champion garage + QC badge wall.
 *
 * Opening the modal renders text only. A studio photo is taken lazily, once,
 * for the single machine the player taps (`capturePortrait` binding); nothing
 * is batch-rendered. Everything is drawn from structured state so a language
 * switch redraws the open modal in place. Unlock toasts are
 * `pointer-events: none` and never take focus.
 */

import {
  ACHIEVEMENT_IDS,
  GARAGE_LIMIT,
  PREVIEW_ACHIEVEMENT_IDS,
  achievementCounts,
  type AchievementId,
  type GarageEntry,
} from '@core/achievements';
import { challengeLink, decodeVsCode } from '@core/codec';
import { formatMessage, MESSAGES, type Locale } from '@core/i18n';
import { installedParts } from '@core/parts';
import { actionOf, ensureStyles, esc, safeImageSrc, type HostElement } from './uiKit';

export type GarageTab = 'garage' | 'badges';
export type GarageCopyState = 'idle' | 'copied' | 'failed';
export type PhotoState = 'loading' | 'failed' | string;

export interface GarageBindings {
  getEntries(): readonly GarageEntry[];
  getOwned(): readonly AchievementId[];
  /** One machine, on demand. Resolve '' (or reject) when no photo can be taken. */
  capturePortrait?(entry: GarageEntry, locale: Locale): Promise<string> | string;
  onViewCertificate?(entry: GarageEntry, photo: string): void;
  onSetTarget?(entry: GarageEntry): void;
  /** Defaults to `navigator.clipboard.writeText`. */
  copy?(text: string): Promise<boolean | void>;
}

export interface GarageView {
  readonly tab: GarageTab;
  readonly entries: readonly GarageEntry[];
  readonly owned: readonly AchievementId[];
  readonly selected: GarageEntry | null;
  readonly photo: PhotoState;
  readonly copy: GarageCopyState;
  readonly link: string;
}

/** Localised model line: chassis plus installed parts. */
export function garageModelName(entry: GarageEntry, locale: Locale): string {
  const M = MESSAGES[locale];
  const decoded = decodeVsCode(entry.vsCode);
  if (!decoded) return entry.model;
  const names = installedParts(decoded.build).map((p) => M.parts[p.id].name);
  return `${M.chassis[decoded.build.chassis].name} · ${names.join(' + ')}`;
}

function dateLabel(at: number, locale: Locale): string {
  if (!at) return '--';
  try {
    return new Date(at).toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US', { year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    return '--';
  }
}

function shieldCells(shield: number): string {
  return Array.from({ length: 2 }, (_, i) => `<span class="pb-cell${i < shield ? '' : ' pb-cell--lost'}"></span>`).join('');
}

function synergyLabel(entry: GarageEntry, locale: Locale): string {
  const M = MESSAGES[locale];
  return entry.synergy ? M.synergy[entry.synergy].name : M.garage.noSynergy;
}

function tabsHtml(view: GarageView, locale: Locale): string {
  const G = MESSAGES[locale].garage;
  const tab = (id: GarageTab, label: string): string =>
    `<button class="pb-tab${view.tab === id ? ' pb-tab--on' : ''}" type="button" role="tab" aria-selected="${view.tab === id}" data-act="tab" data-arg="${id}">${esc(label)}</button>`;
  return `<div class="pb-tabs" role="tablist">${tab('garage', G.tabGarage)}${tab('badges', G.tabBadges)}</div>`;
}

export function renderGarageList(entries: readonly GarageEntry[], locale: Locale): string {
  const G = MESSAGES[locale].garage;
  const head =
    `<div class="pb-section">${esc(formatMessage(G.slots, { n: entries.length, total: GARAGE_LIMIT }))}</div>` +
    `<div class="pb-note">${esc(formatMessage(G.wallNote, { n: GARAGE_LIMIT }))}</div>`;
  if (entries.length === 0) return `${head}<div class="pb-empty" data-role="garage-empty">${esc(G.empty)}</div>`;
  const cards = entries
    .slice()
    .reverse()
    .map(
      (e) =>
        `<button class="pb-entry pb-garage-card" type="button" data-act="pick" data-arg="${esc(e.vsCode)}" data-garage="${esc(e.vsCode)}">` +
        `<span class="pb-entry__name">${esc(garageModelName(e, locale))}</span>` +
        `<span class="pb-note">${esc(G.synergy)}: ${esc(synergyLabel(e, locale))} · ${esc(dateLabel(e.at, locale))}</span>` +
        `<span class="pb-shield" role="img" aria-label="${esc(G.shield)} ${e.shield}">${shieldCells(e.shield)}</span>` +
        `</button>`,
    )
    .join('');
  return `${head}<div class="pb-grid">${cards}</div>`;
}

export function renderGarageDetail(view: GarageView, locale: Locale): string {
  const e = view.selected;
  if (!e) return '';
  const M = MESSAGES[locale];
  const G = M.garage;
  const src = view.photo !== 'loading' && view.photo !== 'failed' ? safeImageSrc(view.photo) : '';
  const photo = src
    ? `<img class="pb-cert__photo" data-role="garage-photo" src="${esc(src)}" alt="${esc(M.certificate.photoAlt)}" />`
    : `<div class="pb-cert__photo pb-cert__photo--empty" data-role="garage-photo" role="img" aria-label="${esc(M.certificate.photoAlt)}">${esc(view.photo === 'failed' ? G.photoFailed : G.photoLoading)}</div>`;
  const copyLabel = view.copy === 'copied' ? G.copied : view.copy === 'failed' ? G.copyFailed : G.copyCode;
  return (
    `<button class="pb-btn" type="button" data-act="back">${esc(G.back)}</button>` +
    photo +
    `<div class="pb-cert__name">${esc(garageModelName(e, locale))}</div>` +
    `<dl class="pb-cert__stats">` +
    `<div><dt>${esc(G.chassis)}</dt><dd>${esc(M.chassis[e.chassis].name)}</dd></div>` +
    `<div><dt>${esc(G.synergy)}</dt><dd>${esc(synergyLabel(e, locale))}</dd></div>` +
    `<div><dt>${esc(G.shield)}</dt><dd><span class="pb-shield">${shieldCells(e.shield)}</span></dd></div>` +
    `<div><dt>${esc(G.savedAt)}</dt><dd>${esc(dateLabel(e.at, locale))}</dd></div>` +
    `</dl>` +
    `<div class="pb-note">${esc(M.certificate.challengeCode)}: ${esc(e.vsCode)}${e.serial ? ` · ${esc(G.serial)} ${esc(e.serial)}` : ''}</div>` +
    `<div class="pb-cert__link"><input readonly value="${esc(view.link)}" aria-label="${esc(M.certificate.challengeCode)}" />` +
    `<button class="pb-btn" type="button" data-act="copy">${esc(copyLabel)}</button></div>` +
    `<div class="pb-row">` +
    `<button class="pb-btn" type="button" data-act="cert">${esc(G.viewCertificate)}</button>` +
    `<button class="pb-btn pb-btn--primary" type="button" data-act="target">${esc(G.setTarget)}</button></div>` +
    `<div class="pb-note">${esc(G.setTargetNote)}</div>`
  );
}

/** Local static WebP sticker URL for a QC badge. */
export function badgeIconUrl(id: AchievementId): string {
  return `/badges/${id}.webp`;
}

export function renderBadgeWall(owned: readonly AchievementId[], locale: Locale): string {
  const G = MESSAGES[locale].garage;
  const A = MESSAGES[locale].achievements;
  const c = achievementCounts(owned);
  const cards = ACHIEVEMENT_IDS.map((id) => {
    const preview = PREVIEW_ACHIEVEMENT_IDS.includes(id);
    const has = owned.includes(id);
    const state = has ? G.badgeUnlocked : preview ? G.badgePreview : G.badgeLocked;
    return (
      `<div class="pb-entry pb-badge-card${has ? ' pb-badge-card--on' : ' pb-badge-card--off'}${preview ? ' pb-badge-card--preview' : ''}" data-badge="${id}" data-state="${has ? 'unlocked' : 'locked'}">` +
      `<img class="pb-badge-card__icon" src="${esc(badgeIconUrl(id))}" alt="" aria-hidden="true" width="56" height="56" loading="lazy" decoding="async" />` +
      `<div class="pb-badge-card__body">` +
      `<span class="pb-entry__name">${esc(A[id].name)}</span>` +
      `<span>${esc(A[id].desc)}</span>` +
      `<span class="pb-origin ${has ? 'pb-origin--tripo' : 'pb-origin--procedural'}">${esc(state)}</span>` +
      `</div>` +
      `</div>`
    );
  }).join('');
  return `<div class="pb-section">${esc(formatMessage(G.badgeProgress, { n: c.done, total: c.total }))}</div><div class="pb-grid">${cards}</div>`;
}

export function renderGarageHtml(view: GarageView, locale: Locale): string {
  const G = MESSAGES[locale].garage;
  const body = view.tab === 'badges' ? renderBadgeWall(view.owned, locale) : view.selected ? renderGarageDetail(view, locale) : renderGarageList(view.entries, locale);
  return (
    `<div class="pb-modal__card" role="dialog" aria-modal="true" aria-label="${esc(G.title)}">` +
    `<div class="pb-modal__head"><div><div class="pb-modal__title">${esc(G.title)}</div><div class="pb-modal__sub">${esc(G.subtitle)}</div></div>` +
    `<button class="pb-btn" type="button" data-act="close">${esc(G.close)}</button></div>` +
    tabsHtml(view, locale) +
    body +
    `</div>`
  );
}

export function renderToastsHtml(ids: readonly AchievementId[], locale: Locale): string {
  const G = MESSAGES[locale].garage;
  return ids
    .map(
      (id) =>
        `<div class="pb-toast" role="status" data-toast="${id}">` +
        `<img class="pb-toast__icon" src="${esc(badgeIconUrl(id))}" alt="" aria-hidden="true" width="24" height="24" decoding="async" />` +
        `<span class="pb-toast__tag">${esc(G.toastTitle)}</span>` +
        `<span class="pb-toast__name">${esc(MESSAGES[locale].achievements[id].name)}</span>` +
        `</div>`,
    )
    .join('');
}

export interface GarageModal {
  open(tab?: GarageTab): void;
  close(): void;
  isOpen(): boolean;
  setLocale(locale: Locale): void;
  /** Re-read entries / badges (after a run settled) and redraw if open. */
  refresh(): void;
  /** Non-blocking unlock toast; each one fades on its own timer. */
  toast(ids: readonly AchievementId[]): void;
  getTab(): GarageTab;
  readonly element: HostElement;
  readonly toastElement: HostElement;
  dispose(): void;
}

export interface GarageOptions extends GarageBindings {
  readonly locale: Locale;
  readonly onClose?: () => void;
  readonly toastMs?: number;
}

async function defaultCopy(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  return false;
}

const PHOTO_CACHE_MAX = 4;

export function createGarageModal(parent: HostElement, options: GarageOptions): GarageModal {
  ensureStyles(parent);
  const doc = parent.ownerDocument;
  const el = doc.createElement('div');
  el.setAttribute('data-role', 'garage');
  const toastEl = doc.createElement('div');
  toastEl.setAttribute('data-role', 'toasts');
  toastEl.className = 'pb-toasts';
  toastEl.style.pointerEvents = 'none';

  let locale = options.locale;
  let open = false;
  let tab: GarageTab = 'garage';
  let selected: GarageEntry | null = null;
  let copy: GarageCopyState = 'idle';
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let captureToken = 0;
  let lastHtml = '';
  const photos = new Map<string, string>();
  const failed = new Set<string>();
  const pendingKey = { value: '' };
  const toasts: AchievementId[] = [];
  const toastTimers = new Set<ReturnType<typeof setTimeout>>();
  let lastToastHtml = '';

  const entries = (): readonly GarageEntry[] => options.getEntries();
  const photoKey = (e: GarageEntry): string => `${e.vsCode}:${locale}`;
  const linkOf = (e: GarageEntry): string => {
    try {
      return challengeLink(location.origin, location.pathname, e.vsCode);
    } catch {
      return `?vs=${e.vsCode}`;
    }
  };

  const view = (): GarageView => {
    const key = selected ? photoKey(selected) : '';
    const photo: PhotoState = !selected ? 'loading' : (photos.get(key) ?? (failed.has(key) ? 'failed' : 'loading'));
    return { tab, entries: entries(), owned: options.getOwned(), selected, photo, copy, link: selected ? linkOf(selected) : '' };
  };

  const paint = (): void => {
    el.className = `pb-modal pb-modal--codex${open ? ' pb-modal--open' : ''}`;
    if (!open) {
      lastHtml = '';
      return;
    }
    const html = renderGarageHtml(view(), locale);
    if (html !== lastHtml) {
      lastHtml = html;
      el.innerHTML = html;
    }
  };

  const paintToasts = (): void => {
    const html = renderToastsHtml(toasts, locale);
    if (html !== lastToastHtml) {
      lastToastHtml = html;
      toastEl.innerHTML = html;
    }
  };

  /** One capture for the tapped machine only; cached per (code, locale), at most a handful. */
  const ensurePhoto = (e: GarageEntry): void => {
    const key = photoKey(e);
    if (photos.has(key) || pendingKey.value === key) return;
    const capture = options.capturePortrait;
    if (!capture) {
      failed.add(key);
      return;
    }
    const mine = ++captureToken;
    pendingKey.value = key;
    failed.delete(key);
    void Promise.resolve()
      .then(() => capture(e, locale))
      .catch(() => '')
      .then((src) => {
        if (pendingKey.value === key) pendingKey.value = '';
        const ok = typeof src === 'string' && safeImageSrc(src) !== '';
        if (ok) {
          photos.set(key, src);
          while (photos.size > PHOTO_CACHE_MAX) {
            const oldest = photos.keys().next().value;
            if (oldest === undefined) break;
            photos.delete(oldest);
          }
        } else {
          failed.add(key);
        }
        if (mine === captureToken || (open && selected && photoKey(selected) === key)) paint();
      });
  };

  const close = (): void => {
    if (!open) return;
    open = false;
    selected = null;
    copy = 'idle';
    clearTimeout(copyTimer);
    paint();
    options.onClose?.();
  };

  el.addEventListener('click', (ev: Event) => {
    const a = actionOf(ev);
    if (!a) {
      if (ev.target === el) close();
      return;
    }
    ev.stopPropagation?.();
    switch (a.act) {
      case 'close':
        close();
        break;
      case 'tab':
        if (a.arg === 'garage' || a.arg === 'badges') {
          tab = a.arg;
          selected = null;
          paint();
        }
        break;
      case 'pick': {
        const hit = entries().find((e) => e.vsCode === a.arg);
        if (!hit) return;
        selected = hit;
        copy = 'idle';
        paint();
        ensurePhoto(hit);
        break;
      }
      case 'back':
        selected = null;
        paint();
        break;
      case 'copy': {
        const target = selected;
        if (!target) return;
        void (options.copy ?? defaultCopy)(linkOf(target))
          .then((ok): GarageCopyState => (ok === false ? 'failed' : 'copied'))
          .catch((): GarageCopyState => 'failed')
          .then((state) => {
            if (!open || selected !== target) return;
            copy = state;
            paint();
            clearTimeout(copyTimer);
            copyTimer = setTimeout(() => {
              copy = 'idle';
              paint();
            }, 1600);
          });
        break;
      }
      case 'cert': {
        const target = selected;
        if (!target) return;
        const photo = photos.get(photoKey(target)) ?? '';
        close();
        options.onViewCertificate?.(target, photo);
        break;
      }
      case 'target': {
        const target = selected;
        if (!target) return;
        close();
        options.onSetTarget?.(target);
        break;
      }
    }
  });

  parent.appendChild(el);
  parent.appendChild(toastEl);
  paint();

  return {
    open(next) {
      if (next) tab = next;
      selected = null;
      open = true;
      paint();
    },
    close,
    isOpen: () => open,
    setLocale(next) {
      locale = next;
      paint();
      paintToasts();
      if (open && selected) ensurePhoto(selected);
    },
    refresh() {
      if (selected && !entries().some((e) => e.vsCode === selected?.vsCode)) selected = null;
      paint();
    },
    toast(ids) {
      for (const id of ids) {
        toasts.push(id);
        const t = setTimeout(() => {
          toastTimers.delete(t);
          const i = toasts.indexOf(id);
          if (i >= 0) toasts.splice(i, 1);
          paintToasts();
        }, options.toastMs ?? 3600);
        toastTimers.add(t);
      }
      paintToasts();
    },
    getTab: () => tab,
    element: el,
    toastElement: toastEl,
    dispose() {
      for (const t of toastTimers) clearTimeout(t);
      toastTimers.clear();
      clearTimeout(copyTimer);
      open = false;
      el.remove();
      toastEl.remove();
    },
  };
}
