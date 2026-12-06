export type Phase = 'build' | 'clash' | 'roundEnd' | 'certificate';

export interface CertificateData {
  /** true = 出厂证 (cleared all rounds), false = 报废证 (the run ended in a loss) */
  readonly passed: boolean;
  /** e.g. "鸭头火箭铁砧机" */
  readonly modelName: string;
  readonly serial: string;
  readonly overclock: number;
  readonly maxJoules: number;
  readonly wins: number;
  readonly vsCode: string;
  readonly link: string;
  /** 4:3 studio photo as a data URL */
  readonly photo: string;
  /** Name of the machine that ended a failed run */
  readonly scrappedBy: string | null;
}

export interface HudState {
  readonly phase: Phase;
  readonly round: number;
  readonly wins: number;
  readonly muted: boolean;
  /** ?vs= challenge badge */
  readonly vsLabel: string | null;
  readonly opponent: string | null;
  readonly banner: { readonly kind: 'clear' | 'scrap'; readonly text: string } | null;
  readonly certificate: CertificateData | null;
  /** Instruction line; null keeps the screen wordless */
  readonly hint: string | null;
  readonly consoleHeight: number;
}

export type PopupKind = 'joule' | 'crit' | 'word';

export interface HudController {
  render(state: HudState): void;
  popup(text: string, x: number, y: number, kind?: PopupKind): void;
  setTicker(combo: number, joules: number): void;
  /** `clearPops` false leaves in-flight impact numbers floating at the round end */
  hideTicker(clearPops?: boolean): void;
}

export interface HudActions {
  onRestart(): void;
  onToggleMute(): void;
  /** Resolve true when the challenge link is on the clipboard */
  onCopyLink(text: string): Promise<boolean>;
}

