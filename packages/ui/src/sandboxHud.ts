/**
 * Free Test Bench (Sandbox) HUD:
 * - Zero unlock walls: all 27 parts & 3 chassis immediately selectable
 * - Rival switcher (`Test Wall` / curated seed bots / `My Last Rig` spar-self)
 * - Non-blocking one-line causal result banner after each clash (stays in place for 1-part tweaks)
 * - Quick actions: Random rig, Undo last edit, Clear
 */
import { CHASSIS_IDS, PART_FAMILIES, type ChassisId, type Loadout, type PartFamily } from '@core/clashTypes';
import { formatMessage, LOCALES, MESSAGES, type Locale } from '@core/i18n';
import {
  LAB_POWER_GAP_PX,
  TOPBAR_PX,
  labPowerPx,
} from '@core/layout';
import { OVERCLOCK_BLUE_MAX, OVERCLOCK_DETENTS, OVERCLOCK_RED_MIN, overclockFromIndex, overclockIndexOf } from '@core/parts';
import type { SandboxShotSummary } from '@core/sandbox';
import { renderLangButton, renderLangSheet, renderMuteButton } from './brawlerHud';
import { renderIcon } from './icons';
import { ensureCampaignStageStyles, renderBriefTrack, type LabPoint, type StageBriefView } from './labHud';
import { getLocale, setLocale as setSharedLocale } from './locale';
import { actionOf, ensureStyles, esc, type HostElement } from './uiKit';

export type SandboxFilter = 'all' | PartFamily;

export type SandboxHudState =
  | {
      readonly view: 'build';
      readonly rivalId: string;
      readonly rivalName: string;
      readonly rivalIndex: number;
      readonly rivalCount: number;
      readonly isSelfRival: boolean;
      readonly hasSelfRival: boolean;
      readonly chassisId: ChassisId;
      readonly loadout: Loadout;
      readonly filter: SandboxFilter;
      readonly page: number;
      readonly pages: number;
      readonly mounted: number;
      readonly capacity: number;
      readonly overclock: number;
      readonly predictedJ: number;
      readonly massKg: number;
      readonly consoleHeight: number;
      readonly canLaunch: boolean;
      readonly canUndo: boolean;
      readonly lastShot: SandboxShotSummary | null;
    }
  | {
      readonly view: 'clash';
      readonly brief: StageBriefView;
      readonly playerX: number;
      readonly enemyX: number | null;
      readonly coreHp: number | null;
      readonly intro: { readonly you: LabPoint | null; readonly rival: LabPoint | null } | null;
      readonly overclock: number;
      readonly beat: string | null;
      readonly railHalf?: number;
    };

export interface SandboxHudActions {
  onBackToRogue?(): void;
  onPrevRival?(): void;
  onNextRival?(): void;
  onSetSelfRival?(): void;
  onRandomRig?(): void;
  onUndoRig?(): void;
  onClearRig?(): void;
  onSetFilter?(filter: SandboxFilter): void;
  onSelectChassis?(chassis: ChassisId): void;
  onPage?(delta: number): void;
  onOverclock?(value: number): void;
  onLaunch?(): void;
  onToggleMute?(): void;
  onLocaleChange?(locale: Locale): void;
}

export interface SandboxHud {
  readonly element: HTMLElement;
  render(state: SandboxHudState, muted: boolean): void;
  setLocale(locale: Locale): void;
  notice(text: string): void;
  showBubble(text: string, pt: LabPoint): void;
  isModalOpen(): boolean;
  topHeight(): number;
  reserveHeight(): number;
  dispose(): void;
}

const SB_STYLE_ID = 'sandbox-styles';
const SB_CTRL_GAP_PX = 6;

