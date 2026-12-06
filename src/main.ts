import { GREYBOX_LEVELS, isLevelComplete } from '@core/levels';
import type { PlacementMap, ProbabilityEstimate, SpinResult } from '@core/types';
import { IndustrialSynth } from '@audio/synth';
import { createRigScene, type RigTestBridge } from '@scene/scene';
import { createHud } from '@ui/hud';

declare global {
  interface Window {
    __RIG0_TEST__?: RigTestBridge;
  }
}

function parseQuery(): { testMode: boolean; seed: number } {
  const params = new URLSearchParams(window.location.search);
  const testMode = params.get('test') === '1';
  const rawSeed = Number(params.get('seed'));
  const seed = Number.isFinite(rawSeed) && rawSeed !== 0 ? Math.floor(rawSeed) : 42;
  return { testMode, seed };
}

function bootstrap(): void {
  const canvas = document.getElementById('rig-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root');
  if (!canvas || !hudRoot) throw new Error('Missing #rig-canvas or #hud-root');

  const { testMode, seed: baseSeed } = parseQuery();
  const synth = new IndustrialSynth();

  let levelIdx = 0;
  let spinsLeft = GREYBOX_LEVELS[0].maxSpins;
  let dualHits = 0;
  let tripleHits = 0;
  let status: 'calibrating' | 'cleared' | 'failed' = 'calibrating';
  let placement: PlacementMap = {};
  let estimate: ProbabilityEstimate | null = null;
  let lastResult: SpinResult | null = null;
  let spinCounter = 0;
  let muted = false;

  let rigScene!: ReturnType<typeof createRigScene>;

  const hud = createHud(hudRoot, {
    onPull: () => rigScene.triggerPull(),
    onReset: () => resetLevel(levelIdx),
    onNextLevel: () => {
      if (levelIdx < GREYBOX_LEVELS.length - 1) {
        resetLevel(levelIdx + 1);
      }
    },
    onToggleMute: () => {
      muted = !muted;
      synth.setMuted(muted);
      renderHud();
    },
  });

  const renderHud = (): void => {
    hud.render({
      level: GREYBOX_LEVELS[levelIdx],
      spinsLeft,
      dualHits,
      tripleHits,
      status,
      estimate,
      placement,
      lastResult,
      hasNextLevel: levelIdx < GREYBOX_LEVELS.length - 1,
      muted,
    });
  };

  const resetLevel = (nextIdx = levelIdx): void => {
    levelIdx = nextIdx;
    spinsLeft = GREYBOX_LEVELS[levelIdx].maxSpins;
    dualHits = 0;
    tripleHits = 0;
    status = 'calibrating';
    placement = {};
    lastResult = null;
    rigScene.syncPlacement(placement);
    renderHud();
  };

  rigScene = createRigScene(
    canvas,
    {
      getLevel: () => GREYBOX_LEVELS[levelIdx],
      getPlacement: () => placement,
      canSpin: () => status === 'calibrating' && spinsLeft > 0,
      consumeSpinSeed: () => {
        spinCounter++;
        return testMode ? baseSeed + spinCounter * 131 : ((Date.now() ^ (spinCounter * 2654435761)) >>> 0);
      },
      onPlacementChanged(next) {
        placement = next;
        renderHud();
      },
      onProbUpdate(est) {
        estimate = est;
        renderHud();
      },
      onAudioEvent(ev) {
        switch (ev.type) {
          case 'unlock':
            synth.unlock();
            break;
          case 'snap':
            synth.playSnap();
            break;
          case 'detach':
            synth.playDetach();
            break;
          case 'lever_pull':
            synth.playLeverPull();
            break;
          case 'reel_tick':
            synth.playReelTick(ev.reelIndex);
            break;
          case 'reel_stop':
            synth.playReelStop(ev.reelIndex, ev.isZero);
            break;
        }
      },
      onSpinComplete(result) {
        lastResult = result;
        spinsLeft = Math.max(0, spinsLeft - 1);
        if (result.isDualZero) dualHits++;
        if (result.isTripleZero) tripleHits++;

        if (isLevelComplete(GREYBOX_LEVELS[levelIdx], dualHits, tripleHits)) {
          status = 'cleared';
          synth.playWinChord();
          rigScene.flashWin();
        } else if (spinsLeft === 0) {
          status = 'failed';
          synth.playFailBuzz();
        }
        renderHud();
      },
    },
    testMode,
  );

  window.addEventListener('keydown', (ev) => {
    if (ev.code === 'Space' && !ev.repeat) {
      ev.preventDefault();
      rigScene.triggerPull();
    } else if (ev.code === 'KeyR' && !ev.repeat) {
      resetLevel(levelIdx);
    }
  });

  if (testMode) {
    window.__RIG0_TEST__ = rigScene.getTestBridge();
  }

  renderHud();
}

bootstrap();
