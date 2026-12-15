/**
 * Factory Release / Scrap Certificate. Rendered from structured
 * `CertificateParams` so a locale switch redraws the open card in place.
 */

import { challengeLink } from '@core/codec';
import { ROUND_COUNT, installedParts, makeBuild } from '@core/parts';
import type { CertificateParams } from '@core/contracts';
import { formatMessage, MESSAGES, type Locale } from '@core/i18n';
import { actionOf, ensureStyles, esc, safeImageSrc, type HostElement } from './uiKit';
import { renderDefeatSummary, renderPostgame } from './postgamePanel';

/** Buttons of the after-the-run block, forwarded as `onPostgame(act, arg)`. */
export const POSTGAME_ACTS = ['again', 'olpick', 'daily', 'share', 'board', 'endless'] as const;
export type PostgameAct = (typeof POSTGAME_ACTS)[number];

export interface CertificateView {
  readonly title: string;
  readonly modelName: string;
  readonly verdict: string;
  readonly highlights: readonly string[];
  readonly link: string;
  readonly photo: string;
}

/** Localised model name: chassis plus the heaviest-hitting installed parts. */
export function certificateModelName(p: CertificateParams): string {
  const M = MESSAGES[p.locale];
  const names = installedParts(p).map((x) => M.parts[x.id].name);
  const tail = names.length > 0 ? names.join(' + ') : M.ghost.wall;
  return `${M.chassis[p.chassis].name} · ${tail}`;
}

/** `p.link` when the entry supplied one, otherwise `<origin><path>?vs=<code>` from the page. */
export function certificateLink(p: CertificateParams): string {
  if (p.link) return p.link;
  try {
    return challengeLink(location.origin, location.pathname, p.vsCode);
  } catch {
    return `?vs=${p.vsCode}`;
  }
}

export function buildCertificateView(p: CertificateParams): CertificateView {
  const M = MESSAGES[p.locale];
  const highlights: string[] = [];
  const stars3 = installedParts(p).filter((x) => x.star === 3).map((x) => `${M.parts[x.id].name} ${M.star[2]}`);
  highlights.push(...stars3);
  // An endless ending re-titles the card and states the round it stopped on; the story verdicts are untouched.
  const verdict = p.endless
    ? p.endless.topped
      ? M.postgame.endlessTopped
      : p.defeatReason
        ? `${formatMessage(M.postgame.endlessReached, { n: p.endless.round })} · ${M.certificate.defeatReason}: ${M.certificate.reasons[p.defeatReason]}`
        : formatMessage(M.postgame.endlessReached, { n: p.endless.round })
    : p.passed
      ? M.banner.factory
      : p.defeatReason
        ? `${M.certificate.defeatReason}: ${M.certificate.reasons[p.defeatReason]}`
        : M.banner.scrap;
  const title = p.endless
    ? p.endless.topped
      ? M.certificate.endlessTopTitle
      : M.certificate.endlessScrapTitle
    : p.passed
      ? M.certificate.factoryTitle
      : M.certificate.scrapTitle;
  return {
    title,
    modelName: certificateModelName(p),
    verdict,
    highlights,
    link: certificateLink(p),
    photo: safeImageSrc(p.photo),
  };
}

export type CopyState = 'idle' | 'copied' | 'failed';