const SB_CSS = `
.sb-boardwrap {
  position: fixed;
  top: ${TOPBAR_PX + 4}px;
  left: 8px;
  right: 8px;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  pointer-events: none;
}
.sb-board {
  width: 100%;
  max-width: 660px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 5px 8px;
  background: rgba(255, 254, 250, 0.95);
  border: 2.5px solid #141416;
  border-radius: 11px;
  box-shadow: 3px 3px 0 #141416;
  pointer-events: auto;
}
.sb-rival-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
}
.sb-rival-label {
  flex: none;
  font-size: 11px;
  font-weight: 900;
  color: #555a60;
}
.sb-rival-name {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13px;
  font-weight: 900;
  color: #141416;
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sb-navbtn {
  flex: none;
  width: 40px;
  height: 40px;
  min-width: 40px;
  min-height: 40px;
  padding: 0;
  font-size: 14px;
  box-shadow: 2px 2px 0 #141416;
}
.sb-shot {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 7px;
  border: 1.5px solid #141416;
  font-size: 12px;
  font-weight: 800;
  line-height: 1.25;
}
.sb-shot--win { background: #dffbe9; color: #0a5c28; }
.sb-shot--lose { background: #ffe4e1; color: #8c1d18; }
.sb-shot__hint {
  font-size: 11px;
  font-weight: 700;
  color: #4f545c;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sb-stats {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.sb-stat-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 7px;
  background: #1e1f22;
  color: #22e568;
  border: 1.5px solid #141416;
  font-size: 12px;
  font-weight: 900;
}
.sb-stat-pill.is-mass {
  background: #ffffff;
  color: #141416;
}
.sb-rogue-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #fff6c8;
  font-weight: 900;
  font-size: 12px;
  padding: 0 10px;
  min-height: 40px;
  min-width: 44px;
  box-shadow: 2px 2px 0 #141416;
}
.sb-controls {
  position: fixed;
  left: 8px;
  right: 8px;
  max-width: 720px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 5px 6px;
  background: rgba(255, 254, 250, 0.96);
  border: 2.5px solid #141416;
  border-radius: 11px;
  box-shadow: 3px 3px 0 #141416;
  pointer-events: auto;
  z-index: 15;
}
.sb-row {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: nowrap;
}
.sb-row--actions {
  justify-content: space-between;
}
.sb-seg {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 1 1 auto;
  min-width: 0;
}
.sb-tools {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.sb-ctrlbtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 40px;
  min-width: 44px;
  padding: 0 8px;
  border-radius: 8px;
  border: 2px solid #141416;
  background: #ffffff;
  font: 800 12px ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  color: #141416;
  box-shadow: 1.5px 1.5px 0 #141416;
  cursor: pointer;
  white-space: nowrap;
}
.sb-ctrlbtn:active:not(:disabled) { transform: translate(1px, 1px); box-shadow: none; }
.sb-ctrlbtn:disabled { opacity: 0.42; cursor: default; box-shadow: none; }
.sb-ctrlbtn.is-on { background: #141416; color: #ffd000; }
.sb-ctrlbtn.is-filter { flex: 1 1 0; min-width: 44px; padding: 0 4px; }
.sb-ctrlbtn.is-chassis { flex: 1 1 0; min-width: 44px; padding: 0 6px; }
.sb-ctrlbtn.is-act { padding: 0 10px; background: #fff6c8; }
.sb-ctrlbtn.is-tool { padding: 0 9px; }
.sb-chassis-short { display: none; }
.sb-oc-tip { display: flex; align-items: center; gap: 5px; max-width: 100%; }
.sb-oc-tip > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
@media (max-width: 560px) {
  .sb-boardwrap { left: 6px; right: 6px; }
  .sb-board { padding: 4px 6px; }
  .sb-controls { left: 6px; right: 6px; padding: 4px 5px; gap: 4px; }
  .sb-chassis-full { display: none; }
  .sb-chassis-short { display: inline; }
  .sb-tool-lbl { display: none; }
  .sb-ctrlbtn.is-tool { width: 44px; padding: 0; }
  .sb-ctrlbtn.is-act { padding: 0 8px; font-size: 11px; }
  .sb-rival-label { display: none; }
}
@media (max-width: 460px) {
  [data-role="sandbox-hud"] .lab-oc.pb-oc { height: auto !important; min-height: 88px; gap: 2px; }
  [data-role="sandbox-hud"] .lab-oc__rail { height: 34px; }
  [data-role="sandbox-hud"] .lab-oc .pb-oc__range { height: 34px; }
  [data-role="sandbox-hud"] .lab-oc__tip { white-space: normal; line-height: 1.2; font-size: 11px; padding: 1px 2px; }
}
`;

function zoneOf(locale: Locale, oc: number): { readonly zone: 'blue' | 'yellow' | 'red'; readonly text: string } {
  const M = MESSAGES[locale].hud;
  if (oc >= OVERCLOCK_RED_MIN) return { zone: 'red', text: M.zoneRed };
  if (oc > OVERCLOCK_BLUE_MAX + 0.025) return { zone: 'yellow', text: M.zoneYellow };
  return { zone: 'blue', text: M.zoneBlue };
}

