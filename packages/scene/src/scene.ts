import * as THREE from 'three';
import { estimateProbabilities, runSpin } from '@core/sim';
import {
  TARGET_SLOT,
  type AnchorId,
  type LevelSpec,
  type PlacementMap,
  type ProbabilityEstimate,
  type SpinResult,
} from '@core/types';
import { createDragSnapController, type DragSnapController } from './dragSnap';
import { buildMachineGreybox, type MachineRig } from './machineGreybox';
import type { ProbWorkerResponse } from './probWorker';
import { PALETTE, updateOutlineResolution } from './toonOutline';

export type SceneAudioEvent =
  | { readonly type: 'unlock' }
  | { readonly type: 'snap' }
  | { readonly type: 'detach' }
  | { readonly type: 'lever_pull' }
  | { readonly type: 'reel_tick'; readonly reelIndex: number }
  | { readonly type: 'reel_stop'; readonly reelIndex: number; readonly isZero: boolean };

export interface SceneCallbacks {
  getLevel(): LevelSpec;
  getPlacement(): PlacementMap;
  onPlacementChanged(next: PlacementMap): void;
  onSpinComplete(result: SpinResult): void;
  onProbUpdate(estimate: ProbabilityEstimate): void;
  onAudioEvent(event: SceneAudioEvent): void;
  canSpin(): boolean;
  consumeSpinSeed(): number;
}

export interface RigTestBridge {
  getScreenPoints(): {
    readonly lever: { x: number; y: number };
    readonly modules: Record<string, { x: number; y: number }>;
    readonly anchors: Record<string, { x: number; y: number }>;
  };
  getStatus(): {
    readonly spinning: boolean;
    readonly levelCode: string;
    readonly placement: PlacementMap;
  };
}

export interface RigSceneHandle {
  triggerPull(): void;
  requestProbEstimate(): void;
  syncPlacement(placement: PlacementMap): void;
  flashWin(): void;
  getTestBridge(): RigTestBridge;
  dispose(): void;
}

