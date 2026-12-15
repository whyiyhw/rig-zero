/**
 * RIG-0 Zero Bay Hub & Wreck Salvage HUD:
 * - GATE-0 6-lamp lockdown bar + 6-slot Prototype Zero progress strip
 * - Zone 1-2 stage map + Zone 3-6 Phase-2 preview + Rogue Endurance & Daily dock
 * - Garage inventory, deterministic ★1->★2->★3 welding & seen-blueprint ★1 welding drawer
 * - Post-clash 3-pick-1 Wreck Salvage modal
 *
 * Every visible string reads from `MESSAGES[locale]`. Thin DOM shell with hash-diffed sections.
 */
import {
  campaignCollectionSummary,
  canUpgradePart,
  canWeldBlueprint,
  isGateReady,
  isRogueUnlocked,
  isStageUnlocked,
  PROTOTYPE_SLOTS_TOTAL,
  prototypeCount,
  prototypeSlotsView,
  stageMaxStars,
  upgradeCost,
  weldCostOf,
  type CampaignSave,
  type CampaignStage,
  type CampaignZoneSpec,
} from '@core/campaign';
import { CHASSIS_IDS, PART_IDS, type PartId } from '@core/clashTypes';
import { formatMessage, LOCALES, MESSAGES, type Locale } from '@core/i18n';
import { CAMPAIGN_STAGES, CAMPAIGN_ZONES } from '@core/campaignLevels';
import { TOPBAR_PX } from '@core/layout';
import { clampOverload, OVERLOAD_MAX, overloadRuleOf } from '@core/overload';
import { PART_SPECS } from '@core/parts';
import { renderLangButton, renderLangSheet, renderMuteButton } from './brawlerHud';
import { getLocale, setLocale as setSharedLocale } from './locale';
import { actionOf, ensureStyles, esc, type HostElement } from './uiKit';

export interface HubHudState {
  readonly view: 'hub' | 'salvage';
  readonly save: CampaignSave;
  readonly stages: readonly CampaignStage[];
  readonly nextStageId: string;
  readonly garageOpen: boolean;
  /** Highest free-play overload level currently unlocked (0..5). */
  readonly overloadUnlocked?: number;
  /** Selected overload level for the next Endurance launch from the hub (0..overloadUnlocked). */
  readonly overloadPick?: number;
  /** Deepest endless round ever ridden (client-side best; absent/0 = never). */
  readonly endlessBest?: number;
  readonly salvage?: {
    readonly stage: CampaignStage;
    readonly options: readonly PartId[];
  } | null;
}

export interface HubHudActions {
  onPlayStage?(stageId: string): void;
  onPickSalvage?(part: PartId): void;
  onUpgradePart?(part: PartId): void;
  onWeldBlueprint?(part: PartId): void;
  onPickOverload?(level: number): void;
  onStartRogue?(level?: number): void;
  onStartDaily?(): void;
  onToggleGarage?(open: boolean): void;
  onToggleMute?(): void;
  onLocaleChange?(locale: Locale): void;
}

export interface HubHud {
  readonly element: HTMLElement;
  render(state: HubHudState, muted: boolean): void;
  setLocale(locale: Locale): void;
  isModalOpen(): boolean;
  dockHeight(): number;
  dispose(): void;
}

const HUB_STYLE_ID = 'hub-styles';