function shotLine(locale: Locale, s: SandboxShotSummary): string {
  const M = MESSAGES[locale];
  const S = M.sandbox;
  const tag = s.winner === 'player' ? S.winTag : S.loseTag;
  const causeText = M.certificate.reasons[s.reason];

  const parts: string[] = [`${tag} ${s.seconds.toFixed(2)}${M.units.seconds}`, causeText];
  if (s.firstBreak) {
    const pName = M.parts[s.firstBreak.part].name;
    const tpl = s.firstBreak.car === 'player' ? S.firstLost : S.rivalFirstLost;
    const breakNote = formatMessage(tpl, { part: pName }) + (s.firstBreak.shakeoff ? ` (${S.shakeoffTag})` : '');
    parts.push(breakNote);
  }
  if (s.deltaSeconds !== null && Math.abs(s.deltaSeconds) >= 0.05) {
    const abs = Math.abs(s.deltaSeconds).toFixed(2);
    parts.push(formatMessage(s.deltaSeconds < 0 ? S.deltaFaster : S.deltaSlower, { s: abs }));
  }
  return parts.join(' · ');
}

export function createSandboxHud(
  parent: HostElement,
  options: {
    readonly locale?: Locale;
    readonly actions?: SandboxHudActions;
    readonly persistLocale?: (l: Locale) => void;
  } = {},
): SandboxHud {
  ensureStyles(parent);
  const doc = parent.ownerDocument;
  ensureCampaignStageStyles(doc);
  if (!doc.getElementById?.(SB_STYLE_ID)) {
    const s = doc.createElement('style');
    s.id = SB_STYLE_ID;
    s.textContent = SB_CSS;
    doc.head?.appendChild(s);
  }

  const actions = options.actions ?? {};
  const persist = options.persistLocale ?? setSharedLocale;
  let locale: Locale = options.locale ?? getLocale();
  let state: SandboxHudState | null = null;
  let muted = false;
  let langOpen = false;
  let noticeText: string | null = null;

  const root = doc.createElement('div');
  root.className = 'lab-hud';
  root.setAttribute('data-role', 'sandbox-hud');

  const make = (cls: string): HTMLElement => {
    const el = doc.createElement('div');
    el.className = cls;
    root.appendChild(el);
    return el;
  };
  const sub = (host: HTMLElement, tag: string, cls: string): HTMLElement => {
    const el = doc.createElement(tag);
    el.className = cls;
    host.appendChild(el);
    return el;
  };

  const top = make('lab-top');
  const boardWrap = make('sb-boardwrap');
  const board = sub(boardWrap, 'div', 'sb-board');
  const controls = make('sb-controls');
  const ocRow = make('pb-oc lab-oc');
  const ocHead = sub(ocRow, 'div', 'lab-oc__head');
  const ocRail = sub(ocRow, 'div', 'lab-oc__rail');
  const ocRange = doc.createElement('input') as HTMLInputElement;
  ocRange.type = 'range';
  ocRange.className = 'pb-oc__range';
  ocRange.min = '0';
  ocRange.max = String(OVERCLOCK_DETENTS - 1);
  ocRange.step = '1';
  ocRange.value = '0';
  ocRail.appendChild(ocRange);
  sub(ocRail, 'span', 'lab-oc__mark');
  const ocTip = sub(ocRow, 'div', 'lab-oc__tip');
  const bar = make('lab-bar');
  const track = make('lab-track');
  const ticker = make('lab-ticker');
  const noticeEl = make('lab-notice');
  const tagYou = make('lab-tag is-player');
  const tagRival = make('lab-tag is-enemy');
  const watch = make('lab-watch');
  const bubbleEl = make('lab-bubble');
  const upright = make('pb-upright');
  const langEl = make('pb-lang__sheet');

  let bubbleTimer: ReturnType<typeof setTimeout> | null = null;
  let ocDragging = false;
  const cache = new WeakMap<HTMLElement, string>();
  const put = (el: HTMLElement, html: string): void => {
    if (cache.get(el) === html) return;
    cache.set(el, html);
    el.innerHTML = html;
  };
  const show = (el: HTMLElement, on: boolean, display = 'flex'): void => {
    el.style.display = on ? display : 'none';
  };

  const renderBoardHtml = (b: Extract<SandboxHudState, { view: 'build' }>): string => {
    const M = MESSAGES[locale];
    const S = M.sandbox;
    const rivalRow =
      `<div class="sb-rival-row">` +
      `<span class="sb-rival-label">${esc(S.rivalLabel)}</span>` +
      `<button class="pb-btn pb-btn--icon sb-navbtn" type="button" data-act="prevRival" aria-label="◀">◀</button>` +
      `<span class="sb-rival-name">${esc(b.rivalName)}</span>` +
      `<button class="pb-btn pb-btn--icon sb-navbtn" type="button" data-act="nextRival" aria-label="▶">▶</button>` +
      `<button class="sb-ctrlbtn is-act${b.isSelfRival ? ' is-on' : ''}" type="button" data-act="setSelf"${b.mounted > 0 ? '' : ' disabled'}>${renderIcon('crosshair', 16)}<span>${esc(S.setSelfRival)}</span></button>` +
      `</div>`;
    const shotRow = b.lastShot
      ? `<div class="sb-shot sb-shot--${b.lastShot.winner === 'player' ? 'win' : 'lose'}">${renderIcon(b.lastShot.winner === 'player' ? 'win' : 'loss', 16)}<span>${esc(shotLine(locale, b.lastShot))}</span></div>`
      : `<div class="sb-shot__hint">${esc(S.hint)}</div>`;
    return rivalRow + shotRow;
  };

  const renderControlsHtml = (b: Extract<SandboxHudState, { view: 'build' }>): string => {
    const M = MESSAGES[locale];
    const C = M.campaign;
    const S = M.sandbox;
    const families: readonly SandboxFilter[] = ['all', ...PART_FAMILIES];
    const filterBtns = families
      .map((f) => {
        const lbl = f === 'all' ? C.filterAll : C.filterLabels[f];
        return `<button class="sb-ctrlbtn is-filter${b.filter === f ? ' is-on' : ''}" type="button" data-act="filter" data-arg="${f}">${esc(lbl)}</button>`;
      })
      .join('');
    const chassisBtns = CHASSIS_IDS.map((cid) => {
      const full = M.chassis[cid].name;
      const short = S.chassisShort[cid];
      return (
        `<button class="sb-ctrlbtn is-chassis${b.chassisId === cid ? ' is-on' : ''}" type="button" data-act="chassis" data-arg="${cid}" title="${esc(full)}" aria-label="${esc(full)}">` +
        `<span class="sb-chassis-full">${esc(full)}</span><span class="sb-chassis-short">${esc(short)}</span>` +
        `</button>`
      );
    }).join('');
    const tools =
      `<button class="sb-ctrlbtn is-tool" type="button" data-act="random" title="${esc(S.randomRig)}" aria-label="${esc(S.randomRig)}">${renderIcon('die', 18)}<span class="sb-tool-lbl">${esc(S.randomRig)}</span></button>` +
      `<button class="sb-ctrlbtn is-tool" type="button" data-act="undo"${b.canUndo ? '' : ' disabled'} title="${esc(S.undoBtn)}" aria-label="${esc(S.undoBtn)}">${renderIcon('undo', 18)}<span class="sb-tool-lbl">${esc(S.undoBtn)}</span></button>` +
      `<button class="sb-ctrlbtn is-tool" type="button" data-act="clear"${b.mounted > 0 ? '' : ' disabled'} title="${esc(S.clearRig)}" aria-label="${esc(S.clearRig)}">${renderIcon('trash', 18)}<span class="sb-tool-lbl">${esc(S.clearRig)}</span></button>`;
    return `<div class="sb-row">${filterBtns}</div><div class="sb-row sb-row--actions"><div class="sb-seg">${chassisBtns}</div><div class="sb-tools">${tools}</div></div>`;
  };

  const paint = (): void => {
    const s = state;
    const M = MESSAGES[locale];
    const L = M.lab;
    const S = M.sandbox;

    const title =
      `<button class="pb-btn sb-rogue-btn" type="button" data-act="rogue">${renderIcon('flag', 16)}<span>${esc(S.rogueBtn)}</span></button>` +
      `<span class="cmp-stitle">${esc(S.title)}</span>`;
    put(top, `<div class="lab-top__title">${title}</div><div class="lab-top__util">${renderLangButton(locale, langOpen)}${renderMuteButton(locale, muted)}</div>`);
    put(langEl, langOpen ? renderLangSheet(locale) : '');
    langEl.className = `pb-lang__sheet${langOpen ? ' pb-lang__sheet--open' : ''}`;
    put(noticeEl, noticeText ? esc(noticeText) : '');
    show(noticeEl, !!noticeText, 'block');

    const build = s?.view === 'build' ? s : null;
    root.className = `lab-hud${build ? ' pb-hud--prep' : ''}`;
    put(upright, `<span class="pb-upright__icon" aria-hidden="true"></span><span>${esc(M.info.holdUpright)}</span>`);

    show(boardWrap, !!build);
    show(controls, !!build);
    show(ocRow, !!build);
    show(bar, !!build);

    if (build) {
      const deck = Math.round(build.consoleHeight);
      put(board, renderBoardHtml(build));

      const ocH = labPowerPx(doc.defaultView?.innerHeight ?? 1000);
      ocRow.style.bottom = `${deck + LAB_POWER_GAP_PX}px`;
      ocRow.style.height = `${ocH}px`;
      const z = zoneOf(locale, build.overclock);
      put(
        ocHead,
        `<span class="lab-oc__title">${esc(L.overclock)}<b>×${build.overclock.toFixed(2)}</b><span class="pb-oc__zone pb-oc__zone--${z.zone}">${esc(z.text)}</span></span>` +
          `<span class="sb-stats"><span class="sb-stat-pill">${build.predictedJ > 0 ? Math.round(build.predictedJ) : '--'} ${esc(M.units.joules)}</span><span class="sb-stat-pill is-mass">${Math.round(build.massKg)}${esc(M.units.kg)}</span></span>`,
      );
      const ocIdx = String(overclockIndexOf(build.overclock));
      if (!ocDragging && ocRange.value !== ocIdx) ocRange.value = ocIdx;
      ocRange.setAttribute('aria-label', L.overclock);
      ocRange.setAttribute('aria-valuetext', `×${build.overclock.toFixed(2)}`);
      const tipText = build.overclock >= OVERCLOCK_RED_MIN ? L.ocRedTip : L.ocTip;
      put(ocTip, `<span class="sb-oc-tip">${renderIcon('hazard', 14)}<span>${esc(tipText)}</span></span>`);

      put(controls, renderControlsHtml(build));
      const boxH = (el: HTMLElement): number =>
        el.style.display === 'none' ? 0 : Math.max(0, Math.round(el.getBoundingClientRect?.()?.height ?? 0));
      const ocActualH = Math.max(ocH, boxH(ocRow));
      controls.style.bottom = `${deck + LAB_POWER_GAP_PX + ocActualH + SB_CTRL_GAP_PX}px`;

      const pips = Array.from({ length: build.capacity }, (_, i) => `<i class="lab-pip${i < build.mounted ? ' is-full' : ''}"></i>`).join('');
      const hidePager = build.pages <= 1;
      const pageLabel = formatMessage(L.binPage, { page: build.page + 1, pages: build.pages });
      put(
        bar,
        `<div class="lab-pips">${pips}<span class="lab-pips__n">${build.mounted}/${build.capacity}</span></div>` +
          `<div class="lab-bar__page"${hidePager ? ' style="visibility:hidden"' : ''}>` +
          `<button class="pb-btn pb-btn--icon" type="button" data-act="prev" aria-label="◀"${hidePager ? ' disabled' : ''}>◀</button>` +
          `<span class="lab-bar__pagetext">${esc(pageLabel)}</span>` +
          `<button class="pb-btn pb-btn--icon" type="button" data-act="nextPage" aria-label="▶"${hidePager ? ' disabled' : ''}>▶</button>` +
          `</div>` +
          `<button class="pb-btn pb-btn--primary" type="button" data-act="launch"${build.canLaunch ? '' : ' disabled'}>${esc(L.launch)}</button>`,
      );
    }

    const clash = s?.view === 'clash' ? s : null;
    show(track, !!clash);
    show(ticker, !!clash && !!clash.beat, 'block');
    if (clash) {
      put(track, renderBriefTrack(locale, 'out', clash));
      if (clash.beat) put(ticker, esc(clash.beat));
    }
    put(watch, esc(L.watching));
    put(tagYou, esc(L.you));
    put(tagRival, esc(L.rival));
    if (!clash) {
      for (const el of [watch, tagYou, tagRival]) el.style.display = 'none';
    } else {
      watch.style.display = 'block';
      const intro = clash.intro;
      if (intro) watch.style.top = `${Math.round(track.getBoundingClientRect().bottom + 6)}px`;
      const floor = intro ? watch.getBoundingClientRect().bottom + 4 : 0;
      const place = (el: HTMLElement, at: LabPoint | null): void => {
        el.style.display = at ? 'block' : 'none';
        if (!at) return;
        el.style.left = `${Math.round(at.x)}px`;
        el.style.top = `${Math.round(Math.max(at.y - 34, floor))}px`;
      };
      if (intro) {
        place(tagYou, intro.you);
        place(tagRival, intro.rival);
      } else {
        tagYou.style.display = 'none';
        tagRival.style.display = 'none';
      }
    }
  };

  root.addEventListener('click', (ev) => {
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
      case 'rogue':
        actions.onBackToRogue?.();
        break;
      case 'prevRival':
        actions.onPrevRival?.();
        break;
      case 'nextRival':
        actions.onNextRival?.();
        break;
      case 'setSelf':
        actions.onSetSelfRival?.();
        break;
      case 'random':
        actions.onRandomRig?.();
        break;
      case 'undo':
        actions.onUndoRig?.();
        break;
      case 'clear':
        actions.onClearRig?.();
        break;
      case 'filter':
        if (a.arg === 'all' || (PART_FAMILIES as readonly string[]).includes(a.arg)) {
          actions.onSetFilter?.(a.arg as SandboxFilter);
        }
        break;
      case 'chassis':
        if ((CHASSIS_IDS as readonly string[]).includes(a.arg)) {
          actions.onSelectChassis?.(a.arg as ChassisId);
        }
        break;
      case 'prev':
        actions.onPage?.(-1);
        break;
      case 'nextPage':
        actions.onPage?.(1);
        break;
      case 'launch':
        actions.onLaunch?.();
        break;
    }
  });

  const ocFromPointer = (e: PointerEvent): void => {
    const box = ocRange.getBoundingClientRect();
    const width = Math.max(1, box.width);
    const thumb = 14;
    const k = Math.max(0, Math.min(1, (e.clientX - box.left - thumb) / Math.max(1, width - thumb * 2)));
    const idx = String(Math.round(k * (OVERCLOCK_DETENTS - 1)));
    if (ocRange.value === idx) return;
    ocRange.value = idx;
    actions.onOverclock?.(overclockFromIndex(Number(idx)));
  };
  let ocPointer: number | null = null;
  ocRange.style.touchAction = 'none';
  ocRange.addEventListener('pointerdown', (e: PointerEvent) => {
    e.preventDefault();
    ocDragging = true;
    ocPointer = e.pointerId;
    try { ocRange.setPointerCapture(e.pointerId); } catch {}
    ocFromPointer(e);
  });
  ocRange.addEventListener('pointermove', (e: PointerEvent) => {
    if (!ocDragging || e.pointerId !== ocPointer) return;
    ocFromPointer(e);
  });
  const endOcDrag = (e: PointerEvent): void => {
    if (e.pointerId !== ocPointer) return;
    ocDragging = false;
    ocPointer = null;
  };
  ocRange.addEventListener('pointerup', endOcDrag);
  ocRange.addEventListener('pointercancel', endOcDrag);
  ocRange.addEventListener('input', () => {
    actions.onOverclock?.(overclockFromIndex(Number(ocRange.value)));
  });

  parent.appendChild(root);

  return {
    element: root,
    render(next, isMuted) {
      state = next;
      muted = isMuted;
      paint();
    },
    setLocale(next) {
      locale = next;
      paint();
    },
    notice(text) {
      noticeText = text || null;
      paint();
    },
    showBubble(text, pt) {
      put(bubbleEl, esc(text));
      bubbleEl.style.left = `${Math.round(pt.x)}px`;
      bubbleEl.style.top = `${Math.round(Math.max(TOPBAR_PX + 10, pt.y - 36))}px`;
      bubbleEl.style.display = 'block';
      if (bubbleTimer) clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(() => {
        bubbleEl.style.display = 'none';
      }, 1500);
    },
    isModalOpen: () => langOpen,
    topHeight: () => Math.max(TOPBAR_PX, top.getBoundingClientRect?.()?.bottom ?? 0),
    reserveHeight: () => {
      if (state?.view !== 'build') return 0;
      const boxH = (el: HTMLElement): number =>
        el.style.display === 'none' ? 0 : Math.max(0, Math.round(el.getBoundingClientRect?.()?.height ?? 0));
      const ocH = boxH(ocRow) || labPowerPx(doc.defaultView?.innerHeight ?? 1000);
      const ctrlH = boxH(controls) || 96;
      return LAB_POWER_GAP_PX + ocH + SB_CTRL_GAP_PX + ctrlH + 6;
    },
    dispose() {
      if (bubbleTimer) clearTimeout(bubbleTimer);
      root.remove();
    },
  };
}
