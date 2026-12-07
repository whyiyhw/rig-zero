/**
 * RIG-0 v2 HUD. Implements the frozen `HudController` contract.
 *
 * Every visible label comes from `MESSAGES[locale]`; the only literals left are
 * decorative glyphs. The HUD is string-rendered per section and each section
 * only touches the DOM when its markup changed.
 */

import { AI_INTENT_KEYS, CHASSIS_IDS, type ChassisId, type Loadout, type PartId, type RoundStatus, type StarLevel, type StarMap, type SynergyId } from '@core/clashTypes';
import type { CertificateParams, HudController, HudState, PopupKind } from '@core/contracts';
import { BOUNTY_LAST_ROUND, BOUNTY_OPEN_ROUND, CHASSIS_ROUND, type BountyMode } from '@core/draft';
import { formatMessage, MESSAGES, LOCALES, type Locale } from '@core/i18n';
import { installedParts, ROUND_COUNT } from '@core/parts';
import type { ThreatKey, AdviceReason } from '@core/guidance';
import type { SlotId, WinReason } from '@core/clashTypes';
import { createCertificateModal, type CertificateModal } from './certificateModal';
import { createCodexModal, type CodexModal } from './codexModal';
import { createGarageModal, type GarageBindings, type GarageModal } from './garageModal';
import { EMPTY_CODEX, type CodexProgress } from '@core/achievements';
import { getLocale, setLocale as setSharedLocale } from './locale';
import { renderOpponentCard, renderOfferPreview, renderPartCard, type PreviewCardData } from './partInfo';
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
  /** The thumb-zone primary button of the prep page. */
  onStartBattle?(): void;
  /** The "back to prep" button of the battle page's result panel. */
  onReturnToPrep?(): void;
  /** The confirming "Install" button of the first-tap preview card. */
  onConfirmInstall?(uid: string): void;
  /** A conveyor chip was tapped: preview that card (a second tap installs). */
  onPreviewOffer?(uid: string): void;
  /** The preview card's close button (or tapping outside it). */
  onClosePreview?(): void;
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

/** Prep-page extras the entry may pass along on `HudState`; all optional. */
export interface HudViewExtras {
  /** Conveyor offers with the canvas-px point of their belt slot (for the stat chips). */
  readonly belt?: readonly { readonly uid: string; readonly part: PartId; readonly x: number; readonly y: number }[];
  /** First-tap preview of one conveyor card; null = none. */
  readonly preview?: PreviewCardData | null;
  /** Tag next to the socket a drag is snapping to (canvas px of the socket). */
  readonly slotTag?: { readonly kind: 'new' | 'star' | 'replace'; readonly slot: SlotId; readonly replaced: PartId | null; readonly toStar: StarLevel; readonly x: number; readonly y: number } | null;
  /** Round-1 coaching step. */
  readonly guide?: 'card' | 'slot' | 'lever' | null;
  /** Round-2 coaching: the opponent's one threat and the one recommended card. */
  readonly briefing?: { readonly threat: ThreatKey; readonly uid: string; readonly part: PartId; readonly reason: AdviceReason } | null;
  /** Why the last round was lost, for the repair page. */
  readonly defeatReason?: WinReason | null;
  readonly leverLocked?: boolean;
  /** Result panel may show "back to prep" (false on the final verdict, which opens the certificate). */
  readonly canReturn?: boolean;
}

export type HudView = 'prep' | 'battle';

