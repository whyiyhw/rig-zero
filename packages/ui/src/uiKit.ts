/** Shared DOM-free helpers and the single stylesheet of the v2 UI. */


export function esc(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** Safe `src` for the portrait: only data/blob/http(s) URLs survive. */
export function safeImageSrc(src: string): string {
  return /^(data:image\/|blob:|https?:\/\/|\/)/i.test(src) ? src : '';
}

/** Controllers mount into a real element; tests hand in a minimal stand-in. */
export type HostElement = HTMLElement;
export type ClickEvent = Event;

/** Event delegation helper: resolves `[data-act]` from a click target. */
export function actionOf(ev: Event): { act: string; arg: string } | null {
  const hit = (ev.target as Element | null)?.closest?.('[data-act]') as HTMLElement | null | undefined;
  const act = hit?.dataset?.act;
  return hit && act ? { act, arg: hit.dataset.arg ?? '' } : null;
}

export const STYLE_ID = 'pb-v2-styles';

export function ensureStyles(host: HostElement): void {
  const doc = host.ownerDocument;
  if (doc.getElementById?.(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = BRAWLER_CSS;
  doc.head?.appendChild(style);
}

export function isTextFieldFocused(doc: Document): boolean {
  const tag = doc.activeElement?.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export const BRAWLER_CSS = `
.pb-hud { position: fixed; inset: 0; pointer-events: none; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: #1e1f22; z-index: 10; }
.pb-hud *, .pb-modal * { box-sizing: border-box; margin: 0; padding: 0; }
.pb-badge { background: #1e1f22; color: #ededeb; padding: 2px 7px; border-radius: 4px; font-weight: 800; font-size: 12px; letter-spacing: 0.06em; white-space: nowrap; }
.pb-badge--vs { background: #2f6bff; color: #fff; }
.pb-badge--ai { background: #7a3cff; color: #fff; }
.pb-dots { display: flex; gap: 4px; }
.pb-dot { width: 12px; height: 12px; border-radius: 50%; border: 2px solid #141416; background: #d2d2cc; }
.pb-dot--active { background: #fff; box-shadow: 0 0 0 2px #2f6bff; }
.pb-dot--won { background: #22e568; }
.pb-dot--avenged { background: #8d5cf6; }
.pb-dot--failed { background: #ff4040; }
.pb-shield { display: flex; gap: 3px; }
.pb-cell { width: 14px; height: 10px; border: 2px solid #141416; border-radius: 3px; background: #ff5a1f; }
.pb-cell--lost { background: #d2d2cc; }
.pb-btn { pointer-events: auto; cursor: pointer; min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; justify-content: center; font: 800 13px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; letter-spacing: 0.04em; border: 2.5px solid #141416; border-radius: 8px; padding: 0 12px; background: #ededeb; color: #141416; box-shadow: 3px 3px 0 #141416; text-decoration: none; white-space: nowrap; }
.pb-btn:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #141416; }
.pb-btn--primary { background: #ff5a1f; }
.pb-btn--icon { padding: 0; width: 44px; }
.pb-bounty__tag { background: #ff5a1f; color: #141416; border-radius: 4px; padding: 0 5px; }
.pb-bounty__weak { border: 1px solid #ededeb; border-radius: 4px; padding: 0 4px; white-space: nowrap; }
/* ---- battle page information row (under the HP bars) ----
   The cumulative readout sits on the left and the key events are centred in the width that is left.
   One flex row, so a long event line can never run into the readout (on a 360-390 px phone the two
   met whenever a part shook loose); a line wider than its share wraps instead. */
.pb-btop { position: fixed; top: 96px; left: 10px; right: 10px; display: flex; flex-direction: row; align-items: flex-start; gap: 8px; pointer-events: none; z-index: 12; }
.pb-ticker { position: relative; flex: none; display: none; flex-direction: row; align-items: center; gap: 6px; padding: 3px 8px; background: rgba(20, 21, 24, 0.9); border: 2px solid #141416; border-radius: 8px; box-shadow: 2px 2px 0 #141416; white-space: nowrap; }
.pb-ticker__label { order: -1; font-size: 10px; font-weight: 900; letter-spacing: 0.06em; color: #9ea3ad; }
.pb-ticker__combo { font-size: clamp(16px, 3.2cqw, 22px); font-weight: 900; line-height: 1; color: #ff5a1f; }
.pb-ticker__joules { font-size: clamp(14px, 2.8cqw, 19px); font-weight: 900; color: #22e568; }
.pb-pops { position: absolute; inset: 0; overflow: hidden; }
@keyframes pb-pop { 0% { opacity: 0; transform: translate(-50%, -25%) scale(0.65) rotate(-4deg); } 16% { opacity: 1; transform: translate(-50%, -55%) scale(1.16) rotate(-2deg); } 100% { opacity: 0; transform: translate(-50%, -125%) scale(1) rotate(0deg); } }
.pb-pop { animation: pb-pop 0.85s ease-out forwards; position: absolute; transform: translate(-50%, -50%); font-weight: 900; font-size: 22px; background: #ffd000; color: #141416; border: 2.5px solid #141416; border-radius: 8px; padding: 3px 10px; box-shadow: 4px 4px 0 #141416; white-space: nowrap; }
.pb-pop--crit { background: #ff2d55; color: #fff; font-size: 28px; border: 3px solid #141416; }
.pb-pop--word { background: #fff; }
.pb-banner { position: absolute; top: 30cqh; left: 50%; transform: translateX(-50%); display: none; width: max-content; max-width: 94cqw; text-align: center; white-space: normal; overflow-wrap: anywhere; background: #1e1f22; color: #22e568; border: 2.5px solid #141416; border-radius: 8px; padding: 10px 18px; font-weight: 800; font-size: 15px; line-height: 1.4; letter-spacing: 0.04em; box-shadow: 4px 4px 0 #141416; }
.pb-banner--scrap { color: #ff4040; }
.pb-banner--repair { color: #ffd000; }
.pb-modal { position: fixed; inset: 0; z-index: 50; display: none; align-items: flex-start; justify-content: center; overflow: auto; padding: 60px 12px 12px; background: rgba(20, 20, 22, 0.6); pointer-events: auto; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: #1e1f22; }
.pb-modal--open { display: flex; }
.pb-modal--codex { z-index: 60; }
.pb-modal__card { margin: auto; width: min(560px, 96cqw); background: #ededeb; border: 3px solid #141416; border-radius: 12px; box-shadow: 8px 8px 0 #141416; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
.pb-modal__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-right: 88px; }
.pb-modal__title { font-size: 18px; font-weight: 900; overflow-wrap: anywhere; }
.pb-modal__sub { font-size: 12px; font-weight: 800; letter-spacing: 0.08em; color: #5a5c60; }
.pb-note { font-size: 12px; font-weight: 700; color: #3a3d43; line-height: 1.5; overflow-wrap: anywhere; }
.pb-section { font-size: 12px; font-weight: 900; letter-spacing: 0.08em; border-bottom: 2px solid #141416; padding-bottom: 2px; }
.pb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
.pb-entry { border: 2px solid #141416; border-radius: 8px; background: #fff; padding: 8px; display: flex; flex-direction: column; gap: 4px; font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
.pb-entry__name { font-weight: 900; font-size: 13px; }
.pb-origin { display: inline-block; align-self: flex-start; border: 2px solid #141416; border-radius: 4px; padding: 0 5px; font-size: 12px; font-weight: 900; }
.pb-origin--tripo { background: #22e568; }
.pb-origin--procedural { background: #ffd000; }
.pb-meta { font-size: 12px; color: #3a3d43; display: grid; grid-template-columns: auto 1fr; gap: 0 6px; }
.pb-cert__stamp { font-size: 20px; font-weight: 900; padding: 3px 12px; border: 2.5px solid #141416; border-radius: 6px; background: #22e568; transform: rotate(-3deg); }
.pb-cert__stamp--scrap { background: #ff4040; color: #fff; }
.pb-cert__photo { width: 100%; aspect-ratio: 4 / 3; border: 2.5px solid #141416; border-radius: 8px; background: #d8d8d4; display: block; object-fit: cover; }
.pb-cert__name { font-size: 16px; font-weight: 900; line-height: 1.3; overflow-wrap: anywhere; }
.pb-cert__stats { display: flex; flex-wrap: wrap; gap: 8px 20px; }
.pb-cert__stats div { display: flex; flex-direction: column; }
.pb-cert__stats dt { font-size: 12px; font-weight: 800; letter-spacing: 0.06em; color: #5a5c60; }
.pb-cert__stats dd { font-size: 18px; font-weight: 900; }
.pb-cert__link { display: flex; gap: 8px; }
.pb-cert__link input { flex: 1; min-width: 0; min-height: 44px; font: 700 13px ui-monospace, Menlo, monospace; border: 2px solid #141416; border-radius: 6px; padding: 8px; background: #fff; color: #1e1f22; }
.pb-entry--unlogged { background: #e2e2de; color: #43454b; border-style: dashed; }
.pb-entry--gold { border-color: #b88700; box-shadow: inset 0 0 0 3px #ffd000; }
.pb-origin--gold { background: #ffd000; }
.pb-origin--unlogged { background: #cfcfca; }
.pb-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.pb-tab { cursor: pointer; min-height: 44px; font: 800 13px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; border: 2.5px solid #141416; border-radius: 6px; padding: 6px 12px; background: #d8d8d4; color: #141416; }
.pb-tab--on { background: #1e1f22; color: #ededeb; }
.pb-garage-card { cursor: pointer; text-align: left; font-family: inherit; color: inherit; }
.pb-empty { border: 2px dashed #141416; border-radius: 8px; padding: 14px; font-size: 12px; font-weight: 700; line-height: 1.6; background: #fff; overflow-wrap: anywhere; }
.pb-cert__photo--empty { display: flex; align-items: center; justify-content: center; text-align: center; font-size: 12px; font-weight: 800; color: #3a3d43; padding: 8px; }
.pb-badge-card { flex-direction: row; align-items: center; gap: 10px; }
.pb-badge-card__icon { width: 56px; height: 56px; flex: none; object-fit: contain; display: block; filter: drop-shadow(1.5px 1.5px 0 rgba(20, 20, 22, 0.35)); }
.pb-badge-card__body { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 4px; }
.pb-badge-card--on { background: #fff6c8; border-color: #b88700; }
.pb-badge-card--off { background: #e6e6e2; color: #43454b; }
.pb-badge-card--off .pb-badge-card__icon { filter: grayscale(1) opacity(0.45); }
.pb-toasts { position: fixed; bottom: 8px; left: 8px; right: 8px; z-index: 120; display: flex; flex-direction: row; flex-wrap: wrap; justify-content: center; align-items: center; gap: 6px; pointer-events: none; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; }
.pb-toast { pointer-events: none; display: inline-flex; flex-direction: row; align-items: center; gap: 6px; background: rgba(30, 31, 34, 0.94); color: #ededeb; border: 2px solid #ffd000; border-radius: 999px; padding: 3px 10px 3px 6px; box-shadow: 2px 2px 0 #141416; font-weight: 800; font-size: 11px; overflow-wrap: anywhere; }
.pb-toast__icon { width: 24px; height: 24px; flex: none; object-fit: contain; display: block; }
.pb-toast__tag { color: #ffd000; font-size: 11px; letter-spacing: 0.04em; }
.pb-toast__name { font-size: 12px; font-weight: 900; }
.pb-row { display: flex; flex-wrap: wrap; gap: 8px; }
.pb-row .pb-btn { flex: 1; text-align: center; white-space: normal; }
@container rig (max-width: 480px) {
  .pb-badge { font-size: 12px; }
  .pb-dot { width: 11px; height: 11px; }
  .pb-banner { font-size: 13px; top: 120px; }
  .pb-grid { grid-template-columns: 1fr; }
  .pb-modal__card { padding: 10px; }
}

.pb-rarity { font-size: 12px; font-weight: 900; border: 2px solid #141416; border-radius: 4px; padding: 0 6px; background: #fff; }
.pb-rarity--r { background: #2fc4ff; }
.pb-rarity--e { background: #8d5cf6; color: #fff; }
.pb-rarity--l { background: #ffc21a; }
.pb-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.pb-stat { background: #fff; border: 2px solid #141416; border-radius: 6px; padding: 3px 6px; display: flex; flex-direction: column; }
.pb-stat dt { font-size: 12px; font-weight: 800; color: #5a5c60; }
.pb-stat dd { font-size: 14px; font-weight: 900; }
.pb-bar { position: fixed; left: 0; right: 0; bottom: 0; height: 76px; padding: 10px; display: none; align-items: stretch; gap: 8px; background: #1e1f22; border-top: 3px solid #141416; pointer-events: auto; z-index: 20; }
.pb-bar__go { flex: 1; min-width: 0; cursor: pointer; font: 900 18px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; letter-spacing: 0.06em; background: #ff5a1f; color: #141416; border: 3px solid #000; border-radius: 12px; box-shadow: 0 4px 0 #8a2f0c; }
.pb-bar__go:active { transform: translateY(3px); box-shadow: 0 1px 0 #8a2f0c; }
.pb-bar__go--locked { background: #8a8d93; box-shadow: 0 4px 0 #55575c; }
.pb-bar__side { width: 76px; flex: none; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0; font: 800 12px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: #141416; background: #ededeb; border: 3px solid #000; border-radius: 12px; line-height: 1.2; }
.pb-bar__side > span:first-child { font-size: 18px; }
.pb-bar__side--on { background: #ffd000; }
.pb-bar__side--empty { visibility: hidden; border: 0; }
.pb-result { position: fixed; left: 0; right: 0; bottom: 0; display: none; flex-direction: column; gap: 10px; padding: 12px; background: rgba(30, 31, 34, 0.95); border-top: 3px solid #141416; pointer-events: auto; z-index: 25; }
.pb-result__text { font-size: 17px; font-weight: 900; text-align: center; color: #22e568; overflow-wrap: anywhere; }
.pb-result__why { font-size: 13px; font-weight: 800; text-align: center; color: #ededeb; overflow-wrap: anywhere; }
.pb-result__lesson { font-size: 13px; font-weight: 800; text-align: center; color: #ffd23f; line-height: 1.45; max-width: 560px; margin: 0 auto; overflow-wrap: anywhere; }
.pb-result--scrap .pb-result__text { color: #ff4040; }
.pb-result--repair .pb-result__text { color: #ffd000; }
.pb-result .pb-bar__go { flex: none; min-height: 60px; }
/* Page switch (prep <-> battle): the new page fades in from the stage colour while the camera glides
   into its new shot; the cover is opaque on the very first frame so the layout swap is never seen. */
.pb-wipe { position: fixed; inset: 0; background: #e4e4df; opacity: 0; pointer-events: none; z-index: 40; will-change: opacity; }
.pb-wipe--go { animation: pb-wipe 280ms cubic-bezier(0.2, 0.7, 0.3, 1) both; }
@keyframes pb-wipe { 0% { opacity: 1; } 100% { opacity: 0; } }
.pb-hud--battle .pb-menu, .pb-hud--battle .pb-strip, .pb-hud--battle .pb-oc, .pb-hud--battle .pb-chips, .pb-hud--battle .pb-pred, .pb-hud--battle .pb-mode-pill, .pb-hud--battle .pb-bar { display: none !important; }
.pb-hud--battle .pb-banner { top: 28%; }
/* ---- phone on its side: the battle plays on (result panel docks right); the prep page asks for upright ---- */
.pb-upright { display: none; position: fixed; inset: 0; z-index: 125; flex-direction: column; align-items: center; justify-content: center; gap: 14px; background: rgba(30, 31, 34, 0.94); color: #ededeb; font-weight: 900; font-size: 17px; text-align: center; padding: 24px; }
.pb-upright__icon { width: 34px; height: 56px; border: 4px solid #ffd000; border-radius: 8px; }
@media (pointer: coarse) { [data-frame="landscape-short"] .pb-hud--prep .pb-upright { display: flex; } }
[data-frame="landscape-short"] .pb-hud--battle .pb-result { left: auto; top: 48px; right: 0; bottom: 0; width: min(300px, 38%); justify-content: center; border-top: 0; border-left: 3px solid #141416; overflow-y: auto; }
/* phone on its side: the short height has no room for a second row under the HP bars, so the events
   drop to the bottom centre and the readout keeps the top left */
[data-frame="landscape-short"] .pb-hud--battle .pb-events { position: fixed; top: auto; bottom: 12px; left: 50%; right: auto; transform: translateX(-50%); width: max-content; max-width: calc(100cqw - 24px); }
[data-frame="landscape-short"] .pb-hud--battle .pb-vs { top: 52px; }
[data-frame="landscape-short"] .pb-hud--battle .pb-vs__side { flex-basis: 200px; }
.pb-hud--prep .pb-ticker { display: none !important; }
.pb-foe-part .pb-stats { grid-template-columns: repeat(2, 1fr); }
@media (prefers-reduced-motion: reduce) { .pb-wipe--go { animation: none; } }
@container rig (max-width: 480px) {
  .pb-stats { gap: 4px; }
  .pb-stat { padding: 2px 5px; }
  .pb-stat dd { font-size: 13px; }
  .pb-top { gap: 4px; }
}

.pb-slotchips { position: absolute; left: 0; top: 0; width: 0; height: 0; z-index: 14; pointer-events: none; }
.pb-slotchip { position: absolute; transform: translateX(-50%); padding: 2px 7px; border: 2px solid #141416; border-radius: 7px; font-size: 11px; font-weight: 900; line-height: 1.3; white-space: nowrap; color: #141416; box-shadow: 1.5px 1.5px 0 #141416; opacity: 0.92; }
.pb-slotchip--new { background: #8ff0b8; }
.pb-slotchip--star { background: #ffe066; }
.pb-slotchip--replace { background: #ffc29a; }
.pb-slotchip.is-target { font-size: 12.5px; padding: 3px 9px; opacity: 1; outline: 2.5px solid #fff; }
.pb-slotchip.is-hover { font-size: 13px; opacity: 1; outline: 3px solid #fff; }
.pb-hud--battle .pb-slotchips { display: none !important; }
.pb-strip__row3--tip { color: #5c6370; font-weight: 800; }
.pb-strip__say--notice { background: #ffe1d1; border-color: #141416; }
.pb-strip__go--off { background: #e8e8e4; }
.pb-slottag-host { position: absolute; display: none; transform: translateX(-50%); z-index: 15; pointer-events: none; }
.pb-slottag { display: inline-block; background: #fff; color: #141416; border: 2.5px solid #141416; border-radius: 8px; padding: 4px 10px; font-size: 13px; font-weight: 900; white-space: nowrap; box-shadow: 2px 2px 0 #141416; }
.pb-slottag[data-kind="replace"] { background: #ffe1d1; }
.pb-bar__go--guide { animation: pb-guide 0.9s ease-in-out infinite; }
@keyframes pb-guide { 0%, 100% { box-shadow: 0 0 0 3px #ffd000, 0 4px 0 #8a2f0c; } 50% { box-shadow: 0 0 0 8px rgba(255, 208, 0, 0.55), 0 4px 0 #8a2f0c; } }
.pb-vs { position: fixed; left: 10px; right: 10px; top: 54px; display: none; gap: 10px; pointer-events: none; flex-wrap: wrap; }
.pb-vs__side { flex: 1 1 120px; min-width: 120px; display: flex; flex-direction: column; gap: 3px; }
.pb-vs__name { font-size: 12px; font-weight: 900; background: #1e1f22; color: #ededeb; padding: 1px 7px; border-radius: 4px; align-self: flex-start; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-vs__bar { position: relative; height: 12px; border: 2.5px solid #141416; border-radius: 6px; background: #d2d2cc; overflow: hidden; }
.pb-vs__trail { position: absolute; inset: 0 auto 0 0; background: #ffd000; transition: width 0.42s ease-out; }
.pb-vs__bar i { position: relative; z-index: 1; display: block; height: 100%; background: #22e568; transition: width 0.12s linear; }
.pb-vs__bar--foe i { background: #ff4040; }
.pb-events { position: relative; flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; pointer-events: none; }
.pb-event { background: #1e1f22; color: #ffd000; border: 2px solid #141416; border-radius: 6px; padding: 2px 8px; font-size: 12px; font-weight: 800; text-align: center; width: max-content; max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
.pb-event--first { background: rgba(30, 31, 34, 0.82); color: #ededeb; }
.pb-hud--prep .pb-vs, .pb-hud--prep .pb-events, .pb-hud--prep .pb-result { display: none !important; }
.pb-hud--battle .pb-slottag-host { display: none !important; }

/* ---- top bar: one row, <= 48px ---- */
.pb-hud-stack { position: fixed; top: 0; left: 0; right: 0; height: 48px; padding: 2px 6px; display: flex; flex-wrap: nowrap; align-items: center; gap: 8px; background: rgba(237, 237, 235, 0.96); border-bottom: 2.5px solid #141416; pointer-events: auto; z-index: 120; }
.pb-top { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; }
.pb-card { min-width: 0; flex: 1 1 auto; display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; background: transparent; border: 0; box-shadow: none; padding: 0; }
.pb-card .pb-badge { flex: none; }
.pb-dot { width: 10px; height: 10px; border-width: 1.5px; }
.pb-dots { flex: none; gap: 3px; }
.pb-shield { flex: none; }
.pb-cell { width: 12px; }
.pb-foe { flex: 0 1 auto; min-width: 44px; min-height: 44px; display: inline-flex; align-items: center; gap: 4px; padding: 0 8px; font: 800 13px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; background: #2f6bff; color: #fff; border: 2px solid #141416; border-radius: 8px; cursor: pointer; max-width: 200px; }
.pb-foe--static { cursor: default; }
.pb-foe--icon .pb-foe__name { display: none; }
.pb-foe--icon { padding: 0; justify-content: center; width: 44px; }
.pb-foe__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-badge--ai, .pb-badge--challenge { display: none; }
.pb-card--tight .pb-dots { display: none; }
.pb-util-row { position: static; z-index: 121; display: flex; flex-direction: row; align-items: center; gap: 8px; flex: none; }
.pb-menu { position: relative; }
.pb-menu__panel { position: absolute; right: 0; top: 50px; width: 168px; flex-direction: column; gap: 8px; padding: 8px; background: #ededeb; border: 3px solid #141416; border-radius: 10px; box-shadow: 4px 4px 0 #141416; z-index: 101; }
.pb-menu__panel .pb-btn { width: 100%; justify-content: flex-start; }
.pb-pill { display: inline-flex; align-items: center; gap: 4px; min-height: 28px; padding: 0 10px; background: #ededeb; border: 2px solid #141416; border-radius: 999px; font: 800 12px ui-monospace, Menlo, monospace; white-space: nowrap; }
.pb-bounty { pointer-events: auto; cursor: pointer; min-height: 44px; display: inline-flex; flex-wrap: nowrap; overflow: hidden; max-width: calc(100cqw - 16px); align-items: center; gap: 4px; background: #1e1f22; color: #ededeb; border: 2px solid #ff5a1f; border-radius: 999px; padding: 0 10px; font: 800 12px ui-monospace, Menlo, monospace; }

/* ---- prep page, bottom-up: bar / deck (canvas) / strip / overclock / chips ---- */
.pb-pred { position: fixed; top: 54px; left: 8px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; z-index: 12; pointer-events: none; }
.pb-mode-pill { position: fixed; top: 54px; right: 8px; z-index: 15; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; min-width: 44px; padding: 0 12px; background: #fff6c8; color: #141416; border: 2px solid #141416; border-radius: 10px; box-shadow: 2px 2px 0 #141416; font: 900 13px ui-monospace, Menlo, monospace; cursor: pointer; pointer-events: auto; }
.pb-mode-pill:active { transform: translate(1px, 1px); box-shadow: 1px 1px 0 #141416; }
.rig-ico { display: inline-block; flex: none; vertical-align: middle; }
.rig-ico__ink { stroke: #141416; stroke-width: 12; stroke-linecap: round; stroke-linejoin: round; }
.rig-ico__ink-thin { stroke: #141416; stroke-width: 9; stroke-linecap: round; stroke-linejoin: round; }
.pb-pred__chip { display: inline-flex; align-items: center; gap: 6px; background: #1e1f22; color: #8b909a; border: 2px solid #141416; border-radius: 8px; padding: 2px 9px; font: 800 12px ui-monospace, Menlo, monospace; }
.pb-pred__chip b { color: #22e568; font-size: 15px; }
.pb-pred__chip--danger b { color: #ff3b3b; }
.pb-pred__delta { color: #ffd000; font-size: 13px; animation: pb-pred 1.9s ease-out forwards; }
@keyframes pb-pred { 0% { opacity: 0; transform: translateX(-6px); } 12% { opacity: 1; transform: none; } 80% { opacity: 1; } 100% { opacity: 0; } }
.pb-strip { position: fixed; left: 8px; right: 8px; margin: 0 auto; max-width: 640px; flex-direction: column; justify-content: center; gap: 3px; padding: 4px 8px; background: #ededeb; border: 2.5px solid #141416; border-radius: 10px; pointer-events: auto; z-index: 14; overflow: hidden; font-size: 13px; line-height: 1.35; }
.pb-strip__row1 { display: flex; align-items: center; gap: 6px; min-height: 36px; }
.pb-strip__name { flex: none; font-size: 14px; font-weight: 900; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-strip__slot { flex: 1; min-width: 0; font-size: 12px; font-weight: 800; color: #3a3d43; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-strip .pb-btn { min-height: 36px; min-width: 36px; padding: 0 8px; box-shadow: 2px 2px 0 #141416; }
.pb-strip .pb-btn::after { content: ''; position: absolute; inset: -4px; }
.pb-strip .pb-btn { position: relative; }
.pb-strip__go { background: #2f6bff; color: #fff; }
.pb-strip__row2 { display: flex; gap: 4px; flex-wrap: nowrap; }
.pb-schip { flex: 1 1 0; min-width: 0; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 0; background: #fff; border: 1.5px solid #141416; border-radius: 6px; padding: 1px 2px; font-size: 12px; line-height: 1.2; white-space: nowrap; }
.pb-schip i { font-style: normal; color: #5a5c60; font-weight: 700; font-size: 10px; max-width: 100%; overflow-wrap: anywhere; white-space: normal; text-align: center; }
.pb-schip__v { display: inline-flex; align-items: baseline; gap: 2px; flex-wrap: wrap; justify-content: center; }
.pb-schip b { font-weight: 900; }
.pb-schip em { font-style: normal; font-weight: 900; }
.pb-delta--up { color: #0a8f3c; }
.pb-delta--down { color: #c0392b; }
.pb-delta--flat { color: #2f6bff; }
.pb-strip__row3 { font-size: 12px; font-weight: 700; color: #1e1f22; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.pb-strip__why { color: #c0392b; font-weight: 900; font-size: 13px; }
.pb-strip__fix { font-size: 13px; font-weight: 800; }
/* Repair-bench diagnosis: the verdict event, one trade-off, then one line of background / knob note */
.pb-diag { display: flex; flex-direction: column; gap: 2px; }
.pb-diag__cause { display: flex; align-items: center; gap: 6px; color: #c0392b; font-weight: 900; font-size: 13px; }
.pb-diag__cause > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.pb-diag__tip { font-size: 12.5px; font-weight: 800; overflow-wrap: anywhere; }
.pb-diag__bg { font-size: 11.5px; font-weight: 700; color: #3a3d43; overflow-wrap: anywhere; }
.pb-diag__toggle { flex: none; }
.pb-diag--hint { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 800; color: #5c6370; }
.pb-diag--hint > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.pb-diag--summary { gap: 3px; }
.pb-strip__say { font-size: 13px; font-weight: 800; line-height: 1.4; }
.pb-strip__say--idle { color: #5a5c60; text-align: center; font-weight: 700; }
.pb-strip__say--lever { color: #c0392b; }
.pb-strip__say--card, .pb-strip__say--slot { color: #1e1f22; }
.pb-strip__rec { color: #1a5fd0; }
.pb-oc { position: fixed; left: 8px; right: 8px; margin: 0 auto; max-width: 640px; height: 48px; display: none; align-items: center; gap: 10px; padding: 0 10px; background: #1e1f22; color: #ededeb; border: 2.5px solid #141416; border-radius: 10px; pointer-events: auto; z-index: 14; }
.pb-oc__label { flex: none; font-size: 12px; font-weight: 800; white-space: nowrap; }
.pb-oc__label b { font-size: 14px; }
.pb-oc__zone--blue { color: #6fb0ff; }
.pb-oc__zone--yellow { color: #ffd000; }
.pb-oc__zone--red { color: #ff5a4a; }
.pb-oc__range { flex: 1; min-width: 0; height: 44px; margin: 0; -webkit-appearance: none; appearance: none; background: transparent; cursor: pointer; }
.pb-oc__range::-webkit-slider-runnable-track { height: 10px; border-radius: 5px; border: 2px solid #000; background: linear-gradient(90deg, #2f8bff 0%, #2f8bff 42%, #ffd000 46%, #ffd000 62%, #ff2e2e 66%, #ff2e2e 100%); }
.pb-oc__range::-moz-range-track { height: 10px; border-radius: 5px; border: 2px solid #000; background: linear-gradient(90deg, #2f8bff 0%, #2f8bff 42%, #ffd000 46%, #ffd000 62%, #ff2e2e 66%, #ff2e2e 100%); }
.pb-oc__range::-webkit-slider-thumb { -webkit-appearance: none; width: 30px; height: 30px; margin-top: -12px; border-radius: 50%; background: #ededeb; border: 3px solid #000; }
.pb-oc__range::-moz-range-thumb { width: 26px; height: 26px; border-radius: 50%; background: #ededeb; border: 3px solid #000; }
.pb-chips { position: fixed; left: 8px; right: 8px; margin: 0 auto; max-width: 640px; height: 40px; display: none; align-items: center; gap: 6px; z-index: 13; pointer-events: none; }
.pb-chips .pb-btn { min-height: 36px; padding: 0 10px; box-shadow: 2px 2px 0 #141416; }
.pb-chips .pb-bounty { min-height: 36px; }
@container rig (max-width: 480px) { .pb-foe { max-width: none; } .pb-menu__panel { right: -4px; } }

/* ---- single language entry: globe icon + code badge, list opens from the bottom (desktop: dropdown) ---- */
.pb-lang { position: relative; color: #141416; }
.pb-lang__globe { display: block; }
.pb-lang__code { position: absolute; right: 1px; bottom: 1px; min-width: 18px; padding: 0 3px; font: 900 12px/16px ui-monospace, Menlo, monospace; text-align: center; color: #fff; background: #141416; border-radius: 6px; }
.pb-lang__sheet { position: fixed; inset: 0; z-index: 130; display: none; pointer-events: none; }
.pb-lang__sheet--open { display: block; pointer-events: auto; }
.pb-lang__backdrop { position: absolute; inset: 0; background: rgba(20, 20, 22, 0.45); }
.pb-lang__panel { position: absolute; left: 0; right: 0; bottom: 0; max-height: 60cqh; display: flex; flex-direction: column; background: #ededeb; border: 3px solid #141416; border-bottom: 0; border-radius: 14px 14px 0 0; padding: 10px 12px calc(12px + env(safe-area-inset-bottom, 0px)); }
.pb-lang__title { font-size: 13px; font-weight: 900; padding: 2px 4px 8px; color: #3a3d43; }
.pb-lang__list { overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 6px; }
.pb-lang__item { min-height: 48px; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 14px; font: 800 16px ui-sans-serif, system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif; color: #141416; background: #fff; border: 2.5px solid #141416; border-radius: 10px; cursor: pointer; text-align: left; }
.pb-lang__item.is-on { background: #fff6c8; }
.pb-lang__tick { color: #0a8f3c; font-weight: 900; }
@container rig (min-width: 768px) {
  .pb-lang__backdrop { background: transparent; }
  .pb-lang__panel { left: auto; right: 56px; bottom: auto; top: 54px; width: 240px; max-height: min(60cqh, 420px); border: 3px solid #141416; border-radius: 12px; box-shadow: 4px 4px 0 #141416; padding: 8px; }
}
@container rig (max-width: 380px) { .pb-foe__name { display: none; } .pb-foe { padding: 0; justify-content: center; width: 44px; } }
/* 360-class phones: the bar carries 4 icons (opponent, language, sound, menu); the round dots shrink to make room. */
@container rig (max-width: 380px) { .pb-dots { gap: 2px; } .pb-dot { width: 7px; height: 7px; border-width: 1.5px; } }
/* after-the-run block of the certificate (postgamePanel.ts) */
.pb-badge--mode { background: #ff6a13; color: #fff; }
.pb-btn--primary.pb-btn--daily { background: #0f7a35; color: #fff; }
/* opponent difficulty (v0.4): a targeted opponent is marked on its own button, never by a second chip */
.pb-foe--counter { background: #1e1f22; border-color: #ff5a1f; }
.pb-btn--difficulty[aria-pressed="true"] { background: #ff6a13; color: #fff; }
.pb-menu__panel .pb-btn--difficulty { padding: 6px 12px; line-height: 1.3; white-space: normal; text-align: left; }
.pb-foe-intent { padding: 4px 8px; background: #fff1a8; border: 2px solid #141416; border-radius: 8px; color: #141416; }
.pb-entry--locked { background: #e2e2de; border-style: dashed; }
.pb-lock { font-size: 12px; font-weight: 900; color: #7a3c00; }
.pb-badge--daily { background: #0f7a35; color: #fff; }
.pb-pg { display: flex; flex-direction: column; gap: 8px; }
.pb-pg__unlock { border: 2.5px solid #141416; border-radius: 8px; background: #ffd000; padding: 8px 10px; font-weight: 900; font-size: 14px; line-height: 1.4; display: flex; flex-direction: column; gap: 2px; }
.pb-pg__unlock small { font-size: 12px; font-weight: 700; color: #3a3d43; }
.pb-pg__endless { border: 2.5px solid #141416; border-radius: 8px; background: #efe7ff; padding: 8px 10px; font-weight: 900; font-size: 14px; line-height: 1.4; display: flex; flex-direction: column; gap: 2px; }
.pb-pg__endless [data-endless="newbest"] { color: #7a3c00; }
.pb-pg__daily { border: 2.5px solid #141416; border-radius: 8px; background: #fff; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }
.pb-pg__dtitle { font-weight: 900; font-size: 15px; }
.pb-pg__grid { font-size: 20px; letter-spacing: 0.04em; line-height: 1.3; overflow-wrap: anywhere; }
.pb-pg__score { font-weight: 900; font-size: 16px; }
.pb-pg__status { font-weight: 800; font-size: 13px; color: #3a3d43; }
.pb-pg__status[data-status="first"], .pb-pg__status[data-status="ranked"] { color: #0f7a35; }
.pb-pg__levels { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.pb-pg__levels > span { font-size: 12px; font-weight: 900; letter-spacing: 0.06em; }
.pb-pg__lv { min-width: 44px; min-height: 44px; border: 2.5px solid #141416; border-radius: 6px; background: #d8d8d4; color: #141416; font: 900 14px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; cursor: pointer; touch-action: manipulation; }
.pb-pg__lv.is-on { background: #ff6a13; color: #fff; }
.pb-pg__rule { font-size: 12px; font-weight: 800; color: #3a3d43; line-height: 1.5; }
.pb-pg__board { border: 2px solid #141416; border-radius: 8px; background: #fff; padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.pb-pg__row { display: grid; grid-template-columns: 2.2em 1fr auto auto; gap: 8px; align-items: center; padding: 3px 2px; border-bottom: 1px dashed #c9c9c4; }
.pb-pg__row:last-child { border-bottom: none; }
.pb-pg__row.is-me { background: #fff1a8; font-weight: 900; }
.pb-pg__row b { font-weight: 900; }

/* ---- how to play: one-shot tips under the top bar, the tour docked between the bar and the rig ---- */
.pb-tip { position: fixed; top: 84px; left: 8px; right: 8px; margin: 0 auto; max-width: 640px; display: none; align-items: center; flex-wrap: wrap; gap: 6px; padding: 5px 8px; background: #fff6c8; border: 2.5px solid #141416; border-radius: 10px; box-shadow: 3px 3px 0 #141416; pointer-events: auto; z-index: 16; font-size: 12.5px; font-weight: 800; line-height: 1.4; }
.pb-tip__say { flex: 1 1 140px; min-width: 0; overflow-wrap: anywhere; }
.pb-tip__btn { min-height: 40px; min-width: 44px; padding: 0 10px; font-size: 12px; box-shadow: 2px 2px 0 #141416; }
.pb-tip__btn--go { background: #ff5a1f; }
/* Docked between the top bar and the rig, not laid over the page: the machine, the belt and the
   start button stay visible and tappable, and only taps that land on the card are taken. Its
   height is capped short of the machine top on a 360x740 phone (200px), with the body scrolling
   inside and the two buttons pinned at the bottom so neither Next nor Skip can ever be pushed out. */
/* Stacking: under every sheet (a modal's backdrop at 50, the codex / notes at 60, the language
   list at 130) and over the HUD chrome it must not be confused with (strip / knob / chips 13-16).
   A sheet opened while the card is up therefore covers it cleanly, and closing that sheet puts the
   reader back where they were - the card is never a modal and never hides behind the page. */
.pb-tour { position: fixed; top: 54px; left: 8px; right: 8px; margin: 0 auto; width: min(560px, calc(100cqw - 16px)); max-height: min(200px, 27cqh); display: none; pointer-events: auto; z-index: 45; background: #ededeb; border: 3px solid #141416; border-radius: 12px; box-shadow: 5px 5px 0 #141416; padding: 8px 10px; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: #1e1f22; }
.pb-tour--open { display: flex; flex-direction: column; overflow: hidden; }
.pb-tour *, .pb-tip * { box-sizing: border-box; margin: 0; padding: 0; }
.pb-tour__card { display: flex; flex-direction: column; gap: 5px; min-height: 0; flex: 1 1 auto; }
.pb-tour__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex: none; }
.pb-tour__heading { min-width: 0; display: flex; flex-direction: column; }
.pb-tour__name { font-size: 12.5px; font-weight: 900; letter-spacing: 0.04em; overflow-wrap: anywhere; }
.pb-tour__step { font-size: 10px; font-weight: 800; letter-spacing: 0.08em; color: #5a5c60; }
.pb-tour__close { width: 34px; min-width: 34px; min-height: 34px; padding: 0; flex: none; box-shadow: 2px 2px 0 #141416; }
.pb-tour__body { display: flex; flex-direction: column; gap: 2px; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.pb-tour__title { font-size: 13.5px; font-weight: 900; line-height: 1.3; overflow-wrap: anywhere; }
.pb-tour__lines { list-style: none; display: flex; flex-direction: column; gap: 2px; font-size: 12.5px; font-weight: 700; line-height: 1.38; }
.pb-tour__lines li { overflow-wrap: anywhere; }
.pb-tour__foot { margin-top: 2px; display: flex; align-items: center; justify-content: space-between; gap: 8px; flex: none; }
.pb-tour__dots { display: flex; gap: 5px; flex: none; }
.pb-tour__dot { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid #141416; background: #c4c4be; }
.pb-tour__dot.is-on { background: #ff5a1f; }
.pb-tour__actions { display: flex; gap: 6px; flex: 1 1 auto; min-width: 0; justify-content: flex-end; }
.pb-tour__btn { min-height: 44px; flex: 1 1 0; min-width: 0; max-width: 140px; padding: 0 8px; white-space: normal; text-align: center; }
/* ---- release notes: one quiet version line under the menu buttons; the sheet opens on demand ---- */
.pb-menu__ver { padding-top: 6px; border-top: 1.5px dashed #b9b9b2; font-size: 11px; font-weight: 800; letter-spacing: 0.04em; color: #5a5c60; text-align: right; white-space: nowrap; }
.pb-modal--rel { z-index: 60; }
.pb-rel { display: flex; flex-direction: column; gap: 5px; border: 2px solid #141416; border-radius: 8px; background: #fff; padding: 8px 10px; }
.pb-rel--current { background: #fff6c8; }
.pb-rel__head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.pb-rel__v { font-size: 14px; font-weight: 900; }
.pb-rel__date { font-size: 12px; font-weight: 800; color: #5a5c60; }
.pb-rel__now { font-size: 11px; font-weight: 900; border: 2px solid #141416; border-radius: 4px; padding: 0 5px; background: #22e568; }
.pb-rel__list { list-style: none; display: flex; flex-direction: column; gap: 3px; font-size: 12px; font-weight: 700; line-height: 1.5; color: #1e1f22; }
.pb-rel__list li { position: relative; padding-left: 13px; overflow-wrap: anywhere; }
.pb-rel__list li::before { content: ''; position: absolute; left: 1px; top: 0.5em; width: 6px; height: 6px; background: #ff5a1f; }
.pb-guide { display: flex; flex-direction: column; gap: 5px; border: 2px solid #141416; border-radius: 8px; background: #fff; padding: 8px 10px; }
.pb-guide__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; font-size: 12.5px; font-weight: 700; line-height: 1.5; color: #1e1f22; }
.pb-guide__list li { position: relative; padding-left: 13px; overflow-wrap: anywhere; }
.pb-guide__list li::before { content: ''; position: absolute; left: 1px; top: 0.5em; width: 6px; height: 6px; background: #ff5a1f; }
.pb-foe-how { display: flex; flex-direction: column; gap: 3px; border: 2px solid #141416; border-radius: 8px; background: #fff6c8; padding: 8px 10px; font-size: 13px; font-weight: 800; line-height: 1.45; overflow-wrap: anywhere; }
.pb-foe-how__beat { color: #0b6b3a; }
.pb-foe-how__weak { font-size: 12px; color: #3a3d43; }
`;