export function renderCertificateHtml(p: CertificateParams, copy: CopyState = 'idle'): string {
  const M = MESSAGES[p.locale];
  const C = M.certificate;
  const v = buildCertificateView(p);
  // The six story dots; an endless leg says how far it rode in the verdict line above.
  const roundDots = p.roundStatus
    .slice(0, ROUND_COUNT)
    .map((s, i) => `<span class="pb-dot pb-dot--${s}" title="${esc(M.rounds[i] ?? '')}: ${esc(M.roundStatus[s])}"></span>`)
    .join('');
  const copyLabel = copy === 'copied' ? C.copied : copy === 'failed' ? C.copyFailed : C.copyLink;
  // Show results first (stamp + serial -> 4:3 photo -> stats -> unlocks/actions), matching a factory slip.
  const pg = p.postgame && !p.archived ? renderPostgame(p.postgame, p.locale) : '';
  // A scrapped run also says what actually went wrong and the one trade-off worth trying, right
  // under the verdict line: the certificate is the settlement page of a lost run.
  const scrap = p.passed || !p.defeatReason
    ? ''
    : renderDefeatSummary(
        {
          reason: p.defeatReason,
          build: makeBuild(p.loadout, { chassis: p.chassis, stars: p.stars, overclock: p.overclock }),
          enemy: null,
          // The certificate never sees the foe; a run ends at its first unwon round, so it ended on the
          // wall only when round 1 was not won.
          wall: p.roundStatus[0] !== 'won' && p.roundStatus[0] !== 'avenged',
        },
        p.locale,
      );
  return (
    `<div class="pb-modal__card" role="dialog" aria-modal="true" aria-label="${esc(v.title)}">` +
    `<div class="pb-modal__head"><span class="pb-cert__stamp${p.passed ? '' : ' pb-cert__stamp--scrap'}">${esc(v.title)}</span>` +
    `<span class="pb-modal__sub">${esc(C.serial)} ${esc(p.serial)}</span></div>` +
    (v.photo ? `<img class="pb-cert__photo" src="${esc(v.photo)}" alt="${esc(C.photoAlt)}" />` : `<div class="pb-cert__photo" role="img" aria-label="${esc(C.photoAlt)}"></div>`) +
    `<div class="pb-cert__name">${esc(C.model)}: ${esc(v.modelName)}</div>` +
    `<div class="pb-note">${esc(v.verdict)}${p.scrappedBy ? ` · ${esc(C.scrappedBy)}: ${esc(p.scrappedBy)}` : ''}</div>` +
    scrap +
    (v.highlights.length > 0 ? `<div class="pb-note">${v.highlights.map(esc).join(' · ')}</div>` : '') +
    `<dl class="pb-cert__stats">` +
    `<div><dt>${esc(C.chassis)}</dt><dd>${esc(M.chassis[p.chassis].name)}</dd></div>` +
    `<div><dt>${esc(C.overclock)}</dt><dd>${p.overclock.toFixed(2)}x</dd></div>` +
    `<div><dt>${esc(C.maxJoules)}</dt><dd>${Math.round(p.maxJoules)} ${esc(M.units.joules)}</dd></div>` +
    `<div><dt>${esc(C.totalJoules)}</dt><dd>${Math.round(p.totalJoules)} ${esc(M.units.joules)}</dd></div>` +
    `<div><dt>${esc(C.integrity)}</dt><dd>${esc(formatMessage('{n}', { n: p.integrityLeft }))}</dd></div>` +
    `</dl>` +
    `<div class="pb-dots" aria-label="${esc(C.rounds)}">${roundDots}</div>` +
    pg +
    `<div class="pb-note">${esc(C.challengeCode)}: ${esc(p.vsCode)}</div>` +
    `<div class="pb-cert__link"><input readonly value="${esc(v.link)}" aria-label="${esc(C.challengeCode)}" />` +
    `<button class="pb-btn" type="button" data-act="copy">${esc(copyLabel)}</button></div>` +
    (pg ? '' : `<div class="pb-row"><button class="pb-btn pb-btn--primary" type="button" data-act="restart">${esc(p.archived ? M.garage.close : C.restart)}</button></div>`) +
    `</div>`
  );
}

export interface CertificateModal {
  show(params: CertificateParams): void;
  hide(): void;
  isOpen(): boolean;
  setLocale(locale: Locale): void;
  getParams(): CertificateParams | null;
  readonly element: HostElement;
}

export interface CertificateOptions {
  readonly onRestart?: () => void;
  /** The Close button of a garage re-view (`archived`); never restarts the run. */
  readonly onClose?: () => void;
  /** A button of the after-the-run block (`again <level>`, `olpick <level>`, `daily`, `share`, `board`). */
  readonly onPostgame?: (act: PostgameAct, arg: string) => void;
  /** Defaults to `navigator.clipboard.writeText`. Resolve false / reject = failure. */
  readonly copy?: (text: string) => Promise<boolean | void>;
  readonly resetCopyMs?: number;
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

export function createCertificateModal(parent: HostElement, options: CertificateOptions = {}): CertificateModal {
  ensureStyles(parent);
  const el = parent.ownerDocument.createElement('div');
  el.setAttribute('data-role', 'certificate');
  let params: CertificateParams | null = null;
  let copy: CopyState = 'idle';
  let lastHtml = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped on every show/hide so a stale clipboard result can never touch a newer card. */
  let generation = 0;

  const paint = (): void => {
    el.className = `pb-modal${params ? ' pb-modal--open' : ''}`;
    if (!params) {
      lastHtml = '';
      return;
    }
    const html = renderCertificateHtml(params, copy);
    if (html !== lastHtml) {
      lastHtml = html;
      el.innerHTML = html;
    }
  };

  el.addEventListener('click', (ev: Event) => {
    const a = actionOf(ev);
    if (!a || !params) return;
    ev.stopPropagation?.();
    if (a.act === 'restart') (params.archived ? options.onClose : options.onRestart)?.();
    if ((POSTGAME_ACTS as readonly string[]).includes(a.act)) options.onPostgame?.(a.act as PostgameAct, a.arg);
    if (a.act === 'copy') {
      const link = certificateLink(params);
      const mine = generation;
      void (options.copy ?? defaultCopy)(link)
        .then((ok): CopyState => (ok === false ? 'failed' : 'copied'))
        .catch((): CopyState => 'failed')
        .then((result) => {
          if (mine !== generation || !params) return;
          copy = result;
          paint();
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (mine !== generation) return;
            copy = 'idle';
            paint();
          }, options.resetCopyMs ?? 1600);
        });
    }
  });
  parent.appendChild(el);
  paint();

  return {
    show(next) {
      if (!params) {
        generation++;
        copy = 'idle';
        clearTimeout(timer);
      }
      params = next;
      paint();
    },
    hide() {
      generation++;
      params = null;
      copy = 'idle';
      clearTimeout(timer);
      paint();
    },
    isOpen: () => params !== null,
    setLocale(locale) {
      if (params && params.locale !== locale) params = { ...params, locale };
      paint();
    },
    getParams: () => params,
    element: el,
  };
}
