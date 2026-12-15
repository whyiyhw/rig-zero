/**
 * RIG-0 v2 HUD. Implements the frozen `HudController` contract.
 *
 * Every visible label comes from `MESSAGES[locale]`; the only literals left are
 * decorative glyphs. The HUD is string-rendered per section and each section
 * only touches the DOM when its markup changed.
 */

import { AI_INTENT_KEYS, CHASSIS_IDS, SLOT_IDS, type ChassisId, type Loadout, type PartId, type RoundStatus, type StarLevel, type StarMap, type SynergyId } from '@core/clashTypes';
import type { CertificateParams, HudController, HudState, PopupKind } from '@core/contracts';
import { BOUNTY_LAST_ROUND, BOUNTY_OPEN_ROUND, CHASSIS_ROUND, ENDLESS_MAX_ROUND, KNOB_UNLOCK_ROUND, type BountyMode } from '@core/draft';
import { formatMessage, MESSAGES, LOCALES, LOCALE_REGISTRY, localeEntry, type Locale } from '@core/i18n';
import { OVERCLOCK_BLUE_MAX, OVERCLOCK_DETENTS, OVERCLOCK_MIN, OVERCLOCK_RED_MIN, makeBuild, overclockFromIndex, overclockIndexOf, partInfoOf, ROUND_COUNT } from '@core/parts';
import { PREP_OC_PX, PREP_STRIP_PX } from '@core/layout';
import type { ThreatKey, AdviceReason } from '@core/guidance';
import type { SlotId, WinReason } from '@core/clashTypes';
import { renderDefeatDiagnosis, renderDefeatHint, type DefeatInput } from './postgamePanel';
import { createCertificateModal, type CertificateModal, type PostgameAct } from './certificateModal';
import { createChangelogModal, type ChangelogModal } from './changelogModal';
import { createStrategyModal, type StrategyModal } from './strategyModal';
import { createOnboardingModal, type OnboardingModal } from './onboardingModal';
import { createSeenStore, TIP_IDS, type SeenStore, type TipId } from './onboardingPref';
import { createCodexModal, type CodexModal } from './codexModal';
import { createGarageModal, type GarageBindings, type GarageModal } from './garageModal';
import { EMPTY_CODEX, type CodexProgress } from '@core/achievements';
import { getLocale, setLocale as setSharedLocale } from './locale';
import { renderIcon } from './icons';
import { renderOpponentCard, renderPartCard, type PreviewCardData } from './partInfo';
import { actionOf, ensureStyles, esc, isTextFieldFocused, type HostElement } from './uiKit';
import type { ManifestV2 } from '@core/contracts';
import { VERSION } from '@core/version';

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
  /** "Take off" on this round's pick (info strip of a mounted part). */
  onUninstall?(slot: SlotId | null): void;
  /** A conveyor chip was tapped: preview that card (a second tap installs). */
  onPreviewOffer?(uid: string): void;
  /** The preview card's close button (or tapping outside it). */
  onClosePreview?(): void;
  /** The overclock slider moved; the value is already a legal detent. */
  onOverclock?(value: number): void;
  /** A button of the certificate's after-the-run block (see `postgamePanel.ts`). */
  onPostgame?(act: PostgameAct, arg: string): void;
  /** Menu: start today's challenge. */
  onDaily?(): void;
  /** Menu: flip the opponent difficulty (normal / targeted) of free play. */
  onToggleDifficulty?(): void;
  /** Menu (when entered from Zero Bay Hub): return to the campaign hub without tearing down the WebGL shell. */
  onReturnToHub?(): void;
  /** Switch cleanly to the Free Test Bench (Sandbox) without tearing down the WebGL shell. */
  onOpenSandbox?(): void;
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
  /** Out-of-run parts unlocked so far (v0.3): the codex shows the others as locked, with how to unlock. */
  readonly getUnlockedParts?: () => readonly PartId[];
  /** What this player has already read (default: the real store; `?test=1` keeps it in memory). */
  readonly seen?: SeenStore;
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
  /** Predicted impact (J) of the current machine against the current opponent, for the chip beside the car. */
  readonly predicted?: number;
  readonly danger?: boolean;
  readonly overclock?: number;
  readonly knobVisible?: boolean;
  /** Result panel may show "back to prep" (false on the final verdict, which opens the certificate). */
  readonly canReturn?: boolean;
  /** Result panel: who got knocked about and why (`who` null = the player's own machine, '' = the wall). */
  readonly verdict?: { readonly who: string | null; readonly reason: WinReason } | null;
  /**
   * Labels on the sockets while a card is dragged or previewed (canvas px of each ring centre, ring
   * radius): what a drop there does; `target` = where the preview will go, `hover` = under the card.
   */
  readonly slotChips?: readonly { readonly slot: SlotId; readonly x: number; readonly y: number; readonly r: number; readonly kind: 'new' | 'star' | 'replace'; readonly target: boolean; readonly hover: boolean }[];
  /** One short prep-page notice (e.g. why a part cannot come off); replaces the strip's tip line. */
  readonly notice?: string | null;
  /** What kind of run this is (v0.3): today's challenge, or a free run at an overload level (0 = plain, no badge). */
  readonly mode?: { readonly kind: 'daily' } | { readonly kind: 'overload'; readonly level: number } | null;
  /** Bumped by the entry on every new run: per-run HUD memory (the impact "a -> b" delta) starts over. */
  readonly runId?: number;
  /** Opponent difficulty of free play (v0.4); null on a daily (no toggle there). */
  readonly difficulty?: 'normal' | 'targeted' | null;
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
  // A targeted opponent (v0.4) is marked on its own button below: it never adds a badge here.
  const aiBadge = ai?.provider && ai.mode !== 'counter'
    ? `<span class="pb-badge pb-badge--ai" data-ai="${esc(ai.mode ?? '')}" title="${esc(aiIntentText(locale, ai))}">${esc(aiBadgeText(locale, ai))}</span>`
    : '';
  const prep = viewOfPhase(state.phase) === 'prep';
  // A targeted opponent (v0.4) swaps the crossed swords for a target mark: same width, no new chip.
  const targeted = ai?.mode === 'counter';
  const foe = state.opponent
    ? prep && state.intel
      ? `<button class="pb-foe${targeted ? ' pb-foe--counter' : ''}" type="button" data-act="opponent"${targeted ? ` data-intent="${esc(ai?.intentKey ?? '')}"` : ''} aria-label="${esc(M.info.opponentTitle)}"><span aria-hidden="true">${targeted ? '🎯' : '⚔'}</span><span class="pb-foe__name">${esc(shortName(state.opponent))}</span></button>`
      : `<span class="pb-foe pb-foe--static"><span class="pb-foe__name">${esc(state.opponent)}</span></span>`
    : '';
  // The run's kind rides on the round badge ("2/6" + level or daily tag): no extra chip, so the top bar
  // never grows and the opponent button keeps its room on a 360px phone.
  const mode = (state as HudState & HudViewExtras).mode;
  // An endless run counts past the story six: its badge is "7/999", never clamped.
  const endless = state.endless === true && state.round > ROUND_COUNT;
  const roundRaw = Math.min(Math.max(state.round, 1), ROUND_COUNT);
  const completedRounds = state.roundStatus.filter((r) => r === 'won' || r === 'avenged').length;
  const isRoundClearEnd = state.phase === 'roundEnd' && state.banner?.kind === 'clear';
  const displayRound = endless ? state.round : isRoundClearEnd ? Math.max(1, completedRounds || roundRaw - 1) : roundRaw;
  const round = `${displayRound}/${endless ? ENDLESS_MAX_ROUND : ROUND_COUNT}`;
  const roundText = endless
    ? formatMessage(M.postgame.roundEndless, { round })
    : mode?.kind === 'daily'
      ? formatMessage(M.postgame.roundDaily, { round })
      : mode?.kind === 'overload' && mode.level > 0
        ? formatMessage(M.postgame.roundOverload, { round, n: mode.level })
        : round;
  const roundTitle = isRoundClearEnd
    ? formatMessage(M.info.roundDone, { n: displayRound, total: ROUND_COUNT })
    : endless
      ? formatMessage(M.hud.roundOf, { n: state.round, total: ENDLESS_MAX_ROUND })
      : formatMessage(M.hud.roundOf, { n: roundRaw, total: ROUND_COUNT });
  const modeAttr = mode?.kind === 'daily' ? ' data-mode="daily"' : mode?.kind === 'overload' && mode.level > 0 ? ` data-mode="overload" data-level="${mode.level}"` : '';
  const modeClass = mode?.kind === 'daily' ? ' pb-badge--daily' : mode?.kind === 'overload' && mode.level > 0 ? ' pb-badge--mode' : '';
  return (
    `<span class="pb-badge pb-badge--round${modeClass}"${modeAttr} title="${esc(roundTitle)}">${esc(roundText)}</span>` +
    `<span class="pb-dots" role="list">${dots}</span>` +
    (prep ? `<span class="pb-shield" role="img" aria-label="${esc(M.hud.integrity)} ${state.integrity}/${state.integrityMax}">${cells}</span>` : '') +
    (prep ? foe : '') +
    (state.vsLabel ? `<span class="pb-badge pb-badge--vs pb-badge--challenge">${esc(M.hud.vsBadge)} ${esc(state.vsLabel)}</span>` : '') +
    aiBadge
  );
}