export function viewOfPhase(phase: HudState['phase']): HudView {
  return phase === 'build' || phase === 'repair' ? 'prep' : 'battle';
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
      out.push(
        `<button type="button" class="pb-pill pb-pill--star${p.star}" data-star="${p.star}" data-act="info" data-part="${p.id}" data-hover="1">${esc(M.parts[p.id].name)} ${esc(M.star[p.star - 1])}</button>`,
      );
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

export function renderShelf(state: HudState, locale: Locale): string {
  const x = state as HudState & HudViewExtras;
  const belt = x.belt ?? [];
  const M = MESSAGES[locale];
  return belt
    .map((o) => {
      const rec = x.briefing?.uid === o.uid;
      const on = x.preview?.uid === o.uid;
      return (
        `<button type="button" class="pb-chip${rec ? ' pb-chip--rec' : ''}${on ? ' pb-chip--on' : ''}" data-act="preview" data-uid="${esc(o.uid)}" data-part="${o.part}" style="left:${Math.round(o.x)}px" aria-label="${esc(M.parts[o.part].name)}">` +
        (rec ? `<span class="pb-chip__rec">★ ${esc(M.preview.recommended)}</span>` : '') +
        `<span class="pb-chip__name">${esc(M.parts[o.part].name)}</span><span class="pb-chip__i" aria-hidden="true">ⓘ</span></button>`
      );
    })
    .join('');
}

/** The coaching strip: round-1 step caption, or the round-2 threat + single recommendation. */
export function renderCoach(state: HudState, locale: Locale): string {
  const x = state as HudState & HudViewExtras;
  const M = MESSAGES[locale];
  if (x.guide) return `<div class="pb-coach__card pb-coach__card--${x.guide}" data-guide="${x.guide}">${esc(M.guide[x.guide])}</div>`;
  if (x.briefing) {
    const rec = formatMessage(M.brief.recommend, { name: M.parts[x.briefing.part].name, reason: M.brief.reason[x.briefing.reason] });
    return `<div class="pb-coach__card" data-brief="${x.briefing.threat}"><div>⚠ ${esc(M.brief.threat[x.briefing.threat])}</div><div class="pb-coach__rec">★ ${esc(rec)}</div></div>`;
  }
  return '';
}

export function renderSlotTag(state: HudState, locale: Locale): string {
  const t = (state as HudState & HudViewExtras).slotTag;
  if (!t) return '';
  const M = MESSAGES[locale];
  const text =
    t.kind === 'replace' && t.replaced
      ? formatMessage(M.preview.snapReplace, { name: M.parts[t.replaced].name })
      : t.kind === 'star'
        ? formatMessage(M.preview.snapStar, { to: t.toStar })
        : formatMessage(M.preview.snapNew, { slot: M.slot[t.slot] });
  return `<span class="pb-slottag" data-kind="${t.kind}">${esc(text)}</span>`;
}

/** Repair page: the actual defeat reason and one thing to change, right above the retry button. */
export function renderAdvice(state: HudState, locale: Locale): string {
  const reason = (state as HudState & HudViewExtras).defeatReason;
  if (!reason) return '';
  const M = MESSAGES[locale];
  return `<div class="pb-advice__why">${esc(formatMessage(M.repair.why, { reason: M.certificate.reasons[reason] }))}</div><div class="pb-advice__fix">${esc(M.repair.advice[reason])}</div>`;
}

export function renderPrepBar(state: HudState, locale: Locale): string {
  const M = MESSAGES[locale];
  const x = state as HudState & HudViewExtras;
  if (state.phase === 'repair') {
    return (
      `<button class="pb-bar__side" type="button" data-act="reshuffle">${esc(M.repair.reshuffle)}</button>` +
      `<button class="pb-bar__go" type="button" data-act="retry">${esc(M.repair.retry)}</button>`
    );
  }
  const locked = x.leverLocked === true;
  const pickFirst = (x.belt?.length ?? 0) > 0;
  const foe = state.intel
    ? `<button class="pb-bar__side" type="button" data-act="opponent" aria-label="${esc(M.info.opponentTitle)}"><span aria-hidden="true">⚔</span><span class="pb-bar__lbl">${esc(M.info.opponent)}</span></button>`
    : `<span class="pb-bar__side pb-bar__side--empty" aria-hidden="true"></span>`;
  return (
    foe +
    `<button class="pb-bar__go${locked ? ' pb-bar__go--locked' : ''}${x.guide === 'lever' ? ' pb-bar__go--guide' : ''}" type="button" data-act="start" aria-disabled="${locked}">▶ ${esc(pickFirst ? M.info.pickFirst : locked ? M.info.startLocked : M.info.startBattle)}</button>` +
    `<span class="pb-bar__side pb-bar__side--empty" aria-hidden="true"></span>`
  );
}

export function renderResult(state: HudState, locale: Locale): string {
  const M = MESSAGES[locale];
  const b = state.banner;
  if (!b) return '';
  const can = (state as HudState & HudViewExtras).canReturn === true;
  return `<div class="pb-result__text">${esc(b.text)}</div>` + (can ? `<button class="pb-bar__go" type="button" data-act="returnPrep">${esc(M.info.backToPrep)}</button>` : '');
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

/** Title row of the repair panel; the buttons live in the thumb-zone bar. */
export function renderRepairTitle(state: HudState, locale: Locale): string {
  const M = MESSAGES[locale];
  const cells = Array.from({ length: state.integrityMax }, (_, i) => `<span class="pb-cell${i < state.integrity ? '' : ' pb-cell--lost'}"></span>`).join('');
  return `<strong>${esc(M.repair.title)}</strong><span class="pb-shield">${cells}</span>`;
}

export interface BrawlerHud extends HudController {
  readonly element: HostElement;
  readonly codex: CodexModal;
  readonly certificate: CertificateModal;
  readonly garage: GarageModal;
  getLocale(): Locale;
  getView(): HudView;
  showPartInfo(part: PartId, star?: StarLevel): void;
  /** Both machines' durability fractions for the battle page; null clears it. */
  setBattle(status: { playerName: string; enemyName: string; player: number; enemy: number } | null): void;
  /** One short key-event line on the battle page. */
  pushEvent(text: string): void;
  hidePartInfo(): void;
  dispose(): void;
}

type Overlay = 'chassis' | 'bounty' | 'opponent' | null;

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
  const shelf = make('pb-shelf');
  const coach = make('pb-coach');
  const slotTag = make('pb-slottag-host');
  const advice = make('pb-advice');
  const vs = make('pb-vs');
  const events = make('pb-events');
  const infoEl = make('pb-info');
  const result = make('pb-result');
  const bar = make('pb-bar');
  const wipe = make('pb-wipe');
  let menuOpen = false;
  let view: HudView | null = null;
  let info: { part: PartId; star: StarLevel; hover: boolean } | null = null;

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
    const M0 = MESSAGES[locale];
    put(
      util,
      renderUtilRow(locale) +
        `<button class="pb-btn pb-btn--icon pb-mutebtn" type="button" data-act="mute" aria-label="${esc(muted ? M0.hud.unmute : M0.hud.mute)}">${muted ? '🔇' : '🔊'}</button>` +
        `<div class="pb-menu"><button class="pb-btn pb-btn--icon pb-btn--menu" type="button" data-act="menu" aria-expanded="${menuOpen}" aria-label="${esc(M0.info.menu)}">☰</button>` +
        `<div class="pb-menu__panel" style="display:${menuOpen ? 'flex' : 'none'}">${renderActions(locale, muted)}</div></div>`,
    );
    actionsEl.style.display = 'none';
    if (!s) return;
    const nextView = viewOfPhase(s.phase);
    if (nextView !== view) {
      const first = view === null;
      view = nextView;
      info = null;
      menuOpen = false;
      if (root.dataset) root.dataset.view = nextView;
      if (!first) {
        wipe.classList?.remove('pb-wipe--go');
        void (wipe as HTMLElement).offsetWidth;
        wipe.classList?.add('pb-wipe--go');
      }
    }
    root.classList?.toggle('pb-hud--prep', view === 'prep');
    root.classList?.toggle('pb-hud--battle', view === 'battle');
    const prep = view === 'prep';
    put(bar, prep ? renderPrepBar(s, locale) : '');
    bar.style.display = prep && !overlay ? 'flex' : 'none';
    put(shelf, prep && s.phase === 'build' ? renderShelf(s, locale) : '');
    shelf.style.bottom = `${Math.round(s.consoleHeight) + 6}px`;
    infoEl.style.bottom = `${Math.round(s.consoleHeight) + 58}px`;
    const xs = s as HudState & HudViewExtras;
    const previewOn = !!xs.preview && prep;
    if (previewOn && xs.preview) {
      info = null;
      put(infoEl, renderOfferPreview(xs.preview, locale));
      infoEl.style.display = 'block';
    } else {
      put(infoEl, info && prep ? renderPartCard(info.part, info.star, locale) : '');
      infoEl.style.display = info && prep ? 'block' : 'none';
    }
    const coachMarkup = prep && !previewOn && !info && s.phase === 'build' ? renderCoach(s, locale) : '';
    put(coach, coachMarkup);
    coach.style.display = coachMarkup ? 'block' : 'none';
    coach.style.bottom = `${Math.round(s.consoleHeight) + 58}px`;
    put(slotTag, prep ? renderSlotTag(s, locale) : '');
    if (xs.slotTag && prep) {
      slotTag.style.left = `${Math.round(xs.slotTag.x)}px`;
      slotTag.style.top = `${Math.round(xs.slotTag.y) - 52}px`;
      slotTag.style.display = 'block';
    } else slotTag.style.display = 'none';
    const adviceMarkup = prep && s.phase === 'repair' ? renderAdvice(s, locale) : '';
    put(advice, adviceMarkup);
    advice.style.display = adviceMarkup ? 'block' : 'none';
    vs.style.display = view === 'battle' && s.phase === 'clash' ? 'flex' : 'none';
    const showResult = s.phase === 'roundEnd' && !!s.banner;
    put(result, showResult ? renderResult(s, locale) : '');
    result.style.display = showResult ? 'flex' : 'none';
    result.className = `pb-result pb-result--${s.banner?.kind ?? 'clear'}`;
    const capsule = renderBountyCapsule(s, locale);
    put(topCard, renderTopCard(s, locale));
    put(pills, renderPills(s, locale) + capsule);
    if (s.banner && s.phase !== 'roundEnd') {
      put(banner, esc(s.banner.text));
      banner.className = `pb-banner pb-banner--${s.banner.kind}`;
      banner.style.display = 'block';
    } else {
      banner.style.display = 'none';
    }
    if (s.hint && prep && (s.round <= 3 || s.phase === 'repair')) {
      if (html.get(hint) !== esc(s.hint)) {
        hint.classList?.remove('pb-hint--fade');
        void (hint as HTMLElement).offsetWidth;
        hint.classList?.add('pb-hint--fade');
      }
      put(hint, esc(s.hint));
      hint.style.bottom = `${Math.round(s.consoleHeight) + 56}px`;
      hint.style.display = 'block';
    } else {
      hint.style.display = 'none';
    }
    if (s.phase === 'repair') {
      put(repair, renderRepairTitle(s, locale));
      repair.style.display = 'flex';
    } else {
      repair.style.display = 'none';
    }
    if (overlay === 'bounty' && !s.intel) overlay = null;
    if (overlay === 'chassis' && s.phase !== 'build') overlay = null;
    overlayEl.className = `pb-modal${overlay ? ' pb-modal--open' : ''}`;
    if (overlay === 'opponent' && (!s.intel || view !== 'prep')) overlay = null;
    put(
      overlayEl,
      overlay === 'bounty'
        ? renderBountyDetail(s, locale)
        : overlay === 'chassis'
          ? renderChassisPicker(s, locale)
          : overlay === 'opponent' && s.intel
            ? renderOpponentCard(s.intel.name, s.intel.build, locale)
            : '',
    );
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
      } else if (menuOpen) {
        menuOpen = false;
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
        menuOpen = false;
        paint();
        codex.open();
        break;
      case 'garage':
        menuOpen = false;
        paint();
        garage.open();
        break;
      case 'restart':
        menuOpen = false;
        paint();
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
      case 'menu':
        menuOpen = !menuOpen;
        paint();
        break;
      case 'start':
        actions.onStartBattle?.();
        break;
      case 'returnPrep':
        actions.onReturnToPrep?.();
        break;
      case 'opponent':
        overlay = 'opponent';
        paint();
        break;
      case 'closeInfo':
        info = null;
        paint();
        break;
      case 'preview':
        actions.onPreviewOffer?.(a.arg ? a.arg : ((ev.target as Element).closest('[data-uid]') as HTMLElement | null)?.dataset.uid ?? '');
        break;
      case 'confirmInstall':
        actions.onConfirmInstall?.(a.arg || ((ev.target as Element).closest('[data-uid]') as HTMLElement | null)?.dataset.uid || '');
        break;
      case 'closePreview':
        actions.onClosePreview?.();
        break;
      case 'info': {
        const el = (ev.target as Element).closest('[data-act="info"]') as HTMLElement | null;
        const part = el?.dataset.part as PartId | undefined;
        if (part) {
          const star = (Number(el?.dataset.star) || 1) as StarLevel;
          info = info && info.part === part && info.star === star && !info.hover ? null : { part, star, hover: false };
          paint();
        }
        break;
      }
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

  // Desktop hover shows the same card; touch never hovers (the chips and long-press cover it).
  root.addEventListener('pointerover', (ev: Event) => {
    const pe = ev as PointerEvent;
    if (pe.pointerType !== 'mouse' || view !== 'prep') return;
    const el = (ev.target as Element | null)?.closest?.('[data-hover]') as HTMLElement | null;
    const part = el?.dataset.part as PartId | undefined;
    if (!part) return;
    const star = (Number(el?.dataset.star) || 1) as StarLevel;
    if (info && info.part === part && info.star === star) return;
    info = { part, star, hover: true };
    paint();
  });
  root.addEventListener('pointerout', (ev: Event) => {
    const pe = ev as PointerEvent;
    if (pe.pointerType !== 'mouse' || !info?.hover) return;
    const el = (ev.target as Element | null)?.closest?.('[data-hover]');
    const to = (pe as unknown as { relatedTarget?: Node | null }).relatedTarget;
    if (!el || (to && el.contains(to))) return;
    info = null;
    paint();
  });
  // A press anywhere outside the card dismisses a tap-opened card (the canvas keeps its own drags).
  const onDocDown = (ev: Event): void => {
    const t = ev.target as Node | null;
    if (info && !info.hover && t && !infoEl.contains(t) && !((t as Element).closest?.('[data-act="info"]'))) {
      info = null;
      paint();
    }
    if (menuOpen && t && !util.contains(t)) {
      menuOpen = false;
      paint();
    }
  };
  doc.addEventListener?.('pointerdown', onDocDown, true);

  parent.appendChild(root);
  paint();

  const popTimers = new Set<ReturnType<typeof setTimeout>>();
  return {
    element: root,
    codex,
    certificate,
    garage,
    getLocale: () => locale,
    getView: () => view ?? 'prep',
    showPartInfo(part, star = 1) {
      info = { part, star, hover: false };
      paint();
    },
    hidePartInfo() {
      if (!info) return;
      info = null;
      paint();
    },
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
      // The previous round's combo and joule count must never survive into the next workshop.
      combo.textContent = '';
      joules.textContent = '';
      if (clearPops) pops.innerHTML = '';
    },
    setBattle(status) {
      if (!status) {
        put(vs, '');
        return;
      }
      const M = MESSAGES[locale];
      const pct = (v: number): number => Math.max(0, Math.min(100, Math.round(v * 100)));
      put(
        vs,
        `<div class="pb-vs__side"><span class="pb-vs__name">${esc(M.info.you)} · ${esc(status.playerName)}</span><span class="pb-vs__bar" role="img" aria-label="HP ${pct(status.player)}%"><i style="width:${pct(status.player)}%"></i></span></div>` +
          `<div class="pb-vs__side pb-vs__side--foe"><span class="pb-vs__name">${esc(status.enemyName)}</span><span class="pb-vs__bar pb-vs__bar--foe" role="img" aria-label="HP ${pct(status.enemy)}%"><i style="width:${pct(status.enemy)}%"></i></span></div>`,
      );
    },
    pushEvent(text) {
      const el = doc.createElement('div');
      el.className = 'pb-event';
      el.textContent = text;
      events.appendChild(el);
      while (events.children.length > 3) events.children[0]?.remove();
      const t = setTimeout(() => {
        popTimers.delete(t);
        el.remove();
      }, 2200);
      popTimers.add(t);
    },
    isModalOpen: () => codex.isOpen() || garage.isOpen() || certificate.isOpen() || overlay !== null || isTextFieldFocused(doc),
    setLocale,
    dispose() {
      doc.removeEventListener?.('pointerdown', onDocDown, true);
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