const HUB_CSS = `
.hub-hud {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 20;
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  color: #141416;
}
.hub-hud button, .hub-hud [data-act] { pointer-events: auto; }
.hub-header {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  pointer-events: none;
  z-index: 4;
}
.hub-top {
  position: relative;
  min-height: ${TOPBAR_PX}px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: rgba(244, 244, 239, 0.94);
  border-bottom: 2px solid #141416;
  pointer-events: auto;
}
.hub-top__left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 auto;
  flex-wrap: wrap;
}
.hub-title {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
.hub-gate {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 6px;
  background: #141416;
  color: #f4f4ef;
  font-size: 11px;
  font-weight: 800;
  white-space: nowrap;
  flex: none;
}
.hub-lamps { display: inline-flex; align-items: center; gap: 4px; }
.hub-lamp {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  border: 1.5px solid #090a0c;
  background: #e53935;
  box-shadow: 0 0 6px rgba(229, 57, 53, 0.85);
}
.hub-lamp.is-off {
  background: #388e3c;
  box-shadow: none;
  opacity: 0.85;
}
.hub-certpill {
  padding: 2px 7px;
  border-radius: 999px;
  background: #ffd000;
  border: 1.5px solid #141416;
  font-size: 11px;
  font-weight: 900;
  white-space: nowrap;
}
.hub-top__util {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
}
.hub-scrap {
  padding: 4px 8px;
  border-radius: 7px;
  background: #ffd000;
  border: 2px solid #141416;
  font-size: 12px;
  font-weight: 900;
  white-space: nowrap;
}
.hub-btn-garage {
  min-height: 36px;
  padding: 0 10px;
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
}
.hub-proto {
  position: relative;
  padding: 6px 10px 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  pointer-events: none;
}
.hub-proto__tag {
  background: rgba(20, 20, 22, 0.84);
  color: #f4f4ef;
  padding: 3px 7px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
  border: 1px solid rgba(255, 255, 255, 0.16);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.hub-proto__tag.is-on {
  background: #1a2e1d;
  border-color: #66bb6a;
  color: #e8f5e9;
}
/* The same lamp state the top cluster shows, inline on each tag: readable on touch (no tooltip). */
.hub-proto__dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #e53935;
  box-shadow: 0 0 4px rgba(229, 57, 53, 0.8);
  flex: none;
}
.hub-proto__dot.is-off {
  background: #388e3c;
  box-shadow: none;
}
.hub-dock {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  max-height: 54vh;
  overflow-y: auto;
  background: rgba(244, 244, 239, 0.96);
  border-top: 2px solid #141416;
  padding: 8px 10px calc(10px + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: auto;
  z-index: 3;
}
.hub-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 2px solid #141416;
  background: #fff7cf;
  font-size: 12px;
  font-weight: 700;
}
.hub-banner__cta {
  flex: none;
  min-height: 36px;
  padding: 0 12px;
  font-weight: 900;
}
.hub-banner.is-gate {
  border-color: #ff5a1f;
  background: #fff4e8;
}
/* Post-breach banner: the seal is broken, the yard is open — deep-violet accent. */
.hub-banner.is-gate.is-broken {
  border-color: #141416;
  background: #efe7ff;
}
.hub-banner.is-note {
  background: #ededeb;
  border-style: dashed;
  border-color: #8a8d94;
  color: #4f5259;
}
.hub-certpill.is-gate {
  background: #ff5a1f;
  color: #fff8ef;
}
.hub-zones {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.hub-zone {
  background: #ffffff;
  border: 2px solid #141416;
  border-radius: 9px;
  padding: 7px 9px;
}
.hub-zone__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 6px;
}
.hub-zone__title { font-size: 12px; font-weight: 900; }
.hub-zone__sub { font-size: 11px; color: #4f5259; }
.hub-modchip {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 999px;
  background: #ffe0b2;
  border: 1px solid #141416;
  font-size: 10px;
  font-weight: 900;
}
.hub-stagegrid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 6px;
}
.hub-stagebtn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: space-between;
  gap: 3px;
  min-height: 54px;
  padding: 6px 7px;
  border-radius: 8px;
  border: 2px solid #141416;
  background: #f6f6f2;
  text-align: left;
  cursor: pointer;
  font-size: 11px;
  color: #141416;
}
.hub-stagebtn.is-next {
  background: #fff2b2;
  box-shadow: 0 0 0 2px #ff5a1f inset;
}
.hub-stagebtn.is-cleared {
  background: #eef7ee;
}
.hub-stagebtn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.hub-stagebtn__id {
  display: flex;
  width: 100%;
  justify-content: space-between;
  align-items: center;
  font-weight: 900;
  font-size: 11px;
}
.hub-stagebtn__name {
  font-weight: 700;
  font-size: 11px;
  line-height: 1.2;
}
.hub-stagebtn__stars {
  font-size: 11px;
  letter-spacing: 1px;
  color: #b58900;
}
.hub-chip {
  font-size: 10px;
  padding: 0 4px;
  border-radius: 4px;
  background: #141416;
  color: #ffd000;
  font-weight: 900;
}
.hub-bottomrow {
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
}
.hub-bottomrow.is-single { grid-template-columns: 1fr; }
.hub-modedock {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: stretch;
  background: #ffffff;
  border: 2px solid #141416;
  border-radius: 9px;
  padding: 7px 9px;
}
.hub-modedock__head {
  width: 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.hub-modedock__title {
  font-size: 11px;
  font-weight: 900;
}
.hub-olbadge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  background: #ff5a1f;
  color: #fff8ef;
  border: 1.5px solid #141416;
  font-size: 10px;
  font-weight: 900;
}
.hub-olbest {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  background: #efe7ff;
  color: #141416;
  border: 1.5px solid #141416;
  font-size: 10px;
  font-weight: 900;
  white-space: nowrap;
}
.hub-olrow {
  width: 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 800;
}
.hub-olchip {
  min-width: 40px;
  min-height: 40px;
  padding: 2px 10px;
  border-radius: 6px;
  border: 1.5px solid #141416;
  background: #f6f6f2;
  color: #141416;
  font-size: 12px;
  font-weight: 900;
  cursor: pointer;
}
.hub-olchip.is-on {
  background: #141416;
  color: #ffd000;
}
.hub-olrule {
  width: 100%;
  font-size: 10px;
  color: #4f5259;
  font-weight: 700;
}
.hub-modedock__hint {
  width: 100%;
  font-size: 10px;
  color: #4f5259;
  font-weight: 700;
}
.hub-progress {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  background: #ffffff;
  border: 2px solid #141416;
  border-radius: 9px;
  padding: 7px 9px;
}
.hub-progress__stats,
.hub-progress__achs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}
.hub-statpill {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1.5px solid #141416;
  background: #f6f6f2;
  font-size: 11px;
  font-weight: 800;
  white-space: nowrap;
}
.hub-statpill.is-done {
  background: #dcedc8;
}
.hub-ach {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 6px;
  border: 1.5px dashed #8a8d94;
  background: #ededeb;
  color: #55575c;
  font-size: 10px;
  font-weight: 800;
  white-space: nowrap;
}
.hub-ach.is-done {
  border-style: solid;
  border-color: #141416;
  background: #ffd000;
  color: #141416;
}
.hub-mastery {
  display: flex;
  flex-direction: column;
  gap: 6px;
  background: #ffffff;
  border: 2px solid #141416;
  border-radius: 9px;
  padding: 8px 10px;
}
.hub-modedock__btn {
  flex: 1 1 130px;
  text-align: left;
  padding: 6px 8px;
  border-radius: 7px;
  border: 2px solid #141416;
  background: #ffd000;
  color: #141416;
  cursor: pointer;
}
.hub-modedock__btn.is-daily { background: #e8eefc; }
.hub-modedock__btn b { display: block; font-size: 12px; }
.hub-modedock__btn span { display: block; font-size: 10px; opacity: 0.85; }
.hub-modedock__locked {
  font-size: 11px;
  color: #55575c;
  font-weight: 700;
}
.hub-modalback {
  position: absolute;
  inset: 0;
  background: rgba(20, 20, 22, 0.62);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
  pointer-events: auto;
  z-index: 30;
}
.hub-modal {
  width: min(680px, 100%);
  max-height: 86vh;
  overflow-y: auto;
  background: #f4f4ef;
  border: 3px solid #141416;
  border-radius: 12px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.hub-modal__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.hub-modal__title { font-size: 15px; font-weight: 900; }
.hub-grid2 {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 8px;
}
.hub-card {
  background: #ffffff;
  border: 2px solid #141416;
  border-radius: 9px;
  padding: 9px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
}
.hub-card__head { display: flex; justify-content: space-between; gap: 6px; font-size: 12px; font-weight: 900; }
.hub-card__sub { font-size: 11px; color: #4f5259; }
.hub-salvagegrid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.hub-salvagecard {
  background: #ffffff;
  border: 2px solid #141416;
  border-radius: 10px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
}
.hub-pill {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 900;
  border: 1.5px solid #141416;
  background: #e9e9e4;
}
.hub-pill.is-new { background: #ffd000; }
@media (max-width: 760px) {
  .hub-stagegrid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hub-bottomrow { grid-template-columns: 1fr; }
  .hub-previewgrid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hub-salvagegrid { grid-template-columns: 1fr; }
}
@media (max-width: 480px) {
  .hub-top { flex-wrap: wrap; padding: 5px 8px; gap: 5px; }
  .hub-top__left { flex: 1 1 100%; justify-content: space-between; gap: 6px; }
  .hub-top__util { flex: 1 1 100%; justify-content: flex-end; gap: 4px; }
  .hub-title { font-size: 12px; }
  .hub-gate { font-size: 10px; padding: 2px 6px; gap: 4px; }
  .hub-lamp { width: 8px; height: 8px; }
  .hub-scrap { padding: 2px 6px; font-size: 11px; }
  .hub-btn-garage { min-height: 32px; padding: 0 7px; font-size: 11px; }
  .hub-dock { max-height: 50vh; padding: 7px 8px calc(8px + env(safe-area-inset-bottom, 0px)); }
  .hub-proto { padding: 4px 8px 0; gap: 4px; }
  .hub-proto__tag { font-size: 10px; padding: 2px 5px; }
}
`;

