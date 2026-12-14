/**
 * RIG-0 v2 stage layout: six-slot placement, screen projection, snapping and
 * gantry / arena camera framing. Pure maths over `three` vectors; no renderer.
 */
import * as THREE from 'three';
import { SLOT_IDS, type SlotId } from '@core/clashTypes';
import { SLOT_OFFSETS } from '@core/parts';
import type { ScreenPoint } from '@core/contracts';
import { PREP_BAR_PX, PREP_DECK_PX } from '@core/layout';

/** Pixel radius around a socket inside which a dropped part snaps to it. */
export const SNAP_RADIUS_PX = 32;
export const STAGE_FOV_DEG = 32;

export type StageMode = 'build' | 'clash';

export interface Framing {
  readonly lookX: number;
  readonly lookY: number;
  /** Camera position. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly fov: number;
}

export function isPortraitViewport(width: number, height: number): boolean {
  return height > width;
}

export { PREP_BAR_PX };

/**
 * CSS pixel height of the candidate deck (three cards in one row). `height` is the canvas height
 * minus the prep bar; a tiny window shrinks the deck so the stage keeps most of the screen.
 */
export function consoleHeightFor(_width: number, height: number): number {
  return Math.round(Math.min(PREP_DECK_PX, Math.max(80, height * 0.18)));
}

/** World-space centre of one socket for a chassis standing at `origin`. */
export function slotWorld(origin: { x: number; y: number }, slot: SlotId, facing: 1 | -1 = 1): THREE.Vector3 {
  const [dx, dy] = SLOT_OFFSETS[slot];
  return new THREE.Vector3(origin.x + dx * facing, origin.y + dy, 0);
}

export function slotWorldAll(origin: { x: number; y: number }, facing: 1 | -1 = 1): Record<SlotId, THREE.Vector3> {
  const out = {} as Record<SlotId, THREE.Vector3>;
  for (const s of SLOT_IDS) out[s] = slotWorld(origin, s, facing);
  return out;
}

/** Smallest centre-to-centre distance across all six sockets (metres). */
export function minSlotSeparation(): number {
  const pts = slotWorldAll({ x: 0, y: 0 });
  let best = Infinity;
  for (let i = 0; i < SLOT_IDS.length; i++) {
    for (let j = i + 1; j < SLOT_IDS.length; j++) {
      best = Math.min(best, pts[SLOT_IDS[i]].distanceTo(pts[SLOT_IDS[j]]));
    }
  }
  return best;
}

function distanceForSpan(spanW: number, spanH: number, aspect: number, fovDeg: number): number {
  const t = Math.tan((fovDeg * Math.PI) / 360);
  return Math.max(spanW / (2 * t * aspect), spanH / (2 * t));
}

/** CSS pixels the DOM covers on each side of the battle canvas (top bar, result panel ...). */
export interface StageInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}
export const NO_INSETS: StageInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** World-space box the camera must show (metres, rail plane). */
export interface WorldBox {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/**
 * Frame the world rectangle centred on (`cx`, `cy`), `spanW` x `spanH` metres, so it fits the
 * visible part of a `width` x `height` canvas (the canvas minus `insets`) and lands at the centre of
 * that visible part. The camera looks straight down the z axis (tilt is applied by the caller).
 */
function fitVisible(
  width: number,
  height: number,
  insets: StageInsets,
  cx: number,
  cy: number,
  spanW: number,
  spanH: number,
): Framing {
  const fov = STAGE_FOV_DEG;
  const t = Math.tan((fov * Math.PI) / 360);
  const vw = Math.max(40, width - insets.left - insets.right);
  const vh = Math.max(40, height - insets.top - insets.bottom);
  const z = Math.max((spanW * height) / (2 * t * vw), (spanH * height) / (2 * t * vh));
  // world metres per CSS pixel on the rail plane
  const upp = (2 * z * t) / height;
  const tx = insets.left + vw / 2;
  const ty = insets.top + vh / 2;
  const lookX = cx - (tx - width / 2) * upp;
  const lookY = cy + (ty - height / 2) * upp;
  return { lookX, lookY, x: lookX, y: lookY, z, fov };
}

/**
 * Camera framing for the stage viewport (the canvas minus the console deck).
 * `build` frames the six-socket gantry; `clash` frames both machines on the rail
 * around `focusX`, widening with their separation (`spread`, metres). `insets` is
 * the DOM covering the battle canvas: the framed span is centred in what is left.
 */
export function computeFraming(
  width: number,
  height: number,
  mode: StageMode,
  focusX = 0,
  spread = 0,
  tighten = 0,
  reserve = 0,
  lift = 0,
  insets: StageInsets = NO_INSETS,
  pair: WorldBox | null = null,
  noDeck = false,
): Framing {
  // The battle page owns the whole canvas: no deck, no bar.
  const consoleH = mode === 'clash' ? 0 : (noDeck ? 0 : consoleHeightFor(width, height)) + reserve;
  const stageH = Math.max(1, height - consoleH);
  const aspect = Math.max(0.1, width / stageH);
  const portrait = isPortraitViewport(width, height);
  const fov = STAGE_FOV_DEG;
  if (mode === 'build') {
    const spanW = portrait ? 3.5 : 4.4;
    const z = distanceForSpan(spanW, 3.4, aspect, fov);
    const lookY = 1.35;
    return { lookX: 0, lookY, x: 0, y: lookY + 0.25, z, fov };
  }
  // Before first contact the whole span stays in frame; after it `tighten` (0..1) closes in on the clash.
  // Portrait uses an independent side-on framing with the rail seated near ~60% of the visible height
  // so airborne flings have plenty of room above and minimal empty floor below.
  const floor = (portrait ? 2.6 : 4.6) * (1 - (portrait ? 0.14 : 0.2) * tighten);
  // `pair`: the real bounding box of both machines (or machine + wall). It always fits whole with at
  // least PAIR_MARGIN of the visible width spare on each side, so no machine is ever cut by an edge.
  const pairW = pair ? (pair.x1 - pair.x0) / (1 - 2 * PAIR_MARGIN) : 0;
  const pairH = pair ? (pair.y1 - pair.y0) / (1 - 2 * PAIR_MARGIN) : 0;
  const spanW = Math.max(floor, pairW, spread + (portrait ? 1.65 : 2.2) - (portrait ? 0.15 : 0.5) * tighten);
  if (pair) focusX = (pair.x0 + pair.x1) / 2;
  const spanH = Math.max(pairH, portrait ? 3.2 : 2.9 - 0.5 * tighten);
  const tanHalf = Math.tan((fov * Math.PI) / 360);
  const vw = Math.max(40, width - insets.left - insets.right);
  const vh = Math.max(40, height - insets.top - insets.bottom);
  const zEst = Math.max((spanW * height) / (2 * tanHalf * vw), (spanH * height) / (2 * tanHalf * vh));
  const visH = (2 * zEst * tanHalf * vh) / height;
  let centreY = (portrait ? 1.0 : 1.15) + lift;
  if (portrait && lift === 0) {
    // Place the rail (y = 0) around ~62% down the visible area while keeping the full pair box inside.
    const railAnchor = Math.min(1.45, Math.max(0.75, 0.12 * visH));
    if (pair) {
      const minCy = pair.y1 - 0.42 * visH;
      const maxCy = pair.y0 + 0.42 * visH;
      centreY = minCy <= maxCy ? Math.min(maxCy, Math.max(minCy, railAnchor)) : (pair.y0 + pair.y1) / 2;
    } else {
      centreY = railAnchor;
    }
  }
  let f = fitVisible(width, height, insets, focusX, centreY, spanW, spanH);
  if (pair) {
    // The parts nearest the camera (half a machine's depth in front of the rail plane) project wider
    // than the plane box: widen until those corners keep the margin too.
    const half = Math.max(focusX - pair.x0, pair.x1 - focusX);
    let w = spanW;
    for (let i = 0; i < 3; i++) {
      const need = (2 * half * (f.z / Math.max(0.5, f.z - MACHINE_HALF_DEPTH))) / (1 - 2 * PAIR_MARGIN);
      if (need <= w + 1e-6) break;
      w = need;
      f = fitVisible(width, height, insets, focusX, centreY, w, spanH);
    }
  }
  // Keep portrait almost level side-on so the cars stay prominent instead of tilting into bare floor.
  return { ...f, y: f.lookY + (portrait ? 0.48 : 0.5) };
}

/** Smallest share of the visible height the verdict keeps for the knocked-about machine. */
const SETTLE_MIN_SHARE = 0.3;
/** Share of the visible width kept free on each side of the pair of machines on the battle page. */
export const PAIR_MARGIN = 0.05;
/** How far a machine's parts reach toward the camera from the rail plane (m). */
const MACHINE_HALF_DEPTH = 0.5;

function settleBoxFraming(width: number, height: number, insets: StageInsets, box: WorldBox, carH: number): Framing {
  const bw = Math.max(0.5, box.x1 - box.x0);
  const bh = Math.max(0.5, box.y1 - box.y0);
  const spanH = Math.max(bh * 1.2, carH / 0.4);
  const spanW = bw * 1.15 + 0.3;
  const f = fitVisible(width, height, insets, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, spanW, spanH);
  return { ...f, y: f.lookY + 0.35 };
}

/** Share of the visible height a `carH`-metre machine takes under framing `f`. */
function carShare(f: Framing, height: number, insets: StageInsets, carH: number): number {
  const t = Math.tan((f.fov * Math.PI) / 360);
  const vh = Math.max(40, height - insets.top - insets.bottom);
  return carH / ((2 * f.z * t * vh) / height);
}

/**
 * True when framing the whole context would shrink the machine below ~30% of the visible height
 * (a tall wall, a long way down, a narrow window): the verdict then frames the machine alone.
 */
export function settleUsesCarOnly(context: WorldBox, car: WorldBox, width = 844, height = 390, insets: StageInsets = NO_INSETS): boolean {
  const carH = Math.max(0.8, car.y1 - car.y0);
  return carShare(settleBoxFraming(width, height, insets, context, carH), height, insets, carH) < SETTLE_MIN_SHARE;
}

/**
 * The box the verdict frames: the whole context when the machine stays big enough, otherwise the
 * machine plus as much of its surroundings (the rail end it flew off) as the size floor allows.
 */
export function settleFramedBox(context: WorldBox, car: WorldBox, width: number, height: number, insets: StageInsets): WorldBox {
  if (!settleUsesCarOnly(context, car, width, height, insets)) return context;
  const carH = Math.max(0.8, car.y1 - car.y0);
  const share = (box: WorldBox): number => carShare(settleBoxFraming(width, height, insets, box, carH), height, insets, carH);
  // A narrow (portrait) window is width-bound: the machine alone may already sit under the floor, and
  // adding sky or rail above / below then costs nothing. Keep whatever share the machine alone has.
  const floor = Math.min(SETTLE_MIN_SHARE, share(car) * 0.97);
  const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
  let best: WorldBox = car;
  // grow toward the context in small steps while the machine keeps its share: up / down first, then
  // sideways (the rail end it flew off is the reference that keeps it from floating in blank space;
  // a width-bound frame may give up a fifth of the machine's size for it)
  for (const axis of ['y', 'x'] as const) {
    const from = best;
    // only a width-bound frame (machine alone already under the floor) trades size for the rail end
    const alone = share(car);
    const limit = axis === 'y' || alone >= SETTLE_MIN_SHARE ? floor : alone * 0.8;
    for (let k = 1; k <= 10; k++) {
      const t = k / 10;
      const box: WorldBox =
        axis === 'y'
          ? { ...from, y0: lerp(from.y0, Math.min(from.y0, context.y0), t), y1: lerp(from.y1, Math.max(from.y1, context.y1), t) }
          : { ...from, x0: lerp(from.x0, Math.min(from.x0, context.x0), t), x1: lerp(from.x1, Math.max(from.x1, context.x1), t) };
      if (share(box) < limit) break;
      best = box;
    }
  }
  return best;
}

/**
 * Verdict framing. `car` is the machine that was knocked about; `context` is what should be seen
 * around it (the rail edge it flew off, what is left of the wall). The frame holds the whole context
 * unless that would shrink the machine below ~30% of the visible height, in which case it holds the
 * machine alone. Either way the framed box sits whole, centred, in the visible part of the canvas
 * (between the top bar and the result panel).
 */
export function computeSettleFraming(
  width: number,
  height: number,
  insets: StageInsets,
  context: WorldBox,
  car: WorldBox,
): Framing {
  const carH = Math.max(0.8, car.y1 - car.y0);
  return settleBoxFraming(width, height, insets, settleFramedBox(context, car, width, height, insets), carH);
}

export function applyFraming(camera: THREE.PerspectiveCamera, f: Framing, aspect: number): void {
  camera.fov = f.fov;
  camera.aspect = aspect;
  camera.position.set(f.x, f.y, f.z);
  camera.lookAt(f.lookX, f.lookY, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

/** Stage-viewport-normalised point: x, y in 0..1 with y growing downward. */
export function projectNormalized(camera: THREE.PerspectiveCamera, world: THREE.Vector3): ScreenPoint {
  const v = world.clone().project(camera);
  return { x: v.x * 0.5 + 0.5, y: 1 - (v.y * 0.5 + 0.5) };
}

/** CSS pixels relative to the canvas top-left (the stage viewport sits at the top). */
export function projectToCanvasPx(
  camera: THREE.PerspectiveCamera,
  world: THREE.Vector3,
  width: number,
  stageHeight: number,
): ScreenPoint {
  const n = projectNormalized(camera, world);
  return { x: n.x * width, y: n.y * stageHeight };
}

/**
 * Voronoi snap across all six sockets: the socket nearest to `p` wins, provided
 * it lies within `radius` px. Returns null in the dead zone between sockets.
 */
export function nearestSlot(
  p: ScreenPoint,
  slots: Readonly<Record<SlotId, ScreenPoint>>,
  radius = SNAP_RADIUS_PX,
): SlotId | null {
  let best: SlotId | null = null;
  let bestD = Infinity;
  for (const id of SLOT_IDS) {
    const q = slots[id];
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best !== null && bestD <= radius ? best : null;
}

/** Slack around a drawn socket ring that still counts as "inside the yellow ring". */
export const SLOT_HIT_TOLERANCE_PX = 12;

/**
 * Which socket ring is `p` inside? A ring counts when `p` lies within its drawn radius plus the
 * tolerance; when two overlap, the nearer centre wins. This is the one hit rule for drops, slot taps
 * and the hover highlight, so what lights up is exactly what a release does.
 */
export function slotUnderPoint(
  p: ScreenPoint,
  slots: Readonly<Record<SlotId, ScreenPoint>>,
  ringRadius: number,
  tolerance = SLOT_HIT_TOLERANCE_PX,
  among: readonly SlotId[] = SLOT_IDS,
): SlotId | null {
  let best: SlotId | null = null;
  let bestD = Infinity;
  for (const id of among) {
    const q = slots[id];
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best !== null && bestD <= ringRadius + tolerance ? best : null;
}

/**
 * The machine's footprint on screen: the box around its open sockets, padded. A part dragged off the
 * machine and released outside it is being taken off (or, for an earlier round's part, refused).
 */
export function machineZone(
  slots: Readonly<Record<SlotId, ScreenPoint>>,
  open: readonly SlotId[],
  pad: number,
): { l: number; t: number; r: number; b: number } {
  const pts = (open.length > 0 ? open : SLOT_IDS).map((s) => slots[s]);
  return {
    l: Math.min(...pts.map((q) => q.x)) - pad,
    t: Math.min(...pts.map((q) => q.y)) - pad,
    r: Math.max(...pts.map((q) => q.x)) + pad,
    b: Math.max(...pts.map((q) => q.y)) + pad,
  };
}

export const insideZone = (p: ScreenPoint, z: { l: number; t: number; r: number; b: number }): boolean =>
  p.x >= z.l && p.x <= z.r && p.y >= z.t && p.y <= z.b;

/** Pixel radius around an installed part inside which a press grabs it for re-arranging. */
export const MOUNT_PICK_RADIUS_PX = 30;

/**
 * Which installed part does a press at `p` grab? Nearest *occupied* socket within
 * `radius` px; empty sockets are never grabbed.
 */
export function pickMountedSlot(
  p: ScreenPoint,
  slots: Readonly<Record<SlotId, ScreenPoint>>,
  loadout: Readonly<Partial<Record<SlotId, string>>>,
  radius = MOUNT_PICK_RADIUS_PX,
): SlotId | null {
  let best: SlotId | null = null;
  let bestD = Infinity;
  for (const id of SLOT_IDS) {
    if (!loadout[id]) continue;
    const q = slots[id];
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best !== null && bestD <= radius ? best : null;
}

/**
 * Where does a mounted part dropped at `p` go? A legal, different, unlocked socket
 * within snap range = `move`; anything else = `return` (spring back to its origin).
 */
export type MountedDrop =
  | { readonly kind: 'move'; readonly to: SlotId }
  | { readonly kind: 'return'; readonly locked: boolean };

export function resolveMountedDrop(
  from: SlotId,
  p: ScreenPoint,
  slots: Readonly<Record<SlotId, ScreenPoint>>,
  unlocked: readonly SlotId[],
  radius = SNAP_RADIUS_PX,
): MountedDrop {
  const near = nearestSlot(p, slots, radius);
  if (!near || near === from) return { kind: 'return', locked: false };
  if (!unlocked.includes(near)) return { kind: 'return', locked: true };
  return { kind: 'move', to: near };
}
