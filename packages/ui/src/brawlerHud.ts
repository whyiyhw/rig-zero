/**
 * RIG-0 v2 HUD. Implements the frozen `HudController` contract.
 *
 * Every visible label comes from `MESSAGES[locale]`; the only literals left are
 * decorative glyphs. The HUD is string-rendered per section and each section
 * only touches the DOM when its markup changed.
 */

import { AI_INTENT_KEYS, CHASSIS_IDS, type ChassisId, type Loadout, type RoundStatus, type StarMap, type SynergyId } from '@core/clashTypes';
import type { CertificateParams, HudController, HudState, PopupKind } from '@core/contracts';
import { BOUNTY_LAST_ROUND, BOUNTY_OPEN_ROUND, CHASSIS_ROUND, type BountyMode } from '@core/draft';
import { formatMessage, MESSAGES, LOCALES, type Locale } from '@core/i18n';
import { installedParts, ROUND_COUNT } from '@core/parts';
import { createCertificateModal, type CertificateModal } from './certificateModal';
import { createCodexModal, type CodexModal } from './codexModal';
import { createGarageModal, type GarageBindings, type GarageModal } from './garageModal';
import { EMPTY_CODEX, type CodexProgress } from '@core/achievements';
import { getLocale, setLocale as setSharedLocale } from './locale';
import { actionOf, ensureStyles, esc, isTextFieldFocused, localeButtonLabel, type HostElement } from './uiKit';
import type { ManifestV2 } from '@core/contracts';

export interface BrawlerHudActions {
  onToggleMute?(): void;
  onRestart?(): void;
  /** Called after the HUD has already redrawn itself in `locale`. */
  onLocaleChange?(locale: Locale): void;
  onPickChassis?(chassis: ChassisId): void;
  onChooseBounty?(mode: BountyMode): void;
  onRepairReshuffle?(): void;
  onRepairRetry?(): void;
  /** Close button of a garage certificate re-view. */
  onCloseArchive?(): void;
}

export interface BrawlerHudOptions {
  readonly locale?: Locale;
  readonly actions?: BrawlerHudActions;
  readonly manifest?: ManifestV2;
  readonly copy?: (text: string) => Promise<boolean | void>;
  /** Persist language choices (default: shared store with safe localStorage). */
  readonly persistLocale?: (locale: Locale) => void;
  /** Garage / badge data and the on-demand actions behind its buttons. */
  readonly garage?: GarageBindings;
  /** UNIT CODEX lighting; absent = no logged / unlogged state. */
  readonly getCodexProgress?: () => CodexProgress;
}

/** Build details the entry may pass along on `HudState` for the star pills; all optional. */
export interface HudBuildExtras {
  readonly loadout?: Loadout;
  readonly stars?: StarMap;
  readonly chassis?: ChassisId;
}

/** Forward-compatible AI opponent tag (Batch 4A). Read only through local narrowing. */
export interface AiTagShape {
  readonly provider?: string;
  readonly mode?: string;
  readonly intentKey?: string;
}

export function readAiTag(target: object | null | undefined): AiTagShape | null {
  const tag = (target as { aiTag?: AiTagShape } | null | undefined)?.aiTag;
  return tag && typeof tag === 'object' ? tag : null;
}

const SYNERGY_GLYPH: Readonly<Record<SynergyId, string>> = { trickster: '✦', juggernaut: '■', thermo: '✹', toybox: '◆' };

function pad(status: readonly RoundStatus[]): RoundStatus[] {
  return Array.from({ length: ROUND_COUNT }, (_, i) => status[i] ?? 'pending');
}