export function renderHubGate(locale: Locale, save: CampaignSave): string {
  const C = MESSAGES[locale].campaign;
  const slots = prototypeSlotsView(save);
  const count = prototypeCount(save);
  const lamps = slots
    .map((s) => `<span class="hub-lamp${s.filled ? ' is-off' : ''}" title="${s.source ? esc(C.protoNames[s.source]) : esc(C.protoSlotEmpty)}"></span>`)
    .join('');
  // GATE-0 opens on six dark lamps; breaking it retires the pass pills for the factory certificate.
  const cert = save.gateBroken
    ? `<span class="hub-certpill is-gate">${esc(C.breakoutCertTitle)}</span>`
    : save.phase1Certified
      ? `<span class="hub-certpill">${esc(save.phase2Certified ? C.phase2CertBadge : C.phase1CertBadge)}</span>`
      : '';
  return (
    `<div class="hub-gate" title="${esc(C.gateSub)}">` +
    `<span>${esc(formatMessage(C.gateLamps, { n: count }))}</span>` +
    `<span class="hub-lamps" aria-label="${esc(formatMessage(C.gateLamps, { n: count }))}">${lamps}</span>` +
    `</div>${cert}`
  );
}

export function renderHubProto(locale: Locale, save: CampaignSave): string {
  const C = MESSAGES[locale].campaign;
  return prototypeSlotsView(save)
    .map((s) => {
      const label = s.source ? C.protoNames[s.source] : C.protoSlotEmpty;
      // The same lamp state the top cluster shows, inline on the tag: touch needs no tooltip.
      return `<span class="hub-proto__tag${s.filled ? ' is-on' : ''}" data-slot="${esc(s.slotId)}"><i class="hub-proto__dot${s.filled ? ' is-off' : ''}" aria-hidden="true"></i>${esc(label)}</span>`;
    })
    .join('');
}

