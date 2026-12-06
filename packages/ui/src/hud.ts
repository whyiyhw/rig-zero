import type { LevelSpec, PlacementMap, ProbabilityEstimate, SpinResult } from '@core/types';

export interface HudState {
  readonly level: LevelSpec;
  readonly spinsLeft: number;
  readonly dualHits: number;
  readonly tripleHits: number;
  readonly status: 'calibrating' | 'cleared' | 'failed';
  readonly estimate: ProbabilityEstimate | null;
  readonly placement: PlacementMap;
  readonly lastResult: SpinResult | null;
  readonly hasNextLevel: boolean;
  readonly muted: boolean;
}

export interface HudActions {
  onPull(): void;
  onReset(): void;
  onNextLevel(): void;
  onToggleMute(): void;
}

export interface HudController {
  render(state: HudState): void;
}

/**
 * Minimal Teenage-Engineering-inspired diegetic inspection card HUD.
 * Pure industrial symbols & telemetry.
 */
export function createHud(root: HTMLElement, actions: HudActions): HudController {
  const style = document.createElement('style');
  style.textContent = `
    .rig-hud-top {
      position: fixed;
      top: 16px;
      left: 16px;
      right: 16px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      pointer-events: none;
      gap: 10px;
    }
    .rig-card {
      pointer-events: auto;
      background: #ededeb;
      border: 2.5px solid #141416;
      border-radius: 8px;
      padding: 10px 14px;
      box-shadow: 4px 4px 0 #141416;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      max-width: 100%;
    }
    .rig-badge {
      background: #1e1f22;
      color: #ededeb;
      padding: 4px 9px;
      border-radius: 4px;
      font-weight: 800;
      font-size: 13px;
      letter-spacing: 0.08em;
    }
    .rig-badge-accent {
      background: #ff5a1f;
      color: #141416;
    }
    .rig-target {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 800;
      font-size: 13px;
    }
    .rig-dot-pip {
      width: 11px;
      height: 11px;
      border-radius: 50%;
      border: 2px solid #141416;
      background: #22e568;
      display: inline-block;
    }
    .rig-dot-pip.off {
      background: #c2c2bc;
    }
    .rig-prob-pill {
      font-weight: 800;
      font-size: 14px;
      padding: 3px 8px;
      border-radius: 4px;
      border: 2px solid #141416;
      background: #141416;
      color: #22e568;
    }
    .rig-prob-pill.low {
      color: #ff4040;
    }
    .rig-prob-pill.mid {
      color: #ffd000;
    }
    .rig-hud-bottom {
      position: fixed;
      bottom: 18px;
      left: 16px;
      right: 16px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-end;
      gap: 10px;
      pointer-events: none;
    }
    .rig-hint {
      pointer-events: auto;
      background: #1e1f22;
      color: #ededeb;
      border: 2px solid #141416;
      border-radius: 6px;
      padding: 8px 12px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.04em;
      box-shadow: 3px 3px 0 #141416;
    }
    .rig-hint span.hl {
      color: #ffd000;
    }
    .rig-btn-row {
      display: flex;
      gap: 10px;
      pointer-events: auto;
    }
    .rig-btn {
      cursor: pointer;
      border: 2.5px solid #141416;
      border-radius: 6px;
      padding: 9px 16px;
      font-family: inherit;
      font-weight: 800;
      font-size: 13px;
      letter-spacing: 0.06em;
      background: #ededeb;
      color: #141416;
      box-shadow: 3px 3px 0 #141416;
      transition: transform 0.06s ease;
    }
    .rig-btn:active {
      transform: translate(2px, 2px);
      box-shadow: 1px 1px 0 #141416;
    }
    .rig-btn.primary {
      background: #ff5a1f;
      color: #141416;
    }
    .rig-btn.success {
      background: #22e568;
      color: #141416;
    }
    .rig-banner {
      position: fixed;
      top: 76px;
      left: 50%;
      transform: translateX(-50%);
      background: #1e1f22;
      color: #22e568;
      border: 2.5px solid #141416;
      border-radius: 8px;
      padding: 10px 20px;
      font-weight: 800;
      font-size: 14px;
      letter-spacing: 0.08em;
      box-shadow: 4px 4px 0 #141416;
      pointer-events: auto;
      display: none;
      align-items: center;
      gap: 14px;
    }
    .rig-banner.fail {
      color: #ff4040;
    }
    @media (max-width: 640px) {
      .rig-hud-top {
        top: 10px;
        left: 10px;
        right: 10px;
        gap: 8px;
      }
      .rig-card {
        padding: 7px 10px;
        gap: 8px;
        box-shadow: 3px 3px 0 #141416;
      }
      .rig-badge, .rig-target {
        font-size: 11px;
      }
      .rig-prob-pill {
        font-size: 12px;
        padding: 2px 6px;
      }
      .rig-hud-bottom {
        bottom: 10px;
        left: 10px;
        right: 10px;
      }
      .rig-hint {
        font-size: 11px;
        padding: 6px 9px;
      }
      .rig-banner {
        top: 112px;
        font-size: 12px;
        padding: 8px 14px;
        max-width: calc(100vw - 20px);
      }
    }
  `;
  document.head.appendChild(style);

  root.innerHTML = `
    <div class="rig-hud-top">
      <div class="rig-card">
        <span class="rig-badge">RIG-0</span>
        <span class="rig-badge rig-badge-accent" data-role="unit-code">UNIT-01</span>
        <div class="rig-target" data-role="goal-label"></div>
        <div class="rig-prob-pill low" data-role="goal-prob">0%</div>
      </div>
      <div class="rig-card">
        <div class="rig-target" data-role="pulls-pips"></div>
        <button class="rig-btn" data-role="mute-btn" type="button">SFX ON</button>
      </div>
    </div>
    <div class="rig-banner" data-role="banner">
      <span data-role="banner-text"></span>
      <button class="rig-btn success" data-role="banner-next" type="button">NEXT UNIT</button>
      <button class="rig-btn" data-role="banner-retry" type="button">RESET</button>
    </div>
    <div class="rig-hud-bottom">
      <div class="rig-hint" data-role="hint"></div>
      <div class="rig-btn-row">
        <button class="rig-btn" data-role="reset-btn" type="button">RESET</button>
        <button class="rig-btn primary" data-role="pull-btn" type="button">TEST [SPACE]</button>
      </div>
    </div>
  `;

  const q = <T extends HTMLElement>(role: string): T => root.querySelector(`[data-role="${role}"]`) as T;

  q<HTMLButtonElement>('pull-btn').addEventListener('click', actions.onPull);
  q<HTMLButtonElement>('reset-btn').addEventListener('click', actions.onReset);
  q<HTMLButtonElement>('banner-retry').addEventListener('click', actions.onReset);
  q<HTMLButtonElement>('banner-next').addEventListener('click', actions.onNextLevel);
  q<HTMLButtonElement>('mute-btn').addEventListener('click', actions.onToggleMute);

  const render = (state: HudState): void => {
    q('unit-code').textContent = state.level.code;

    const goalEl = q('goal-label');
    if (state.level.goal === 'dual_zero') {
      goalEl.textContent = 'SPEC: [0-0-*] x1';
    } else if (state.level.goal === 'dual_zero_x2_or_triple') {
      goalEl.textContent = `SPEC: [0-0-*] ${state.dualHits}/2 OR [0-0-0]`;
    } else {
      goalEl.textContent = 'SPEC: [0-0-0] ZERO LOCK';
    }

    const probPct = Math.round((state.estimate?.goalSingleSpinProb ?? 0) * 100);
    const probEl = q('goal-prob');
    probEl.textContent = `HIT ${probPct}%`;
    probEl.className = `rig-prob-pill ${probPct >= 45 ? '' : probPct >= 22 ? 'mid' : 'low'}`;

    // Pull pips
    const pips: string[] = [];
    for (let i = 0; i < state.level.maxSpins; i++) {
      pips.push(`<span class="rig-dot-pip ${i < state.spinsLeft ? '' : 'off'}"></span>`);
    }
    q('pulls-pips').innerHTML = `CYCLES ${pips.join('')}`;
    q('mute-btn').textContent = state.muted ? 'SFX OFF' : 'SFX ON';

    // Contextual hint
    const hintEl = q('hint');
    const placedCount = Object.keys(state.placement).length;
    if (state.level.id === 1 && placedCount === 0) {
      hintEl.innerHTML = 'STEP 1: 拖出右侧 <span class="hl">黄色校准楔</span> 到中轮下方绿环，观察点阵变绿';
    } else if (state.level.id === 1 && placedCount === 1) {
      hintEl.innerHTML = 'STEP 2: 把 <span class="hl">安全橙磁铁</span> 贴到机箱左侧绿环，再拉红球拉杆';
    } else {
      hintEl.innerHTML = '拖拽模块到高亮锚点掰弯概率曲线 · 拉右侧红球拉杆或按 <span class="hl">SPACE</span> 测试';
    }

    const banner = q('banner');
    const nextBtn = q<HTMLButtonElement>('banner-next');
    if (state.status === 'cleared') {
      banner.style.display = 'flex';
      banner.className = 'rig-banner';
      q('banner-text').textContent = `${state.level.code} // CALIBRATION PASSED`;
      nextBtn.style.display = state.hasNextLevel ? 'inline-block' : 'none';
    } else if (state.status === 'failed') {
      banner.style.display = 'flex';
      banner.className = 'rig-banner fail';
      q('banner-text').textContent = `${state.level.code} // OUT OF CYCLES`;
      nextBtn.style.display = 'none';
    } else {
      banner.style.display = 'none';
    }
  };

  return { render };
}