/** Pure markup builders (exported so layout invariants are testable without a DOM). */
export function renderTopCard(state: HudState, locale: Locale): string {
  const M = MESSAGES[locale];
  const dots = pad(state.roundStatus)
    .map((s, i) => `<span class="pb-dot pb-dot--${s}" data-round="${i + 1}" data-status="${s}" title="${esc(M.rounds[i])}: ${esc(M.roundStatus[s])}"></span>`)
    .join('');
  const cells = Array.from({ length: state.integrityMax }, (_, i) => `<span class="pb-cell${i < state.integrity ? '' : ' pb-cell--lost'}"></span>`).join('');
  const ai = readAiTag(state.intel) ?? readAiTag(state);
  const aiBadge = ai?.provider
    ? `<span class="pb-badge pb-badge--ai" data-ai="${esc(ai.mode ?? '')}" title="${esc(aiIntentText(locale, ai))}">${esc(aiBadgeText(locale, ai))}</span>` +
      (aiIntentText(locale, ai) ? `<span class="pb-badge pb-badge--intent" data-intent="${esc(ai.intentKey ?? '')}">${esc(aiIntentText(locale, ai))}</span>` : '')
    : '';
  return (
    `<span class="pb-badge">${esc(formatMessage(M.hud.roundOf, { n: Math.min(Math.max(state.round, 1), ROUND_COUNT), total: ROUND_COUNT }))}</span>` +
    `<span class="pb-dots" role="list">${dots}</span>` +
    `<span class="pb-shield" role="img" aria-label="${esc(M.hud.integrity)} ${state.integrity}/${state.integrityMax}">${cells}</span>` +
    (state.opponent ? `<span class="pb-badge pb-badge--vs">${esc(state.opponent)}</span>` : '') +
    (state.vsLabel ? `<span class="pb-badge pb-badge--vs">${esc(M.hud.vsBadge)} ${esc(state.vsLabel)}</span>` : '') +
    aiBadge
  );
}

function aiBadgeText(locale: Locale, ai: AiTagShape): string {
  const A = MESSAGES[locale].ai;
  return ai.mode === 'nemesis' ? A.badgeNemesis : A.badgeMatch;
}

function aiIntentText(locale: Locale, ai: AiTagShape): string {
  const A = MESSAGES[locale].ai as Readonly<Record<string, string>>;
  const key = ai.intentKey;
  return key && (AI_INTENT_KEYS as readonly string[]).includes(key) ? A[key] : '';
}

/** The only always-on-top control: a compact language switch. */
export function renderUtilRow(locale: Locale): string {
  const M = MESSAGES[locale];
  const seg = (l: Locale): string => `<span class="${l === locale ? 'is-on' : ''}">${esc(localeButtonLabel(l))}</span>`;
  const next: Locale = LOCALES.find((l) => l !== locale) ?? locale;
  return (
    `<button class="pb-btn pb-btn--lang" type="button" data-act="lang" data-arg="${next}" title="${esc(M.lang.toggleTitle)}" aria-label="${esc(M.lang.toggleTitle)}">${seg('en')}${seg('zh')}</button>`
  );
}

export function renderActions(locale: Locale, muted: boolean): string {
  const M = MESSAGES[locale];
  return (
    `<button class="pb-btn" type="button" data-act="mute">${esc(muted ? M.hud.unmute : M.hud.mute)}</button>` +
    `<button class="pb-btn" type="button" data-act="codex">${esc(M.hud.codex)}</button>` +
    `<button class="pb-btn" type="button" data-act="garage">${esc(M.garage.button)}</button>` +
    `<button class="pb-btn" type="button" data-act="restart">${esc(M.hud.restart)}</button>`
  );
}

export function renderPills(state: HudState, locale: Locale): string {
  const M = MESSAGES[locale];
  const extras = state as HudState & HudBuildExtras;
  const out: string[] = [];
  if (extras.loadout) {
    for (const p of installedParts({ loadout: extras.loadout, stars: extras.stars })) {
      out.push(`<span class="pb-pill pb-pill--star${p.star}" data-star="${p.star}">${esc(M.parts[p.id].name)} ${esc(M.star[p.star - 1])}</span>`);
    }
  }
  for (const id of state.synergies) {
    out.push(`<span class="pb-pill pb-pill--syn" data-synergy="${id}">${SYNERGY_GLYPH[id]} ${esc(M.synergy[id].name)}</span>`);
  }
  if (state.round >= CHASSIS_ROUND && state.phase === 'build') {
    out.push(`<button class="pb-btn" type="button" data-act="refit">${esc(M.codex.chassisTitle)}</button>`);
  }
  return out.join('');
}