function stageStarsText(prog: CampaignSave['stages'][string] | undefined, slots = 3): string {
  const s = prog?.stars ?? [false, false, false];
  return s.slice(0, slots).map((on) => (on ? '★' : '☆')).join('');
}

export function renderHubCollection(
  locale: Locale,
  save: CampaignSave,
  stages: readonly CampaignStage[] = CAMPAIGN_STAGES,
  compact = false,
): string {
  const C = MESSAGES[locale].campaign;
  const sum = campaignCollectionSummary(save, stages);
  const ownedPill = `<span class="hub-statpill${sum.fullCodex ? ' is-done' : ''}" data-stat="owned">${esc(formatMessage(C.collectionOwned, { n: sum.ownedParts, total: sum.totalParts }))}</span>`;
  const maxPill = `<span class="hub-statpill${sum.fullMaxStars ? ' is-done' : ''}" data-stat="maxed">${esc(formatMessage(C.collectionMaxed, { n: sum.maxedParts, total: sum.totalParts }))}</span>`;
  const stagePill = `<span class="hub-statpill${sum.allStagesFullStars ? ' is-done' : ''}" data-stat="stages">${esc(formatMessage(C.collectionStages, { n: sum.fullStarredStages, total: sum.stagesTotal }))}</span>`;
  const starsPill = compact
    ? ''
    : `<span class="hub-statpill${sum.allStagesFullStars ? ' is-done' : ''}" data-stat="stars">${esc(formatMessage(C.collectionStars, { n: sum.starsEarned, total: sum.starsTotal }))}</span>`;
  const ach = (key: string, done: boolean, label: string): string =>
    `<span class="hub-ach${done ? ' is-done' : ''}" data-ach="${key}">${done ? '✓' : '○'} ${esc(label)}</span>`;
  const achs =
    ach('fullCodex', sum.fullCodex, C.achFullCodex) +
    ach('fullMaxStars', sum.fullMaxStars, C.achFullMaxStars) +
    ach('allStagesFullStars', sum.allStagesFullStars, C.achAllStagesStars);

  if (compact) {
    return (
      `<section class="hub-progress" data-role="hub-collection">` +
      `<div class="hub-progress__stats">${ownedPill}${maxPill}${stagePill}</div>` +
      `<div class="hub-progress__achs">${achs}</div></section>`
    );
  }
  return (
    `<section class="hub-mastery" data-role="garage-collection">` +
    `<div class="hub-zone__title">${esc(C.masteryTitle)}</div>` +
    `<div class="hub-progress__stats">${ownedPill}${maxPill}${stagePill}${starsPill}</div>` +
    `<div class="hub-progress__achs">${achs}</div></section>`
  );
}