const CSS = `
.pb-hud { position: fixed; inset: 0; pointer-events: none; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; color: #1e1f22; z-index: 10; }
.pb-hud * { box-sizing: border-box; margin: 0; padding: 0; }
.pb-top { position: absolute; top: 14px; left: 14px; right: 14px; display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.pb-card { pointer-events: auto; background: #ededeb; border: 2.5px solid #141416; border-radius: 8px; padding: 8px 12px; box-shadow: 4px 4px 0 #141416; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.pb-badge { background: #1e1f22; color: #ededeb; padding: 3px 8px; border-radius: 4px; font-weight: 800; font-size: 13px; letter-spacing: 0.08em; white-space: nowrap; }
.pb-badge--accent { background: #ff5a1f; color: #141416; }
.pb-badge--vs { background: #2f6bff; color: #fff; }
.pb-pips { display: flex; gap: 5px; }
.pb-pip { width: 13px; height: 13px; border-radius: 50%; border: 2px solid #141416; background: #d2d2cc; }
.pb-pip--done { background: #22e568; }
.pb-pip--now { background: #ffd000; }
.pb-btn { pointer-events: auto; cursor: pointer; font: 800 13px ui-monospace, 'SF Mono', Menlo, Consolas, monospace; letter-spacing: 0.06em; border: 2.5px solid #141416; border-radius: 6px; padding: 8px 14px; background: #ededeb; color: #141416; box-shadow: 3px 3px 0 #141416; text-decoration: none; transition: transform 0.06s ease; }
.pb-btn:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 #141416; }
.pb-btn--icon { display: inline-flex; align-items: center; justify-content: center; width: 46px; height: 40px; padding: 0; }
.pb-btn--icon svg { width: 20px; height: 20px; display: block; }
.pb-hud[data-muted="true"] .pb-btn--icon .pb-waves { display: none; }
.pb-hud[data-muted="false"] .pb-btn--icon .pb-slash { display: none; }
.pb-btn--primary { background: #ff5a1f; }
.pb-ticker { position: absolute; top: 76px; left: 18px; display: none; flex-direction: column; align-items: flex-start; gap: 2px; white-space: nowrap; }
.pb-ticker__combo { font-size: clamp(40px, 7vw, 72px); font-weight: 900; line-height: 1; color: #ff5a1f; -webkit-text-stroke: 2px #141416; transition: transform 0.08s ease; }
.pb-ticker__joules { font-size: clamp(20px, 4vw, 34px); font-weight: 800; background: #1e1f22; color: #22e568; padding: 4px 10px; border-radius: 6px; border: 2px solid #141416; }
.pb-pops { position: absolute; inset: 0; overflow: hidden; }
.pb-pop { position: absolute; transform: translate(-50%, -50%); font-weight: 900; font-size: 20px; line-height: 1.2; color: #141416; background: #ffd000; border: 2px solid #141416; border-radius: 6px; padding: 3px 9px; box-shadow: 3px 3px 0 #141416; white-space: nowrap; animation: pb-pop 0.85s ease-out forwards; }
.pb-pop--crit { background: #ff2d55; color: #fff; font-size: 25px; }
.pb-pop--word { background: #ffffff; }
@keyframes pb-pop {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.4); }
  15% { opacity: 1; transform: translate(-50%, -62%) scale(1.18); }
  100% { opacity: 0; transform: translate(-50%, -190%) scale(1); }
}
.pb-banner { position: absolute; top: 30vh; left: 50%; transform: translateX(-50%); display: none; background: #1e1f22; color: #22e568; border: 2.5px solid #141416; border-radius: 8px; padding: 10px 20px; font-weight: 800; font-size: 15px; letter-spacing: 0.08em; box-shadow: 4px 4px 0 #141416; white-space: nowrap; }
/* Landscape: below the 3D joule board hanging from the gantry (its lower edge sits near 29vh) */
@media (max-aspect-ratio: 1.05) { .pb-banner { top: 86px; } }
.pb-banner--scrap { color: #ff4040; }
.pb-hint { position: absolute; left: 50%; transform: translateX(-50%); width: max-content; max-width: min(94vw, 780px); text-align: center; background: #1e1f22; color: #ededeb; border: 2px solid #141416; border-radius: 6px; padding: 6px 12px; font-size: 12px; font-weight: 700; line-height: 1.5; display: none; }
.pb-cert { position: absolute; inset: 0; display: none; align-items: center; justify-content: center; background: rgba(20, 20, 22, 0.55); padding: 12px; pointer-events: auto; overflow: auto; }
.pb-cert__card { background: #ededeb; border: 3px solid #141416; border-radius: 12px; box-shadow: 8px 8px 0 #141416; padding: 14px; width: min(376px, 96vw); display: flex; flex-direction: column; gap: 9px; }
.pb-cert__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pb-cert__stamp { font-size: 21px; font-weight: 900; padding: 3px 12px; white-space: nowrap; flex-shrink: 0; border: 2.5px solid #141416; border-radius: 6px; background: #22e568; transform: rotate(-3deg); }
.pb-cert__stamp--scrap { background: #ff4040; color: #fff; }
.pb-cert__sub { font-size: 11px; font-weight: 800; letter-spacing: 0.05em; text-align: right; white-space: nowrap; overflow: hidden; }
.pb-cert__photo { width: 100%; aspect-ratio: 4 / 3; border: 2.5px solid #141416; border-radius: 8px; background: #d8d8d4; display: block; }
.pb-cert__name { font-size: 17px; font-weight: 900; line-height: 1.3; }
.pb-cert__meta { font-size: 12px; font-weight: 700; color: #3a3d43; }
.pb-cert__stats { display: flex; gap: 22px; }
.pb-cert__stats div { display: flex; flex-direction: column; }
.pb-cert__stats dt { font-size: 11px; font-weight: 800; letter-spacing: 0.06em; color: #5a5c60; }
.pb-cert__stats dd { font-size: 20px; font-weight: 900; }
.pb-cert__link { display: flex; gap: 8px; }
.pb-cert__link input { flex: 1; min-width: 0; font: 700 12px ui-monospace, Menlo, monospace; border: 2px solid #141416; border-radius: 6px; padding: 8px; background: #fff; color: #1e1f22; }
.pb-cert__row { display: flex; gap: 10px; }
.pb-cert__row .pb-btn { flex: 1; text-align: center; }
@media (max-width: 640px) {
  .pb-top { top: 10px; left: 10px; right: 10px; }
  .pb-card { padding: 6px 9px; gap: 7px; box-shadow: 3px 3px 0 #141416; }
  .pb-badge { font-size: 11px; }
  .pb-pip { width: 11px; height: 11px; }
  .pb-ticker { top: 86px; left: 12px; }
  .pb-btn--icon { width: 40px; height: 36px; }
  .pb-banner { font-size: 13px; }
}
`;

