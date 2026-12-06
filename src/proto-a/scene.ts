import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { updateOutlineResolution } from '@scene/toonOutline';
import {
  CHAMBER_H,
  CHAMBER_W,
  LINE_Y,
  SCRAP_COLOR,
  TIER_COLOR,
  TIER_RADIUS,
  type BlueprintId,
  type Reactor,
  type ReactorEvent,
  type ReactorSnapshot,
} from './core';
import { createFx, type Fx } from './fx';
import {
  BAY_Y,
  FLOOR_Y,
  LEVER_ARM,
  attachBlueprint,
  buildMachine,
  detachBlueprint,
  setLeverPress,
  type MachineRig,
} from './machine';
import {
  createUnitVisual,
  getToyEnvironment,
  setToyEnvironment,
  type BlueprintModel,
  type UnitVisual,
} from './models';

/**
 * Fixed-camera Three.js stage for PROTO-A. The deterministic core is the single source of
 * truth: every frame the scene advances it, replays its events as juice and mirrors its
 * bodies. No OrbitControls — input is Pointer Events + setPointerCapture only.
 */

export interface Pt {
  readonly x: number;
  readonly y: number;
}

export interface ProtoAScreenPoints {
  /** Centre of the big red lever knob. */
  readonly lever: Pt;
  /** Preview bay (slides with the aim point). */
  readonly feeder: Pt;
  readonly chamber: Pt;
  readonly chamberLeft: Pt;
  readonly chamberRight: Pt;
  readonly chamberTop: Pt;
}

export interface SceneDeps {
  readonly isTest: boolean;
  /** Any pointer / key gesture (unlocks audio). */
  onUserGesture(): void;
  /** A lever press started. */
  onPress(): void;
  /** The press crossed the overclock threshold. */
  onChargeReady(): void;
  /** The pull was ignored by the reactor. */
  onDeny(): void;
  /** Lever pulled on the SHIFT REPORT (restart) or R pressed. */
  onRestart(): void;
  onEvents(events: readonly ReactorEvent[]): void;
  /** Once per rendered frame, after events were replayed. */
  onFrame(): void;
}

export interface ReactorScene {
  /** Swaps in a fresh reactor (restart) and rebuilds every visual from its state. */
  setReactor(next: Reactor): void;
  setHeaderSubtitle(subtitle: string): void;
  getScreenPoints(): ProtoAScreenPoints;
  /** Chamber (core) coordinates → client pixels. */
  projectCore(x: number, y: number): Pt;
  getAnchors(): { readonly lever: Pt; readonly plate: Pt };
  dispose(): void;
}

const FOV = 30;
/** World-space box the camera must frame (machine + lever + roof parts + margin). */
const VIEW_W = 11.9;
const VIEW_H = 13.7;
const CAMERA_DIR = new THREE.Vector3(0.17, 0.19, 1).normalize();
const CAMERA_TARGET = new THREE.Vector3(0.15, 6.4, 0);
/** Sim freeze on every fusion. */
const HITSTOP_SEC = 0.07;
/** Hold the lever this long (real seconds) to release an overclock drop. */
const OVERCLOCK_HOLD_SEC = 0.55;
const MELTDOWN_TIME_SCALE = 0.5;
const BAY_TRAVEL = CHAMBER_W / 2 - 0.72;

interface Press {
  readonly pointerId: number;
  readonly startedAt: number;
  /** Press started inside the chamber: the pointer drags the aim point. */
  readonly aiming: boolean;
  charged: boolean;
}

interface Visual {
  readonly unit: UnitVisual;
  roll: number;
  /** 1 → 0 pop-in for fused units. */
  pop: number;
  /** 1 → 0 "released from the bay" offset for dropped units. */
  release: number;
  readonly seed: number;
}

interface Mounted {
  readonly model: BlueprintModel;
  /** 0 → 1 snap-in animation progress. */
  t: number;
}

const easeOutBack = (t: number): number => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