export function renderBountyCapsule(state: HudState, locale: Locale): string {
  const intel = state.intel;
  if (!intel || state.round < BOUNTY_OPEN_ROUND) return '';
  const M = MESSAGES[locale];
  const weak = intel.weakness.map((w) => `<span class="pb-bounty__weak" data-weak="${w}">${esc(M.bounty.weakness[w])}</span>`).join('');
  const family = intel.family ? `<span aria-hidden="true">${SYNERGY_GLYPH[intel.family]}</span>` : '';
  return (
    `<button class="pb-bounty" type="button" data-act="bounty" aria-label="${esc(M.bounty.badge)}">` +
    (intel.bounty ? `<span class="pb-bounty__tag">${esc(M.bounty.badge)}</span>` : '') +
    family +
    `<span aria-hidden="true">${esc(M.chassis[intel.build.chassis].name.slice(0, 2))}</span>` +
    weak +
    `</button>`
  );
}

export function renderBountyDetail(state: HudState, locale: Locale): string {
  const intel = state.intel;
  if (!intel) return '';
  const M = MESSAGES[locale];
  const weak = intel.weakness.map((w) => esc(M.bounty.weakness[w])).join(' · ');
  const canChoose = !state.bountyChosen && state.phase === 'build' && state.round <= BOUNTY_LAST_ROUND;
  return (
    `<div class="pb-modal__card" role="dialog" aria-modal="true">` +
    `<div class="pb-modal__head"><div class="pb-modal__title">${esc(intel.name)}</div><button class="pb-btn" type="button" data-act="closeOverlay">${esc(M.codex.close)}</button></div>` +
    `<div class="pb-note">${esc(M.chassis[intel.build.chassis].name)}${intel.family ? ` · ${esc(M.bounty.bring[intel.family])}` : ''}</div>` +
    `<div class="pb-section">${esc(M.bounty.weaknessTitle)}</div><div>${weak}</div>` +
    (intel.bounty ? `<div class="pb-note">${esc(M.bounty.reward)}</div>` : '') +
    (canChoose
      ? `<div class="pb-note">${esc(M.bounty.choose)}</div><div class="pb-row">` +
        `<button class="pb-btn" type="button" data-act="chooseBounty" data-arg="regular">${esc(M.bounty.regular)}</button>` +
        `<button class="pb-btn pb-btn--primary" type="button" data-act="chooseBounty" data-arg="bounty">${esc(M.bounty.bounty)}</button></div>`
      : '') +
    `</div>`
  );
}

export function renderChassisPicker(state: HudState, locale: Locale): string {
  const M = MESSAGES[locale];
  const current = (state as HudState & HudBuildExtras).chassis;
  const items = CHASSIS_IDS.map(
    (id) =>
      `<div class="pb-entry" data-chassis="${id}"><span class="pb-entry__name">${esc(M.chassis[id].name)}${id === current ? ' ✓' : ''}</span>` +
      `<span>${esc(M.chassis[id].desc)}</span>` +
      `<button class="pb-btn${id === current ? ' pb-btn--primary' : ''}" type="button" data-act="pickChassis" data-arg="${id}">${esc(M.hud.install)}</button></div>`,
  ).join('');
  return (
    `<div class="pb-modal__card" role="dialog" aria-modal="true">` +
    `<div class="pb-modal__head"><div class="pb-modal__title">${esc(M.codex.chassisTitle)}</div><button class="pb-btn" type="button" data-act="closeOverlay">${esc(M.codex.close)}</button></div>` +
    `<div class="pb-note">${esc(M.hint.refit)}</div><div class="pb-grid">${items}</div></div>`
  );
}

