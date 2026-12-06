import {
  TIER_COLOR,
  TIER_COUNT,
  type BlueprintId,
  type GhostState,
  type MeltdownReason,
  type Phase,
} from './core';
import { DEFAULT_LOCALE, MESSAGES, type Locale } from './i18n';

/**
 * Ultra-thin native DOM HUD for PROTO-A (Teenage Engineering inspection-card look).
 * It never touches the 3D scene: the entry passes snapshots in and screen anchors are
 * placed by the scene every frame.
 */

export interface Pt {
  readonly x: number;
  readonly y: number;
}

export type AnchorName = 'lever' | 'plate';

export interface HudState {
  readonly locale: Locale;
  readonly score: number;
  readonly heat: number;
  readonly chainIdx: number;
  readonly discovered: readonly boolean[];
  readonly blueprints: readonly BlueprintId[];
  readonly guideDropsLeft: number;
  readonly phase: Phase;
  readonly ghost: GhostState;
  readonly muted: boolean;
  /** True while the opening spotlight is on (PULL label). */
  readonly intro: boolean;
}

export interface ReportData {
  readonly score: number;
  readonly maxChain: number;
  readonly codexCount: number;
  readonly discovered: readonly boolean[];
  readonly highestTier: number;
  readonly reason: MeltdownReason | null;
  readonly drops: number;
  readonly merges: number;
  readonly scrapCleared: number;
}

export interface HudActions {
  onPick(id: BlueprintId): void;
  onRestart(): void;
  onToggleMute(): void;
  onToggleLocale(): void;
}

export interface Hud {
  render(state: HudState): void;
  setAnchor(name: AnchorName, pt: Pt): void;
  /** LED neon plate: big text is the fused unit, stamped NEW UNIT on a first fusion. */
  showNameplate(tier: number, chain: number, isNew: boolean, locale?: Locale): void;
  floatText(pt: Pt, text: string, sub: string, color: string): void;
  showBlueprints(options: readonly BlueprintId[], locale?: Locale): void;
  hideBlueprints(): void;
  showReport(report: ReportData, locale?: Locale): void;
  hideReport(): void;
  showMeltdown(reason: MeltdownReason | null, locale?: Locale): void;
  /** Centre of a blueprint card in client pixels (for real-pointer smoke tests). */
  getBlueprintCardCenter(id: BlueprintId): Pt | null;
  dispose(): void;
}

const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

const ICONS: Readonly<Record<BlueprintId, string>> = {
  mag_coil:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M4 24h7c0-11 8-11 8 0c0-11 8-11 8 0c0-11 8-11 8 0h7"/></svg>',
  gearbox:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="18" cy="29" r="9"/><circle cx="33" cy="17" r="6"/><path d="M18 15v4M18 39v4M4 29h4M28 29h4M33 6v5M33 23v5M22 17h5M39 17h5"/></svg>',
  cooling_fan:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="6" width="36" height="36" rx="5"/><circle cx="24" cy="24" r="4"/><path d="M24 20c5-11 14-6 5 1M28 26c12 1 10 11 0 4M20 27c-9 8-14-1-3-4"/></svg>',
  splitter:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 42V25M24 25L13 9M24 25l11-16M8 14l5-5 5 5M30 14l5-5 5 5"/></svg>',
  prism:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 7L43 39H5z"/><path d="M9 29l32-9"/></svg>',
};

