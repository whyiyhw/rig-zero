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

/**
 * Camera framing for the stage viewport (the canvas minus the console deck).
 * `build` frames the six-socket gantry; `clash` frames both machines on the rail
 * around `focusX`, widening with their separation (`spread`, metres).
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
): Framing {
  // The battle page owns the whole canvas: no deck, no bar.
  const consoleH = mode === 'clash' ? 0 : consoleHeightFor(width, height) + reserve;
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
  // Portrait battle: zoom in as far as the cars allow; the stage owns the whole screen now.
  // Before first contact the whole span stays in frame; after it `tighten` (0..1) closes in on the clash.
  // Portrait is width-bound (6.8 m between the spawn points), so the margin around the pair is kept tight:
  // the machines, the wall and the debris should fill 55-65% of the screen height, not a thin band.
  const floor = (portrait ? 3.0 : 8.2) * (1 - (portrait ? 0.12 : 0.22) * tighten);
  const spanW = Math.max(floor, spread + (portrait ? 1.7 : 3.8) - (portrait ? 0 : 0.9) * tighten);
  const z = distanceForSpan(spanW, 3.2, aspect, fov);
  // Portrait: aim higher so the rail sits in the lower third and the 4 m wall still fits above it.
  const lookY = (portrait ? 1.7 : 0.75) + lift;
  return { lookX: focusX, lookY, x: focusX, y: lookY + 0.5, z, fov };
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