/** At most 8 characters, then an ellipsis. */
export function shortName(name: string): string {
  const chars = Array.from(name);
  return chars.length > 8 ? `${chars.slice(0, 8).join('')}…` : name;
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

const GLOBE_SVG =
  '<svg class="pb-lang__globe" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><ellipse cx="12" cy="12" rx="4" ry="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12h18M5 7.5h14M5 16.5h14" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

/** The single language entry: a 44x44 globe button with the current code as a corner badge. */
export function renderLangButton(locale: Locale, open = false): string {
  const M = MESSAGES[locale];
  return (
    `<button class="pb-btn pb-btn--icon pb-lang" type="button" data-act="langmenu" aria-haspopup="listbox" aria-expanded="${open}" title="${esc(M.lang.toggleTitle)}" aria-label="${esc(M.lang.toggleTitle)}">` +
    `${GLOBE_SVG}<span class="pb-lang__code">${esc(localeEntry(locale).badge)}</span></button>`
  );
}

/** Scrollable language list; every language shows its own name, the current one is ticked. */
export function renderLangSheet(locale: Locale): string {
  const M = MESSAGES[locale];
  const items = LOCALE_REGISTRY.map(
    (e) =>
      `<button class="pb-lang__item${e.code === locale ? ' is-on' : ''}" type="button" role="option" aria-selected="${e.code === locale}" data-act="lang" data-arg="${e.code}" lang="${e.code}">` +
      `<span class="pb-lang__name">${esc(e.name)}</span><span class="pb-lang__tick" aria-hidden="true">${e.code === locale ? '✓' : ''}</span></button>`,
  ).join('');
  return (
    `<div class="pb-lang__backdrop" data-act="closeLang"></div>` +
    `<div class="pb-lang__panel" role="listbox" aria-label="${esc(M.lang.toggleTitle)}"><div class="pb-lang__title">${esc(M.lang.toggleTitle)}</div><div class="pb-lang__list">${items}</div></div>`
  );
}

/** The sound toggle: one icon button, same place on both pages (right of the language globe). */
export function renderMuteButton(locale: Locale, muted: boolean): string {
  const M = MESSAGES[locale];
  return (
    `<button class="pb-btn pb-btn--icon pb-mutebtn${muted ? ' is-muted' : ''}" type="button" data-act="mute" aria-pressed="${muted}" data-muted="${muted}" ` +
    `aria-label="${esc(muted ? M.hud.unmute : M.hud.mute)}" title="${esc(muted ? M.hud.unmute : M.hud.mute)}">${muted ? '🔇' : '🔊'}</button>`
  );
}

/** Right end of the top bar: language, sound, then (prep page only) the menu. */
export function renderUtilRow(
  locale: Locale,
  view: HudView = 'prep',
  muted = false,
  menuOpen = false,
  langOpen = false,
  difficulty: 'normal' | 'targeted' | null = null,
  hasHub = false,
  hasSandbox = false,
): string {
  const M = MESSAGES[locale];
  const menu =
    view === 'battle'
      ? ''
      : `<div class="pb-menu"><button class="pb-btn pb-btn--icon pb-btn--menu" type="button" data-act="menu" aria-expanded="${menuOpen}" aria-label="${esc(M.info.menu)}">☰</button>` +
        `<div class="pb-menu__panel" style="display:${menuOpen ? 'flex' : 'none'}">${renderActions(locale, difficulty, hasHub, hasSandbox)}${renderMenuVersion(locale)}</div></div>`;
  return renderLangButton(locale, langOpen) + renderMuteButton(locale, muted) + menu;
}

/** Menu items; `difficulty` (free play only) adds the opponent toggle, null hides it (daily). */
export function renderActions(locale: Locale, difficulty: 'normal' | 'targeted' | null = null, hasHub = false, hasSandbox = false): string {
  const M = MESSAGES[locale];
  const D = M.difficulty;
  const on = difficulty === 'targeted';
  const diff = difficulty
    ? `<button class="pb-btn pb-btn--difficulty" type="button" data-act="difficulty" data-difficulty="${difficulty}" aria-pressed="${on}" title="${esc(`${D.label} · ${on ? D.targetedNote : D.normalNote}`)}">` +
      `${esc(formatMessage(D.menuItem, { mode: on ? D.targeted : D.normal }))}</button>`
    : '';
  return (
    `<button class="pb-btn" type="button" data-act="tour">${esc(M.onboarding.menu)}</button>` +
    `<button class="pb-btn" type="button" data-act="strategy">${esc(M.strategy.menu)}</button>` +
    `<button class="pb-btn" type="button" data-act="codex">${esc(M.hud.codex)}</button>` +
    `<button class="pb-btn" type="button" data-act="garage">${esc(M.garage.button)}</button>` +
    `<button class="pb-btn" type="button" data-act="badges">${esc(M.garage.tabBadges)}</button>` +
    `<button class="pb-btn pb-btn--daily" type="button" data-act="daily">${esc(M.postgame.daily)}</button>` +
    diff +
    `<button class="pb-btn" type="button" data-act="restart">${esc(M.hud.restart)}</button>` +
    `<button class="pb-btn" type="button" data-act="changelog">${esc(M.changelog.menu)}</button>` +
    (hasSandbox ? `<button class="pb-btn" type="button" data-act="sandbox" style="gap:6px">${renderIcon('wrench', 16)}<span>${esc(M.sandbox.menuItem)}</span></button>` : '') +
    (hasHub ? `<button class="pb-btn" type="button" data-act="hub">${esc(M.campaign.returnToHub)}</button>` : '')
  );
}

/** The only place the version shows: one quiet line under the menu's buttons (no top-bar button, no pop-up). */
export function renderMenuVersion(locale: Locale): string {
  return `<div class="pb-menu__ver" data-role="version">${esc(formatMessage(MESSAGES[locale].changelog.versionLine, { v: VERSION }))}</div>`;
}

/** Predicted impact chip (+ the -> delta after an install) and the active synergy tags, beside the machine. */
export function renderPred(state: HudState, locale: Locale, delta: { from: number; to: number } | null): string {
  const M = MESSAGES[locale];
  const x = state as HudState & HudViewExtras;
  const j = Math.round(x.predicted ?? 0);
  const syn = state.synergies
    .map((id) => `<span class="pb-pill pb-pill--syn" data-synergy="${id}">${SYNERGY_GLYPH[id]} ${esc(M.synergy[id].name)}</span>`)
    .join('');
  return (
    `<span class="pb-pred__chip${x.danger ? ' pb-pred__chip--danger' : ''}" data-joules="${j}">${esc(M.info.impact)} <b>${j > 0 ? j : '--'} J</b>` +
    (delta ? `<span class="pb-pred__delta" aria-live="polite">${delta.from} → ${delta.to}</span>` : '') +
    `</span>${syn}`
  );
}

/** Chassis refit button and the folded bounty capsule (round 3 onwards). */
export function renderChips(state: HudState, locale: Locale): string {
  const M = MESSAGES[locale];
  if (state.round < CHASSIS_ROUND || state.phase !== 'build') return '';
  return `<button class="pb-btn" type="button" data-act="refit">${esc(M.codex.chassisTitle)}</button>` + renderBountyCapsule(state, locale);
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

const signedStat = (n: number, digits = 0): string => (n === 0 ? '' : `${n > 0 ? '+' : '−'}${Math.abs(digits ? Number(n.toFixed(digits)) : n)}`);

function statChip(label: string, value: string, delta: number, good: 'up' | 'neutral', digits = 0): string {
  const d = signedStat(delta, digits);
  const cls = d === '' || good === 'neutral' ? 'pb-delta--flat' : delta > 0 ? 'pb-delta--up' : 'pb-delta--down';
  // Two lines (label over value): four chips fit a 360 px phone in any language, nothing is cut.
  return `<span class="pb-schip"><i>${esc(label)}</i><span class="pb-schip__v"><b>${esc(value)}</b>${d ? `<em class="${cls}">${esc(d)}</em>` : ''}</span></span>`;
}

/** The confirm button text names where the part goes: "Install to Tail", "Star up Tail ★2", "Replace Tail". */
export function goLabel(p: PreviewCardData, locale: Locale): string {
  const M = MESSAGES[locale];
  const slot = M.slot[p.slot];
  if (p.kind === 'star') return formatMessage(M.preview.goStar, { slot, to: p.toStar });
  if (p.kind === 'replace') return formatMessage(M.preview.goReplace, { slot });
  return formatMessage(M.preview.goNew, { slot });
}

function partRows(
  part: PartId,
  star: StarLevel,
  locale: Locale,
  p: PreviewCardData | null,
  closeAct: string,
  mounted: MountedInfo | null = null,
): string {
  const M = MESSAGES[locale];
  const info = partInfoOf(part, star);
  // In a preview the confirm button already names the socket; the tail then only says what is pushed out.
  // a mounted part names the socket it actually sits in; a belt card its usual one
  const tail = !p
    ? `${esc(M.slot[mounted ? mounted.slot : info.slot])}`
    : p.kind === 'replace' && p.replaced
      ? `${esc(formatMessage(M.preview.replace, { name: M.parts[p.replaced].name }))}`
      : '';
  const action = p
    ? `<button class="pb-btn pb-strip__go" type="button" data-act="confirmInstall" data-uid="${esc(p.uid)}" data-slot="${p.slot}">${esc(goLabel(p, locale))}</button>`
    : mounted?.undoable
      ? `<button class="pb-btn pb-strip__go pb-strip__go--off" type="button" data-act="uninstall" data-arg="${mounted.slot}">${esc(mounted.bench ? M.preview.uninstallRepick : M.preview.uninstall)}</button>`
      : '';
  const row3 = p
    ? `${esc(M.preview.tapSlot)}`
    : mounted && !mounted.undoable
      ? `${esc(M.preview.onlyReplace)}`
      : mounted?.bench
        ? `${esc(mounted.bench.forfeitsSwap ? M.preview.leavesBenchSwap : M.preview.leavesBench)}`
        : esc(M.parts[part].effect);
  // A part going into an empty socket has nothing to compare with: its delta would just repeat the value.
  const d = p && p.kind !== 'new' ? p : { massDelta: 0, hpDelta: 0, thrustDelta: 0, powerDelta: 0 };
  return (
    `<div class="pb-strip__row1"><span class="pb-rarity pb-rarity--${info.rarity.toLowerCase()}">${esc(M.rarity[info.rarity])}</span>` +
    `<strong class="pb-strip__name">${esc(M.parts[part].name)}</strong><span class="pb-strip__slot">${tail}</span>` +
    action +
    `<button class="pb-btn pb-btn--icon" type="button" data-act="details" data-part="${part}" data-star="${star}" aria-label="${esc(M.info.details)}">ⓘ</button>` +
    `<button class="pb-btn pb-btn--icon" type="button" data-act="${closeAct}" aria-label="${esc(M.info.close)}">✕</button></div>` +
    `<div class="pb-strip__row2">` +
    statChip(M.info.mass, `${info.mass}${M.units.kg}`, d.massDelta, 'neutral', 1) +
    statChip(M.info.hp, `${info.hp}`, d.hpDelta, 'up') +
    statChip(M.info.thrust, info.thrust > 0 ? `${info.thrust}${M.units.newtons}` : '-', d.thrustDelta, 'up') +
    statChip(M.info.power, `×${info.power}`, d.powerDelta, 'up', 2) +
    `</div><div class="pb-strip__row3${p || mounted ? ' pb-strip__row3--tip' : ''}">${row3}</div>`
  );
}

/** The machine and the foe of the round just lost, as the diagnosis reads them off the HUD state. */
export function defeatInputOf(state: HudState): DefeatInput {
  const x = state as HudState & HudViewExtras & HudBuildExtras;
  return {
    reason: x.defeatReason ?? null,
    build: makeBuild(x.loadout ?? {}, { chassis: x.chassis ?? 'standard', stars: x.stars ?? {}, overclock: x.overclock ?? OVERCLOCK_MIN }),
    enemy: x.intel ? x.intel.build : null,
  };
}

/** The repair bench's diagnosis: the whole block the first visit, one quiet line once folded. */
export function renderRepairStrip(state: HudState, locale: Locale, folded: boolean): string {
  const M = MESSAGES[locale];
  const R = M.repair;
  const input = defeatInputOf(state);
  const toggle = input.reason
    ? folded
      ? `<button class="pb-btn pb-diag__toggle" type="button" data-act="diagExpand" aria-expanded="false">${esc(R.detailOpen)}</button>`
      : `<button class="pb-btn pb-diag__toggle" type="button" data-act="diagCollapse" aria-expanded="true">${esc(R.detailClose)}</button>`
    : '';
  const head =
    `<div class="pb-strip__row1"><strong class="pb-strip__name">${esc(R.title)}</strong>` +
    `<span class="pb-shield">${Array.from({ length: state.integrityMax }, (_, i) => `<span class="pb-cell${i < state.integrity ? '' : ' pb-cell--lost'}"></span>`).join('')}</span>` +
    `<span class="pb-strip__slot"></span>${toggle}</div>`;
  if (!input.reason) return head;
  return head + (folded ? renderDefeatHint(input, locale) : renderDefeatDiagnosis(input, locale));
}

/**
 * A part on the machine, as its info card needs it. `undoable` = this round's pick (offer the
 * take-off); `bench` = it sits on the repair bench, where the take-off also leaves the bench, and
 * `forfeitsSwap` says the bench's one swap is still unused (and would be lost).
 */
export interface MountedInfo {
  readonly undoable: boolean;
  readonly slot: SlotId;
  readonly bench?: { readonly forfeitsSwap: boolean };
}

/** The single compact info strip above the candidates: at most three lines, never over the machine. */
export function renderStrip(
  state: HudState,
  locale: Locale,
  info: { part: PartId; star: StarLevel; mounted?: MountedInfo | null } | null,
  diagnosisFolded = false,
): string {
  const x = state as HudState & HudViewExtras;
  const M = MESSAGES[locale];
  if (state.phase === 'repair') {
    // This round's pick can still come off on the bench (it reopens the belt); its card offers that.
    if (info?.mounted?.undoable) return partRows(info.part, info.star, locale, null, 'closeInfo', info.mounted);
    return renderRepairStrip(state, locale, diagnosisFolded);
  }
  if (x.notice) return `<div class="pb-strip__say pb-strip__say--notice" role="status">${esc(x.notice)}</div>`;
  if (x.preview) return partRows(x.preview.part, x.preview.toStar, locale, x.preview, 'closePreview');
  if (info) return partRows(info.part, info.star, locale, null, 'closeInfo', info.mounted ?? null);
  if (x.guide) return `<div class="pb-strip__say pb-strip__say--${x.guide}" data-guide="${x.guide}">${esc(M.guide[x.guide])}</div>`;
  if (x.briefing) {
    const rec = formatMessage(M.brief.recommend, { name: M.parts[x.briefing.part].name, reason: M.brief.reason[x.briefing.reason] });
    return `<div class="pb-strip__say" data-brief="${x.briefing.threat}"><div>⚠ ${esc(M.brief.threat[x.briefing.threat])}</div><div class="pb-strip__rec">★ ${esc(rec)}</div></div>`;
  }
  if (state.hint) return `<div class="pb-strip__say pb-strip__say--hint">${esc(state.hint)}</div>`;
  return `<div class="pb-strip__say pb-strip__say--idle">${esc(M.info.tapToRead)}</div>`;
}

export type TipChoice =
  | { readonly kind: 'overclock' }
  | { readonly kind: 'repair'; readonly full: boolean; readonly left: number; readonly cells: number }
  | { readonly kind: 'bounty' }
  | null;

/**
 * One-shot tips, positioned under the top bar so they never sit on the machine or the start button:
 * the knob the round it unlocks, the repair bench (the whole rule the first time, one line after
 * that, expandable on demand), and the first bounty round. Weighed wording only (`M.tips`).
 */
export function renderTip(tip: TipChoice, locale: Locale): string {
  if (!tip) return '';
  const T = MESSAGES[locale].tips;
  const M = MESSAGES[locale];
  const say =
    tip.kind === 'overclock'
      ? T.overclock
      : tip.kind === 'bounty'
        ? T.bounty
        : tip.full
          ? formatMessage(T.repairFull, { left: tip.left, cells: tip.cells })
          : T.repairShort;
  const actions =
    tip.kind === 'repair' && !tip.full
      ? `<button class="pb-btn pb-tip__btn" type="button" data-act="tipExpand" data-arg="${tip.kind}">${esc(M.info.details)}</button>`
      : `<button class="pb-btn pb-tip__btn pb-tip__btn--go" type="button" data-act="tipDismiss" data-arg="${tip.kind}">${esc(T.dismiss)}</button>`;
  return `<div class="pb-tip__say" data-tip="${tip.kind}">${esc(say)}</div>` + actions;
}

export function renderSlotTag(state: HudState, locale: Locale): string {
  const t = (state as HudState & HudViewExtras).slotTag;
  if (!t) return '';
  const M = MESSAGES[locale];
  const slot = M.slot[t.slot];
  const text =
    t.kind === 'replace' && t.replaced
      ? formatMessage(M.preview.snapReplace, { slot, name: M.parts[t.replaced].name })
      : t.kind === 'star'
        ? formatMessage(M.preview.snapStar, { slot, to: t.toStar })
        : formatMessage(M.preview.snapNew, { slot });
  return `<span class="pb-slottag" data-kind="${t.kind}">${esc(text)}</span>`;
}

/**
 * Socket labels sit under their rings; neighbouring rings are close on a narrow phone, so after
 * layout the labels are nudged down (top to bottom, left to right) until no two of them touch.
 */
export function spreadChips(host: HTMLElement): void {
  const els = Array.from(host.querySelectorAll?.('.pb-slotchip') ?? []) as HTMLElement[];
  if (els.length < 2 || typeof els[0].getBoundingClientRect !== 'function') return;
  const GAP = 3;
  const boxes = els
    .map((el) => ({ el, r: el.getBoundingClientRect(), dy: 0 }))
    .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
  const placed: { l: number; r: number; t: number; b: number }[] = [];
  for (const it of boxes) {
    let t = it.r.top;
    const h = it.r.height;
    for (let guard = 0; guard < 8; guard++) {
      const hit = placed.find((p) => it.r.left < p.r + GAP && it.r.right > p.l - GAP && t < p.b + GAP && t + h > p.t - GAP);
      if (!hit) break;
      t = hit.b + GAP;
    }
    it.dy = t - it.r.top;
    placed.push({ l: it.r.left, r: it.r.right, t, b: t + h });
    if (it.dy > 0) it.el.style.top = `${parseFloat(it.el.style.top || '0') + it.dy}px`;
  }
}

/** Small labels on every socket that can take the dragged / previewed card. */
export function renderSlotChips(state: HudState, locale: Locale): string {
  const chips = (state as HudState & HudViewExtras).slotChips;
  if (!chips || chips.length === 0) return '';
  const M = MESSAGES[locale];
  return chips
    .map((c) => {
      const tpl = c.kind === 'star' ? M.preview.chipStar : c.kind === 'replace' ? M.preview.chipReplace : M.preview.chipNew;
      const text = formatMessage(tpl, { slot: M.slot[c.slot] });
      const cls = `pb-slotchip pb-slotchip--${c.kind}${c.target ? ' is-target' : ''}${c.hover ? ' is-hover' : ''}`;
      return `<span class="${cls}" data-slot="${c.slot}" data-kind="${c.kind}" style="left:${Math.round(c.x)}px;top:${Math.round(c.y + c.r + 4)}px">${esc(text)}</span>`;
    })
    .join('');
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
  const label = pickFirst
    ? x.preview
      ? formatMessage(M.preview.goAndFight, { slot: M.slot[x.preview.slot] })
      : M.info.pickFirst
    : locked
      ? M.info.startLocked
      : M.info.startBattle;
  const disabled = pickFirst ? !x.preview : locked;
  return `<button class="pb-bar__go${disabled ? ' pb-bar__go--locked' : ''}${x.guide === 'lever' ? ' pb-bar__go--guide' : ''}" type="button" data-act="start" aria-disabled="${disabled}">▶ ${esc(label)}</button>`;
}

/** Untouched by then, the knob gets its one-line explanation anyway. */
export const KNOB_TIP_LATE_ROUND = 4;

export function renderResult(state: HudState, locale: Locale): string {
  const M = MESSAGES[locale];
  const b = state.banner;
  if (!b) return '';
  const x = state as HudState & HudViewExtras;
  const can = x.canReturn === true;
  const v = x.verdict;
  const reason = v ? M.certificate.reasons[v.reason] : '';
  // the wall needs no name: "wall cleared" says it all
  const why = v ? `<div class="pb-result__why">${esc(v.who === '' ? reason : `${v.who === null ? M.info.you : v.who} · ${reason}`)}</div>` : '';
  // the wall taught the loop; this line hands the player the next idea: read the foe, then pick
  const lesson =
    b.kind === 'clear' && v?.reason === 'wall_cleared' && can ? `<div class="pb-result__lesson" data-role="lesson">${esc(M.learn.firstClear)}</div>` : '';
  const nextLabel =
    can && state.banner?.kind === 'clear' && typeof state.round === 'number' && state.round >= 2 && (state.round <= ROUND_COUNT || (state.endless === true && state.round < ENDLESS_MAX_ROUND))
      ? formatMessage(M.info.prepNextRound, { n: state.round })
      : M.info.backToPrep;
  return `<div class="pb-result__text">${esc(b.text)}</div>` + why + lesson + (can ? `<button class="pb-bar__go" type="button" data-act="returnPrep">${esc(nextLabel)}</button>` : '');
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
  /** Release notes sheet; opened only from the menu's entry. */
  readonly changelog: ChangelogModal;
  /** Field notes (how a round is won, tricks and counters); opened only from the menu's entry. */
  readonly strategy: StrategyModal;
  /** The three-screen "how to play": the menu's entry only - the first run teaches by playing. */
  readonly onboarding: OnboardingModal;
  getLocale(): Locale;
  getView(): HudView;
  /** `mounted`: the part sits on the machine; `undoable` = this round's pick (offer "Take off"). */
  showPartInfo(part: PartId, star?: StarLevel, mounted?: MountedInfo): void;
  /** Both machines' durability fractions for the battle page; null clears it. */
  setBattle(status: { playerName: string; enemyName: string; player: number; enemy: number } | null): void;
  /** One short key-event line on the battle page. */
  pushEvent(text: string): void;
  hidePartInfo(): void;
  /** ~1.5 s cue: the page just turned a quarter, turn the phone to match. */
  dispose(): void;
}

type Overlay = 'chassis' | 'bounty' | 'opponent' | 'part' | null;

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
  // One row, <= 48px: round / dots / integrity / opponent on the left, language + menu on the right.
  const top = makeIn(stack, 'pb-top');
  const topCard = doc.createElement('div');
  topCard.className = 'pb-card';
  top.appendChild(topCard);
  const util = makeIn(stack, 'pb-util-row');
  const pred = make('pb-pred');
  const modePill = doc.createElement('button');
  modePill.type = 'button';
  modePill.className = 'pb-mode-pill';
  modePill.setAttribute('data-act', 'sandbox');
  root.appendChild(modePill);
  // The battle page's one information row under the HP bars: the cumulative readout on the left, the
  // key events centred in the width that is left. Laid out as one flex row, so a long event line can
  // never run into the readout (on a phone the two met whenever a part shook loose).
  const battleRow = make('pb-btop');
  const ticker = makeIn(battleRow, 'pb-ticker');
  const combo = doc.createElement('span');
  combo.className = 'pb-ticker__combo';
  const joules = doc.createElement('span');
  joules.className = 'pb-ticker__joules';
  const tickerLabel = doc.createElement('span');
  tickerLabel.className = 'pb-ticker__label';
  ticker.appendChild(combo);
  ticker.appendChild(joules);
  ticker.appendChild(tickerLabel);
  const pops = make('pb-pops');
  const banner = make('pb-banner');
  const overlayEl = make('pb-modal');
  const chips = make('pb-chips');
  // Overclock row: built once (a re-rendered range input would drop the thumb mid-drag).
  const ocRow = make('pb-oc');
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
  let ocDragging = false;
  const strip = make('pb-strip');
  const slotTag = make('pb-slottag-host');
  const slotChips = make('pb-slotchips');
  const vs = make('pb-vs');
  const events = makeIn(battleRow, 'pb-events');
  const result = make('pb-result');
  const bar = make('pb-bar');
  const wipe = make('pb-wipe');
  const upright = make('pb-upright');
  const langEl = make('pb-lang__sheet');
  // tip host sits in the HUD flow (fixed, under the top bar, above the machine): its place only
  const tipEl = make('pb-tip');
  let langOpen = false;
  let menuOpen = false;
  /** What this player has read: the tour once, each mechanic once. */
  const seenStore: SeenStore = options.seen ?? createSeenStore();
  let seen = seenStore.get();
  /** The tip on screen is dismissed for this occasion (a new repair / round starts a new one). */
  let tipClosed: TipId | null = null;
  let tipOccasion = '';
  /** The compact repair line was expanded to the whole rule for this visit. */
  let tipExpanded = false;
  /** The repair diagnosis block was folded to one quiet line for this visit. */
  let diagnosisFolded = false;
  /** Per-run repair counter: the first bench of a run shows the whole diagnosis, later ones fold. */
  let diagRunId: number | undefined;
  let diagRepairsThisRun = 0;
  let diagOccasion = '';
  let view: HudView | null = null;
  let info: { part: PartId; star: StarLevel; hover: boolean; mounted?: MountedInfo | null } | null = null;
  let detail: { part: PartId; star: StarLevel } | null = null;
  let predDelta: { from: number; to: number } | null = null;
  let lastPred: number | null = null;
  let predTimer: ReturnType<typeof setTimeout> | null = null;
  let predRun: number | undefined;

  const html = new Map<HostElement, string>();
  const put = (el: HostElement, markup: string): void => {
    if (html.get(el) === markup) return;
    html.set(el, markup);
    el.innerHTML = markup;
  };

  const codex = createCodexModal(root, {
    locale,
    manifest: options.manifest,
    getProgress: options.getCodexProgress ?? (() => EMPTY_CODEX),
    getUnlockedParts: options.getUnlockedParts,
  });
  // Closed until the menu's entry is tapped: nothing about the version ever opens by itself.
  const changelog = createChangelogModal(root, { locale });
  const strategy = createStrategyModal(root, { locale });
  // Reference only: the first run teaches by playing (the round-1 steps, the round-1 lesson, the
  // round-2 briefing, one-shot tips), so this opens from the menu's entry and never by itself.
  const onboarding = createOnboardingModal(root, {
    locale,
    onClose(how) {
      seen = { tour: true, tips: seen.tips };
      seenStore.save(seen);
      if (how === 'done' || how === 'skip') menuOpen = false;
      paint();
    },
  });
  const garage = createGarageModal(root, {
    locale,
    getEntries: () => [],
    getOwned: () => [],
    ...options.garage,
  });
  const certificate = createCertificateModal(root, {
    onRestart: () => actions.onRestart?.(),
    onClose: () => actions.onCloseArchive?.(),
    onPostgame: (act, arg) => actions.onPostgame?.(act, arg),
    copy: options.copy,
  });

  const zoneText = (oc: number): { zone: 'blue' | 'yellow' | 'red'; text: string } => {
    const M = MESSAGES[locale].hud;
    if (oc >= OVERCLOCK_RED_MIN) return { zone: 'red', text: M.zoneRed };
    if (oc > OVERCLOCK_BLUE_MAX + 0.025) return { zone: 'yellow', text: M.zoneYellow };
    return { zone: 'blue', text: M.zoneBlue };
  };

  const paint = (): void => {
    const s = state;
    if (s) muted = s.muted;
    const M0 = MESSAGES[locale];
    put(util, renderUtilRow(locale, s ? viewOfPhase(s.phase) : 'prep', muted, menuOpen, langOpen, (s as (HudState & HudViewExtras) | null)?.difficulty ?? null, Boolean(actions.onReturnToHub), Boolean(actions.onOpenSandbox)));
    put(langEl, langOpen ? renderLangSheet(locale) : '');
    langEl.className = `pb-lang__sheet${langOpen ? ' pb-lang__sheet--open' : ''}`;
    if (!s) return;
    const nextView = viewOfPhase(s.phase);
    if (nextView !== view) {
      const first = view === null;
      view = nextView;
      info = null;
      detail = null;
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
    const xs = s as HudState & HudViewExtras;
    const deckBar = Math.round(s.consoleHeight); // deck + start bar, as laid out by the scene
    const knob = xs.knobVisible === true;

    put(bar, prep ? renderPrepBar(s, locale) : '');
    bar.style.display = prep && !overlay ? 'flex' : 'none';

    // info strip (never floats over the machine)
    if (xs.preview) info = null;
    // The repair diagnosis: the first bench of a run shows it whole, later ones fold to one quiet
    // line the player can open again. A new run starts the count over.
    if (s.phase === 'repair') {
      if (xs.runId !== diagRunId) {
        diagRunId = xs.runId;
        diagRepairsThisRun = 0;
        diagOccasion = '';
        diagnosisFolded = false;
      }
      const occasion = `${s.round}:${s.integrity}`;
      if (occasion !== diagOccasion) {
        diagOccasion = occasion;
        diagnosisFolded = diagRepairsThisRun > 0;
        diagRepairsThisRun++;
      }
    } else {
      diagOccasion = '';
    }
    put(strip, prep ? renderStrip(s, locale, info, s.phase === 'repair' && diagnosisFolded) : '');
    strip.style.display = prep ? 'flex' : 'none';
    strip.style.bottom = `${deckBar}px`;
    // Hug the content (a one-line tip is not a tall empty card); never grow past the reserved row.
    strip.style.height = 'auto';
    strip.style.maxHeight = `${PREP_STRIP_PX}px`;

    // overclock row (round 2 onwards)
    const showOc = prep && knob;
    ocRow.style.display = showOc ? 'flex' : 'none';
    ocRow.style.bottom = `${deckBar + PREP_STRIP_PX}px`;
    if (showOc) {
      const oc = xs.overclock ?? 1;
      const z = zoneText(oc);
      const labelHtml = `${esc(M0.hud.overclock)} <b>×${oc.toFixed(2)}</b> <span class="pb-oc__zone pb-oc__zone--${z.zone}">${esc(z.text)}</span>`;
      put(ocLabel, labelHtml);
      const idx = String(overclockIndexOf(oc));
      if (!ocDragging && ocRange.value !== idx) ocRange.value = idx;
      ocRange.setAttribute('aria-label', M0.hud.overclock);
    }

    // chips row (chassis refit + bounty), round 3 onwards
    const chipMarkup = prep ? renderChips(s, locale) : '';
    put(chips, chipMarkup);
    chips.style.display = chipMarkup ? 'flex' : 'none';
    chips.style.bottom = `${deckBar + PREP_STRIP_PX + (knob ? PREP_OC_PX : 0)}px`;

    // predicted impact chip + synergy tags; a new run never shows the last run's "a -> b"
    if (xs.runId !== undefined && xs.runId !== predRun) {
      predRun = xs.runId;
      lastPred = null;
      predDelta = null;
      if (predTimer) clearTimeout(predTimer);
      predTimer = null;
    }
    const j = Math.round(xs.predicted ?? 0);
    if (lastPred !== null && j !== lastPred && prep) {
      predDelta = { from: lastPred, to: j };
      if (predTimer) clearTimeout(predTimer);
      predTimer = setTimeout(() => {
        predDelta = null;
        predTimer = null;
        paint();
      }, 1900);
    }
    lastPred = j;
    put(pred, prep ? renderPred(s, locale, predDelta) : '');

    // the tour (menu entry only) folds away when the page turns to the clash. (A sheet opened over
    // it - the language list - is not a reason to fold the card: the reader keeps their place.)
    if (!prep && onboarding.isOpen()) onboarding.hide();
    // the tour owns the strip between the top bar and the rig while it is up: the chip steps aside
    pred.style.display = prep && !onboarding.isOpen() ? 'flex' : 'none';
    const showSandboxPill = prep && Boolean(actions.onOpenSandbox) && !onboarding.isOpen();
    put(modePill, showSandboxPill ? `${renderIcon('wrench', 16)}<span>${esc(M0.sandbox.pill)}</span>` : '');
    modePill.style.display = showSandboxPill ? 'inline-flex' : 'none';
    // one-shot tips: under the top bar, clear of the machine and the start button, and never under
    // the tour (the tour owns that strip until it is read)
    const tipMarkup = prep && seenStore.allowed && !onboarding.isOpen() ? renderTip(tipNow(s), locale) : '';
    put(tipEl, tipMarkup);
    tipEl.style.display = tipMarkup ? 'flex' : 'none';
    put(slotChips, prep ? renderSlotChips(s, locale) : '');
    spreadChips(slotChips as HTMLElement);
    put(slotTag, prep ? renderSlotTag(s, locale) : '');
    if (xs.slotTag && prep) {
      slotTag.style.left = `${Math.round(xs.slotTag.x)}px`;
      slotTag.style.top = `${Math.round(xs.slotTag.y) - 52}px`;
      slotTag.style.display = 'block';
    } else slotTag.style.display = 'none';
    vs.style.display = view === 'battle' && s.phase === 'clash' ? 'flex' : 'none';
    events.style.display = view === 'battle' && s.phase === 'clash' ? 'flex' : 'none';
    const showResult = s.phase === 'roundEnd' && !!s.banner;
    put(result, showResult ? renderResult(s, locale) : '');
    result.style.display = showResult ? 'flex' : 'none';
    result.className = `pb-result pb-result--${s.banner?.kind ?? 'clear'}`;
    put(upright, `<span class="pb-upright__icon" aria-hidden="true"></span><span>${esc(M0.info.holdUpright)}</span>`);
    put(topCard, renderTopCard(s, locale));
    // Never let the top card spill under the language / sound / menu buttons: when its content is
    // wider than its share of the bar (narrow phone, long round badge), the round dots go first (the
    // badge already says "2/6").
    const card = topCard as HTMLElement;
    card.classList?.remove('pb-card--tight');
    if (card.scrollWidth > card.clientWidth + 1) card.classList?.add('pb-card--tight');
    // The opponent button gives way next: if its name would be cut off (any language, any width), it
    // shows the icon only and the full name stays one tap away in the opponent sheet.
    const foe = (topCard as HTMLElement).querySelector?.('.pb-foe') as HTMLElement | null;
    const foeName = foe?.querySelector('.pb-foe__name') as HTMLElement | null;
    if (foe && foeName) {
      foe.classList.remove('pb-foe--icon');
      if (foeName.scrollWidth > foeName.clientWidth + 1) foe.classList.add('pb-foe--icon');
    }
    if (s.banner && s.phase !== 'roundEnd') {
      put(banner, esc(s.banner.text));
      banner.className = `pb-banner pb-banner--${s.banner.kind}`;
      banner.style.display = 'block';
    } else {
      banner.style.display = 'none';
    }
    if (overlay === 'bounty' && !s.intel) overlay = null;
    if (overlay === 'chassis' && s.phase !== 'build') overlay = null;
    if (overlay === 'opponent' && (!s.intel || view !== 'prep')) overlay = null;
    if (overlay === 'part' && (!detail || view !== 'prep')) overlay = null;
    overlayEl.className = `pb-modal${overlay ? ' pb-modal--open' : ''}`;
    put(
      overlayEl,
      overlay === 'bounty'
        ? renderBountyDetail(s, locale)
        : overlay === 'chassis'
          ? renderChassisPicker(s, locale)
          : overlay === 'opponent' && s.intel
            ? renderOpponentCard(s.intel.name, s.intel.build, locale, defeatInputOf(s).build, readAiTag(s.intel))
            : overlay === 'part' && detail
              ? `<div class="pb-modal__card">${renderPartCard(detail.part, detail.star, locale)}<button class="pb-btn" type="button" data-act="closeOverlay">${esc(M0.codex.close)}</button></div>`
              : '',
    );
    if (s.certificate) certificate.show({ ...(s.certificate as CertificateParams), locale });
    else certificate.hide();
  };

  /**
   * Which one-shot tip belongs on screen right now, or null: an unread mechanic that has just
   * appeared. A tip is not a modal - it explains, it never blocks the launch key.
   */
  const tipNow = (s: HudState): TipChoice => {
    const x = s as HudState & HudViewExtras;
    if (viewOfPhase(s.phase) !== 'prep') return null;
    const round = Math.min(ROUND_COUNT, Math.max(1, s.round));
    const occasion = `${s.phase}:${round}:${s.integrity}`;
    if (occasion !== tipOccasion) {
      tipOccasion = occasion;
      tipClosed = null;
      tipExpanded = false;
    }
    const read = (id: TipId): boolean => seen.tips.includes(id);
    if (s.phase === 'repair') {
      // The whole rule once; afterwards one compact line that can be expanded again.
      if (tipClosed === 'repair') return null;
      return { kind: 'repair', full: !read('repair') || tipExpanded, left: s.integrity, cells: s.integrityMax };
    }
    // Round 3's own first-time note is the bounty trade: it goes first, even if a knob tip is pending.
    if (round === BOUNTY_OPEN_ROUND && !s.bountyChosen && !read('bounty') && tipClosed !== 'bounty') return { kind: 'bounty' };
    // The knob is explained the moment it is first turned (or, left alone, from KNOB_TIP_LATE_ROUND):
    // round 2 already carries the briefing on the foe, and one new idea per screen is the rule.
    const knobTouched = (x.overclock ?? OVERCLOCK_MIN) > OVERCLOCK_MIN;
    if (round >= KNOB_UNLOCK_ROUND && x.knobVisible === true && (knobTouched || round >= KNOB_TIP_LATE_ROUND) && !read('overclock') && tipClosed !== 'overclock') {
      return { kind: 'overclock' };
    }
    return null;
  };

  /** One tap dismisses the tip (or expands the compact repair line): the mechanic counts as read. */
  const closeTip = (id: TipId, expand = false): void => {
    if (expand) {
      tipExpanded = true;
      paint();
      return;
    }
    tipClosed = id;
    seen = { tour: seen.tour, tips: [...seen.tips.filter((t) => t !== id), id] };
    seenStore.save(seen);
    paint();
  };

  const setLocale = (next: Locale): void => {
    locale = next;
    codex.setLocale(next);
    garage.setLocale(next);
    certificate.setLocale(next);
    changelog.setLocale(next);
    strategy.setLocale(next);
    onboarding.setLocale(next);
    if (ticker.style.display !== 'none') tickerLabel.textContent = MESSAGES[locale].info.totalImpact;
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
      case 'langmenu':
        langOpen = !langOpen;
        menuOpen = false;
        paint();
        break;
      case 'closeLang':
        langOpen = false;
        paint();
        break;
      case 'badges':
        menuOpen = false;
        paint();
        garage.open('badges');
        break;
      case 'lang': {
        const next = LOCALES.find((l) => l === a.arg);
        langOpen = false;
        if (!next) {
          paint();
          return;
        }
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
      case 'hub':
        menuOpen = false;
        paint();
        actions.onReturnToHub?.();
        break;
      case 'sandbox':
        menuOpen = false;
        paint();
        actions.onOpenSandbox?.();
        break;
      case 'daily':
        menuOpen = false;
        paint();
        actions.onDaily?.();
        break;
      case 'difficulty':
        actions.onToggleDifficulty?.();
        break;
      case 'changelog':
        menuOpen = false;
        paint();
        changelog.open();
        break;
      case 'tour':
        menuOpen = false;
        paint();
        onboarding.open();
        break;
      case 'strategy':
        menuOpen = false;
        paint();
        strategy.open();
        break;
      case 'tipDismiss':
      case 'tipExpand': {
        const id = a.arg as TipId;
        if ((TIP_IDS as readonly string[]).includes(id)) closeTip(id, a.act === 'tipExpand');
        break;
      }
      case 'diagCollapse':
        diagnosisFolded = true;
        paint();
        break;
      case 'diagExpand':
        diagnosisFolded = false;
        paint();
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
      case 'details': {
        const el = (ev.target as Element).closest('[data-act="details"]') as HTMLElement | null;
        const part = el?.dataset.part as PartId | undefined;
        if (part) {
          detail = { part, star: (Number(el?.dataset.star) || 1) as StarLevel };
          overlay = 'part';
          paint();
        }
        break;
      }
      case 'preview':
        actions.onPreviewOffer?.(a.arg ? a.arg : ((ev.target as Element).closest('[data-uid]') as HTMLElement | null)?.dataset.uid ?? '');
        break;
      case 'confirmInstall':
        actions.onConfirmInstall?.(a.arg || ((ev.target as Element).closest('[data-uid]') as HTMLElement | null)?.dataset.uid || '');
        break;
      case 'uninstall':
        info = null;
        actions.onUninstall?.((SLOT_IDS as readonly string[]).includes(a.arg) ? (a.arg as SlotId) : null);
        paint();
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
    if (info && !info.hover && t && !strip.contains(t) && !((t as Element).closest?.('[data-act="info"]'))) {
      info = null;
      paint();
    }
    if (menuOpen && t && !util.contains(t)) {
      menuOpen = false;
      paint();
    }
  };
  doc.addEventListener?.('pointerdown', onDocDown, true);
  // Pointer drags drive the slider ourselves (a native range input in a scrolling page can read a
  // finger drag as a scroll). Keyboard input still goes through the native `input` event below.
  let ocPointer: number | null = null;
  const ocFromPointer = (e: PointerEvent): void => {
    const box = (ocRange as HTMLElement).getBoundingClientRect();
    const left = box.left;
    const width = Math.max(1, box.width);
    const p = { x: e.clientX };
    const thumb = 15;
    const k = Math.max(0, Math.min(1, (p.x - left - thumb) / Math.max(1, width - thumb * 2)));
    const idx = String(Math.round(k * (OVERCLOCK_DETENTS - 1)));
    if (ocRange.value === idx) return;
    ocRange.value = idx;
    actions.onOverclock?.(overclockFromIndex(Number(idx)));
  };
  (ocRange as HTMLElement).style.touchAction = 'none';
  ocRange.addEventListener('pointerdown', (e: PointerEvent) => {
    e.preventDefault();
    ocDragging = true;
    ocPointer = e.pointerId;
    try {
      (ocRange as HTMLElement).setPointerCapture(e.pointerId);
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
  ocRange.addEventListener('input', () => {
    actions.onOverclock?.(overclockFromIndex(Number(ocRange.value)));
  });

  parent.appendChild(root);
  paint();

  const popTimers = new Set<ReturnType<typeof setTimeout>>();
  let prevHp = { player: 1, enemy: 1 };
  let trailHp = { player: 1, enemy: 1 };
  let trailTimer: ReturnType<typeof setTimeout> | null = null;
  let lastBattleNames = { playerName: '', enemyName: '' };

  const drawBattleBars = (curP: number, curE: number): void => {
    const M = MESSAGES[locale];
    const pct = (v: number): number => Math.max(0, Math.min(100, Math.round(v * 100)));
    put(
      vs,
      `<div class="pb-vs__side"><span class="pb-vs__name">${esc(M.info.you)} · ${esc(lastBattleNames.playerName)}</span>` +
        `<span class="pb-vs__bar" role="img" aria-label="${esc(M.info.hp)} ${pct(curP)}%"><b class="pb-vs__trail" style="width:${pct(trailHp.player)}%"></b><i style="width:${pct(curP)}%"></i></span></div>` +
        `<div class="pb-vs__side pb-vs__side--foe"><span class="pb-vs__name">${esc(lastBattleNames.enemyName)}</span>` +
        `<span class="pb-vs__bar pb-vs__bar--foe" role="img" aria-label="${esc(M.info.hp)} ${pct(curE)}%"><b class="pb-vs__trail" style="width:${pct(trailHp.enemy)}%"></b><i style="width:${pct(curE)}%"></i></span></div>`,
    );
  };

  return {
    element: root,
    codex,
    certificate,
    garage,
    changelog,
    strategy,
    onboarding,
    getLocale: () => locale,
    getView: () => view ?? 'prep',
    showPartInfo(part, star = 1, mounted) {
      info = { part, star, hover: false, mounted: mounted ?? null };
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
        changelog.setLocale(locale);
        strategy.setLocale(locale);
        onboarding.setLocale(locale);
      }
      paint();
    },
    popup(text, x, y, kind: PopupKind = 'joule') {
      const el = doc.createElement('div');
      el.className = `pb-pop pb-pop--${kind}`;
      el.textContent = text;
      const w = (root as HTMLElement).clientWidth || 0;
      const h = (root as HTMLElement).clientHeight || 0;
      const px = w > 120 ? Math.min(w - 58, Math.max(58, x)) : x;
      const py = h > 160 ? Math.min(h - 90, Math.max(106, y)) : y;
      el.style.left = `${Math.round(px)}px`;
      el.style.top = `${Math.round(py)}px`;
      pops.appendChild(el);
      while (pops.children.length > 3) pops.children[0]?.remove();
      const t = setTimeout(() => {
        popTimers.delete(t);
        el.remove();
      }, 900);
      popTimers.add(t);
    },
    setTicker(c, j) {
      tickerLabel.textContent = MESSAGES[locale].info.totalImpact;
      combo.textContent = `×${c}`;
      joules.textContent = `${Math.round(j)} ${MESSAGES[locale].units.joules}`;
      ticker.style.display = 'flex';
    },
    hideTicker(clearPops = true) {
      ticker.style.display = 'none';
      // The previous round's combo and joule count must never survive into the next workshop.
      tickerLabel.textContent = '';
      combo.textContent = '';
      joules.textContent = '';
      if (clearPops) pops.innerHTML = '';
    },
    setBattle(status) {
      if (!status) {
        prevHp = { player: 1, enemy: 1 };
        trailHp = { player: 1, enemy: 1 };
        if (trailTimer) {
          clearTimeout(trailTimer);
          popTimers.delete(trailTimer);
          trailTimer = null;
        }
        put(vs, '');
        return;
      }
      lastBattleNames = { playerName: status.playerName, enemyName: status.enemyName };
      const clamp = (v: number): number => Math.max(0, Math.min(1, v));
      const curP = clamp(status.player);
      const curE = clamp(status.enemy);
      if (curP > prevHp.player + 0.05) trailHp.player = curP;
      if (curE > prevHp.enemy + 0.05) trailHp.enemy = curE;
      const dropped = curP < prevHp.player - 0.005 || curE < prevHp.enemy - 0.005;
      prevHp = { player: curP, enemy: curE };
      if (dropped && !trailTimer) {
        trailTimer = setTimeout(() => {
          if (trailTimer) popTimers.delete(trailTimer);
          trailTimer = null;
          trailHp = { player: prevHp.player, enemy: prevHp.enemy };
          if (state && view === 'battle') drawBattleBars(prevHp.player, prevHp.enemy);
        }, 220);
        popTimers.add(trailTimer);
      } else if (!dropped && !trailTimer) {
        trailHp = { player: curP, enemy: curE };
      }
      drawBattleBars(curP, curE);
    },
    pushEvent(text) {
      const el = doc.createElement('div');
      const isFirst = text === MESSAGES[locale].info.evFirst;
      el.className = `pb-event${isFirst ? ' pb-event--first' : ''}`;
      el.textContent = text;
      events.appendChild(el);
      while (events.children.length > 2) events.children[0]?.remove();
      const t = setTimeout(() => {
        popTimers.delete(t);
        el.remove();
      }, 1500);
      popTimers.add(t);
    },
    isModalOpen: () => langOpen || codex.isOpen() || garage.isOpen() || certificate.isOpen() || changelog.isOpen() || strategy.isOpen() || overlay !== null || isTextFieldFocused(doc),
    setLocale,
    dispose() {
      if (predTimer) clearTimeout(predTimer);
      if (trailTimer) clearTimeout(trailTimer);
      trailTimer = null;
      doc.removeEventListener?.('pointerdown', onDocDown, true);
      for (const t of popTimers) clearTimeout(t);
      popTimers.clear();
      certificate.hide();
      codex.close();
      changelog.close();
      strategy.close();
      onboarding.hide();
      garage.dispose();
      root.remove();
      codex.element.remove();
      certificate.element.remove();
      changelog.element.remove();
      strategy.element.remove();
      onboarding.element.remove();
    },
  };
}