export function renderHubMap(
  locale: Locale,
  save: CampaignSave,
  stages: readonly CampaignStage[],
  nextStageId: string,
  overloadUnlocked = 0,
  overloadPick = 0,
  endlessBest = 0,
): string {
  const C = MESSAGES[locale].campaign;
  const activeZones = CAMPAIGN_ZONES.filter((z) => z.available);
  const maxOl = save.gateBroken ? Math.max(clampOverload(overloadUnlocked), OVERLOAD_MAX) : clampOverload(overloadUnlocked);
  const pickedOl = Math.min(clampOverload(overloadPick), maxOl);

  const firstClear = Boolean(save.stages['1-1']?.cleared);
  const allClear = stages.length > 0 && stages.every((s) => save.stages[s.id]?.cleared);
  const remainingLamps = PROTOTYPE_SLOTS_TOTAL - prototypeCount(save);
  // One banner at a time, priority top to bottom. Every CTA is live: a banner without a next
  // action (the sealed gate) speaks in text only, it never carries a disabled button. A seeded
  // six-lamp save has long since outgrown the first-run hint, so the gate outranks it.
  const banner = isGateReady(save) && !save.gateBroken
    ? `<div class="hub-banner is-gate"><span>${esc(C.gateOpenSub)}</span><button class="pb-btn pb-btn--primary hub-banner__cta" type="button" data-act="play" data-arg="gate-0">${esc(C.gateOpenCta)}</button></div>`
    : save.gateBroken && allClear
      ? `<div class="hub-banner is-gate is-broken"><span>${esc(C.allClearBanner)} · ${esc(C.allClearSub)}</span><button class="pb-btn pb-btn--primary hub-banner__cta" type="button" data-act="rogue" data-arg="${Math.max(1, pickedOl)}">${esc(C.gateBrokenCta)}</button></div>`
      : save.gateBroken
        ? `<div class="hub-banner is-gate is-broken"><span>${esc(C.gateBrokenBanner)}</span><button class="pb-btn pb-btn--primary hub-banner__cta" type="button" data-act="rogue" data-arg="${Math.max(1, pickedOl)}">${esc(C.gateBrokenCta)}</button></div>`
        : !firstClear
          ? `<div class="hub-banner"><span>${esc(C.firstHint)}</span><button class="pb-btn pb-btn--primary hub-banner__cta" type="button" data-act="play" data-arg="1-1">${esc(C.firstCta)}</button></div>`
          : `<div class="hub-banner is-gate is-note"><span>${esc(formatMessage(C.gateLockedSub, { n: remainingLamps }))}</span></div>`;

  const zoneHtml = activeZones
    .map((z: CampaignZoneSpec) => {
      const meta = C.zones[z.zone];
      const modChip = z.trackMod ? `<span class="hub-modchip">${esc(C.trackMods[z.trackMod].name)}</span>` : '';
      const list = stages.filter((s) => s.zone === z.zone);
      const btns = list
        .map((s) => {
          const unlocked = isStageUnlocked(save, s.id, stages);
          const prog = save.stages[s.id];
          const isNext = s.id === nextStageId;
          const info = C.stages[s.id];
          const conv = s.mode === 'conveyor' ? `<span class="hub-chip">${esc(C.conveyorBadge)}</span>` : '';
          return (
            `<button class="hub-stagebtn${isNext ? ' is-next' : ''}${prog?.cleared ? ' is-cleared' : ''}" type="button" data-act="play" data-arg="${esc(s.id)}"${unlocked ? '' : ' disabled'}>` +
            `<div class="hub-stagebtn__id"><span>${esc(s.id)}</span>${conv}</div>` +
            `<div class="hub-stagebtn__name">${esc(info?.name ?? s.enemyName)}</div>` +
            `<div class="hub-stagebtn__stars">${stageStarsText(prog, stageMaxStars(s))}</div>` +
            `</button>`
          );
        })
        .join('');
      return (
        `<section class="hub-zone">` +
        `<div class="hub-zone__head"><span class="hub-zone__title">${esc(meta.name)} ${modChip}</span><span class="hub-zone__sub">${esc(meta.sub)}</span></div>` +
        `<div class="hub-stagegrid">${btns}</div></section>`
      );
    })
    .join('');

  const progressHtml = renderHubCollection(locale, save, stages, true);
  const dockHtml = renderHubDock(locale, save, maxOl, pickedOl, endlessBest);
  return `${banner}<div class="hub-zones">${zoneHtml}</div>${progressHtml}<div class="hub-bottomrow">${dockHtml}</div>`;
}

