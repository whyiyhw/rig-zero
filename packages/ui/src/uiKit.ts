/** Shared DOM-free helpers and the single stylesheet of the v2 UI. */

import { MESSAGES, type Locale } from '@core/i18n';

export function esc(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** Safe `src` for the portrait: only data/blob/http(s) URLs survive. */
export function safeImageSrc(src: string): string {
  return /^(data:image\/|blob:|https?:\/\/|\/)/i.test(src) ? src : '';
}

/** The label of the language button for `target`, always taken from the dictionaries. */
export function localeButtonLabel(target: Locale): string {
  const other: Locale = target === 'zh' ? 'en' : 'zh';
  return MESSAGES[other].lang.toggle;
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
.pb-hud-stack { position: absolute; top: 10px; left: 10px; right: 10px; padding-right: 88px; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; pointer-events: none; }
.pb-top { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 6px; max-width: 100%; }
.pb-actions { display: flex; flex-wrap: wrap; gap: 6px; pointer-events: auto; }
.pb-card { pointer-events: auto; background: #ededeb; border: 2.5px solid #141416; border-radius: 8px; padding: 6px 10px; box-shadow: 3px 3px 0 #141416; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; max-width: 100%; }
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
.pb-util-row { position: fixed; top: 10px; right: 10px; z-index: 100; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; max-width: 76px; pointer-events: auto; }
.pb-btn { pointer-events: auto; cursor: pointer; min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; justify-content: center; font: 800 13px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; letter-spacing: 0.04em; border: 2.5px solid #141416; border-radius: 8px; padding: 0 12px; background: #ededeb; color: #141416; box-shadow: 3px 3px 0 #141416; text-decoration: none; white-space: nowrap; }
.pb-btn:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #141416; }
.pb-btn--primary { background: #ff5a1f; }
.pb-btn--lang { display: inline-flex; padding: 0; overflow: hidden; }
.pb-btn--icon { padding: 0; width: 44px; }
.pb-btn--lang span { padding: 0 9px; display: inline-flex; align-items: center; min-height: 40px; }
.pb-btn--lang .is-on { background: #1e1f22; color: #ededeb; }
.pb-pills { display: flex; flex-wrap: wrap; gap: 6px; pointer-events: none; }
.pb-pill { pointer-events: auto; cursor: pointer; position: relative; min-height: 36px; font-family: inherit; color: inherit; display: inline-flex; align-items: center; gap: 4px; background: #ededeb; border: 2px solid #141416; border-radius: 999px; padding: 0 12px; font-size: 12px; font-weight: 800; white-space: nowrap; }
.pb-pill--star1 { background: #ededeb; }
.pb-pill--star2 { background: #bfe3ff; }
.pb-pill--star3 { background: #d6c4ff; color: #141416; }
.pb-pill--syn { background: #1e1f22; color: #22e568; }
.pb-bounty { pointer-events: auto; cursor: pointer; min-height: 44px; display: inline-flex; flex-wrap: nowrap; align-items: center; gap: 4px; max-width: calc(100vw - 20px); overflow: hidden; background: #1e1f22; color: #ededeb; border: 2px solid #ff5a1f; border-radius: 999px; padding: 3px 10px; font: 800 12px ui-monospace, Menlo, monospace; }
.pb-bounty__tag { background: #ff5a1f; color: #141416; border-radius: 4px; padding: 0 5px; }
.pb-bounty__weak { border: 1px solid #ededeb; border-radius: 4px; padding: 0 4px; white-space: nowrap; }
.pb-ticker { position: absolute; top: 96px; left: 12px; display: none; flex-direction: column; align-items: flex-start; gap: 2px; white-space: nowrap; }
.pb-ticker__combo { font-size: clamp(36px, 7vw, 68px); font-weight: 900; line-height: 1; color: #ff5a1f; -webkit-text-stroke: 2px #141416; }
.pb-ticker__joules { font-size: clamp(18px, 4vw, 32px); font-weight: 800; background: #1e1f22; color: #22e568; padding: 3px 9px; border-radius: 6px; border: 2px solid #141416; }
.pb-pops { position: absolute; inset: 0; overflow: hidden; }
@keyframes pb-pop { 0% { opacity: 0; transform: translate(-50%, -30%) scale(0.7); } 15% { opacity: 1; transform: translate(-50%, -50%) scale(1.1); } 100% { opacity: 0; transform: translate(-50%, -120%) scale(1); } }
.pb-pop { animation: pb-pop 0.85s ease-out forwards; position: absolute; transform: translate(-50%, -50%); font-weight: 900; font-size: 18px; background: #ffd000; border: 2px solid #141416; border-radius: 6px; padding: 2px 8px; box-shadow: 3px 3px 0 #141416; white-space: nowrap; }
.pb-pop--crit { background: #ff2d55; color: #fff; font-size: 23px; }
.pb-pop--word { background: #fff; }
.pb-banner { position: absolute; top: 30vh; left: 50%; transform: translateX(-50%); display: none; width: max-content; max-width: 94vw; text-align: center; white-space: normal; overflow-wrap: anywhere; background: #1e1f22; color: #22e568; border: 2.5px solid #141416; border-radius: 8px; padding: 10px 18px; font-weight: 800; font-size: 15px; line-height: 1.4; letter-spacing: 0.04em; box-shadow: 4px 4px 0 #141416; }
.pb-banner--scrap { color: #ff4040; }
.pb-banner--repair { color: #ffd000; }
.pb-hint { position: absolute; left: 50%; transform: translateX(-50%); width: max-content; max-width: min(94vw, 780px); text-align: center; background: #1e1f22; color: #ededeb; border: 2px solid #141416; border-radius: 6px; padding: 6px 12px; font-size: 12px; font-weight: 700; line-height: 1.5; display: none; overflow-wrap: anywhere; }
.pb-repair { max-width: 94vw; display: none; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; background: #ededeb; border: 2.5px solid #141416; border-radius: 8px; padding: 8px 12px; box-shadow: 4px 4px 0 #141416; pointer-events: auto; font-size: 12px; font-weight: 800; }
.pb-modal { position: fixed; inset: 0; z-index: 50; display: none; align-items: flex-start; justify-content: center; overflow: auto; padding: 12px; background: rgba(20, 20, 22, 0.6); pointer-events: auto; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: #1e1f22; }
.pb-modal--open { display: flex; }
.pb-modal--codex { z-index: 60; }
.pb-modal__card { margin: auto; width: min(560px, 96vw); background: #ededeb; border: 3px solid #141416; border-radius: 12px; box-shadow: 8px 8px 0 #141416; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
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
.pb-badge-card--on { background: #fff6c8; border-color: #b88700; }
.pb-badge-card--off { background: #e6e6e2; color: #43454b; }
.pb-toasts { position: fixed; top: 58px; right: 10px; z-index: 120; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; max-width: min(300px, calc(100vw - 20px)); pointer-events: none; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; }
.pb-toast { pointer-events: none; display: flex; flex-direction: column; gap: 2px; background: #1e1f22; color: #ededeb; border: 2.5px solid #ffd000; border-radius: 8px; padding: 6px 10px; box-shadow: 3px 3px 0 #141416; font-weight: 800; font-size: 12px; overflow-wrap: anywhere; }
.pb-toast__tag { color: #ffd000; font-size: 12px; letter-spacing: 0.08em; }
.pb-toast__name { font-size: 14px; font-weight: 900; }
.pb-row { display: flex; flex-wrap: wrap; gap: 8px; }
.pb-row .pb-btn { flex: 1; text-align: center; white-space: normal; }
@media (max-width: 480px) {
  .pb-hud-stack { top: 8px; left: 8px; right: 8px; padding-right: 84px; }
  .pb-badge { font-size: 12px; }
  .pb-dot { width: 11px; height: 11px; }
  .pb-banner { font-size: 13px; top: 120px; }
  .pb-grid { grid-template-columns: 1fr; }
  .pb-modal__card { padding: 10px; }
}

.pb-pill::after { content: ''; position: absolute; inset: -4px 0; }
.pb-menu { position: relative; }
.pb-menu__panel { position: absolute; right: 0; top: 52px; width: 160px; flex-direction: column; gap: 8px; padding: 8px; background: #ededeb; border: 3px solid #141416; border-radius: 10px; box-shadow: 4px 4px 0 #141416; z-index: 101; }
.pb-menu__panel .pb-btn { width: 100%; justify-content: flex-start; }
.pb-shelf { position: fixed; left: 0; right: 0; height: 44px; pointer-events: none; z-index: 12; }
.pb-chip { position: absolute; bottom: 0; transform: translateX(-50%); pointer-events: auto; cursor: pointer; min-height: 44px; min-width: 88px; max-width: 108px; display: inline-flex; align-items: center; justify-content: center; gap: 4px; padding: 0 8px; font: 800 12px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: #141416; background: #ededeb; border: 2.5px solid #141416; border-radius: 10px; box-shadow: 2px 2px 0 #141416; }
.pb-chip__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-chip__i { color: #2f6bff; font-size: 15px; }
.pb-chip:active { transform: translateX(-50%) translate(1px, 1px); }
.pb-info { position: fixed; left: 50%; transform: translateX(-50%); width: min(94vw, 380px); display: none; z-index: 30; pointer-events: auto; }
.pb-info__card { background: #ededeb; border: 3px solid #141416; border-radius: 12px; box-shadow: 5px 5px 0 #141416; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; font-size: 13px; line-height: 1.5; }
.pb-info__head { display: flex; align-items: center; gap: 8px; }
.pb-info__name { flex: 1; font-size: 15px; font-weight: 900; overflow-wrap: anywhere; }
.pb-rarity { font-size: 12px; font-weight: 900; border: 2px solid #141416; border-radius: 4px; padding: 0 6px; background: #fff; }
.pb-rarity--r { background: #2fc4ff; }
.pb-rarity--e { background: #8d5cf6; color: #fff; }
.pb-rarity--l { background: #ffc21a; }
.pb-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.pb-stat { background: #fff; border: 2px solid #141416; border-radius: 6px; padding: 3px 6px; display: flex; flex-direction: column; }
.pb-stat dt { font-size: 12px; font-weight: 800; color: #5a5c60; }
.pb-stat dd { font-size: 14px; font-weight: 900; }
.pb-info__effect { font-weight: 800; }
.pb-info__perk { color: #5a5c60; font-weight: 700; }
.pb-info__perk--on { color: #b85a00; }
.pb-info__syn { color: #3a3d43; font-weight: 700; }
.pb-bar { position: fixed; left: 0; right: 0; bottom: 0; height: 84px; padding: 10px; display: none; align-items: stretch; gap: 8px; background: #1e1f22; border-top: 3px solid #141416; pointer-events: auto; z-index: 20; }
.pb-bar__go { flex: 1; min-width: 0; cursor: pointer; font: 900 18px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; letter-spacing: 0.06em; background: #ff5a1f; color: #141416; border: 3px solid #000; border-radius: 12px; box-shadow: 0 4px 0 #8a2f0c; }
.pb-bar__go:active { transform: translateY(3px); box-shadow: 0 1px 0 #8a2f0c; }
.pb-bar__go--locked { background: #8a8d93; box-shadow: 0 4px 0 #55575c; }
.pb-bar__side { width: 76px; flex: none; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0; font: 800 12px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: #141416; background: #ededeb; border: 3px solid #000; border-radius: 12px; line-height: 1.2; }
.pb-bar__side > span:first-child { font-size: 18px; }
.pb-bar__side--on { background: #ffd000; }
.pb-bar__side--empty { visibility: hidden; border: 0; }
.pb-result { position: fixed; left: 0; right: 0; bottom: 0; display: none; flex-direction: column; gap: 10px; padding: 12px; background: rgba(30, 31, 34, 0.95); border-top: 3px solid #141416; pointer-events: auto; z-index: 25; }
.pb-result__text { font-size: 17px; font-weight: 900; text-align: center; color: #22e568; overflow-wrap: anywhere; }
.pb-result--scrap .pb-result__text { color: #ff4040; }
.pb-result--repair .pb-result__text { color: #ffd000; }
.pb-result .pb-bar__go { flex: none; min-height: 60px; }
.pb-wipe { position: fixed; inset: 0; background: #1e1f22; opacity: 0; pointer-events: none; z-index: 40; }
.pb-wipe--go { animation: pb-wipe 480ms ease-in-out; }
@keyframes pb-wipe { 0% { opacity: 0; } 30% { opacity: 0.9; } 100% { opacity: 0; } }
.pb-hud--battle .pb-pills, .pb-hud--battle .pb-hint, .pb-hud--battle .pb-repair, .pb-hud--battle .pb-menu, .pb-hud--battle .pb-shelf, .pb-hud--battle .pb-info, .pb-hud--battle .pb-bar { display: none !important; }
.pb-hud--battle .pb-banner { top: 28vh; }
.pb-hud--prep .pb-ticker { display: none !important; }
.pb-repair { gap: 8px; }
.pb-hint--fade { animation: pb-hint-fade 11s ease forwards; }
@keyframes pb-hint-fade { 0%, 82% { opacity: 1; } 100% { opacity: 0; visibility: hidden; } }
.pb-foe-part .pb-stats { grid-template-columns: repeat(2, 1fr); }
@media (prefers-reduced-motion: reduce) { .pb-wipe--go { animation: none; } }
@media (max-width: 480px) {
  .pb-stats { gap: 4px; }
  .pb-stat { padding: 2px 5px; }
  .pb-stat dd { font-size: 13px; }
  .pb-top { gap: 4px; }
}

.pb-info__card--offer { gap: 4px; }
.pb-info__meta { font-weight: 800; color: #1e1f22; }
.pb-info__delta { font-weight: 800; color: #1a5fd0; }
.pb-info__go { width: 100%; min-height: 48px; font-size: 16px; margin-top: 4px; }
.pb-chip--on { background: #fff6c8; border-color: #141416; box-shadow: 0 0 0 3px #ffd000, 2px 2px 0 #141416; }
.pb-chip--rec { overflow: visible; }
.pb-chip__rec { position: absolute; top: -12px; left: 50%; transform: translateX(-50%); background: #2f6bff; color: #fff; border: 2px solid #141416; border-radius: 999px; padding: 0 8px; font-size: 12px; line-height: 18px; white-space: nowrap; }
.pb-coach { position: fixed; left: 50%; transform: translateX(-50%); width: min(94vw, 380px); display: none; z-index: 14; pointer-events: none; }
.pb-coach__card { background: #1e1f22; color: #ededeb; border: 2.5px solid #141416; border-radius: 10px; padding: 8px 12px; font-size: 13px; font-weight: 800; line-height: 1.5; box-shadow: 3px 3px 0 #141416; }
.pb-coach__card--lever { border-color: #ff5a1f; }
.pb-coach__card--card, .pb-coach__card--slot { border-color: #ffd000; }
.pb-coach__rec { color: #8ec5ff; margin-top: 2px; }
.pb-slottag-host { position: absolute; display: none; transform: translateX(-50%); z-index: 15; pointer-events: none; }
.pb-slottag { display: inline-block; background: #fff; color: #141416; border: 2.5px solid #141416; border-radius: 8px; padding: 4px 10px; font-size: 13px; font-weight: 900; white-space: nowrap; box-shadow: 2px 2px 0 #141416; }
.pb-slottag[data-kind="replace"] { background: #ffe1d1; }
.pb-advice { position: fixed; left: 8px; right: 8px; bottom: 92px; display: none; background: #1e1f22; color: #ededeb; border: 2.5px solid #141416; border-radius: 10px; padding: 8px 12px; z-index: 22; pointer-events: none; }
.pb-advice__why { color: #ff8a70; font-weight: 900; font-size: 13px; }
.pb-advice__fix { font-weight: 800; font-size: 13px; line-height: 1.5; }
.pb-bar__go--guide { animation: pb-guide 0.9s ease-in-out infinite; }
@keyframes pb-guide { 0%, 100% { box-shadow: 0 0 0 3px #ffd000, 0 4px 0 #8a2f0c; } 50% { box-shadow: 0 0 0 8px rgba(255, 208, 0, 0.55), 0 4px 0 #8a2f0c; } }
.pb-vs { position: fixed; left: 10px; right: 96px; top: 74px; display: none; gap: 10px; pointer-events: none; flex-wrap: wrap; }
.pb-vs__side { flex: 1 1 120px; min-width: 120px; display: flex; flex-direction: column; gap: 3px; }
.pb-vs__name { font-size: 12px; font-weight: 900; background: #1e1f22; color: #ededeb; padding: 1px 7px; border-radius: 4px; align-self: flex-start; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pb-vs__bar { height: 12px; border: 2.5px solid #141416; border-radius: 6px; background: #d2d2cc; overflow: hidden; }
.pb-vs__bar i { display: block; height: 100%; background: #22e568; transition: width 0.12s linear; }
.pb-vs__bar--foe i { background: #ff4040; }
.pb-events { position: fixed; left: 10px; bottom: 100px; display: flex; flex-direction: column; gap: 4px; pointer-events: none; z-index: 12; }
.pb-event { background: #1e1f22; color: #ffd000; border: 2px solid #141416; border-radius: 6px; padding: 2px 8px; font-size: 13px; font-weight: 800; width: max-content; max-width: 90vw; }
.pb-mutebtn { display: none; }
.pb-hud--battle .pb-mutebtn { display: inline-flex; }
.pb-hud--prep .pb-vs, .pb-hud--prep .pb-events, .pb-hud--prep .pb-result { display: none !important; }
.pb-hud--battle .pb-coach, .pb-hud--battle .pb-advice, .pb-hud--battle .pb-slottag-host { display: none !important; }
`;
