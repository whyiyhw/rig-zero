/**
 * RIG-0 v2 tactile console deck: the 3-pick-1 conveyor belt, the overclock knob,
 * the LED joule predictor and the red launch lever.
 *
 * The deck lives in its own orthographic scene whose unit is one CSS pixel with
 * the origin at the bottom-left of the canvas, so hit testing and the screen
 * points handed to the HUD / Playwright are plain pixel maths.
 */
import * as THREE from 'three';
import { PALETTE, createOutlinedMesh } from './toonOutline';
import { disposeObject3D } from '@assets/proceduralParts';
import {
  MESSAGES,
  type Locale,
} from '@core/i18n';
import {
  OVERCLOCK_BLUE_MAX,
  OVERCLOCK_DETENTS,
  OVERCLOCK_MAX,
  OVERCLOCK_MIN,
  OVERCLOCK_RED_MIN,
  clampOverclock,
  overclockFromIndex,
  overclockIndexOf,
  snapOverclock,
} from '@core/parts';
import type { PartId, Rarity, StarLevel } from '@core/clashTypes';
import type { BuildView, ConveyorOfferView, ScreenPoint } from '@core/contracts';
import { consoleHeightFor, isPortraitViewport } from './stageLayout';
import { createTextLabel, type TextLabel } from './labelTexture';

export { consoleHeightFor, isPortraitViewport };

export const KNOB_SWEEP_RAD = (Math.PI * 3) / 2; // 270 degrees, symmetric around "up"
const HALF_SWEEP = KNOB_SWEEP_RAD / 2;

export type OverclockZone = 'blue' | 'yellow' | 'red';
export const ZONE_COLORS: Readonly<Record<OverclockZone, number>> = {
  blue: 0x2f8bff,
  yellow: 0xffd000,
  red: 0xff2e2e,
};

export function zoneOf(oc: number): OverclockZone {
  if (oc >= OVERCLOCK_RED_MIN) return 'red';
  if (oc > OVERCLOCK_BLUE_MAX + 0.025) return 'yellow';
  return 'blue';
}

/** Overclock multiplier -> knob angle in radians clockwise from "up" (-135deg .. +135deg). */
export function overclockToAngle(oc: number): number {
  const t = (clampOverclock(oc) - OVERCLOCK_MIN) / (OVERCLOCK_MAX - OVERCLOCK_MIN);
  return -HALF_SWEEP + t * KNOB_SWEEP_RAD;
}

/** Knob angle (clockwise from up, radians, any range) -> detent-snapped overclock. */
export function angleToOverclock(angle: number): number {
  // Fold into (-pi, pi]; the dead zone at the bottom sticks to the nearer end.
  let a = Math.atan2(Math.sin(angle), Math.cos(angle));
  if (a > HALF_SWEEP) a = a < (Math.PI + HALF_SWEEP) / 2 ? HALF_SWEEP : -HALF_SWEEP;
  else if (a < -HALF_SWEEP) a = a > -(Math.PI + HALF_SWEEP) / 2 ? -HALF_SWEEP : HALF_SWEEP;
  const t = (a + HALF_SWEEP) / KNOB_SWEEP_RAD;
  return snapOverclock(OVERCLOCK_MIN + t * (OVERCLOCK_MAX - OVERCLOCK_MIN));
}