export function renderHubDock(locale: Locale, save: CampaignSave, overloadUnlocked = 0, overloadPick = 0, endlessBest = 0): string {
  const M = MESSAGES[locale];
  const C = M.campaign;
  const P = M.postgame;
  const open = isRogueUnlocked(save);
  const maxOl = save.gateBroken ? Math.max(clampOverload(overloadUnlocked), OVERLOAD_MAX) : clampOverload(overloadUnlocked);
  const pick = Math.min(clampOverload(overloadPick), maxOl);
  const badge = save.gateBroken ? `<span class="hub-olbadge" data-role="overload-badge">${esc(C.overloadUnlockedBadge)}</span>` : '';
  const bestChip = endlessBest > 0 ? `<span class="hub-olbest" data-role="endless-best">${esc(formatMessage(C.endlessChip, { n: endlessBest }))}</span>` : '';

  let olHtml = '';
  if (open && maxOl > 0) {
    const chips = Array.from({ length: maxOl + 1 }, (_, l) => {
      const label = l === 0 ? C.overloadPlain : String(l);
      return `<button class="hub-olchip${l === pick ? ' is-on' : ''}" type="button" data-act="pickOverload" data-arg="${l}" aria-pressed="${l === pick}">${esc(label)}</button>`;
    }).join('');
    const rule = overloadRuleOf(pick);
    const ruleLine = rule
      ? `<div class="hub-olrule" data-role="hub-olrule">${esc(formatMessage(P.ruleLine, { n: pick, rule: P.rules[rule] }))}${pick > 1 ? ` · ${esc(P.rulesUpTo)}` : ''}</div>`
      : '';
    olHtml = `<div class="hub-olrow" role="group" aria-label="${esc(C.overloadPickLabel)}"><span>${esc(C.overloadPickLabel)}</span>${chips}</div>${ruleLine}`;
  } else if (open) {
    olHtml = `<div class="hub-modedock__hint">${esc(C.overloadHint)}</div>`;
  }

  const rogueTitle = pick > 0 ? formatMessage(C.overloadBtn, { n: pick }) : C.rogueBtn;
  const body = open
    ? `${olHtml}<button class="hub-modedock__btn" type="button" data-act="rogue" data-arg="${pick}"><b>${esc(rogueTitle)}</b><span>${esc(C.rogueSub)}</span></button>` +
      `<button class="hub-modedock__btn is-daily" type="button" data-act="daily"><b>${esc(C.dailyBtn)}</b><span>${esc(C.dailySub)}</span></button>`
    : `<div class="hub-modedock__locked">🔒 ${esc(C.rogueLocked)}</div>`;
  return `<section class="hub-modedock"><div class="hub-modedock__head"><span class="hub-modedock__title">${esc(C.modeDockTitle)}</span>${bestChip}${badge}</div>${body}</section>`;
}

export function renderHubGarage(locale: Locale, save: CampaignSave, stages: readonly CampaignStage[] = CAMPAIGN_STAGES): string {
  const M = MESSAGES[locale];
  const C = M.campaign;

  const chassisRow = CHASSIS_IDS.map((cid) => {
    const owned = save.chassis.includes(cid);
    return `<div class="hub-card"><div class="hub-card__head"><span>${esc(M.chassis[cid].name)}</span><span>${owned ? '✓' : '🔒'}</span></div><div class="hub-card__sub">${esc(owned ? M.chassis[cid].desc : C.chassisLocked)}</div></div>`;
  }).join('');

  const ownedParts = PART_IDS.filter((p) => Boolean(save.inventory[p]));
  const partCards = ownedParts
    .map((pid) => {
      const own = save.inventory[pid]!;
      const cost = upgradeCost(save, pid);
      const canUp = canUpgradePart(save, pid);
      const costText = !cost
        ? C.maxedTag
        : cost.copiesUsed > 0 && cost.scrapUsed > 0
          ? formatMessage(C.upgradeCostMix, { copies: cost.copiesUsed, scrap: cost.scrapUsed })
          : cost.copiesUsed > 0
            ? formatMessage(C.upgradeCostCopy, { copies: cost.copiesUsed })
            : formatMessage(C.upgradeCostScrap, { scrap: cost.scrapUsed });
      const btn = cost
        ? `<button class="pb-btn pb-btn--primary" type="button" data-act="upgrade" data-arg="${esc(pid)}"${canUp ? '' : ' disabled'}>${esc(formatMessage(C.upgradeBtn, { star: cost.nextStar }))} · ${esc(costText)}</button>`
        : `<span class="hub-pill">${esc(C.maxedTag)}</span>`;
      return (
        `<div class="hub-card">` +
        `<div><div class="hub-card__head"><span>${esc(M.parts[pid].name)}</span><span>${esc(formatMessage(C.starLabel, { n: own.star }))}</span></div>` +
        `<div class="hub-card__sub">${esc(C.filterLabels[PART_SPECS[pid].family])} · ${esc(formatMessage(C.copiesTag, { n: own.copies }))}</div></div>` +
        btn +
        `</div>`
      );
    })
    .join('');

  const bpCards =
    save.seenBlueprints.length === 0
      ? `<div class="hub-card__sub">${esc(C.blueprintsEmpty)}</div>`
      : `<div class="hub-grid2">` +
        save.seenBlueprints
          .map((pid) => {
            const cost = weldCostOf(pid);
            const can = canWeldBlueprint(save, pid);
            return (
              `<div class="hub-card">` +
              `<div><div class="hub-card__head"><span>${esc(M.parts[pid].name)}</span><span class="hub-pill">${esc(M.rarity[PART_SPECS[pid].rarity])}</span></div>` +
              `<div class="hub-card__sub">${esc(C.filterLabels[PART_SPECS[pid].family])} · ${esc(formatMessage(C.weldCost, { scrap: cost }))}</div></div>` +
              `<button class="pb-btn pb-btn--primary" type="button" data-act="weld" data-arg="${esc(pid)}"${can ? '' : ' disabled'}>${esc(C.weldBtn)}</button>` +
              `</div>`
            );
          })
          .join('') +
        `</div>`;

  return (
    `<div class="hub-modalback" data-panel="garage">` +
    `<div class="hub-modal" role="dialog" aria-modal="true" aria-label="${esc(C.garageTitle)}">` +
    `<div class="hub-modal__head"><span class="hub-modal__title">${esc(C.garageTitle)} · <span class="hub-scrap">${esc(formatMessage(C.scrapUnit, { n: save.scrap }))}</span></span>` +
    `<button class="pb-btn" type="button" data-act="closeGarage">${esc(C.garageClose)}</button></div>` +
    renderHubCollection(locale, save, stages, false) +
    `<div><div class="hub-zone__title">${esc(C.chassisOwnedTitle)}</div><div class="hub-grid2">${chassisRow}</div></div>` +
    `<div><div class="hub-zone__title">${esc(C.ownedTitle)}</div><div class="hub-grid2">${partCards}</div></div>` +
    `<div><div class="hub-zone__title">${esc(C.blueprintsTitle)}</div>${bpCards}</div>` +
    `</div></div>`
  );
}

