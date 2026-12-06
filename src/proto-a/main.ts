import { ReactorAudio } from './audio';
import {
  SCRAP_COLOR,
  TIER_COLOR,
  createReactor,
  type BlueprintId,
  type MeltdownReason,
  type Reactor,
  type ReactorEvent,
} from './core';
import { createHud, type Hud, type Pt, type ReportData } from './hud';
import { createReactorScene, type ReactorScene, type SceneDeps } from './scene';

/**
 * RIG-0 // PROTO-A — Synthesis Reactor entry.
 * Wires the deterministic core, the fixed-camera scene, the synth and the HUD together.
 * `?test=1&seed=<int>` pins the feed and mounts a read-only `window.__RIG0_TEST__`.
 */

interface TestStatus {
  readonly phase: string;
  readonly score: number;
  readonly heat: number;
  readonly chain: number;
  readonly maxChain: number;
  readonly merges: number;
  readonly drops: number;
  readonly overclockDrops: number;
  readonly guideDropsLeft: number;
  readonly nextTier: number;
  readonly highestTier: number;
  readonly codexCount: number;
  readonly discovered: readonly boolean[];
  readonly blueprints: readonly BlueprintId[];
  readonly offer: readonly BlueprintId[];
  readonly meltdownReason: MeltdownReason | null;
  readonly bodies: number;
  readonly scrap: number;
  readonly scrapCleared: number;
  /** True while the rival telegraphs a scrap impact. */
  readonly ghostWarning: boolean;
  readonly ghostCycle: number;
  readonly time: number;
  readonly seed: number;
}

export interface ProtoATestBridge {
  /** Screen coords of the lever knob, feeder and chamber landmarks (client px). */
  getScreenPoints(): {
    readonly lever: Pt;
    readonly feeder: Pt;
    readonly chamber: Pt;
    readonly chamberLeft: Pt;
    readonly chamberRight: Pt;
    readonly chamberTop: Pt;
  };
  getStatus(): TestStatus;
}

function parseQuery(): { testMode: boolean; seed: number } {
  const params = new URLSearchParams(window.location.search);
  const rawSeed = params.get('seed');
  // Absent or non-numeric → 42. An explicit 0 is a real seed (unlike the legacy entry's fallback),
  // and the value is normalised to the uint32 the core's RNG actually starts from.
  const parsed = rawSeed !== null && rawSeed.trim() !== '' ? Number(rawSeed) : Number.NaN;
  const seed = Number.isFinite(parsed) ? Math.floor(parsed) >>> 0 : 42;
  return { testMode: params.get('test') === '1', seed };
}

const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