export interface DeckLayout {
  readonly width: number;
  readonly height: number;
  readonly portrait: boolean;
  /** Left edge / width of the control panel (centred and capped on wide screens). */
  readonly panelX: number;
  readonly panelW: number;
  readonly beltY: number;
  readonly beltH: number;
  readonly itemXs: readonly [number, number, number];
  readonly itemScale: number;
  readonly knob: { readonly x: number; readonly y: number; readonly r: number };
  readonly lever: { readonly x: number; readonly topY: number; readonly bottomY: number; readonly hitR: number };
  readonly led: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

export function computeDeckLayout(canvasW: number, canvasH: number): DeckLayout {
  const height = consoleHeightFor(canvasW, canvasH);
  const portrait = isPortraitViewport(canvasW, canvasH);
  const panelW = Math.min(canvasW, 640);
  const panelX = (canvasW - panelW) / 2;
  // The deck is only the candidate row now: the overclock slider, the predicted-impact chip and the
  // start button live in the DOM, so the knob / LED / lever are parked off-screen.
  const beltH = height * 0.94;
  const beltY = height / 2;
  const itemScale = Math.min(0.27 * panelW, height * 0.74, 100);
  const xs: [number, number, number] = [panelX + panelW * 0.2, panelX + panelW * 0.5, panelX + panelW * 0.8];
  const off = -9999;
  return {
    width: canvasW,
    height,
    portrait,
    panelX,
    panelW,
    beltY,
    beltH,
    itemXs: xs,
    itemScale,
    knob: { x: off, y: off, r: 30 },
    lever: { x: off, topY: off, bottomY: off - 20, hitR: 1 },
    led: { x: off, y: off, w: 10, h: 10 },
  };
}

const RARITY_COLOR: Readonly<Record<Rarity, number>> = {
  C: PALETTE.bodyWhite,
  R: 0x2fc4ff,
  E: 0x8d5cf6,
  L: 0xffc21a,
};

export type DeckHit =
  | { readonly kind: 'lever' }
  | { readonly kind: 'knob' }
  | { readonly kind: 'part'; readonly uid: string };

interface DeckItem {
  readonly offer: ConveyorOfferView;
  readonly group: THREE.Group;
  readonly model: THREE.Group;
  readonly pad: THREE.Mesh;
  readonly label: TextLabel;
  readonly ring: THREE.Mesh | null;
  /** Yellow selection ring: the previewed (or guided) card only. */
  readonly sel: THREE.Mesh;
  /** Blue ring: the recommended card. */
  readonly rec: THREE.Mesh;
  targetX: number;
  home: THREE.Vector3;
  dragging: boolean;
}

export interface ConsoleDeckOptions {
  readonly makePart: (part: PartId, star?: StarLevel) => THREE.Group;
  readonly locale: Locale;
  /** Fired when the knob crosses a detent during a drag: (overclock, detentIndex). */
  readonly onKnob?: (oc: number, index: number) => void;
}

export interface ConsoleDeck {
  readonly scene: THREE.Scene;
  readonly camera: THREE.OrthographicCamera;
  readonly layout: DeckLayout;
  resize(canvasW: number, canvasH: number): void;
  setBuild(build: BuildView): void;
  setPrediction(joules: number, danger: boolean): void;
  setLocale(locale: Locale): void;
  /** Re-creates every conveyor model (a real GLB finished loading). */
  rebuildModels(): void;
  hitTest(px: number, pyTop: number): DeckHit | null;
  /** Pixel points in canvas space (origin top-left), as promised by `ClashScreenPoints`. */
  getPoints(): { lever: ScreenPoint; knob: ScreenPoint | null; parts: Record<string, ScreenPoint> };
  /** Pulls the lever (visual only; the caller fires the game callback). */
  pullLever(): void;
  /** Maps a pointer position to a detent-snapped overclock. */
  knobFromPointer(px: number, pyTop: number): number;
  setKnobValue(oc: number): void;
  /** Detaches the conveyor model so the caller can drag it through an overlay scene. */
  beginDrag(uid: string, overlay: THREE.Object3D): THREE.Object3D | null;
  endDrag(uid: string): void;
  update(dt: number, time: number): void;
  dispose(): void;
}

function mat(color: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color });
}