export function createReactorScene(canvas: HTMLCanvasElement, initial: Reactor, deps: SceneDeps): ReactorScene {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !deps.isTest,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: deps.isTest,
  });
  renderer.setPixelRatio(deps.isTest ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd8d8d4);
  try {
    // Image-based lighting gives the glossy toy units their broad studio highlights. It is
    // bound per material (never `scene.environment`) so the matte chassis stays matte and
    // still dims under the opening spotlight.
    const pmrem = new THREE.PMREMGenerator(renderer);
    setToyEnvironment(pmrem.fromScene(new RoomEnvironment(), 0.04).texture);
    pmrem.dispose();
  } catch {
    // Env lighting is optional; punctual lights alone still render the stage.
  }

  // Fixed front-on studio camera — never orbited, only shaken and refit.
  const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.5, 140);
  const basePosition = new THREE.Vector3();

  // --- lights ---------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0xffffff, 0xb8b8b2, 1.05);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfffdf8, 1.7);
  key.position.set(7, 18, 14);
  key.target.position.set(0, 5.5, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(deps.isTest ? 1024 : 2048, deps.isTest ? 1024 : 2048);
  key.shadow.camera.near = 2;
  key.shadow.camera.far = 60;
  key.shadow.camera.left = -8.5;
  key.shadow.camera.right = 8.5;
  key.shadow.camera.top = 8.5;
  key.shadow.camera.bottom = -8.5;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xdfe9ff, 0.55);
  fill.position.set(-9, 7, 9);
  scene.add(fill);

  // --- stage ----------------------------------------------------------------
  const rig: MachineRig = buildMachine();
  rig.leverKnobMaterial.envMap = getToyEnvironment();
  rig.leverKnobMaterial.envMapIntensity = 0.6;
  scene.add(rig.root);
  const fx: Fx = createFx(rig.chamber);

  // Opening spotlight: two pools on the lever knob and the preview bay.
  const spotLever = new THREE.SpotLight(0xfff2d6, 0, 0, 0.17, 0.65, 1.4);
  spotLever.position.set(rig.leverPivot.position.x + 3.2, rig.leverPivot.position.y + 7, 9);
  scene.add(spotLever, spotLever.target);
  rig.leverPivot.add(spotLever.target);
  spotLever.target.position.set(0, LEVER_ARM, 0);
  const spotBay = new THREE.SpotLight(0xdff3ff, 0, 0, 0.15, 0.7, 1.4);
  spotBay.position.set(2.2, FLOOR_Y + CHAMBER_H + 7, 8.5);
  scene.add(spotBay, spotBay.target);
  rig.carriage.add(spotBay.target);

  // --- state ----------------------------------------------------------------
  let reactor = initial;
  const visuals = new Map<number, Visual>();
  const seen = new Set<number>();
  const droppedIds = new Set<number>();
  const poppedIds = new Set<number>();
  const mounted = new Map<BlueprintId, Mounted>();
  let aimX = 0;
  let press: Press | null = null;
  let hitstop = 0;
  let shake = 0;
  let stripFlash = 0;
  let leverT = 0;
  let leverVel = 0;
  let leverTarget = 0;
  let kickT = 0;
  let lightMix = 0;
  let clock = 0;
  let previewTier = -1;
  let preview: UnitVisual | null = null;
  let rafId = 0;
  let prevNow = performance.now();
  const maxFrameDt = deps.isTest ? 0.25 : 0.05;

  const tmp = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const aimPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const hitPoint = new THREE.Vector3();
  const idleStrip = new THREE.Color(0x1f8a4c);
  const hotStrip = new THREE.Color(0xff5a1f);
  const white = new THREE.Color(0xffffff);

  // --- projection -----------------------------------------------------------
  const project = (wx: number, wy: number, wz: number): Pt => {
    tmp.set(wx, wy, wz).project(camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + (tmp.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-tmp.y * 0.5 + 0.5) * rect.height,
    };
  };
  const projectCore = (x: number, y: number): Pt => project(x, y + FLOOR_Y, 0);

  // --- resize (portrait pull-back keeps machine + lever in frame) -------------
  const resize = (): void => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
    const distance = Math.max(VIEW_H / 2 / tanHalf, VIEW_W / 2 / (tanHalf * camera.aspect));
    basePosition.copy(CAMERA_TARGET).addScaledVector(CAMERA_DIR, distance);
    camera.position.copy(basePosition);
    camera.lookAt(CAMERA_TARGET);
    camera.updateProjectionMatrix();
    updateOutlineResolution(w, h);
    fx.setViewport(h * renderer.getPixelRatio(), FOV);
  };
  resize();
  window.addEventListener('resize', resize);

  // --- visuals --------------------------------------------------------------
  const removeVisual = (id: number, visual: Visual): void => {
    rig.chamber.remove(visual.unit.root);
    visual.unit.overclockMaterial.dispose();
    visuals.delete(id);
  };

  const mountBlueprint = (id: BlueprintId, animate: boolean): void => {
    const model = attachBlueprint(rig, id);
    model.group.scale.setScalar(animate ? 0.01 : 1);
    mounted.set(id, { model, t: animate ? 0 : 1 });
    if (animate) {
      rig.mountAnchors[id].getWorldPosition(tmp);
      fx.burst(tmp.x, tmp.y - FLOOR_Y, 0xbfe6ff, 12, 3.5);
      shake = Math.min(1.6, shake + 0.2);
    }
  };

  const setReactor = (next: Reactor): void => {
    reactor = next;
    for (const [id, visual] of visuals) removeVisual(id, visual);
    for (const [id, entry] of mounted) detachBlueprint(rig, id, entry.model);
    mounted.clear();
    for (const id of next.getSnapshot().blueprints) mountBlueprint(id, false);
    droppedIds.clear();
    poppedIds.clear();
    aimX = 0;
    press = null;
    hitstop = 0;
    shake = 0;
    stripFlash = 0;
    leverT = 0;
    leverVel = 0;
    leverTarget = 0;
    kickT = 0;
    previewTier = -1;
  };

  // --- input ----------------------------------------------------------------
  const updateRay = (ev: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(
      ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
  };

  /** Chamber x under the pointer, or null when the ray misses the chamber window. */
  const chamberAim = (ev: PointerEvent): number | null => {
    updateRay(ev);
    if (!raycaster.ray.intersectPlane(aimPlane, hitPoint)) return null;
    const coreY = hitPoint.y - FLOOR_Y;
    if (Math.abs(hitPoint.x) > CHAMBER_W / 2 + 0.4 || coreY < -0.3 || coreY > CHAMBER_H + 1.4) return null;
    return hitPoint.x;
  };

  const setAim = (x: number): void => {
    aimX = Math.max(-BAY_TRAVEL, Math.min(BAY_TRAVEL, x));
  };

  const leverKick = (): void => {
    leverTarget = 1;
    kickT = 0.1;
  };

  /** Releases a press: short taps drop, long holds drop overclocked (once aiming is free). */
  const fire = (heldSeconds: number): void => {
    const snap = reactor.getSnapshot();
    if (snap.phase !== 'running') return;
    const overclock = snap.guideDropsLeft === 0 && heldSeconds >= OVERCLOCK_HOLD_SEC;
    if (reactor.drop(aimX, overclock)) leverKick();
    else deps.onDeny();
  };

  const beginPress = (pointerId: number, aiming: boolean): void => {
    press = { pointerId, startedAt: clock, aiming, charged: false };
    deps.onPress();
  };

  const onPointerDown = (ev: PointerEvent): void => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    deps.onUserGesture();
    if (press) return;
    updateRay(ev);
    const snap = reactor.getSnapshot();

    if (raycaster.intersectObject(rig.leverHit, false).length > 0) {
      if (snap.phase === 'report') {
        deps.onRestart();
        return;
      }
      if (snap.phase !== 'running') return;
      canvas.setPointerCapture(ev.pointerId);
      beginPress(ev.pointerId, false);
      return;
    }

    // While the opening guide locks drops to the centre, the carriage stays put — it only tracks
    // the pointer once free aiming unlocks, so the bay never promises a drop point it ignores.
    const x = snap.phase === 'running' ? chamberAim(ev) : null;
    if (x !== null) {
      canvas.setPointerCapture(ev.pointerId);
      if (snap.guideDropsLeft === 0) setAim(x);
      beginPress(ev.pointerId, true);
    }
  };

  const onPointerMove = (ev: PointerEvent): void => {
    if (!press || ev.pointerId !== press.pointerId || !press.aiming) return;
    const x = chamberAim(ev);
    if (x !== null && reactor.getSnapshot().guideDropsLeft === 0) setAim(x);
  };

  const release = (ev: PointerEvent, cancelled: boolean): void => {
    if (!press || ev.pointerId !== press.pointerId) return;
    const held = clock - press.startedAt;
    press = null;
    leverTarget = 0;
    if (canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId);
    if (!cancelled) fire(held);
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.code === 'Space') {
      ev.preventDefault();
      if (ev.repeat || press) return;
      deps.onUserGesture();
      const snap = reactor.getSnapshot();
      if (snap.phase === 'report') {
        deps.onRestart();
        return;
      }
      if (snap.phase === 'running') beginPress(-1, false);
    } else if (ev.code === 'ArrowLeft' || ev.code === 'ArrowRight') {
      ev.preventDefault();
      if (reactor.getSnapshot().guideDropsLeft === 0) setAim(aimX + (ev.code === 'ArrowLeft' ? -0.4 : 0.4));
    } else if (ev.code === 'KeyR') {
      deps.onUserGesture();
      deps.onRestart();
    }
  };

  const onKeyUp = (ev: KeyboardEvent): void => {
    if (ev.code !== 'Space' || !press || press.pointerId !== -1) return;
    ev.preventDefault();
    const held = clock - press.startedAt;
    press = null;
    leverTarget = 0;
    fire(held);
  };

  const onPointerUp = (ev: PointerEvent): void => release(ev, false);
  const onPointerCancel = (ev: PointerEvent): void => release(ev, true);

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // --- events → juice -------------------------------------------------------
  const addShake = (amount: number): void => {
    shake = Math.min(1.6, shake + amount);
  };

  const replay = (events: readonly ReactorEvent[]): void => {
    for (const e of events) {
      switch (e.type) {
        case 'drop':
          droppedIds.add(e.id);
          break;
        case 'merge': {
          const color = TIER_COLOR[e.tier];
          addShake(0.42 + 0.1 * e.chain);
          hitstop = HITSTOP_SEC;
          stripFlash = 1;
          poppedIds.add(e.id);
          fx.ring(e.x, e.y, e.radius, color);
          fx.flash(e.x, e.y, TIER_RADIUS[e.tier], color);
          fx.burst(e.x, e.y, color, 14 + e.tier * 6, 4.5 + e.tier * 0.9);
          break;
        }
        case 'eject':
          poppedIds.add(e.id);
          fx.burst(e.x, e.y, TIER_COLOR[0], 6, 3);
          break;
        case 'scrap_shatter':
          fx.burst(e.x, e.y, SCRAP_COLOR, 20, 6);
          fx.ring(e.x, e.y, 0.9, SCRAP_COLOR);
          addShake(0.22);
          break;
        case 'meltdown':
          addShake(1.5);
          stripFlash = 1;
          break;
        case 'burst': {
          const color = e.kind === 'scrap' ? SCRAP_COLOR : TIER_COLOR[e.tier];
          fx.burst(e.x, e.y, color, 16 + e.tier * 5, 6 + e.tier);
          fx.ring(e.x, e.y, 0.6 + e.tier * 0.35, color);
          fx.flash(e.x, e.y, TIER_RADIUS[Math.max(0, e.tier)], color);
          addShake(0.25);
          stripFlash = 1;
          break;
        }
        case 'blueprint_pick':
          mountBlueprint(e.id, true);
          break;
        default:
          break;
      }
    }
  };

  // --- per-frame mirrors ----------------------------------------------------
  const syncPreview = (snap: ReactorSnapshot): void => {
    if (snap.nextTier === previewTier) return;
    previewTier = snap.nextTier;
    if (preview) {
      rig.bayAnchor.remove(preview.root);
      preview.overclockMaterial.dispose();
    }
    preview = createUnitVisual('unit', snap.nextTier);
    rig.bayAnchor.add(preview.root);
  };

  const syncBodies = (snap: ReactorSnapshot, simDt: number): void => {
    seen.clear();
    for (const b of snap.bodies) {
      seen.add(b.id);
      let visual = visuals.get(b.id);
      if (!visual) {
        const unit = createUnitVisual(b.kind, b.tier);
        rig.chamber.add(unit.root);
        visual = { unit, roll: 0, pop: poppedIds.has(b.id) ? 1 : 0, release: droppedIds.has(b.id) ? 1 : 0, seed: b.id * 0.7 };
        visuals.set(b.id, visual);
        unit.root.position.set(b.x, b.y, 0);
      }
      visual.roll += (-b.vx / b.r) * simDt * 0.85;
      visual.pop = Math.max(0, visual.pop - simDt / 0.24);
      visual.release = Math.max(0, visual.release - simDt / 0.14);
      const pop = visual.pop > 0 ? 1 + 0.32 * Math.sin(visual.pop * Math.PI) : 1;
      visual.unit.root.scale.setScalar(pop * (visual.release > 0 ? 0.55 + 0.45 * (1 - visual.release) : 1));
      visual.unit.root.position.set(b.x, b.y + visual.release * 0.9, 0);
      visual.unit.root.rotation.set(
        Math.sin(clock * 1.3 + visual.seed) * 0.06,
        Math.cos(clock * 1.1 + visual.seed * 1.7) * 0.06,
        visual.roll,
      );
      const ring = visual.unit.overclockRing;
      ring.visible = b.overclocked;
      if (b.overclocked) {
        ring.rotation.z = clock * 5 + visual.seed;
        const pulse = 1 + 0.1 * Math.sin(clock * 14);
        ring.scale.setScalar(pulse);
        visual.unit.overclockMaterial.opacity = 0.55 + 0.35 * Math.sin(clock * 14);
        if (Math.random() < 0.6) fx.embers(b.x, b.y, 0xffd000);
      }
    }
    for (const [id, visual] of visuals) {
      if (!seen.has(id)) removeVisual(id, visual);
    }
    droppedIds.clear();
    poppedIds.clear();
  };

  const tick = (now: number): void => {
    rafId = requestAnimationFrame(tick);
    const rawDt = Math.min(maxFrameDt, Math.max(0, (now - prevNow) / 1000));
    prevNow = now;
    clock += rawDt;

    const before = reactor.getSnapshot();
    const timeScale = before.phase === 'meltdown' ? MELTDOWN_TIME_SCALE : 1;
    let events: ReactorEvent[] = [];
    let simDt = 0;
    if (hitstop > 0) {
      hitstop -= rawDt;
    } else {
      simDt = rawDt * timeScale;
      events = reactor.advance(simDt);
    }
    replay(events);
    const snap = reactor.getSnapshot();

    // Opening spotlight until the first pull.
    const intro = snap.drops === 0;
    lightMix += ((intro ? 0 : 1) - lightMix) * Math.min(1, rawDt * 4.5);
    const breathe = 0.5 + 0.5 * Math.sin(clock * 4.2);
    hemi.intensity = 0.2 + 0.85 * lightMix;
    key.intensity = 0.55 + 1.15 * lightMix;
    fill.intensity = 0.08 + 0.47 * lightMix;
    spotLever.intensity = (1 - lightMix) * (150 + 45 * breathe);
    spotBay.intensity = (1 - lightMix) * (135 + 35 * breathe);

    // Lever: hold to charge, spring back after the kick.
    const charge = press ? Math.min(1, (clock - press.startedAt) / OVERCLOCK_HOLD_SEC) : 0;
    if (press && charge >= 1 && !press.charged) {
      press.charged = true;
      deps.onChargeReady();
    }
    if (kickT > 0) kickT -= rawDt;
    else leverTarget = press ? 0.3 + 0.25 * charge : 0;
    const unlocked = snap.guideDropsLeft === 0;
    leverVel += (-420 * (leverT - leverTarget) - 16 * leverVel) * rawDt;
    leverT = Math.max(-0.05, Math.min(1.15, leverT + leverVel * rawDt));
    setLeverPress(rig, leverT);
    rig.leverKnobMaterial.emissiveIntensity = 0.15 + (1 - lightMix) * (0.4 + 0.5 * breathe) + charge * 0.9;
    rig.chargeRing.visible = charge > 0.02;
    if (rig.chargeRing.visible) {
      rig.chargeRing.scale.setScalar(0.35 + 0.65 * charge);
      rig.chargeMaterial.opacity = charge >= 1 ? 0.95 : 0.25 + 0.55 * charge;
      rig.chargeMaterial.color.setHex(charge >= 1 ? 0xff5a1f : 0xffd000);
    }

    // Aim carriage + guide.
    rig.carriage.position.x += (aimX - rig.carriage.position.x) * Math.min(1, rawDt * 18);
    rig.guide.visible = unlocked && snap.phase === 'running';

    syncPreview(snap);
    if (preview) {
      preview.root.rotation.y = clock * 1.4;
      preview.root.rotation.x = 0.22 + Math.sin(clock * 1.9) * 0.1;
      preview.root.position.y = Math.sin(clock * 2.6) * 0.05;
    }
    syncBodies(snap, simDt);

    // Bolt-on parts: snap-in + idle motion.
    for (const entry of mounted.values()) {
      if (entry.t < 1) {
        entry.t = Math.min(1, entry.t + rawDt / 0.38);
        entry.model.group.scale.setScalar(Math.max(0.01, easeOutBack(entry.t)));
      }
      for (const { node, speed } of entry.model.spin) node.rotation.z += speed * rawDt;
    }

    // Ghost telegraph.
    const warning = snap.ghost.warning && snap.phase === 'running';
    rig.ghostMarker.visible = warning && Math.floor(clock * 9) % 2 === 0;
    if (warning) rig.ghostMarker.position.x = snap.ghost.warnX;

    // HEAT column + LED strip.
    const lit = Math.round((snap.heat / 100) * rig.heatLeds.length);
    const alarm = snap.heat >= 80 && Math.floor(clock * 6) % 2 === 0;
    rig.heatLeds.forEach((material, i) => {
      if (i >= lit) material.color.setHex(0x2b2d31);
      else if (alarm) material.color.setHex(0xffffff);
      else material.color.setHex(i < 6 ? 0x22e568 : i < 9 ? 0xffd000 : 0xff2e2e);
    });
    stripFlash = Math.max(0, stripFlash - rawDt * 3.2);
    rig.ledStrip.color
      .copy(snap.heat >= 70 ? hotStrip : idleStrip)
      .lerp(white, Math.min(1, stripFlash))
      .multiplyScalar(0.55 + 0.45 * lightMix);

    // Overflow line: flashes faster the longer something lingers above it.
    const dwell = Math.min(1, snap.maxOverT / 1.3);
    rig.line.opacity = dwell > 0 ? 0.55 + 0.45 * Math.sin(clock * (8 + 18 * dwell)) : 0.5;
    rig.line.color.setHex(dwell > 0 ? 0xff2e2e : 0xffffff);

    fx.update(rawDt);

    // Camera shake around the fixed framing.
    shake = Math.max(0, shake - rawDt * 3.4);
    const amp = 0.11 * shake * shake;
    camera.position.set(
      basePosition.x + (Math.random() - 0.5) * 2 * amp,
      basePosition.y + (Math.random() - 0.5) * 2 * amp,
      basePosition.z,
    );
    camera.lookAt(CAMERA_TARGET);

    renderer.render(scene, camera);
    deps.onEvents(events);
    deps.onFrame();
  };
  rafId = requestAnimationFrame(tick);

  const knobWorld = new THREE.Vector3();
  const screenPoints = (): ProtoAScreenPoints => {
    rig.leverHit.getWorldPosition(knobWorld);
    return {
      lever: project(knobWorld.x, knobWorld.y, knobWorld.z),
      feeder: projectCore(aimX, BAY_Y),
      chamber: projectCore(0, CHAMBER_H / 2),
      chamberLeft: projectCore(-CHAMBER_W / 2 + 0.5, CHAMBER_H - 2.6),
      chamberRight: projectCore(CHAMBER_W / 2 - 0.5, CHAMBER_H - 2.6),
      chamberTop: projectCore(0, CHAMBER_H + 0.35),
    };
  };

  return {
    setReactor,
    setHeaderSubtitle(subtitle) {
      rig.setHeaderSubtitle(subtitle);
    },
    getScreenPoints: screenPoints,
    projectCore,
    getAnchors() {
      return { lever: screenPoints().lever, plate: projectCore(0, LINE_Y - 0.95) };
    },
    dispose() {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      fx.dispose();
      renderer.dispose();
    },
  };
}