function bootstrap(): void {
  const canvas = document.getElementById('rig-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root');
  if (!canvas || !hudRoot) throw new Error('Missing #rig-canvas or #hud-root');

  const { testMode, seed } = parseQuery();
  const audio = new ReactorAudio();
  let muted = false;
  let reactor: Reactor = createReactor(seed);
  let scene!: ReactorScene;
  let hud!: Hud;
  let burstIndex = 0;
  let heatAlarmed = false;

  const toggleMute = (): void => {
    muted = !muted;
    audio.setMuted(muted);
  };

  const restart = (): void => {
    // Test mode keeps replaying the pinned seed; live play draws a fresh one.
    const nextSeed = testMode ? seed : (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    reactor = createReactor(nextSeed);
    burstIndex = 0;
    heatAlarmed = false;
    scene.setReactor(reactor);
    hud.hideBlueprints();
    hud.hideReport();
    hud.showMeltdown(null);
  };

  hud = createHud(hudRoot, {
    onPick: (id) => reactor.chooseBlueprint(id),
    onRestart: restart,
    onToggleMute: toggleMute,
  });

  /** Everything the HUD / synth need to react to; the scene replays its own juice. */
  const handleEvents = (events: readonly ReactorEvent[]): void => {
    for (const e of events) {
      switch (e.type) {
        case 'drop':
          audio.playDrop(e.overclock);
          break;
        case 'unlock':
          audio.playUnlock();
          break;
        case 'merge': {
          audio.playMerge(e.tier, e.chain, e.isNew);
          hud.showNameplate(e.tier, e.chain, e.isNew);
          const tag = e.chain > 1 ? `x${e.chain}` : e.overclock ? 'OC x2' : '';
          hud.floatText(scene.projectCore(e.x, e.y), `+${e.score}`, tag, css(TIER_COLOR[e.tier]));
          break;
        }
        case 'scrap_shatter':
          audio.playShatter();
          hud.floatText(scene.projectCore(e.x, e.y), `+${e.score}`, 'SCRAP', css(SCRAP_COLOR));
          break;
        case 'ghost_warning':
          audio.playScrapWarning();
          break;
        case 'ghost_drop':
          audio.playScrapLand();
          break;
        case 'blueprint_offer':
          audio.playBlueprintOffer();
          hud.showBlueprints(e.options);
          break;
        case 'blueprint_pick':
          audio.playBlueprintPick();
          hud.hideBlueprints();
          break;
        case 'meltdown':
          audio.playMeltdown();
          hud.hideBlueprints();
          hud.showMeltdown(e.reason);
          break;
        case 'burst':
          if (e.kind === 'unit') {
            audio.playBurst(burstIndex++, e.tier);
            if (e.score > 0) {
              hud.floatText(scene.projectCore(e.x, e.y), `+${e.score}`, '', css(TIER_COLOR[e.tier]));
            }
          }
          break;
        case 'report': {
          audio.playReport();
          hud.showMeltdown(null);
          const snap = reactor.getSnapshot();
          const report: ReportData = {
            score: snap.score,
            maxChain: snap.maxChain,
            codexCount: snap.codexCount,
            discovered: snap.discovered,
            highestTier: snap.highestTier,
            reason: snap.meltdownReason,
            drops: snap.drops,
            merges: snap.merges,
            scrapCleared: snap.scrapCleared,
          };
          hud.showReport(report);
          break;
        }
        default:
          break;
      }
    }
  };

  const deps: SceneDeps = {
    isTest: testMode,
    onUserGesture: () => audio.unlock(),
    onPress: () => audio.playLeverPress(),
    onChargeReady: () => audio.playChargeReady(),
    onDeny: () => audio.playDeny(),
    onRestart: restart,
    onEvents: handleEvents,
    onFrame: () => {
      const snap = reactor.getSnapshot();
      if (snap.heat >= 80 && !heatAlarmed) {
        heatAlarmed = true;
        audio.playHeatAlarm();
      } else if (snap.heat < 60) {
        heatAlarmed = false;
      }
      const anchors = scene.getAnchors();
      hud.setAnchor('lever', anchors.lever);
      hud.setAnchor('plate', anchors.plate);
      hud.render({
        score: snap.score,
        heat: snap.heat,
        chainIdx: snap.chainIdx,
        discovered: snap.discovered,
        blueprints: snap.blueprints,
        guideDropsLeft: snap.guideDropsLeft,
        phase: snap.phase,
        ghost: snap.ghost,
        muted,
        intro: snap.drops === 0,
      });
    },
  };

  scene = createReactorScene(canvas, reactor, deps);

  window.addEventListener('keydown', (ev) => {
    if (ev.code === 'KeyM' && !ev.repeat) toggleMute();
  });

  if (testMode) {
    const bridge: ProtoATestBridge = {
      getScreenPoints: () => Object.freeze(scene.getScreenPoints()),
      getStatus: () => {
        const snap = reactor.getSnapshot();
        return Object.freeze({
          phase: snap.phase,
          score: snap.score,
          heat: snap.heat,
          chain: snap.chainIdx,
          maxChain: snap.maxChain,
          merges: snap.merges,
          drops: snap.drops,
          overclockDrops: snap.overclockDrops,
          guideDropsLeft: snap.guideDropsLeft,
          nextTier: snap.nextTier,
          highestTier: snap.highestTier,
          codexCount: snap.codexCount,
          discovered: Object.freeze([...snap.discovered]),
          blueprints: Object.freeze([...snap.blueprints]),
          offer: Object.freeze([...snap.offer]),
          meltdownReason: snap.meltdownReason,
          bodies: snap.bodies.length,
          scrap: snap.bodies.filter((b) => b.kind === 'scrap').length,
          scrapCleared: snap.scrapCleared,
          ghostWarning: snap.ghost.warning,
          ghostCycle: snap.ghost.cycle,
          time: snap.time,
          seed,
        });
      },
    };
    // The global slot is declared by the legacy main entry with its own shape; proto-a
    // publishes its own read-only bridge through a typed cast instead of widening it.
    (window as unknown as { __RIG0_TEST__?: ProtoATestBridge }).__RIG0_TEST__ = Object.freeze(bridge);
  }
}

try {
  bootstrap();
} catch (error) {
  const hudRoot = document.getElementById('hud-root');
  if (hudRoot) {
    hudRoot.innerHTML = `<div style="position:fixed;inset:0;display:grid;place-items:center;padding:16px;font-family:ui-monospace,Menlo,monospace;font-weight:800">RIG-0 // PROTO-A failed to start: ${String(error instanceof Error ? error.message : error)}</div>`;
  }
  throw error;
}