export function createConsoleDeck(canvasW: number, canvasH: number, opts: ConsoleDeckOptions): ConsoleDeck {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, canvasW, 100, 0, -2000, 2000);
  let layout = computeDeckLayout(canvasW, canvasH);
  let canvasHeight = canvasH;
  let locale = opts.locale;
  let build: BuildView | null = null;
  let disposed = false;

  const owned: Array<{ dispose(): void }> = [];
  const own = <T extends { dispose(): void }>(o: T): T => {
    owned.push(o);
    return o;
  };

  // Lights for the toon parts that ride the belt.
  scene.add(new THREE.AmbientLight(0xffffff, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-300, 500, 700);
  scene.add(sun);

  const root = new THREE.Group();
  scene.add(root);

  // ---- static panel pieces (rebuilt on resize) ----
  const panel = new THREE.Group();
  root.add(panel);
  const dynamic = new THREE.Group();
  root.add(dynamic);

  const slatGeo = own(new THREE.BoxGeometry(5, 1, 1));
  const slatMat = own(mat(0x4a4d54));
  let slats: THREE.Mesh[] = [];
  const dim = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 1)), own(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55 })));
  dim.position.z = 30;
  dim.visible = false;
  root.add(dim);

  const tickGeo = own(new THREE.BoxGeometry(3.4, 9, 2));
  const ticks: THREE.Mesh[] = [];
  const tickMats: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < OVERCLOCK_DETENTS; i++) {
    const m = own(mat(ZONE_COLORS[zoneOf(overclockFromIndex(i))]));
    tickMats.push(m);
    const t = new THREE.Mesh(tickGeo, m);
    ticks.push(t);
  }

  const knobGroup = new THREE.Group();
  const knobPointer = new THREE.Group();
  let knobValue = OVERCLOCK_MIN;
  let knobShown = overclockToAngle(OVERCLOCK_MIN);

  const leverGroup = new THREE.Group();
  let leverBall: THREE.Mesh | null = null;
  let leverStick: THREE.Mesh | null = null;
  let leverPull = 0; // 0 idle .. 1 fully pulled
  let leverPulling = false;
  let leverLocked = true;
  let leverWiggle = false;

  const ledCanvas = document.createElement('canvas');
  ledCanvas.width = 288;
  ledCanvas.height = 112;
  const ledTex = own(new THREE.CanvasTexture(ledCanvas));
  ledTex.colorSpace = THREE.SRGBColorSpace;
  const ledMesh = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 1)), own(new THREE.MeshBasicMaterial({ map: ledTex, toneMapped: false })));
  let ledJoules = 0;
  let ledDanger = false;
  let ledSig = '';

  function drawLed(time: number): void {
    const flash = ledDanger && Math.floor(time * 4) % 2 === 0;
    const sig = `${Math.round(ledJoules)}|${ledDanger ? 1 : 0}|${flash ? 1 : 0}|${locale}`;
    if (sig === ledSig) return;
    ledSig = sig;
    const ctx = ledCanvas.getContext('2d');
    if (!ctx) return;
    const w = ledCanvas.width;
    const h = ledCanvas.height;
    ctx.fillStyle = '#101114';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = ledDanger ? (flash ? '#ff2e2e' : '#7a1c1c') : '#2e3138';
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    // dot-matrix bed
    ctx.fillStyle = '#1b1d22';
    for (let y = 30; y < h - 8; y += 9) for (let x = 10; x < w - 8; x += 9) ctx.fillRect(x, y, 4, 4);
    const msg = MESSAGES[locale].hud;
    ctx.font = 'bold 20px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#8b909a';
    ctx.fillText(ledJoules > 0 ? msg.predicted : msg.idle, w / 2, 24);
    const color = ledDanger ? '#ff3b3b' : ledJoules > 0 ? '#22e568' : '#3a3f48';
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = ledJoules > 0 ? 12 : 0;
    ctx.font = 'bold 54px ui-monospace, Menlo, monospace';
    ctx.fillText(ledJoules > 0 ? `${Math.round(ledJoules)} J` : '-- J', w / 2, h - 22);
    ctx.shadowBlur = 0;
    ledTex.needsUpdate = true;
  }

  function disposeGroup(g: THREE.Group): void {
    for (const c of [...g.children]) {
      g.remove(c);
      disposeObject3D(c);
    }
  }

  function clearKnobAndLever(): void {
    for (const c of [...knobGroup.children]) {
      knobGroup.remove(c);
      if (!ticks.includes(c as THREE.Mesh)) disposeObject3D(c);
    }
    knobPointer.clear();
    for (const c of [...leverGroup.children]) {
      leverGroup.remove(c);
      disposeObject3D(c);
    }
  }

  const panelOwned: Array<{ dispose(): void }> = [];
  function buildPanel(): void {
    disposeGroup(panel);
    for (const o of panelOwned.splice(0)) o.dispose();
    const L = layout;
    camera.right = L.width;
    camera.top = L.height;
    camera.updateProjectionMatrix();

    const add = (geom: THREE.BufferGeometry, color: number, x: number, y: number, z: number, thick = 2): THREE.Mesh => {
      const m = createOutlinedMesh(geom, color, thick);
      m.position.set(x, y, z);
      panel.add(m);
      return m;
    };

    add(new THREE.BoxGeometry(L.width + 20, L.height, 30), 0x2a2c31, L.width / 2, L.height / 2, -80, 2);
    add(new THREE.BoxGeometry(L.width + 20, 7, 34), PALETTE.safetyOrange, L.width / 2, L.height - 3.5, -78, 1.5);
    // belt
    add(new THREE.BoxGeometry(L.panelW * 0.96, L.beltH, 16), 0x36383e, L.panelX + L.panelW / 2, L.beltY, -50, 2);
    add(new THREE.BoxGeometry(L.panelW * 0.96, 5, 20), PALETTE.calibYellow, L.panelX + L.panelW / 2, L.beltY + L.beltH / 2 - 2, -46, 1.2);
    add(new THREE.BoxGeometry(L.panelW * 0.96, 5, 20), PALETTE.calibYellow, L.panelX + L.panelW / 2, L.beltY - L.beltH / 2 + 2, -46, 1.2);

    // slats
    for (const s of slats) root.remove(s);
    const n = Math.ceil((L.panelW * 0.94) / 44) + 1;
    slats = [];
    for (let i = 0; i < n; i++) {
      const s = new THREE.Mesh(slatGeo, slatMat);
      s.scale.set(1, L.beltH * 0.86, 1);
      s.position.z = -41;
      root.add(s);
      slats.push(s);
    }

    // knob
    clearKnobAndLever();
    const seat = createOutlinedMesh(new THREE.CylinderGeometry(L.knob.r * 0.66, L.knob.r * 0.7, 30, 32), PALETTE.bodyWhite, 2.2);
    seat.rotation.x = Math.PI / 2;
    seat.position.z = 10;
    knobGroup.add(seat);
    const cap = createOutlinedMesh(new THREE.CylinderGeometry(L.knob.r * 0.46, L.knob.r * 0.5, 10, 28), PALETTE.safetyOrange, 1.8);
    cap.rotation.x = Math.PI / 2;
    cap.position.z = 30;
    knobGroup.add(cap);
    const needle = createOutlinedMesh(new THREE.BoxGeometry(L.knob.r * 0.16, L.knob.r * 0.52, 8), PALETTE.charcoal, 1.4);
    needle.position.set(0, L.knob.r * 0.33, 38);
    knobPointer.add(needle);
    knobGroup.add(knobPointer);
    knobGroup.position.set(L.knob.x, L.knob.y, 0);
    for (let i = 0; i < OVERCLOCK_DETENTS; i++) {
      const a = overclockToAngle(overclockFromIndex(i));
      const t = ticks[i];
      t.position.set(Math.sin(a) * L.knob.r * 1.18, Math.cos(a) * L.knob.r * 1.18, 6);
      t.rotation.z = -a;
      t.scale.set(1, L.knob.r > 36 ? 1 : 0.85, 1);
      knobGroup.add(t);
    }
    knobGroup.visible = false;
    dynamic.add(knobGroup);

    // lever
    const stick = createOutlinedMesh(new THREE.CylinderGeometry(5, 5, 1, 12), 0xb9bcc4, 1.6);
    leverGroup.add(stick);
    leverStick = stick;
    const ball = createOutlinedMesh(new THREE.SphereGeometry(Math.min(24, L.height * 0.09), 24, 18), PALETTE.ledRed, 2.2);
    leverGroup.add(ball);
    leverBall = ball;
    leverGroup.position.set(L.lever.x, 0, 20);
    leverGroup.visible = false;
    dynamic.add(leverGroup);

    ledMesh.scale.set(L.led.w, L.led.h, 1);
    ledMesh.position.set(L.led.x, L.led.y, -32);
    ledMesh.visible = false;
    dynamic.add(ledMesh);

    dim.scale.set(L.width + 20, L.height, 1);
    dim.position.x = L.width / 2;
    dim.position.y = L.height / 2;
  }

  function leverBallY(): number {
    const L = layout.lever;
    return L.topY + (L.bottomY - L.topY) * leverPull;
  }

  // ---- conveyor ----
  const items = new Map<string, DeckItem>();
  let guidedUid: string | null = null;
  let labelsVisible = true;
  let spotlight = false;
  let previewUid: string | null = null;
  let recommendUid: string | null = null;

  const offerLabel = (offer: ConveyorOfferView, l: Locale): string =>
    `${MESSAGES[l].parts[offer.part].name}${(offer.star ?? 1) > 1 ? ` ★${offer.star}` : ''}`;

  function makeItem(offer: ConveyorOfferView, index: number): DeckItem {
    const group = new THREE.Group();
    const model = opts.makePart(offer.part, offer.star ?? 1);
    model.scale.setScalar(layout.itemScale);
    group.add(model);
    const pad = createOutlinedMesh(new THREE.CylinderGeometry(0.46, 0.5, 0.06, 28), RARITY_COLOR[offer.rarity], 1.6);
    pad.rotation.x = Math.PI / 2;
    pad.scale.setScalar(layout.itemScale);
    pad.position.set(0, 0, -20);
    group.add(pad);
    let ring: THREE.Mesh | null = null;
    if (offer.bonus) {
      ring = createOutlinedMesh(new THREE.TorusGeometry(0.54, 0.035, 8, 32), PALETTE.safetyOrange, 1.4);
      ring.scale.setScalar(layout.itemScale);
      ring.position.z = -14;
      group.add(ring);
    }
    const sel = createOutlinedMesh(new THREE.TorusGeometry(0.58, 0.06, 8, 40), PALETTE.calibYellow, 1.4);
    sel.scale.setScalar(layout.itemScale);
    sel.position.z = -10;
    sel.visible = false;
    group.add(sel);
    const rec = createOutlinedMesh(new THREE.TorusGeometry(0.58, 0.05, 8, 40), 0x2f6bff, 1.4);
    rec.scale.setScalar(layout.itemScale);
    rec.position.z = -9;
    rec.visible = false;
    group.add(rec);
    // Unit-width plane; layoutItems sets the real size so a resize never compounds scale.
    const label = createTextLabel(1, 0.23, 256, 56, {
      color: '#f4f4f0',
      background: 'rgba(20,21,24,0.82)',
    });
    label.setText(offerLabel(offer, locale));
    group.add(label.mesh);
    const item: DeckItem = {
      offer,
      group,
      model,
      pad,
      label,
      ring,
      sel,
      rec,
      targetX: layout.itemXs[Math.min(2, index)],
      home: new THREE.Vector3(),
      dragging: false,
    };
    group.position.set(layout.width + 90, layout.beltY, 0);
    dynamic.add(group);
    return item;
  }

  function destroyItem(item: DeckItem): void {
    dynamic.remove(item.group);
    item.label.dispose();
    for (const c of [...item.group.children]) {
      if (c === item.label.mesh) continue;
      disposeObject3D(c);
    }
  }

  function layoutItems(): void {
    if (!build) return;
    build.conveyor.forEach((offer, i) => {
      const it = items.get(offer.uid);
      if (!it) return;
      it.targetX = layout.itemXs[Math.min(2, i)];
      it.model.scale.setScalar(layout.itemScale);
      it.pad.scale.setScalar(layout.itemScale);
      it.ring?.scale.setScalar(layout.itemScale);
      it.sel.scale.setScalar(layout.itemScale);
      it.rec.scale.setScalar(layout.itemScale);
      // The name is written on the card itself, along its lower edge.
      const lw = layout.itemScale * 0.96;
      it.label.mesh.scale.set(lw, lw, 1);
      it.label.mesh.position.set(0, -layout.itemScale * 0.33, 24);
    });
  }

  function rebuildModels(): void {
    for (const it of items.values()) {
      if (it.dragging) continue;
      it.group.remove(it.model);
      disposeObject3D(it.model);
      const model = opts.makePart(it.offer.part, it.offer.star ?? 1);
      model.scale.setScalar(layout.itemScale);
      (it as { model: THREE.Group }).model = model;
      it.group.add(model);
    }
  }

  buildPanel();
  let lastResizeW = -1;
  let lastResizeH = -1;

  const handle: ConsoleDeck = {
    scene,
    camera,
    get layout() {
      return layout;
    },
    resize(w, h) {
      if (w === lastResizeW && h === lastResizeH) return;
      lastResizeW = w;
      lastResizeH = h;
      canvasHeight = h;
      layout = computeDeckLayout(w, h);
      buildPanel();
      layoutItems();
    },
    setBuild(b) {
      build = b;
      guidedUid = b.guidedUid;
      labelsVisible = b.labelsVisible;
      spotlight = b.spotlight;
      previewUid = b.previewUid ?? null;
      recommendUid = b.recommendUid ?? null;
      leverLocked = b.leverLocked;
      leverWiggle = b.leverWiggle;
      handle.setKnobValue(b.overclock);
      const keep = new Set(b.conveyor.map((o) => o.uid));
      for (const [uid, it] of [...items]) {
        if (!keep.has(uid)) {
          destroyItem(it);
          items.delete(uid);
        }
      }
      b.conveyor.forEach((offer, i) => {
        const existing = items.get(offer.uid);
        if (existing && (existing.offer.part !== offer.part || (existing.offer.star ?? 1) !== (offer.star ?? 1))) {
          destroyItem(existing);
          items.delete(offer.uid);
        }
        if (!items.has(offer.uid)) items.set(offer.uid, makeItem(offer, i));
      });
      layoutItems();
      for (const it of items.values()) it.label.setText(offerLabel(it.offer, locale));
      dim.visible = spotlight;
      ledSig = '';
    },
    setPrediction(j, danger) {
      ledJoules = Math.max(0, j);
      ledDanger = danger;
    },
    setLocale(l) {
      locale = l;
      for (const it of items.values()) it.label.setText(offerLabel(it.offer, l));
      ledSig = '';
    },
    rebuildModels,
    hitTest(px, pyTop) {
      const L = layout;
      const y = canvasHeight - pyTop; // to y-up
      if (y < 0 || y > L.height) return null;
      let best: DeckItem | null = null;
      let bestD = Infinity;
      for (const it of items.values()) {
        const d = Math.hypot(px - it.group.position.x, y - it.group.position.y);
        if (d < bestD) {
          bestD = d;
          best = it;
        }
      }
      // Each card owns a disc of at least 44px radius-equivalent; neighbours are >= 100px apart.
      if (best && bestD <= Math.max(L.itemScale * 0.5, 30)) return { kind: 'part', uid: best.offer.uid };
      return null;
    },
    getPoints() {
      const L = layout;
      const parts: Record<string, ScreenPoint> = {};
      for (const [uid, it] of items) {
        // Report the belt slot the item is gliding to so a test never races the slide-in.
        parts[uid] = { x: it.targetX, y: canvasHeight - L.beltY };
      }
      return {
        lever: { x: L.lever.x, y: canvasHeight - leverBallY() },
        knob: knobGroup.visible ? { x: L.knob.x, y: canvasHeight - L.knob.y } : null,
        parts,
      };
    },
    pullLever() {
      leverPulling = true;
    },
    knobFromPointer(px, pyTop) {
      const L = layout.knob;
      const dx = px - L.x;
      const dy = canvasHeight - pyTop - L.y; // y-up
      if (Math.hypot(dx, dy) < 6) return knobValue;
      return angleToOverclock(Math.atan2(dx, dy));
    },
    setKnobValue(oc) {
      knobValue = snapOverclock(oc);
    },
    beginDrag(uid, overlay) {
      const it = items.get(uid);
      if (!it) return null;
      it.dragging = true;
      it.label.mesh.visible = false;
      overlay.attach(it.group);
      return it.group;
    },
    endDrag(uid) {
      const it = items.get(uid);
      if (!it) return;
      it.dragging = false;
      it.label.mesh.visible = labelsVisible;
      dynamic.attach(it.group);
    },
    update(dt, time) {
      const L = layout;
      const k = 1 - Math.exp(-dt * 12);
      // belt slats crawl toward the launcher
      const pitch = 44;
      const span = slats.length * pitch;
      slats.forEach((s, i) => {
        let x = (i * pitch - time * 26) % span;
        if (x < 0) x += span;
        s.position.x = L.panelX + L.panelW * 0.02 + x;
        s.position.y = L.beltY;
        s.visible = x < L.panelW * 0.95;
      });
      for (const it of items.values()) {
        it.home.set(it.targetX, L.beltY, 0);
        if (it.dragging) continue;
        const g = it.group;
        g.position.x += (it.targetX - g.position.x) * k;
        const picked = previewUid !== null && it.offer.uid === previewUid;
        const guided = it.offer.uid === guidedUid && previewUid === null;
        it.sel.visible = picked || guided;
        it.rec.visible = !picked && recommendUid !== null && it.offer.uid === recommendUid;
        const sc = picked ? 1.06 : previewUid !== null ? 0.9 : 1;
        g.scale.setScalar(g.scale.x + (sc - g.scale.x) * k);
        const bob = guided ? Math.abs(Math.sin(time * 5)) * L.itemScale * 0.14 : Math.sin(time * 1.6 + g.id) * 1.5;
        g.position.y = L.beltY + bob;
        g.position.z = guided && spotlight ? 60 : 0;
        it.model.rotation.y = Math.sin(time * 0.9 + g.id) * 0.25;
        it.label.mesh.visible = labelsVisible;
      }
      // knob
      const targetA = overclockToAngle(knobValue);
      knobShown += (targetA - knobShown) * (1 - Math.exp(-dt * 22));
      knobPointer.rotation.z = -knobShown;
      const idx = overclockIndexOf(knobValue);
      for (let i = 0; i < ticks.length; i++) {
        const lit = i <= idx;
        const c = ZONE_COLORS[zoneOf(overclockFromIndex(i))];
        tickMats[i].color.setHex(c);
        if (!lit) tickMats[i].color.multiplyScalar(0.22);
        ticks[i].scale.y = (i === idx ? 1.35 : 1) * (L.knob.r > 36 ? 1 : 0.85);
      }
      // lever
      if (leverPulling) {
        leverPull = Math.min(1, leverPull + dt * 7);
        if (leverPull >= 1) leverPulling = false;
      } else if (leverPull > 0) {
        leverPull = Math.max(0, leverPull - dt * 3.2);
      }
      const ballY = leverBallY();
      const wig = leverWiggle && !leverLocked && leverPull === 0 ? Math.sin(time * 9) * 9 : 0;
      if (leverBall && leverStick) {
        leverBall.position.set(wig, ballY, 0);
        const len = Math.max(6, ballY - (L.lever.bottomY - 14));
        leverStick.scale.y = len;
        leverStick.position.set(wig * 0.5, L.lever.bottomY - 14 + len / 2, 0);
        const m = leverBall.material as THREE.MeshToonMaterial;
        m.color.setHex(leverLocked ? 0x6a3a3a : PALETTE.ledRed);
      }
      drawLed(time);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const it of items.values()) destroyItem(it);
      items.clear();
      disposeGroup(panel);
      for (const o of panelOwned) o.dispose();
      clearKnobAndLever();
      for (const o of owned) o.dispose();
      scene.clear();
    },
  };
  return handle;
}