const STYLE = `
.pa-root, .pa-root * { box-sizing: border-box; }
.pa-root {
  position: fixed; inset: 0; pointer-events: none; z-index: 10;
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif; color: #141416;
  user-select: none; -webkit-user-select: none; overflow: hidden;
}
.pa-card { background: #ededeb; border: 2.5px solid #141416; border-radius: 10px; box-shadow: 4px 4px 0 #141416; }
.pa-tl { position: absolute; top: 14px; left: 14px; padding: 10px 12px; display: flex; flex-direction: column; gap: 7px; width: 224px; }
.pa-badge { align-self: flex-start; background: #1e1f22; color: #ededeb; font-size: 10px; font-weight: 800; letter-spacing: .11em; padding: 3px 7px; border-radius: 4px; white-space: nowrap; }
.pa-score { background: #141518; color: #22e568; text-shadow: 0 0 9px rgba(34,229,104,.8); font-size: 29px; font-weight: 900; letter-spacing: .05em; padding: 2px 10px; border-radius: 6px; font-variant-numeric: tabular-nums; line-height: 1.2; }
.pa-score.bump { animation: pa-bump .18s ease-out; }
.pa-row { display: flex; align-items: center; gap: 8px; }
.pa-label { font-size: 10px; font-weight: 800; letter-spacing: .12em; white-space: nowrap; }
.pa-chain { margin-left: auto; background: #ffd000; border: 2px solid #141416; border-radius: 4px; padding: 0 6px; font-size: 12px; font-weight: 900; opacity: 0; transform: scale(.9); transition: opacity .1s, transform .1s; }
.pa-chain.on { opacity: 1; transform: scale(1.1); }
.pa-heat { display: flex; gap: 2px; flex: 1; }
.pa-heat i { flex: 1; height: 12px; background: #d2d2cc; border: 1.5px solid #141416; border-radius: 2px; }
.pa-heat i.g { background: #22e568; } .pa-heat i.y { background: #ffd000; } .pa-heat i.r { background: #ff2e2e; }
.pa-heat.hot { animation: pa-shake .16s linear infinite; }
.pa-codex { display: flex; gap: 4px; align-items: center; }
.pa-codex b { width: 15px; height: 15px; border-radius: 50%; border: 2px solid #141416; background: #d2d2cc; flex-shrink: 0; }
.pa-mods { display: none; flex-wrap: wrap; gap: 4px; }
.pa-mods.on { display: flex; }
.pa-mod { font-size: 9px; font-weight: 800; letter-spacing: .06em; background: #102a4c; color: #bfe6ff; border-radius: 3px; padding: 2px 5px; }
.pa-top-right { position: absolute; top: 14px; right: 14px; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; width: 184px; }
.pa-util-row { display: flex; gap: 6px; width: 100%; justify-content: flex-end; pointer-events: auto; position: relative; z-index: 2; }
.pa-util-row .pa-btn { flex: 1; padding: 6px 8px; white-space: nowrap; text-align: center; }
.pa-tr { padding: 9px 11px; display: none; flex-direction: column; gap: 6px; width: 100%; }
.pa-tr.on { display: flex; }
.pa-ghost-head { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 900; letter-spacing: .05em; }
.pa-avatar { width: 24px; height: 24px; border-radius: 5px; background: #1e1f22; color: #ff5a1f; font-size: 10px; font-weight: 900; display: grid; place-items: center; border: 2px solid #141416; }
.pa-ghost-chain { margin-left: auto; background: #ff5a1f; border: 2px solid #141416; border-radius: 4px; padding: 0 5px; font-size: 11px; }
.pa-meter { height: 9px; background: #d2d2cc; border: 2px solid #141416; border-radius: 3px; overflow: hidden; }
.pa-meter i { display: block; height: 100%; width: 0%; background: #ff5a1f; transition: width .1s linear; }
.pa-ghost-status { font-size: 10px; font-weight: 800; letter-spacing: .1em; }
.pa-ghost-status.warn { color: #ff2e2e; animation: pa-blink .2s steps(2) infinite; }
.pa-btn { pointer-events: auto; cursor: pointer; font-family: inherit; font-size: 11px; font-weight: 800; letter-spacing: .06em; color: #141416; background: #ededeb; border: 2.5px solid #141416; border-radius: 6px; padding: 7px 13px; box-shadow: 3px 3px 0 #141416; transition: transform .06s ease; }
.pa-btn:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #141416; }
.pa-btn.primary { background: #ff5a1f; } .pa-btn.success { background: #22e568; }
.pa-pull { position: absolute; transform: translate(-50%, -100%); display: none; flex-direction: column; align-items: center; gap: 2px; font-size: 32px; font-weight: 900; letter-spacing: .14em; color: #141416; white-space: nowrap; }
.pa-pull.on { display: flex; }
.pa-pull span { background: #ffd000; border: 3px solid #141416; border-radius: 8px; padding: 2px 14px; box-shadow: 4px 4px 0 #141416; animation: pa-breathe 1.1s ease-in-out infinite; }
.pa-pull i { width: 0; height: 0; border-left: 11px solid transparent; border-right: 11px solid transparent; border-top: 15px solid #141416; animation: pa-breathe 1.1s ease-in-out infinite; }
.pa-hint { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); display: none; gap: 6px; }
.pa-hint.on { display: flex; }
.pa-chip { background: #1e1f22; color: #ededeb; border: 2px solid #141416; border-radius: 6px; padding: 6px 10px; font-size: 11px; font-weight: 800; letter-spacing: .06em; box-shadow: 3px 3px 0 #141416; white-space: nowrap; }
.pa-chip em { font-style: normal; color: #ffd000; }
.pa-plate { position: absolute; transform: translate(-50%, 0); background: #0d0f12; border: 3px solid #141416; border-radius: 8px; box-shadow: 4px 4px 0 #141416, inset 0 0 0 2px #2a2d33; padding: 7px 20px 9px; text-align: center; opacity: 0; }
.pa-plate.show { animation: pa-plate 1.7s ease-out forwards; }
.pa-plate-k { display: block; color: #22e568; text-shadow: 0 0 7px #22e568, 0 0 20px rgba(34,229,104,.85); letter-spacing: .28em; font-size: 11px; font-weight: 800; }
.pa-plate-n { display: block; text-shadow: 0 0 8px currentColor, 0 0 22px currentColor; letter-spacing: .08em; font-size: 22px; font-weight: 900; line-height: 1.25; white-space: nowrap; }
.pa-plate-x { position: absolute; top: -12px; right: -16px; background: #ffd000; color: #141416; border: 2.5px solid #141416; border-radius: 5px; padding: 0 6px; font-size: 13px; font-weight: 900; }
.pa-plate-x:empty { display: none; }
.pa-float { position: absolute; transform: translate(-50%, -50%); font-size: 26px; font-weight: 900; letter-spacing: .03em; color: #f4f3ee; -webkit-text-stroke: 1.2px #141416; text-shadow: 3px 3px 0 #141416; opacity: 0; white-space: nowrap; }
.pa-float small { font-size: 15px; color: var(--c, #ffd000); -webkit-text-stroke: 1px #141416; }
.pa-float.go { animation: pa-float 1s ease-out forwards; }
.pa-melt { position: absolute; left: 50%; top: 30%; transform: translate(-50%, -50%); display: none; flex-direction: column; align-items: center; font-size: clamp(32px, 7vw, 70px); font-weight: 900; letter-spacing: .16em; color: #ff2e2e; -webkit-text-stroke: 2px #141416; text-shadow: 5px 5px 0 #141416; white-space: nowrap; }
.pa-melt.on { display: flex; animation: pa-blink .34s steps(2) infinite; }
.pa-melt small { font-size: 14px; letter-spacing: .24em; color: #f4f3ee; -webkit-text-stroke: 0; text-shadow: 2px 2px 0 #141416; }
.pa-flash { position: absolute; inset: 0; background: radial-gradient(circle, rgba(255,46,46,.62), rgba(255,46,46,0) 68%); opacity: 0; }
.pa-flash.go { animation: pa-flash .7s ease-out forwards; }
.pa-modal { position: absolute; inset: 0; z-index: 1; display: none; align-items: center; justify-content: center; padding: 14px; background: rgba(14,16,20,.66); pointer-events: auto; }
.pa-modal.on { display: flex; }
/* The SHIFT REPORT backdrop still dims the stage but lets presses through, so pulling the lever restarts too. */
.pa-modal[data-role="report-modal"] { pointer-events: none; }
.pa-modal-box { max-width: 780px; width: 100%; }
.pa-modal-head { display: flex; align-items: center; gap: 10px; background: #1e1f22; color: #ededeb; border: 3px solid #141416; border-bottom: 0; border-radius: 12px 12px 0 0; padding: 10px 14px; font-size: 13px; font-weight: 800; letter-spacing: .14em; }
.pa-modal-head b { margin-left: auto; color: #ffd000; }
.pa-bp-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; background: #ededeb; border: 3px solid #141416; border-top: 0; border-radius: 0 0 12px 12px; padding: 14px; box-shadow: 5px 5px 0 #141416; }
.pa-bp-card { pointer-events: auto; cursor: pointer; font-family: inherit; text-align: left; color: #eaf6ff; background-color: #102a4c; background-image: linear-gradient(rgba(159,211,255,.15) 1px, transparent 1px), linear-gradient(90deg, rgba(159,211,255,.15) 1px, transparent 1px); background-size: 18px 18px; border: 3px solid #9fd3ff; border-radius: 10px; padding: 13px 12px 12px; box-shadow: 4px 4px 0 #141416; transition: transform .08s ease, border-color .08s ease; }
.pa-bp-card:hover, .pa-bp-card:active { transform: translateY(-4px); border-color: #ffd000; }
.pa-bp-card svg { width: 46px; height: 46px; fill: none; stroke: #bfe6ff; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
.pa-bp-name { display: block; margin-top: 8px; font-size: 15px; font-weight: 900; letter-spacing: .08em; color: #fff; }
.pa-bp-effect { display: block; margin-top: 3px; font-size: 12px; font-weight: 700; line-height: 1.35; color: #bfe6ff; }
.pa-report { background: #f4f3ee; border: 3px solid #141416; border-radius: 12px; box-shadow: 6px 6px 0 #141416; padding: 0 0 16px; max-width: 420px; width: 100%; position: relative; pointer-events: auto; }
.pa-report h2 { margin: 0; background: #1e1f22; color: #ededeb; border-bottom: 3px solid #141416; border-radius: 9px 9px 0 0; padding: 12px 16px; font-size: 15px; font-weight: 900; letter-spacing: .16em; }
.pa-report-body { padding: 14px 16px 0; display: flex; flex-direction: column; gap: 9px; }
.pa-kv { display: flex; justify-content: space-between; align-items: baseline; font-size: 12px; font-weight: 800; letter-spacing: .08em; border-bottom: 2px dashed #c2c2bc; padding-bottom: 5px; }
.pa-kv output { font-size: 20px; letter-spacing: .04em; }
.pa-kv output.led { background: #141518; color: #22e568; text-shadow: 0 0 8px rgba(34,229,104,.8); padding: 0 8px; border-radius: 5px; font-size: 25px; }
.pa-codex-lg { display: flex; gap: 6px; align-items: center; }
.pa-codex-lg b { width: 20px; height: 20px; border-radius: 50%; border: 2px solid #141416; background: #d2d2cc; }
/* Inspection stamp sits beside the action buttons, clear of the CAUSE readout. */
.pa-stamp { position: absolute; right: 16px; bottom: 22px; transform: rotate(9deg); border: 3px solid #ff2e2e; border-radius: 6px; color: #ff2e2e; font-size: 13px; font-weight: 900; letter-spacing: .16em; padding: 2px 8px; opacity: .9; pointer-events: none; }
.pa-report-actions { display: flex; gap: 10px; margin-top: 4px; }
.pa-report-actions .pa-btn { text-decoration: none; display: inline-flex; align-items: center; }
@keyframes pa-bump { 0% { transform: scale(1); } 40% { transform: scale(1.09); } 100% { transform: scale(1); } }
@keyframes pa-shake { 0% { transform: translateX(0); } 50% { transform: translateX(-1.5px); } 100% { transform: translateX(1.5px); } }
@keyframes pa-blink { 50% { opacity: .25; } }
@keyframes pa-breathe { 50% { transform: translateY(5px); } }
@keyframes pa-plate { 0% { opacity: 0; transform: translate(-50%, 14px) scale(.86); } 12% { opacity: 1; transform: translate(-50%, 0) scale(1.04); } 20% { transform: translate(-50%, 0) scale(1); } 82% { opacity: 1; } 100% { opacity: 0; } }
@keyframes pa-float { 0% { opacity: 0; transform: translate(-50%, -30%) scale(.7); } 15% { opacity: 1; transform: translate(-50%, -60%) scale(1.18); } 30% { transform: translate(-50%, -75%) scale(1); } 100% { opacity: 0; transform: translate(-50%, -190%) scale(.96); } }
@keyframes pa-flash { 0% { opacity: 1; } 100% { opacity: 0; } }
@media (max-width: 640px) {
  .pa-tl { top: 8px; left: 8px; width: 176px; padding: 7px 8px; gap: 5px; }
  .pa-score { font-size: 21px; }
  .pa-badge { font-size: 8px; }
  .pa-codex { gap: 3px; }
  .pa-codex b { width: 13px; height: 13px; }
  .pa-top-right { top: 8px; right: 8px; width: 144px; gap: 6px; }
  .pa-util-row .pa-btn { font-size: 10px; padding: 5px 6px; }
  .pa-tr { padding: 7px 8px; }
  .pa-ghost-head { font-size: 10px; } .pa-ghost-status { font-size: 8px; }
  .pa-pull { font-size: 24px; }
  .pa-plate { padding: 5px 10px 7px; } .pa-plate-n { font-size: 14px; } .pa-plate-k { font-size: 9px; }
  .pa-float { font-size: 19px; }
  .pa-hint { bottom: 8px; gap: 4px; } .pa-chip { font-size: 9px; padding: 5px 7px; }
  .pa-bp-row { grid-template-columns: 1fr; gap: 8px; padding: 10px; }
  .pa-bp-card { display: grid; grid-template-columns: 40px 1fr; grid-template-rows: auto auto; column-gap: 10px; align-items: center; padding: 8px 10px; }
  .pa-bp-card svg { grid-row: 1 / 3; width: 40px; height: 40px; }
  .pa-bp-name { margin-top: 0; font-size: 13px; }
}`;