export function renderSalvageModal(locale: Locale, save: CampaignSave, stage: CampaignStage, options: readonly PartId[]): string {
  const M = MESSAGES[locale];
  const C = M.campaign;
  const cards = options
    .map((pid) => {
      const own = save.inventory[pid];
      const tag = own
        ? `<span class="hub-pill">${esc(formatMessage(C.salvagePickCopy, { star: own.star }))}</span>`
        : `<span class="hub-pill is-new">${esc(C.salvagePickNew)}</span>`;
      const spec = PART_SPECS[pid];
      return (
        `<div class="hub-salvagecard">` +
        `<div><div class="hub-card__head"><span>${esc(M.parts[pid].name)}</span>${tag}</div>` +
        `<div class="hub-card__sub">${esc(C.filterLabels[spec.family])} · ${esc(M.parts[pid].effect)}</div></div>` +
        `<button class="pb-btn pb-btn--primary" type="button" data-act="pickSalvage" data-arg="${esc(pid)}">${esc(C.salvageBtn)}</button>` +
        `</div>`
      );
    })
    .join('');

  return (
    `<div class="hub-modalback" data-panel="salvage">` +
    `<div class="hub-modal" role="dialog" aria-modal="true" aria-label="${esc(C.salvageTitle)}">` +
    `<div class="hub-modal__head"><span class="hub-modal__title">${esc(C.salvageTitle)}</span><span class="hub-scrap">${esc(formatMessage(C.salvageScrapNote, { n: stage.firstClearScrap }))}</span></div>` +
    `<div class="hub-card__sub">${esc(C.salvageSub)}</div>` +
    `<div class="hub-salvagegrid">${cards}</div>` +
    `</div></div>`
  );
}