export function renderRepair(state: HudState, locale: Locale): string {
  const M = MESSAGES[locale];
  const cells = Array.from({ length: state.integrityMax }, (_, i) => `<span class="pb-cell${i < state.integrity ? '' : ' pb-cell--lost'}"></span>`).join('');
  return (
    `<strong>${esc(M.repair.title)}</strong><span class="pb-shield">${cells}</span>` +
    `<button class="pb-btn" type="button" data-act="reshuffle">${esc(M.repair.reshuffle)}</button>` +
    `<button class="pb-btn pb-btn--primary" type="button" data-act="retry">${esc(M.repair.retry)}</button>`
  );
}

export interface BrawlerHud extends HudController {
  readonly element: HostElement;
  readonly codex: CodexModal;
  readonly certificate: CertificateModal;
  readonly garage: GarageModal;
  getLocale(): Locale;
  dispose(): void;
}

type Overlay = 'chassis' | 'bounty' | null;

export function createBrawlerHud(parent: HostElement, options: BrawlerHudOptions = {}): BrawlerHud {
  ensureStyles(parent);
  const doc = parent.ownerDocument;
  const actions = options.actions ?? {};
  let locale: Locale = options.locale ?? getLocale();
  let state: HudState | null = null;
  let overlay: Overlay = null;
  let muted = false;
  const persist = options.persistLocale ?? setSharedLocale;

  const root = doc.createElement('div');
  root.className = 'pb-hud';
  root.setAttribute('data-role', 'hud');

  const make = (cls: string): HostElement => {
    const el = doc.createElement('div');
    el.className = cls;
    root.appendChild(el);
    return el;
  };
  const stack = make('pb-hud-stack');
  const makeIn = (host: HostElement, cls: string): HostElement => {
    const el = doc.createElement('div');
    el.className = cls;
    host.appendChild(el);
    return el;
  };
  const top = makeIn(stack, 'pb-top');
  const topCard = doc.createElement('div');
  topCard.className = 'pb-card';
  top.appendChild(topCard);
  const actionsEl = makeIn(top, 'pb-actions');
  const util = make('pb-util-row');
  const pills = makeIn(stack, 'pb-pills');
  const ticker = make('pb-ticker');
  const combo = doc.createElement('span');
  combo.className = 'pb-ticker__combo';
  const joules = doc.createElement('span');
  joules.className = 'pb-ticker__joules';
  ticker.appendChild(combo);
  ticker.appendChild(joules);
  const pops = make('pb-pops');
  const banner = make('pb-banner');
  const hint = make('pb-hint');
  const repair = makeIn(stack, 'pb-repair');
  const overlayEl = make('pb-modal');

  const html = new Map<HostElement, string>();
  const put = (el: HostElement, markup: string): void => {
    if (html.get(el) === markup) return;
    html.set(el, markup);
    el.innerHTML = markup;
  };

  const codex = createCodexModal(root, { locale, manifest: options.manifest, getProgress: options.getCodexProgress ?? (() => EMPTY_CODEX) });
  const garage = createGarageModal(root, {
    locale,
    getEntries: () => [],
    getOwned: () => [],
    ...options.garage,
  });
  const certificate = createCertificateModal(root, { onRestart: () => actions.onRestart?.(), onClose: () => actions.onCloseArchive?.(), copy: options.copy });

  const paint = (): void => {
    const s = state;
    if (s) muted = s.muted;
    put(util, renderUtilRow(locale));
    put(actionsEl, renderActions(locale, muted));
    if (!s) return;
    const capsule = renderBountyCapsule(s, locale);
    put(topCard, renderTopCard(s, locale));
    put(pills, renderPills(s, locale) + capsule);
    if (s.banner) {
      put(banner, esc(s.banner.text));
      banner.className = `pb-banner pb-banner--${s.banner.kind}`;
      banner.style.display = 'block';
    } else {
      banner.style.display = 'none';
    }
    if (s.hint) {
      put(hint, esc(s.hint));
      hint.style.bottom = `${Math.round(s.consoleHeight) + 12}px`;
      hint.style.display = 'block';
    } else {
      hint.style.display = 'none';
    }
    if (s.phase === 'repair') {
      put(repair, renderRepair(s, locale));
      repair.style.display = 'flex';
    } else {
      repair.style.display = 'none';
    }
    if (overlay === 'bounty' && !s.intel) overlay = null;
    if (overlay === 'chassis' && s.phase !== 'build') overlay = null;
    overlayEl.className = `pb-modal${overlay ? ' pb-modal--open' : ''}`;
    put(overlayEl, overlay === 'bounty' ? renderBountyDetail(s, locale) : overlay === 'chassis' ? renderChassisPicker(s, locale) : '');
    if (s.certificate) certificate.show({ ...(s.certificate as CertificateParams), locale });
    else certificate.hide();
  };

  const setLocale = (next: Locale): void => {
    locale = next;
    codex.setLocale(next);
    garage.setLocale(next);
    certificate.setLocale(next);
    paint();
  };

  root.addEventListener('click', (ev: Event) => {
    const a = actionOf(ev);
    if (!a) {
      if (ev.target === overlayEl && overlay) {
        overlay = null;
        paint();
      }
      return;
    }
    switch (a.act) {
      case 'lang': {
        const next = LOCALES.find((l) => l === a.arg);
        if (!next) return;
        setLocale(next);
        persist(next);
        actions.onLocaleChange?.(next);
        break;
      }
      case 'mute':
        actions.onToggleMute?.();
        break;
      case 'codex':
        codex.open();
        break;
      case 'garage':
        garage.open();
        break;
      case 'restart':
        actions.onRestart?.();
        break;
      case 'refit':
        overlay = 'chassis';
        paint();
        break;
      case 'bounty':
        overlay = 'bounty';
        paint();
        break;
      case 'closeOverlay':
        overlay = null;
        paint();
        break;
      case 'pickChassis': {
        const id = CHASSIS_IDS.find((c) => c === a.arg);
        overlay = null;
        paint();
        if (id) actions.onPickChassis?.(id);
        break;
      }
      case 'chooseBounty':
        if (a.arg === 'regular' || a.arg === 'bounty') {
          overlay = null;
          paint();
          actions.onChooseBounty?.(a.arg);
        }
        break;
      case 'reshuffle':
        actions.onRepairReshuffle?.();
        break;
      case 'retry':
        actions.onRepairRetry?.();
        break;
    }
  });

  parent.appendChild(root);
  paint();

  const popTimers = new Set<ReturnType<typeof setTimeout>>();
  return {
    element: root,
    codex,
    certificate,
    garage,
    getLocale: () => locale,
    render(next) {
      state = next;
      if (next.locale !== locale) {
        locale = next.locale;
        codex.setLocale(locale);
        garage.setLocale(locale);
        certificate.setLocale(locale);
      }
      paint();
    },
    popup(text, x, y, kind: PopupKind = 'joule') {
      const el = doc.createElement('div');
      el.className = `pb-pop pb-pop--${kind}`;
      el.textContent = text;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      pops.appendChild(el);
      const t = setTimeout(() => {
        popTimers.delete(t);
        el.remove();
      }, 900);
      popTimers.add(t);
    },
    setTicker(c, j) {
      combo.textContent = `×${c}`;
      joules.textContent = `${Math.round(j)} ${MESSAGES[locale].units.joules}`;
      ticker.style.display = 'flex';
    },
    hideTicker(clearPops = true) {
      ticker.style.display = 'none';
      if (clearPops) pops.innerHTML = '';
    },
    isModalOpen: () => codex.isOpen() || garage.isOpen() || certificate.isOpen() || overlay !== null || isTextFieldFocused(doc),
    setLocale,
    dispose() {
      for (const t of popTimers) clearTimeout(t);
      popTimers.clear();
      certificate.hide();
      codex.close();
      garage.dispose();
      root.remove();
      codex.element.remove();
      certificate.element.remove();
    },
  };
}