export function createRigScene(
  canvas: HTMLCanvasElement,
  callbacks: SceneCallbacks,
  testMode: boolean,
): RigSceneHandle {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !testMode,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: testMode,
  });
  renderer.setPixelRatio(testMode ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.bodyShade);

  // Clean fixed studio camera — NO OrbitControls
  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 80);
  const baseCameraPos = new THREE.Vector3(0.55, 3.35, 9.6);
  const cameraTarget = new THREE.Vector3(0.35, 1.45, 0.25);
  const baseCameraOffset = baseCameraPos.clone().sub(cameraTarget);
  camera.position.copy(baseCameraPos);
  camera.lookAt(cameraTarget);

  // Crisp 2-light Teenage Engineering studio rig
  const hemi = new THREE.HemisphereLight(0xffffff, 0xb8b8b2, 0.95);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfffdf8, 1.15);
  keyLight.position.set(4.5, 9.5, 6.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 25;
  keyLight.shadow.camera.left = -7;
  keyLight.shadow.camera.right = 7;
  keyLight.shadow.camera.top = 6;
  keyLight.shadow.camera.bottom = -4;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rig: MachineRig = buildMachineGreybox();
  scene.add(rig.root);

  // Resize handler (keeps full machine + lever + tray framed on portrait phones)
  const MIN_DESKTOP_ASPECT = 1.45;
  const resize = (): void => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    const aspect = w / Math.max(1, h);
    camera.aspect = aspect;
    const pullback = aspect < MIN_DESKTOP_ASPECT
      ? Math.min(3.6, MIN_DESKTOP_ASPECT / Math.max(0.4, aspect))
      : 1;
    camera.position.copy(cameraTarget).addScaledVector(baseCameraOffset, pullback);
    camera.lookAt(cameraTarget);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    updateOutlineResolution(w, h);
  };
  resize();
  window.addEventListener('resize', resize);

  // Async Web Worker probability estimator (latest-only debounce)
  let probWorker: Worker | null = null;
  let probReqCounter = 0;
  try {
    if (!testMode && typeof Worker !== 'undefined') {
      probWorker = new Worker(new URL('./probWorker.ts', import.meta.url), { type: 'module' });
      probWorker.onmessage = (ev: MessageEvent<ProbWorkerResponse>) => {
        if (ev.data.reqId !== probReqCounter) return; // drop stale response
        applyProbabilityEstimate(ev.data.estimate);
      };
    }
  } catch {
    probWorker = null;
  }

  let winFlashTimer = 0;
  let lastEstimate: ProbabilityEstimate | null = null;

  const applyProbabilityEstimate = (est: ProbabilityEstimate): void => {
    lastEstimate = est;
    for (let r = 0; r < 3; r++) {
      rig.probScreens[r].update(est.reelDist[r], winFlashTimer > 0);
    }
    callbacks.onProbUpdate(est);
  };

  const requestProbEstimate = (): void => {
    const level = callbacks.getLevel();
    const placement = callbacks.getPlacement();
    probReqCounter++;
    if (probWorker) {
      probWorker.postMessage({ reqId: probReqCounter, level, placement, samples: 512 });
    } else {
      const est = estimateProbabilities(level, placement, 512);
      applyProbabilityEstimate(est);
    }
  };

  // Spin playback state
  let activeSpin: {
    result: SpinResult;
    elapsedSec: number;
    stopped: [boolean, boolean, boolean];
    lastTickSlot: [number, number, number];
  } | null = null;

  let leverAnim = 0; // 0 = upright, 1 = pulled down
  let leverReturning = false;

  const triggerPull = (): void => {
    if (activeSpin || !callbacks.canSpin()) return;
    callbacks.onAudioEvent({ type: 'unlock' });
    callbacks.onAudioEvent({ type: 'lever_pull' });

    const seed = callbacks.consumeSpinSeed();
    const result = runSpin(callbacks.getLevel(), callbacks.getPlacement(), seed, true);
    activeSpin = {
      result,
      elapsedSec: 0,
      stopped: [false, false, false],
      lastTickSlot: [-1, -1, -1],
    };
    leverAnim = 0.01;
    leverReturning = false;
  };

  const dragCtrl: DragSnapController = createDragSnapController(canvas, camera, rig, {
    getPlacement: () => callbacks.getPlacement(),
    getMaxPerSide: () => callbacks.getLevel().maxPerSide,
    isBusy: () => activeSpin !== null,
    onUserGesture: () => callbacks.onAudioEvent({ type: 'unlock' }),
    onPlacementChanged(next, eventKind) {
      callbacks.onAudioEvent({ type: eventKind });
      callbacks.onPlacementChanged(next);
      requestProbEstimate();
    },
    onLeverPull: triggerPull,
  });

  // Compute next guided anchor if L1 has guided hints not yet placed
  const getNextGuidedAnchor = (): AnchorId | null => {
    const level = callbacks.getLevel();
    if (!level.guidedAnchors) return null;
    const placement = callbacks.getPlacement();
    for (const step of level.guidedAnchors) {
      if (placement[step.anchorId] !== step.moduleId) {
        return step.anchorId;
      }
    }
    return null;
  };

  const projectToScreen = (worldPos: THREE.Vector3): { x: number; y: number } => {
    const p = worldPos.clone().project(camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.round(rect.left + (p.x * 0.5 + 0.5) * rect.width),
      y: Math.round(rect.top + (-p.y * 0.5 + 0.5) * rect.height),
    };
  };

  let rafId = 0;
  let prevTime = performance.now();
  let gearPhase = 0;

  const tick = (now: number): void => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - prevTime) / 1000);
    prevTime = now;
    const timeSec = now * 0.001;

    // Lever spring animation
    if (leverAnim > 0) {
      if (!leverReturning) {
        leverAnim = Math.min(1, leverAnim + dt * 7.5);
        if (leverAnim >= 1) leverReturning = true;
      } else {
        leverAnim = Math.max(0, leverAnim - dt * 4.2);
      }
      rig.leverPivot.rotation.x = leverAnim * 0.95;
    }

    // Reel playback synchronized directly to core 60Hz keyframes
    if (activeSpin && activeSpin.result.keyframes) {
      activeSpin.elapsedSec += dt;
      const frameIdx = Math.floor(activeSpin.elapsedSec * 60);
      const kf = activeSpin.result.keyframes;
      let allDone = true;
      let anyMoving = false;

      for (let r = 0; r < 3; r++) {
        const frames = kf.angles60Hz[r];
        const clampedIdx = Math.min(frameIdx, frames.length - 1);
        const angle = frames[clampedIdx];
        rig.drums[r].rotation.x = -angle;

        const approxSlot = Math.floor(((angle % (Math.PI * 2)) + Math.PI * 2) / (Math.PI / 4)) % 8;
        if (clampedIdx < frames.length - 1) {
          allDone = false;
          anyMoving = true;
          if (approxSlot !== activeSpin.lastTickSlot[r]) {
            activeSpin.lastTickSlot[r] = approxSlot;
            callbacks.onAudioEvent({ type: 'reel_tick', reelIndex: r });
          }
        } else if (!activeSpin.stopped[r]) {
          activeSpin.stopped[r] = true;
          callbacks.onAudioEvent({
            type: 'reel_stop',
            reelIndex: r,
            isZero: activeSpin.result.slots[r] === TARGET_SLOT,
          });
        }
      }

      if (anyMoving) {
        gearPhase += dt * 5.2;
      }

      if (allDone) {
        const finished = activeSpin.result;
        activeSpin = null;
        callbacks.onSpinComplete(finished);
      }
    } else {
      // Gentle idle mechanical gear breath
      gearPhase += dt * 0.35;
    }

    // Interlocking gear rotations in left acrylic window
    rig.gears[0].rotation.z = gearPhase;
    rig.gears[1].rotation.z = -gearPhase * (12 / 10);
    rig.gears[2].rotation.z = gearPhase * (12 / 9);

    // Anchor glow highlights
    const dragState = dragCtrl.getActiveDragState();
    const guidedAnchor = dragState.validAnchors.length === 0 ? getNextGuidedAnchor() : null;
    rig.setAnchorHighlight(dragState.validAnchors, dragState.hoveredAnchor, guidedAnchor, timeSec);

    // Win flash decay
    if (winFlashTimer > 0) {
      winFlashTimer = Math.max(0, winFlashTimer - dt);
      rig.setWinFlash(winFlashTimer);
      if (winFlashTimer === 0 && lastEstimate) {
        for (let r = 0; r < 3; r++) {
          rig.probScreens[r].update(lastEstimate.reelDist[r], false);
        }
      }
    }

    renderer.render(scene, camera);
  };

  requestProbEstimate();
  rafId = requestAnimationFrame(tick);

  return {
    triggerPull,
    requestProbEstimate,
    syncPlacement(placement) {
      dragCtrl.syncVisualsToPlacement(placement);
      requestProbEstimate();
    },
    flashWin() {
      winFlashTimer = 1.4;
      rig.setWinFlash(1);
      if (lastEstimate) {
        for (let r = 0; r < 3; r++) {
          rig.probScreens[r].update(lastEstimate.reelDist[r], true);
        }
      }
    },
    getTestBridge(): RigTestBridge {
      return {
        getScreenPoints() {
          const leverWorld = new THREE.Vector3();
          rig.leverHitMesh.getWorldPosition(leverWorld);

          const modules: Record<string, { x: number; y: number }> = {};
          for (const [id, m] of Object.entries(rig.modules)) {
            const p = new THREE.Vector3();
            m.group.getWorldPosition(p);
            p.y += 0.35;
            modules[id] = projectToScreen(p);
          }

          const anchors: Record<string, { x: number; y: number }> = {};
          for (const [id, a] of Object.entries(rig.anchors)) {
            const p = a.position.clone();
            p.y += 0.25;
            anchors[id] = projectToScreen(p);
          }

          return {
            lever: projectToScreen(leverWorld),
            modules,
            anchors,
          };
        },
        getStatus() {
          return {
            spinning: activeSpin !== null,
            levelCode: callbacks.getLevel().code,
            placement: { ...callbacks.getPlacement() },
          };
        },
      };
    },
    dispose() {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      dragCtrl.dispose();
      probWorker?.terminate();
      renderer.dispose();
    },
  };
}