export function createHubHud(
  parent: HostElement,
  options: {
    readonly locale?: Locale;
    readonly actions?: HubHudActions;
    readonly persistLocale?: (locale: Locale) => void;
  } = {},
): HubHud {
  ensureStyles(parent);
  const doc = parent.ownerDocument;
  if (!doc.getElementById?.(HUB_STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = HUB_STYLE_ID;
    style.textContent = HUB_CSS;
    doc.head?.appendChild(style);
  }
  const actions = options.actions ?? {};
  const persist = options.persistLocale ?? setSharedLocale;
  let locale: Locale = options.locale ?? getLocale();
  let state: HubHudState | null = null;
  let muted = false;
  let langOpen = false;

  const root = doc.createElement('div');
  root.className = 'hub-hud';
  root.setAttribute('data-role', 'hub-hud');
  const make = (cls: string): HTMLElement => {
    const el = doc.createElement('div');
    el.className = cls;
    root.appendChild(el);
    return el;
  };
  const header = make('hub-header');
  const top = doc.createElement('div');
  top.className = 'hub-top';
  header.appendChild(top);
  const proto = doc.createElement('div');
  proto.className = 'hub-proto';
  header.appendChild(proto);
  const dock = make('hub-dock');
  const modal = make('hub-modalhost');
  const langEl = make('pb-lang__sheet');

  const cache = new WeakMap<HTMLElement, string>();
  const put = (el: HTMLElement, html: string): void => {
    if (cache.get(el) === html) return;
    cache.set(el, html);
    el.innerHTML = html;
  };

  // Modal focus (a11y): opening the garage moves focus into the dialog; closing gives it back.
  let lastGarageOpen = false;
  let focusBeforeModal: HTMLElement | null = null;

  const paint = (): void => {
    const s = state;
    const C = MESSAGES[locale].campaign;
    const scrapHtml = s ? `<span class="hub-scrap">${esc(formatMessage(C.scrapUnit, { n: s.save.scrap }))}</span>` : '';
    const gateHtml = s ? renderHubGate(locale, s.save) : '';
    put(
      top,
      `<div class="hub-top__left"><span class="hub-title">${esc(C.hubTitle)}</span>${gateHtml}</div>` +
        `<div class="hub-top__util">${scrapHtml}` +
        `<button class="pb-btn hub-btn-garage" type="button" data-act="garage">${esc(C.garageBtn)}</button>` +
        `${renderLangButton(locale, langOpen)}${renderMuteButton(locale, muted)}</div>`,
    );
    put(langEl, langOpen ? renderLangSheet(locale) : '');
    langEl.className = `pb-lang__sheet${langOpen ? ' pb-lang__sheet--open' : ''}`;
    put(proto, s ? renderHubProto(locale, s.save) : '');
    put(dock, s ? renderHubMap(locale, s.save, s.stages, s.nextStageId, s.overloadUnlocked ?? 0, s.overloadPick ?? 0, s.endlessBest ?? 0) : '');
    const modalHtml =
      s?.view === 'salvage' && s.salvage
        ? renderSalvageModal(locale, s.save, s.salvage.stage, s.salvage.options)
        : s?.garageOpen
          ? renderHubGarage(locale, s.save, s.stages)
          : '';
    put(modal, modalHtml);
    const open = Boolean(modalHtml);
    if (open && !lastGarageOpen) {
      focusBeforeModal = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
      const first = modal.querySelector<HTMLElement>('[data-act], button, input');
      first?.focus();
    } else if (!open && lastGarageOpen) {
      focusBeforeModal?.focus?.();
      focusBeforeModal = null;
    }
    lastGarageOpen = open;
  };

  const onClick = (ev: Event): void => {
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
      case 'garage':
        actions.onToggleGarage?.(!state?.garageOpen);
        break;
      case 'closeGarage':
        actions.onToggleGarage?.(false);
        break;
      case 'play':
        if (a.arg) actions.onPlayStage?.(a.arg);
        break;
      case 'pickSalvage':
        if (a.arg) actions.onPickSalvage?.(a.arg as PartId);
        break;
      case 'upgrade':
        if (a.arg) actions.onUpgradePart?.(a.arg as PartId);
        break;
      case 'weld':
        if (a.arg) actions.onWeldBlueprint?.(a.arg as PartId);
        break;
      case 'pickOverload':
        if (a.arg !== undefined) actions.onPickOverload?.(clampOverload(Number(a.arg)));
        break;
      case 'rogue':
        actions.onStartRogue?.(a.arg !== undefined ? clampOverload(Number(a.arg)) : undefined);
        break;
      case 'daily':
        actions.onStartDaily?.();
        break;
    }
  };
  root.addEventListener('click', onClick);

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    if (langOpen) {
      langOpen = false;
      paint();
      return;
    }
    if (state?.garageOpen) actions.onToggleGarage?.(false);
  };
  doc.addEventListener('keydown', onKeyDown);

  parent.appendChild(root);
  paint();

  return {
    element: root,
    render(next, m) {
      state = next;
      muted = m;
      paint();
    },
    setLocale(next) {
      locale = next;
      paint();
    },
    isModalOpen: () => langOpen || Boolean(state?.garageOpen) || state?.view === 'salvage',
    dockHeight: () => Math.round(dock.getBoundingClientRect?.().height ?? 0),
    dispose() {
      root.removeEventListener('click', onClick);
      doc.removeEventListener('keydown', onKeyDown);
      root.remove();
    },
  };
}