export function createHud(root: HTMLElement, actions: HudActions): Hud {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);

  root.innerHTML = `
    <div class="pa-root">
      <div class="pa-card pa-tl">
        <span class="pa-badge" data-role="badge"></span>
        <output class="pa-score" data-role="score">0000000</output>
        <div class="pa-row"><span class="pa-label" data-role="lbl-score"></span><span class="pa-chain" data-role="chain"></span></div>
        <div class="pa-row"><span class="pa-label" data-role="lbl-heat"></span><div class="pa-heat" data-role="heat">${'<i></i>'.repeat(12)}</div></div>
        <div class="pa-row"><span class="pa-label" data-role="lbl-units"></span><div class="pa-codex" data-role="codex"></div></div>
        <div class="pa-mods" data-role="mods"></div>
      </div>
      <div class="pa-top-right">
        <div class="pa-util-row">
          <button class="pa-btn" data-role="lang" type="button"></button>
          <button class="pa-btn" data-role="mute" type="button"></button>
        </div>
        <div class="pa-card pa-tr" data-role="rival">
          <div class="pa-ghost-head"><span class="pa-avatar">K9</span>@KAI-09<span class="pa-ghost-chain" data-role="ghost-chain">×1</span></div>
          <div class="pa-meter"><i data-role="ghost-fill"></i></div>
          <span class="pa-ghost-status" data-role="ghost-status"></span>
        </div>
      </div>
      <div class="pa-pull" data-role="pull"><span data-role="pull-text"></span><i></i></div>
      <div class="pa-hint" data-role="hint">
        <span class="pa-chip" data-role="hint-tap"></span>
        <span class="pa-chip" data-role="hint-hold"></span>
        <span class="pa-chip" data-role="hint-drag"></span>
      </div>
      <div class="pa-flash" data-role="flash"></div>
      <div class="pa-plate" data-role="plate"><span class="pa-plate-x" data-role="plate-x"></span><span class="pa-plate-k" data-role="plate-k"></span><span class="pa-plate-n" data-role="plate-n"></span></div>
      <div data-role="floats"></div>
      <div class="pa-melt" data-role="melt"><span data-role="melt-title"></span><small data-role="melt-reason"></small></div>
      <div class="pa-modal" data-role="blueprints">
        <div class="pa-modal-box">
          <div class="pa-modal-head"><span data-role="bp-head"></span><b data-role="bp-choose"></b></div>
          <div class="pa-bp-row" data-role="bp-row"></div>
        </div>
      </div>
      <div class="pa-modal" data-role="report-modal">
        <div class="pa-report">
          <h2 data-role="report-title"></h2>
          <span class="pa-stamp" data-role="report-stamp"></span>
          <div class="pa-report-body">
            <div class="pa-kv"><span data-role="lbl-r-cause"></span><output data-role="r-cause"></output></div>
            <div class="pa-kv"><span data-role="lbl-r-score"></span><output class="led" data-role="r-score"></output></div>
            <div class="pa-kv"><span data-role="lbl-r-chain"></span><output data-role="r-chain"></output></div>
            <div class="pa-kv"><span data-role="lbl-r-units"></span><span class="pa-codex-lg" data-role="r-codex"></span></div>
            <div class="pa-kv"><span data-role="lbl-r-best"></span><output data-role="r-best"></output></div>
            <div class="pa-kv"><span data-role="lbl-r-counts"></span><output data-role="r-counts"></output></div>
            <div class="pa-report-actions">
              <button class="pa-btn success" data-role="r-restart" type="button"></button>
              <a class="pa-btn" data-role="r-hub" href="/"></a>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const q = <T extends HTMLElement>(role: string): T => root.querySelector(`[data-role="${role}"]`) as T;

  const badgeEl = q('badge');
  const lblScore = q('lbl-score');
  const lblHeat = q('lbl-heat');
  const lblUnits = q('lbl-units');
  const scoreEl = q<HTMLOutputElement>('score');
  const chainEl = q('chain');
  const heatEl = q('heat');
  const heatSegments = Array.from(heatEl.children) as HTMLElement[];
  const codexEl = q('codex');
  const modsEl = q('mods');
  const langBtn = q<HTMLButtonElement>('lang');
  const muteBtn = q<HTMLButtonElement>('mute');
  const ghostPanel = q('rival');
  const ghostChainEl = q('ghost-chain');
  const ghostFillEl = q<HTMLElement>('ghost-fill');
  const ghostStatusEl = q('ghost-status');
  const pullEl = q('pull');
  const pullText = q('pull-text');
  const hintEl = q('hint');
  const hintTap = q('hint-tap');
  const hintHold = q('hint-hold');
  const hintDrag = q('hint-drag');
  const flashEl = q('flash');
  const plateEl = q('plate');
  const plateK = q('plate-k');
  const plateN = q('plate-n');
  const plateX = q('plate-x');
  const floatsHost = q('floats');
  const meltEl = q('melt');
  const meltTitle = q('melt-title');
  const meltReason = q('melt-reason');
  const blueprintModal = q('blueprints');
  const bpHead = q('bp-head');
  const bpChoose = q('bp-choose');
  const bpRow = q('bp-row');
  const reportModal = q('report-modal');
  const reportTitle = q('report-title');
  const reportStamp = q('report-stamp');
  const lblRCause = q('lbl-r-cause');
  const lblRScore = q('lbl-r-score');
  const lblRChain = q('lbl-r-chain');
  const lblRUnits = q('lbl-r-units');
  const lblRBest = q('lbl-r-best');
  const lblRCounts = q('lbl-r-counts');
  const restartBtn = q<HTMLButtonElement>('r-restart');
  const hubLink = q<HTMLAnchorElement>('r-hub');

  restartBtn.addEventListener('click', actions.onRestart);
  muteBtn.addEventListener('click', actions.onToggleMute);
  langBtn.addEventListener('click', actions.onToggleLocale);
  bpRow.addEventListener('click', (ev) => {
    const card = (ev.target as HTMLElement).closest<HTMLElement>('[data-bp]');
    if (card) actions.onPick(card.dataset.bp as BlueprintId);
  });

  const dots = (host: HTMLElement, count: number): void => {
    host.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const dot = document.createElement('b');
      dot.style.setProperty('--c', css(TIER_COLOR[i]));
      host.appendChild(dot);
    }
  };
  dots(codexEl, TIER_COUNT);

  // Floating score pool.
  const FLOATS = 16;
  const floats = Array.from({ length: FLOATS }, () => {
    const el = document.createElement('div');
    el.className = 'pa-float';
    floatsHost.appendChild(el);
    return el;
  });
  let floatCursor = 0;

  const anchors: Record<AnchorName, Pt> = { lever: { x: 0, y: 0 }, plate: { x: 0, y: 0 } };
  let currentLocale: Locale = DEFAULT_LOCALE;
  let shownScore = 0;
  let shownModsKey = '';
  let shownCodex = '';
  let shownMuted: boolean | null = null;
  let shownHeat = -1;
  let lastBlueprints: readonly BlueprintId[] | null = null;
  let lastReport: ReportData | null = null;
  let lastMeltReason: MeltdownReason | null = null;
  let lastPlate: { tier: number; isNew: boolean } | null = null;
  let lastState: HudState | null = null;

  /** Restarts a CSS animation (remove → forced reflow → add). */
  const replay = (el: HTMLElement, cls: string): void => {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  };

  const renderMods = (blueprints: readonly BlueprintId[], locale: Locale): void => {
    const m = MESSAGES[locale];
    modsEl.classList.toggle('on', blueprints.length > 0);
    modsEl.innerHTML = blueprints
      .map((id) => `<span class="pa-mod">${m.blueprints[id]?.name ?? id}</span>`)
      .join('');
  };

  const renderBlueprintsModal = (options: readonly BlueprintId[], locale: Locale): void => {
    const m = MESSAGES[locale];
    bpRow.innerHTML = options
      .map((id) => {
        const info = m.blueprints[id];
        return `<button class="pa-bp-card" data-bp="${id}" type="button">${ICONS[id]}<span class="pa-bp-name">${info?.name ?? id}</span><span class="pa-bp-effect">${info?.effect ?? ''}</span></button>`;
      })
      .join('');
  };

  const renderReportModal = (report: ReportData, locale: Locale): void => {
    const m = MESSAGES[locale];
    q('r-cause').textContent = report.reason === 'overheat' ? m.causeOverheat : m.causeOverflow;
    q('r-score').textContent = String(report.score).padStart(7, '0');
    q('r-chain').textContent = `x${report.maxChain}`;
    q('r-best').textContent = `T${report.highestTier + 1} ${m.tiers[report.highestTier] ?? ''}`;
    q('r-counts').textContent = `${report.drops} / ${report.merges} / ${report.scrapCleared}`;
    const codexLg = q('r-codex');
    dots(codexLg, TIER_COUNT);
    Array.from(codexLg.children).forEach((dot, i) => {
      const found = report.discovered[i];
      (dot as HTMLElement).style.background = found ? css(TIER_COLOR[i]) : '';
      (dot as HTMLElement).title = `T${i + 1} ${m.tiers[i] ?? ''}`;
    });
    codexLg.appendChild(Object.assign(document.createElement('span'), { textContent: `${report.codexCount}/${TIER_COUNT}` }));
  };

  const applyLocale = (locale: Locale): void => {
    currentLocale = locale;
    const m = MESSAGES[locale];
    badgeEl.textContent = m.badge;
    lblScore.textContent = m.score;
    lblHeat.textContent = m.heat;
    lblUnits.textContent = m.units;
    langBtn.textContent = m.langSwitchLabel;
    muteBtn.textContent = (lastState?.muted ?? false) ? m.sfxOff : m.sfxOn;
    pullText.textContent = m.pull;
    hintTap.innerHTML = `<em>${m.hintTap[0]}</em> ${m.hintTap[1]}`;
    hintHold.innerHTML = `<em>${m.hintHold[0]}</em> ${m.hintHold[1]}`;
    hintDrag.innerHTML = `<em>${m.hintDrag[0]}</em> ${m.hintDrag[1]}`;
    meltTitle.textContent = m.meltdownTitle;
    if (lastMeltReason !== null) {
      meltReason.textContent = lastMeltReason === 'overheat' ? m.meltOverheat : m.meltOverflow;
    }
    bpHead.textContent = m.bpHead;
    bpChoose.textContent = m.bpChoose;
    reportTitle.textContent = m.reportTitle;
    reportStamp.textContent = m.reportStamp;
    lblRCause.textContent = m.reportCause;
    lblRScore.textContent = m.reportScore;
    lblRChain.textContent = m.reportChain;
    lblRUnits.textContent = m.reportUnits;
    lblRBest.textContent = m.reportBest;
    lblRCounts.textContent = m.reportCounts;
    restartBtn.textContent = m.restart;
    hubLink.textContent = m.hub;

    if (lastState) {
      renderMods(lastState.blueprints, locale);
      const status = lastState.ghost.warning
        ? m.ghostIncoming
        : lastState.ghost.progress > 0
          ? m.ghostBuilding
          : m.ghostSyncing;
      ghostStatusEl.textContent = status;
    }
    if (lastBlueprints && blueprintModal.classList.contains('on')) {
      renderBlueprintsModal(lastBlueprints, locale);
    }
    if (lastReport && reportModal.classList.contains('on')) {
      renderReportModal(lastReport, locale);
    }
    if (lastPlate && plateEl.classList.contains('show')) {
      plateK.textContent = lastPlate.isNew ? m.plateNew : m.plateSynth;
      plateN.textContent = `T${lastPlate.tier + 1} ${m.tiers[lastPlate.tier] ?? ''}`;
    }
  };

  applyLocale(DEFAULT_LOCALE);

  return {
    render(state) {
      lastState = state;
      if (state.locale !== currentLocale) {
        applyLocale(state.locale);
      }
      const m = MESSAGES[state.locale];

      if (state.score !== shownScore) {
        const delta = state.score - shownScore;
        // Score only ever climbs within a shift, so a drop means a restart: snap straight to it
        // instead of rolling the old total down (and re-triggering the bump every frame).
        shownScore += delta < 0 ? delta : Math.ceil(Math.abs(delta) * 0.24) * Math.sign(delta);
        if (Math.abs(state.score - shownScore) < 2) shownScore = state.score;
        scoreEl.textContent = String(shownScore).padStart(7, '0');
        if (delta > 0) replay(scoreEl, 'bump');
      }

      const chainText = state.chainIdx > 0 ? `x${state.chainIdx}` : '';
      if (chainEl.textContent !== chainText) chainEl.textContent = chainText;
      chainEl.classList.toggle('on', state.chainIdx > 0);

      const lit = Math.round((state.heat / 100) * heatSegments.length);
      if (lit !== shownHeat) {
        shownHeat = lit;
        heatSegments.forEach((seg, i) => {
          seg.className = i < lit ? (i < 6 ? 'g' : i < 9 ? 'y' : 'r') : '';
        });
      }
      heatEl.classList.toggle('hot', state.heat >= 80);

      const codexKey = state.discovered.map((d) => (d ? '1' : '0')).join('');
      if (codexKey !== shownCodex) {
        shownCodex = codexKey;
        Array.from(codexEl.children).forEach((dot, i) => {
          (dot as HTMLElement).style.background = state.discovered[i] ? css(TIER_COLOR[i]) : '';
        });
      }

      const modsKey = `${state.locale}:${state.blueprints.join('+')}`;
      if (modsKey !== shownModsKey) {
        shownModsKey = modsKey;
        renderMods(state.blueprints, state.locale);
      }

      // The rival wakes once free aiming unlocks.
      const rivalAwake = state.guideDropsLeft === 0 && state.phase !== 'report';
      ghostPanel.classList.toggle('on', rivalAwake);
      if (rivalAwake) {
        ghostFillEl.style.width = `${Math.round(state.ghost.progress * 100)}%`;
        const chain = `x${state.ghost.chain}`;
        if (ghostChainEl.textContent !== chain) ghostChainEl.textContent = chain;
        const status = state.ghost.warning
          ? m.ghostIncoming
          : state.ghost.progress > 0
            ? m.ghostBuilding
            : m.ghostSyncing;
        if (ghostStatusEl.textContent !== status) ghostStatusEl.textContent = status;
        ghostStatusEl.classList.toggle('warn', state.ghost.warning);
      }

      if (shownMuted !== state.muted) {
        shownMuted = state.muted;
        muteBtn.textContent = state.muted ? m.sfxOff : m.sfxOn;
      }

      pullEl.classList.toggle('on', state.intro);
      const left = Math.min(anchors.lever.x, window.innerWidth - 74);
      pullEl.style.left = `${left}px`;
      pullEl.style.top = `${anchors.lever.y - 46}px`;

      hintEl.classList.toggle('on', !state.intro && state.guideDropsLeft === 0 && state.phase === 'running');
    },

    setAnchor(name, pt) {
      anchors[name] = pt;
      if (name === 'plate') {
        plateEl.style.left = `${pt.x}px`;
        plateEl.style.top = `${pt.y}px`;
      }
    },

    showNameplate(tier, chain, isNew, locale = currentLocale) {
      lastPlate = { tier, isNew };
      const m = MESSAGES[locale];
      plateK.textContent = isNew ? m.plateNew : m.plateSynth;
      plateN.textContent = `T${tier + 1} ${m.tiers[tier] ?? ''}`;
      plateN.style.color = css(TIER_COLOR[tier]);
      plateX.textContent = chain > 1 ? `x${chain}` : '';
      replay(plateEl, 'show');
    },

    floatText(pt, text, sub, color) {
      const el = floats[floatCursor];
      floatCursor = (floatCursor + 1) % FLOATS;
      el.innerHTML = `${text}${sub ? `<small> ${sub}</small>` : ''}`;
      el.style.left = `${pt.x}px`;
      el.style.top = `${pt.y}px`;
      el.style.setProperty('--c', color);
      replay(el, 'go');
    },

    showBlueprints(options, locale = currentLocale) {
      lastBlueprints = options;
      renderBlueprintsModal(options, locale);
      blueprintModal.classList.add('on');
    },

    hideBlueprints() {
      lastBlueprints = null;
      blueprintModal.classList.remove('on');
    },

    showReport(report, locale = currentLocale) {
      lastReport = report;
      renderReportModal(report, locale);
      reportModal.classList.add('on');
    },

    hideReport() {
      lastReport = null;
      reportModal.classList.remove('on');
    },

    showMeltdown(reason, locale = currentLocale) {
      lastMeltReason = reason;
      const m = MESSAGES[locale];
      meltTitle.textContent = m.meltdownTitle;
      meltReason.textContent = reason === 'overheat' ? m.meltOverheat : m.meltOverflow;
      meltEl.classList.toggle('on', reason !== null);
      if (reason !== null) replay(flashEl, 'go');
    },

    getBlueprintCardCenter(id) {
      if (!blueprintModal.classList.contains('on')) return null;
      const card = bpRow.querySelector<HTMLElement>(`[data-bp="${id}"]`);
      if (!card) return null;
      const rect = card.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    },

    dispose() {
      root.innerHTML = '';
      style.remove();
    },
  };
}