/**
 * Thin DOM HUD for PROTO-B: round pips, combo/joule ticker, impact popups and the
 * end-of-run 出厂证 / 报废证 card with the ?vs= challenge link.
 */
export function createHud(root: HTMLElement, actions: HudActions): HudController {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  root.innerHTML = `
    <div class="pb-hud" data-role="hud" data-muted="false">
      <div class="pb-top">
        <div class="pb-card">
          <span class="pb-badge">RIG-0</span>
          <span class="pb-badge pb-badge--accent">UNIT-0</span>
          <span class="pb-pips" data-role="pips"></span>
          <span class="pb-badge pb-badge--vs" data-role="opponent"></span>
          <span class="pb-badge pb-badge--vs" data-role="vs"></span>
        </div>
        <button class="pb-btn pb-btn--icon" data-role="mute" type="button" aria-label="音效开关" title="音效开关">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9h4l5-4v14l-5-4H4z" fill="#141416" />
            <path class="pb-waves" d="M16 8.5c1.9 1.9 1.9 5.1 0 7M18.8 5.8c3.4 3.4 3.4 9 0 12.4" fill="none" stroke="#141416" stroke-width="2.2" stroke-linecap="round" />
            <path class="pb-slash" d="M4 20 20 4" fill="none" stroke="#b3261e" stroke-width="2.6" stroke-linecap="round" />
          </svg>
        </button>
      </div>
      <div class="pb-ticker" data-role="ticker">
        <span class="pb-ticker__combo" data-role="combo">×0</span>
        <span class="pb-ticker__joules" data-role="joules">0 J</span>
      </div>
      <div class="pb-pops" data-role="pops"></div>
      <div class="pb-banner" data-role="banner"></div>
      <div class="pb-hint" data-role="hint"></div>
      <div class="pb-cert" data-role="cert">
        <div class="pb-cert__card">
          <div class="pb-cert__head">
            <span class="pb-cert__stamp" data-role="cert-stamp">出厂证</span>
            <span class="pb-cert__sub" data-role="cert-sub"></span>
          </div>
          <img class="pb-cert__photo" data-role="cert-photo" alt="UNIT-0 定妆照" />
          <div class="pb-cert__name" data-role="cert-name"></div>
          <div class="pb-cert__meta" data-role="cert-meta"></div>
          <dl class="pb-cert__stats">
            <div><dt>最高冲击能量</dt><dd data-role="cert-joules"></dd></div>
            <div><dt>胜场</dt><dd data-role="cert-wins"></dd></div>
          </dl>
          <div class="pb-cert__link">
            <input data-role="cert-link" readonly aria-label="挑战链接" />
            <button class="pb-btn" data-role="cert-copy" type="button">复制挑战链接</button>
          </div>
          <div class="pb-cert__row">
            <button class="pb-btn pb-btn--primary" data-role="cert-restart" type="button">再来一局</button>
            <a class="pb-btn" href="/">← 返回枢纽</a>
          </div>
        </div>
      </div>
    </div>
  `;

  const q = <T extends HTMLElement>(role: string): T => root.querySelector(`[data-role="${role}"]`) as T;

  const pips = q('pips');
  const opponentEl = q<HTMLElement>('opponent');
  const vsEl = q<HTMLElement>('vs');
  const hud = q<HTMLElement>('hud');
  const muteBtn = q<HTMLButtonElement>('mute');
  const ticker = q<HTMLElement>('ticker');
  const comboEl = q<HTMLElement>('combo');
  const joulesEl = q<HTMLElement>('joules');
  const pops = q<HTMLElement>('pops');
  const banner = q<HTMLElement>('banner');
  const hint = q<HTMLElement>('hint');
  const cert = q<HTMLElement>('cert');
  const certLink = q<HTMLInputElement>('cert-link');
  const certCopy = q<HTMLButtonElement>('cert-copy');

  muteBtn.addEventListener('click', actions.onToggleMute);
  q('cert-restart').addEventListener('click', actions.onRestart);
  certCopy.addEventListener('click', () => {
    const text = certLink.value;
    void actions.onCopyLink(text).then((ok) => {
      certCopy.textContent = ok ? '已复制 ✓' : '复制失败，请手动选中';
      window.setTimeout(() => {
        certCopy.textContent = '复制挑战链接';
      }, 1800);
    });
  });

  let shownJoules = 0;

  const setTicker = (combo: number, joules: number): void => {
    ticker.style.display = 'flex';
    comboEl.textContent = `×${combo}`;
    comboEl.style.transform = `scale(${1 + Math.min(0.22, combo * 0.015)})`;
    shownJoules += (joules - shownJoules) * 0.3;
    joulesEl.textContent = `${Math.round(shownJoules).toLocaleString('en-US')} J`;
  };

  const hideTicker = (clearPops = true): void => {
    ticker.style.display = 'none';
    shownJoules = 0;
    if (clearPops) pops.replaceChildren();
  };

  const popup = (text: string, x: number, y: number, kind: PopupKind = 'joule'): void => {
    const el = document.createElement('div');
    el.className = `pb-pop pb-pop--${kind}`;
    el.textContent = text;
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y - (kind === 'word' ? 54 : 0))}px`;
    el.addEventListener('animationend', () => el.remove());
    while (pops.childElementCount >= 22) pops.firstElementChild?.remove();
    pops.appendChild(el);
  };

  const render = (state: HudState): void => {
    let markup = '';
    for (let i = 0; i < 5; i++) {
      const cls = i < state.wins ? ' pb-pip--done' : i + 1 === state.round && state.phase !== 'certificate' ? ' pb-pip--now' : '';
      markup += `<span class="pb-pip${cls}"></span>`;
    }
    pips.innerHTML = markup;

    opponentEl.textContent = state.opponent ? `VS ${state.opponent}` : '';
    opponentEl.style.display = state.opponent ? '' : 'none';
    vsEl.textContent = state.vsLabel ?? '';
    vsEl.style.display = state.vsLabel ? '' : 'none';
    hud.dataset.muted = String(state.muted);

    if (state.hint) {
      hint.style.display = 'block';
      hint.textContent = state.hint;
      hint.style.bottom = `${Math.round(state.consoleHeight + 12)}px`;
    } else {
      hint.style.display = 'none';
    }

    if (state.banner) {
      banner.style.display = 'block';
      banner.className = `pb-banner${state.banner.kind === 'scrap' ? ' pb-banner--scrap' : ''}`;
      banner.textContent = state.banner.text;
    } else {
      banner.style.display = 'none';
    }

    const c = state.certificate;
    if (!c) {
      cert.style.display = 'none';
      return;
    }
    cert.style.display = 'flex';
    const stamp = q<HTMLElement>('cert-stamp');
    stamp.textContent = c.passed ? '出厂证' : '报废证';
    stamp.className = `pb-cert__stamp${c.passed ? '' : ' pb-cert__stamp--scrap'}`;
    q('cert-sub').textContent = c.passed ? 'FACTORY PASS · RIG-0 PROTO-B' : 'SCRAP CERTIFICATE · RIG-0 PROTO-B';
    q<HTMLImageElement>('cert-photo').src = c.photo;
    q('cert-name').textContent = `UNIT-0 · ${c.modelName}`;
    q('cert-meta').textContent = `SN ${c.serial} · 超频 ${c.overclock.toFixed(2)}x${c.scrappedBy ? ` · 终结者 ${c.scrappedBy}` : ''}`;
    q('cert-joules').textContent = `${c.maxJoules.toLocaleString('en-US')} J`;
    q('cert-wins').textContent = `${c.wins} / 5`;
    certLink.value = c.link;
    certCopy.textContent = '复制挑战链接';
  };

  return { render, popup, setTicker, hideTicker };
}
