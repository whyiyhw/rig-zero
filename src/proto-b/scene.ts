import * as THREE from 'three';
import { createMatteToonMaterial, createOutlinedMesh, PALETTE, updateOutlineResolution } from '@scene/toonOutline';
import {
  DT,
  PART_SPECS,
  SLOT_IDS,
  OVERCLOCK_MAX,
  OVERCLOCK_MIN,
  SLOT_OFFSETS,
  SPAWN_X,
  snapOverclock,
  wallLayout,
  type CarSnapshot,
  type Clash,
  type ClashEvent,
  type ClashResult,
  type ClashSnapshot,
  type ClashTarget,
  type DebrisState,
  type Loadout,
  type PartId,
  type SlotId,
} from './core';
import type { ClashCue } from './audio';

// ---------------------------------------------------------------------------
// Public contracts
// ---------------------------------------------------------------------------
export interface ConveyorItem {
  readonly uid: string;
  readonly part: PartId;
}

/** Everything the stage needs to draw the assembly phase. */
export interface BuildView {
  readonly round: number;
  readonly loadout: Loadout;
  readonly target: ClashTarget;
  readonly conveyor: readonly ConveyorItem[];
  /** Round-1 tutorial: this item bounces and glows under the spotlight */
  readonly guidedUid: string | null;
  readonly overclock: number;
  readonly knobVisible: boolean;
  readonly leverLocked: boolean;
  /** Unlocked but not yet pulled: the red lever wiggles to say "pull me" */
  readonly leverWiggle: boolean;
  /** Part name labels under the conveyor items (kept off during the wordless intro) */
  readonly labelsVisible: boolean;
  /** Dim the stage and light only the guided item + the player's sockets */
  readonly spotlight: boolean;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface SceneCallbacks {
  getBuild(): BuildView;
  /** `slot` null = tap-to-install into the suggested slot */
  onInstall(uid: string, slot: SlotId | null): void;
  onLeverPull(): void;
  onOverclockChange(next: number): void;
  onUserGesture(): void;
  onAudio(cue: ClashCue, intensity?: number, step?: number): void;
  /** Sustained rocket roar: level 0..1 (0 = silence), pitch 0..1 */
  onRoar(level: number, pitch: number): void;
  onClashEvent(ev: ClashEvent, screen: ScreenPoint): void;
  onClashFrame(snapshot: ClashSnapshot): void;
  onClashDone(result: ClashResult, snapshot: ClashSnapshot): void;
}

export interface ProtoBScreenPoints {
  readonly lever: ScreenPoint;
  readonly knob: ScreenPoint | null;
  /** Conveyor items by uid */
  readonly parts: Record<string, ScreenPoint>;
  /** Player chassis sockets */
  readonly slots: Record<SlotId, ScreenPoint>;
}

export interface ClashSceneHandle {
  refreshBuild(): void;
  /** Target reading for the LED "predicted impact" board */
  setPrediction(joules: number, danger?: boolean): void;
  playClash(clash: Clash): void;
  /** Brief amber blink on every socket: "no free slot, drag onto one to replace" */
  flashSlots(): void;
  /** Camera kick (0..1) for the magnetic snap-in */
  kick(strength: number): void;
  getScreenPoints(): ProtoBScreenPoints;
  getConsoleHeight(): number;
  isPortrait(): boolean;
  /** 4:3 studio photo of the machine built from `loadout`, as a data URL */
  capturePortrait(loadout: Loadout): string;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const FOV_DEG = 30;
const CAM_DIR = new THREE.Vector3(0, 0.22, 1).normalize();
const DESK_Y = -0.35;
/** Impact freeze, then slow motion, then ease back to real time */
const HITSTOP_SEC = 0.07;
const SLOWMO_SEC = 0.28;
const SLOWMO_SCALE = 0.2;
const LEVER_ANIM_SEC = 0.95;
const WHEEL_RADIUS = 0.2;

/** High-saturation designer-toy palette for the parts */
const TOY = {
  rocketBody: 0xf4f3ee,
  rocketRed: 0xff3b30,
  rocketBlue: 0x2f6bff,
  nozzle: 0x2b2d31,
  anvilSteel: 0x3f4650,
  anvilTop: 0xb9c0ca,
  anvilBand: 0xff8a00,
  springCoil: 0xffd000,
  springHead: 0xff3b30,
  springPlate: 0x1e1f22,
  magnetBody: 0xff3b30,
  magnetTip: 0xdfe3e8,
  magnetAccent: 0x2f6bff,
  bombShell: 0x23252a,
  bombBand: 0xffd000,
  bombLamp: 0xff2e2e,
  fuse: 0xc9a06a,
  duckYellow: 0xffd60a,
  duckBeak: 0xff9500,
  lampYellow: 0xffe066,
  socket: 0x3a3d43,
  enemyShell: 0xdcd8cf,
  enemyAccent: 0xd6303f,
  tickOff: 0x2b2d31,
} as const;

const JUNK_COLORS = [0xff3b30, 0xff8a00, 0xffd000, 0x30d158, 0x00c7be, 0x2f6bff, 0xaf52de, 0xff2d55];
const ENEMY_PLATE = '#b3261e';
const PLAYER_PLATE = '#1e1f22';
const MONO = 'ui-monospace, Menlo, Consolas, monospace';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

/** Geometry cache: every pooled model instance shares its buffers. */
const geomCache = new Map<string, THREE.BufferGeometry>();
function G(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let geom = geomCache.get(key);
  if (!geom) {
    geom = make();
    geomCache.set(key, geom);
  }
  return geom;
}

function toy(geom: THREE.BufferGeometry, color: number, outline = 2.2): THREE.Mesh {
  return createOutlinedMesh(geom, color, outline);
}

const flameMats = new Map<number, THREE.MeshBasicMaterial>();
function flameMat(color: number): THREE.MeshBasicMaterial {
  let mat = flameMats.get(color);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.93, depthWrite: false });
    flameMats.set(color, mat);
  }
  return mat;
}

// ---------------------------------------------------------------------------
// Canvas textures
// ---------------------------------------------------------------------------
function makeEyesTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  for (const cx of [36, 92]) {
    ctx.beginPath();
    ctx.ellipse(cx, 34, 22, 24, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#141416';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 5, 28, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#141416';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 8, 24, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Teenage-Engineering style punch-hole grid; one tile per metre. */
function makeDotTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(30,31,34,0.14)';
  ctx.beginPath();
  ctx.arc(32, 32, 5, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

function makeGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeDecalTexture(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  let px = 40;
  ctx.font = `800 ${px}px ${MONO}`;
  while (px > 14 && ctx.measureText(text).width > 236) {
    px -= 2;
    ctx.font = `800 ${px}px ${MONO}`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

/** Billboard text; `height` is in the units of whatever scene it joins. */
function textSprite(text: string, color: string, fontPx: number, height: number): THREE.Sprite {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = `800 ${fontPx}px ${MONO}`;
  const tw = Math.ceil(ctx.measureText(text).width);
  c.width = tw + 20;
  c.height = Math.round(fontPx * 1.5);
  const ctx2 = c.getContext('2d')!;
  ctx2.font = `800 ${fontPx}px ${MONO}`;
  ctx2.textAlign = 'center';
  ctx2.textBaseline = 'middle';
  ctx2.fillStyle = color;
  ctx2.fillText(text, c.width / 2, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set((height * c.width) / c.height, height, 1);
  sprite.renderOrder = 30;
  return sprite;
}

function disposeSprite(sprite: THREE.Sprite): void {
  const mat = sprite.material as THREE.SpriteMaterial;
  mat.map?.dispose();
  mat.dispose();
  sprite.removeFromParent();
}

/** Name tag on a light rounded plate, so it stays readable over the dark belt. */
function chipSprite(text: string, height: number): THREE.Sprite {
  const fontPx = 30;
  const padX = 14;
  const c = document.createElement('canvas');
  c.getContext('2d')!.font = `800 ${fontPx}px ${MONO}`;
  c.width = Math.ceil(c.getContext('2d')!.measureText(text).width) + padX * 2;
  c.height = Math.round(fontPx * 1.5);
  const ctx = c.getContext('2d')!;
  const r = 9;
  ctx.beginPath();
  ctx.moveTo(r, 1.5);
  ctx.lineTo(c.width - r, 1.5);
  ctx.quadraticCurveTo(c.width - 1.5, 1.5, c.width - 1.5, r);
  ctx.lineTo(c.width - 1.5, c.height - r);
  ctx.quadraticCurveTo(c.width - 1.5, c.height - 1.5, c.width - r, c.height - 1.5);
  ctx.lineTo(r, c.height - 1.5);
  ctx.quadraticCurveTo(1.5, c.height - 1.5, 1.5, c.height - r);
  ctx.lineTo(1.5, r);
  ctx.quadraticCurveTo(1.5, 1.5, r, 1.5);
  ctx.closePath();
  ctx.fillStyle = '#ededeb';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#141416';
  ctx.stroke();
  ctx.font = `800 ${fontPx}px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1e1f22';
  ctx.fillText(text, c.width / 2, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set((height * c.width) / c.height, height, 1);
  sprite.renderOrder = 30;
  return sprite;
}

const LED_GLYPHS: Record<string, readonly string[]> = {
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['#####', '...#.', '..#..', '...#.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  J: ['#####', '..#..', '..#..', '..#..', '#.#..', '#.#..', '.##..'],
};

/** Dot-matrix joules readout shared by the 3D board and the portrait overlay. */
function createLedBoard(): { texture: THREE.CanvasTexture; draw(joules: number, danger: boolean): void } {
  const w = 512;
  const h = 144;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  let lastKey = '';

  const draw = (joules: number, danger: boolean): void => {
    const value = clamp(Math.round(joules), 0, 9999);
    const key = `${value}:${danger}`;
    if (key === lastKey) return;
    lastKey = key;
    ctx.fillStyle = '#121316';
    ctx.fillRect(0, 0, w, h);
    const lit = danger ? '#ff2e2e' : value >= 1800 ? '#ff5a1f' : value >= 1200 ? '#ffd000' : '#22e568';
    const cell = 14;
    const text = String(value).padStart(4, '0') + 'J';
    const x0 = w - 26 - 29 * cell;
    const y0 = 20;
    for (let glyph = 0; glyph < 5; glyph++) {
      const rows = LED_GLYPHS[text[glyph]] ?? LED_GLYPHS['0'];
      for (let r = 0; r < 7; r++) {
        for (let col = 0; col < 5; col++) {
          const on = rows[r][col] === '#';
          const cx = x0 + (glyph * 6 + col) * cell + cell / 2;
          const cy = y0 + r * cell + cell / 2;
          ctx.beginPath();
          ctx.arc(cx, cy, on ? 5.6 : 3.2, 0, Math.PI * 2);
          ctx.fillStyle = '#23252b';
          ctx.fill();
          if (on) {
            ctx.shadowColor = lit;
            ctx.shadowBlur = 9;
            ctx.fillStyle = lit;
            ctx.fill();
            ctx.shadowBlur = 0;
          }
        }
      }
    }
    const segs = 24;
    const litSegs = Math.round(clamp(joules / 3000, 0, 1) * segs);
    const segW = (w - 52) / segs;
    for (let i = 0; i < segs; i++) {
      ctx.fillStyle = i >= litSegs ? '#23252b' : i >= 18 ? '#ff2e2e' : i >= 12 ? '#ffd000' : '#22e568';
      ctx.fillRect(26 + i * segW + 2, 128, segW - 4, 8);
    }
    texture.needsUpdate = true;
  };
  draw(0, false);
  return { texture, draw };
}

// ---------------------------------------------------------------------------
// Part models: composite geometry, toon + outline, bright toy colours
// ---------------------------------------------------------------------------
export interface PartModel {
  readonly part: PartId;
  readonly group: THREE.Group;
  readonly flames: THREE.Group[];
  readonly lamp: THREE.MeshBasicMaterial | null;
}

function buildPartModel(part: PartId): PartModel {
  const group = new THREE.Group();
  const flames: THREE.Group[] = [];
  let lamp: THREE.MeshBasicMaterial | null = null;

  switch (part) {
    case 'rocket': {
      const body = toy(G('rk-body', () => new THREE.CylinderGeometry(0.125, 0.125, 0.44, 18)), TOY.rocketBody);
      body.rotation.z = Math.PI / 2;
      const nose = toy(G('rk-nose', () => new THREE.ConeGeometry(0.125, 0.2, 18)), TOY.rocketRed);
      nose.rotation.z = -Math.PI / 2;
      nose.position.x = 0.32;
      const band = toy(G('rk-band', () => new THREE.CylinderGeometry(0.134, 0.134, 0.07, 18)), TOY.rocketBlue);
      band.rotation.z = Math.PI / 2;
      band.position.x = 0.08;
      const ring = toy(G('rk-ring', () => new THREE.CylinderGeometry(0.133, 0.133, 0.03, 18)), TOY.rocketRed, 1.6);
      ring.rotation.z = Math.PI / 2;
      ring.position.x = -0.1;
      const nozzle = toy(G('rk-nozzle', () => new THREE.CylinderGeometry(0.115, 0.085, 0.1, 14)), TOY.nozzle);
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.x = -0.27;
      group.add(body, nose, band, ring, nozzle);
      for (let i = 0; i < 3; i++) {
        const pivot = new THREE.Group();
        pivot.rotation.x = (i / 3) * Math.PI * 2;
        const fin = toy(G('rk-fin', () => new THREE.BoxGeometry(0.17, 0.17, 0.026)), TOY.rocketRed, 1.8);
        fin.position.set(-0.15, 0.19, 0);
        pivot.add(fin);
        group.add(pivot);
      }
      const flame = new THREE.Group();
      flame.position.x = -0.33;
      const outer = new THREE.Mesh(G('rk-flame-o', () => new THREE.ConeGeometry(0.1, 0.46, 12)), flameMat(0xff7a1f));
      outer.rotation.z = Math.PI / 2;
      outer.position.x = -0.23;
      const inner = new THREE.Mesh(G('rk-flame-i', () => new THREE.ConeGeometry(0.055, 0.26, 10)), flameMat(0xffe066));
      inner.rotation.z = Math.PI / 2;
      inner.position.x = -0.13;
      flame.add(outer, inner);
      flame.scale.setScalar(0);
      group.add(flame);
      flames.push(flame);
      break;
    }
    case 'anvil': {
      const shape = new THREE.Shape();
      shape.moveTo(-0.3, -0.27);
      shape.lineTo(0.3, -0.27);
      shape.lineTo(0.3, -0.2);
      shape.lineTo(0.14, -0.16);
      shape.lineTo(0.1, -0.02);
      shape.lineTo(0.44, 0.05);
      shape.lineTo(0.44, 0.13);
      shape.lineTo(0.26, 0.17);
      shape.lineTo(-0.3, 0.17);
      shape.lineTo(-0.34, 0.1);
      shape.lineTo(-0.34, 0.02);
      shape.lineTo(-0.1, -0.02);
      shape.lineTo(-0.14, -0.16);
      shape.lineTo(-0.3, -0.2);
      shape.closePath();
      const geom = G('anvil-body', () => {
        const gg = new THREE.ExtrudeGeometry(shape, {
          depth: 0.26,
          bevelEnabled: true,
          bevelThickness: 0.015,
          bevelSize: 0.015,
          bevelSegments: 1,
        });
        gg.translate(0, 0, -0.13);
        return gg;
      });
      group.add(toy(geom, TOY.anvilSteel, 2.4));
      const top = toy(G('anvil-top', () => new THREE.BoxGeometry(0.5, 0.024, 0.3)), TOY.anvilTop, 1.6);
      top.position.set(-0.05, 0.185, 0);
      const band = toy(G('anvil-band', () => new THREE.BoxGeometry(0.07, 0.19, 0.3)), TOY.anvilBand, 1.6);
      band.position.set(0, -0.08, 0);
      group.add(top, band);
      break;
    }
    case 'spring': {
      const geom = G('spring-coil', () => {
        const pts: THREE.Vector3[] = [];
        const n = 90;
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          const a = t * Math.PI * 2 * 5;
          pts.push(new THREE.Vector3(-0.17 + 0.36 * t, Math.cos(a) * 0.125, Math.sin(a) * 0.125));
        }
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.027, 6, false);
      });
      group.add(toy(geom, TOY.springCoil, 1.8));
      const base = toy(G('spring-base', () => new THREE.CylinderGeometry(0.17, 0.17, 0.05, 20)), TOY.springPlate);
      base.rotation.z = Math.PI / 2;
      base.position.x = -0.22;
      const head = toy(G('spring-head', () => new THREE.CylinderGeometry(0.19, 0.19, 0.09, 22)), TOY.springHead);
      head.rotation.z = Math.PI / 2;
      head.position.x = 0.25;
      const face = toy(G('spring-face', () => new THREE.CylinderGeometry(0.2, 0.2, 0.03, 22)), 0xf4f4f0, 1.8);
      face.rotation.z = Math.PI / 2;
      face.position.x = 0.3;
      group.add(base, head, face);
      break;
    }
    case 'magnet': {
      const arc = toy(G('mag-arc', () => new THREE.TorusGeometry(0.17, 0.065, 10, 20, Math.PI)), TOY.magnetBody);
      arc.rotation.z = Math.PI / 2;
      group.add(arc);
      for (const sy of [1, -1]) {
        const leg = toy(G('mag-leg', () => new THREE.BoxGeometry(0.26, 0.13, 0.13)), TOY.magnetBody, 2);
        leg.position.set(0.12, sy * 0.17, 0);
        const tip = toy(G('mag-tip', () => new THREE.BoxGeometry(0.1, 0.15, 0.15)), TOY.magnetTip, 2);
        tip.position.set(0.3, sy * 0.17, 0);
        group.add(leg, tip);
      }
      const badge = toy(G('mag-badge', () => new THREE.BoxGeometry(0.07, 0.12, 0.15)), TOY.magnetAccent, 1.6);
      badge.position.set(-0.245, 0, 0);
      group.add(badge);
      break;
    }
    case 'bomb': {
      const shell = toy(G('bomb-shell', () => new THREE.SphereGeometry(0.21, 18, 14)), TOY.bombShell);
      const band = toy(G('bomb-band', () => new THREE.TorusGeometry(0.2, 0.028, 8, 28)), TOY.bombBand, 1.6);
      band.rotation.x = Math.PI / 2;
      const cap = toy(G('bomb-cap', () => new THREE.CylinderGeometry(0.07, 0.09, 0.07, 12)), TOY.nozzle);
      cap.position.y = 0.23;
      const fuse = toy(G('bomb-fuse', () => new THREE.CylinderGeometry(0.016, 0.016, 0.12, 6)), TOY.fuse, 1.2);
      fuse.position.set(0.03, 0.32, 0);
      fuse.rotation.z = -0.4;
      lamp = new THREE.MeshBasicMaterial({ color: TOY.bombLamp });
      const lampMesh = new THREE.Mesh(G('bomb-lamp', () => new THREE.SphereGeometry(0.05, 10, 8)), lamp);
      lampMesh.position.set(-0.05, 0.3, 0);
      group.add(shell, band, cap, fuse, lampMesh);
      break;
    }
    case 'duck_head': {
      const head = toy(G('duck-head', () => new THREE.SphereGeometry(0.21, 18, 14)), TOY.duckYellow);
      head.position.y = 0.02;
      const beak = toy(G('duck-beak', () => new THREE.SphereGeometry(0.11, 14, 10)), TOY.duckBeak, 2);
      beak.scale.set(1.5, 0.5, 0.95);
      beak.position.set(0.22, -0.05, 0);
      group.add(head, beak);
      for (const sz of [1, -1]) {
        const eye = toy(G('duck-eye', () => new THREE.SphereGeometry(0.036, 10, 8)), 0x141416, 1);
        eye.position.set(0.13, 0.11, sz * 0.105);
        const glint = new THREE.Mesh(
          G('duck-glint', () => new THREE.SphereGeometry(0.013, 6, 6)),
          new THREE.MeshBasicMaterial({ color: 0xffffff }),
        );
        glint.position.set(0.148, 0.125, sz * 0.128);
        group.add(eye, glint);
      }
      const tufts: readonly (readonly [number, number, number])[] = [
        [-0.04, 0.23, 0],
        [0.02, 0.25, 0.03],
        [-0.09, 0.24, -0.03],
      ];
      for (const [x, y, z] of tufts) {
        const tuft = toy(G('duck-tuft', () => new THREE.SphereGeometry(0.045, 8, 6)), TOY.duckYellow, 1.4);
        tuft.position.set(x, y, z);
        group.add(tuft);
      }
      break;
    }
  }
  return { part, group, flames, lamp };
}

type PartPool = Map<PartId, PartModel[]>;
/** World-scale instances (chassis sockets + flying debris) */
const worldPool: PartPool = new Map();
/** Screen-space instances for the conveyor */
const overlayPool: PartPool = new Map();

function acquirePart(pool: PartPool, part: PartId): PartModel {
  const model = pool.get(part)?.pop() ?? buildPartModel(part);
  model.group.visible = true;
  model.group.scale.setScalar(1);
  model.group.position.set(0, 0, 0);
  model.group.rotation.set(0, 0, 0);
  return model;
}

function releasePart(pool: PartPool, model: PartModel): void {
  model.group.removeFromParent();
  model.group.visible = false;
  model.flames.forEach((f) => f.scale.setScalar(0));
  let free = pool.get(model.part);
  if (!free) {
    free = [];
    pool.set(model.part, free);
  }
  free.push(model);
}

// ---------------------------------------------------------------------------
// Junk dummies for the wall
// ---------------------------------------------------------------------------
const junkPool = new Map<number, THREE.Group>();
let sharedEyes: THREE.CanvasTexture | null = null;

function buildJunk(id: number): THREE.Group {
  const group = new THREE.Group();
  group.userData.junkId = id;
  const color = JUNK_COLORS[(id * 5 + 3) % JUNK_COLORS.length];
  const lidColor = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.38).getHex();
  let depth: number;
  const kind = id % 3;
  if (kind === 0) {
    const crate = toy(G('junk-crate', () => new THREE.BoxGeometry(0.56, 0.4, 0.44)), color, 2.2);
    const lid = toy(G('junk-lid', () => new THREE.BoxGeometry(0.58, 0.06, 0.46)), lidColor, 1.8);
    lid.position.y = 0.19;
    group.add(crate, lid);
    depth = 0.22;
  } else if (kind === 1) {
    const can = toy(G('junk-can', () => new THREE.CylinderGeometry(0.21, 0.21, 0.42, 16)), color, 2.2);
    const lid = toy(G('junk-can-lid', () => new THREE.CylinderGeometry(0.215, 0.215, 0.04, 16)), lidColor, 1.6);
    lid.position.y = 0.2;
    group.add(can, lid);
    depth = 0.21;
  } else {
    group.add(toy(G('junk-ball', () => new THREE.SphereGeometry(0.25, 16, 12)), color, 2.2));
    depth = 0.25;
  }
  sharedEyes ??= makeEyesTexture();
  const eyes = new THREE.Mesh(
    G('junk-eyes', () => new THREE.PlaneGeometry(0.34, 0.17)),
    new THREE.MeshBasicMaterial({ map: sharedEyes, transparent: true }),
  );
  eyes.position.set(0, 0.03, depth + 0.006);
  group.add(eyes);
  return group;
}

function acquireJunk(id: number): THREE.Group {
  const group = junkPool.get(id) ?? buildJunk(id);
  junkPool.delete(id);
  group.visible = true;
  group.scale.setScalar(1);
  group.rotation.set(0, 0, 0);
  return group;
}

function releaseJunk(group: THREE.Group): void {
  const id = group.userData.junkId as number;
  group.removeFromParent();
  group.visible = false;
  if (!junkPool.has(id)) junkPool.set(id, group);
}

// ---------------------------------------------------------------------------
// Chassis
// ---------------------------------------------------------------------------
interface CarVisual {
  /** Position only: the HP bar and name plate hang here so they stay level */
  readonly root: THREE.Group;
  /** Pitch (nose-up rotation) about the rail contact point */
  readonly tilt: THREE.Group;
  /** Rotated 180° for the enemy so its nose points at the player */
  readonly body: THREE.Group;
  readonly slots: Record<SlotId, THREE.Group>;
  readonly markers: Record<SlotId, { lines: THREE.LineSegments; mat: THREE.LineBasicMaterial }>;
  readonly wheels: THREE.Group[];
  readonly installed: Map<SlotId, PartModel>;
  captured: PartModel[];
  readonly toonMats: THREE.MeshToonMaterial[];
  readonly decals: THREE.Mesh[];
  readonly hpGroup: THREE.Group;
  readonly hpFill: THREE.Mesh;
  readonly hpFillMat: THREE.MeshBasicMaterial;
  plate: THREE.Sprite;
  readonly pop: Record<SlotId, number>;
  wheelSpin: number;
  hitFlash: number;
  thrustFrac: number;
}

function createCarVisual(
  parent: THREE.Object3D,
  shellColor: number,
  accent: number,
  plateText: string,
  plateColor: string,
): CarVisual {
  const root = new THREE.Group();
  const tilt = new THREE.Group();
  const body = new THREE.Group();
  root.add(tilt);
  tilt.add(body);
  const toonMats: THREE.MeshToonMaterial[] = [];
  const tracked = (m: THREE.Mesh): THREE.Mesh => {
    const mat = m.material as THREE.MeshToonMaterial;
    if (mat.isMeshToonMaterial) toonMats.push(mat);
    return m;
  };

  const shell = tracked(toy(G('car-shell', () => new THREE.BoxGeometry(1.2, 0.34, 0.8)), shellColor, 2.6));
  shell.position.set(0, 0.37, 0);
  const deck = tracked(toy(G('car-deck', () => new THREE.BoxGeometry(1.02, 0.05, 0.7)), PALETTE.bodyShade, 2));
  deck.position.set(-0.04, 0.565, 0);
  const stripe = tracked(toy(G('car-stripe', () => new THREE.BoxGeometry(1.22, 0.07, 0.82)), accent, 1.6));
  stripe.position.set(0, 0.245, 0);
  const nose = tracked(toy(G('car-nose', () => new THREE.BoxGeometry(0.16, 0.3, 0.72)), PALETTE.charcoal, 2.2));
  nose.position.set(0.66, 0.36, 0);
  const rack = tracked(toy(G('car-rack', () => new THREE.BoxGeometry(0.16, 0.09, 0.6)), PALETTE.charcoal, 2));
  rack.position.set(-0.72, 0.43, 0);
  body.add(shell, deck, stripe, nose, rack);
  for (const sz of [1, -1]) {
    const light = toy(G('car-light', () => new THREE.CylinderGeometry(0.045, 0.045, 0.03, 10)), TOY.lampYellow, 1.2);
    light.rotation.z = Math.PI / 2;
    light.position.set(0.75, 0.46, sz * 0.22);
    body.add(light);
  }

  // Name decals on both flanks so the enemy (seen from its far side) reads correctly too
  const decalMat = new THREE.MeshBasicMaterial({ map: makeDecalTexture(plateText, plateColor), transparent: true });
  const decals: THREE.Mesh[] = [];
  for (const sz of [1, -1]) {
    const mesh = new THREE.Mesh(G('car-decal', () => new THREE.PlaneGeometry(0.62, 0.19)), decalMat);
    mesh.position.set(0.02, 0.37, sz * 0.406);
    if (sz < 0) mesh.rotation.y = Math.PI;
    body.add(mesh);
    decals.push(mesh);
  }

  const wheels: THREE.Group[] = [];
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * 0.42, WHEEL_RADIUS, sz * 0.43);
      const tire = tracked(toy(G('car-tire', () => new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.14, 18)), PALETTE.charcoal, 2));
      tire.rotation.x = Math.PI / 2;
      const hub = toy(G('car-hub', () => new THREE.CylinderGeometry(0.085, 0.085, 0.15, 10)), accent, 1.4);
      hub.rotation.x = Math.PI / 2;
      const spoke = toy(G('car-spoke', () => new THREE.BoxGeometry(0.14, 0.035, 0.17)), PALETTE.bodyWhite, 1);
      const spoke2 = toy(G('car-spoke', () => new THREE.BoxGeometry(0.14, 0.035, 0.17)), PALETTE.bodyWhite, 1);
      spoke2.rotation.z = Math.PI / 2;
      pivot.add(tire, hub, spoke, spoke2);
      body.add(pivot);
      wheels.push(pivot);
    }
  }

  const slots = {} as Record<SlotId, THREE.Group>;
  const markers = {} as Record<SlotId, { lines: THREE.LineSegments; mat: THREE.LineBasicMaterial }>;
  const pop = {} as Record<SlotId, number>;
  for (const slot of SLOT_IDS) {
    const [x, y] = SLOT_OFFSETS[slot];
    const anchor = new THREE.Group();
    anchor.position.set(x, y, 0);
    body.add(anchor);
    slots[slot] = anchor;
    // A visible socket plate makes empty slots read as "mount here"
    const socket = toy(G('car-socket', () => new THREE.BoxGeometry(0.36, 0.03, 0.36)), TOY.socket, 1.4);
    socket.position.y = -0.265;
    anchor.add(socket);
    const mat = new THREE.LineBasicMaterial({ color: PALETTE.ledGreen, transparent: true, opacity: 0 });
    const lines = new THREE.LineSegments(
      G('slot-box', () => new THREE.EdgesGeometry(new THREE.BoxGeometry(0.56, 0.56, 0.56))),
      mat,
    );
    const halo = new THREE.LineSegments(
      G('slot-halo', () => new THREE.EdgesGeometry(new THREE.BoxGeometry(0.64, 0.64, 0.64))),
      mat,
    );
    lines.renderOrder = 6;
    halo.renderOrder = 6;
    lines.visible = false;
    halo.visible = false;
    anchor.add(lines, halo);
    lines.userData.halo = halo;
    markers[slot] = { lines, mat };
    pop[slot] = 1;
  }

  const hpGroup = new THREE.Group();
  hpGroup.position.y = 1.5;
  hpGroup.visible = false;
  const hpFillMat = new THREE.MeshBasicMaterial({ color: PALETTE.ledGreen });
  const hpBack = new THREE.Mesh(G('hp-back', () => new THREE.PlaneGeometry(1.16, 0.13)), new THREE.MeshBasicMaterial({ color: PALETTE.charcoal }));
  const hpFill = new THREE.Mesh(G('hp-fill', () => new THREE.PlaneGeometry(1.1, 0.08)), hpFillMat);
  hpFill.position.z = 0.012;
  hpGroup.add(hpBack, hpFill);
  root.add(hpGroup);

  const plate = textSprite(plateText, plateColor, 44, 0.3);
  plate.position.y = 1.8;
  root.add(plate);

  parent.add(root);
  return {
    root,
    tilt,
    body,
    slots,
    markers,
    wheels,
    installed: new Map(),
    captured: [],
    toonMats,
    decals,
    hpGroup,
    hpFill,
    hpFillMat,
    plate,
    pop,
    wheelSpin: 0,
    hitFlash: 0,
    thrustFrac: 0,
  };
}

function carSetParts(cv: CarVisual, parts: Partial<Record<SlotId, PartId>>): void {
  for (const slot of SLOT_IDS) {
    const want = parts[slot];
    const cur = cv.installed.get(slot);
    if (cur && cur.part === want) continue;
    if (cur) {
      releasePart(worldPool, cur);
      cv.installed.delete(slot);
    }
    if (want) {
      const model = acquirePart(worldPool, want);
      cv.slots[slot].add(model.group);
      cv.installed.set(slot, model);
      cv.pop[slot] = 0;
    }
  }
}

function carSetCaptured(cv: CarVisual, captured: readonly PartId[]): void {
  if (cv.captured.length === captured.length && cv.captured.every((m, i) => m.part === captured[i])) return;
  cv.captured.forEach((m) => releasePart(worldPool, m));
  cv.captured = [];
  // Trophies ripped off the opponent get stacked on the roof behind the core socket
  captured.forEach((part, i) => {
    const model = acquirePart(worldPool, part);
    model.group.scale.setScalar(0.7);
    model.group.position.set(0.26 - i * 0.06, 1.12 + i * 0.2, 0.02 * i);
    model.group.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.3;
    cv.body.add(model.group);
    cv.captured.push(model);
  });
}

/** Swaps the floating name plate and both flank decals (the enemy changes every round). */
function carSetName(cv: CarVisual, text: string, color: string): void {
  if (cv.plate.userData.text === text) return;
  cv.plate.userData.text = text;
  const next = textSprite(text, color, 44, 0.3);
  next.position.copy(cv.plate.position);
  cv.root.add(next);
  disposeSprite(cv.plate);
  cv.plate = next;
  const mat = cv.decals[0]?.material as THREE.MeshBasicMaterial | undefined;
  if (mat) {
    mat.map?.dispose();
    mat.map = makeDecalTexture(text, color);
    mat.needsUpdate = true;
  }
}

/** Shared per-frame life: wheel spin, pop-in, flames, lamps, hit flash. */
function carAnimate(cv: CarVisual, dt: number, pilot: boolean): void {
  for (const w of cv.wheels) w.rotation.z = cv.wheelSpin;
  const flicker = 0.82 + 0.18 * Math.sin(performance.now() * 0.06) * Math.sin(performance.now() * 0.013);
  for (const [slot, model] of cv.installed) {
    if (cv.pop[slot] < 1) {
      cv.pop[slot] = Math.min(1, cv.pop[slot] + dt * 5);
      model.group.scale.setScalar(Math.max(0.05, easeOutBack(cv.pop[slot])));
    }
    for (const f of model.flames) {
      // Pilot light while parked, full plume while the engine is pushing
      const len = pilot ? 0.1 + 0.03 * Math.sin(performance.now() * 0.02) : cv.thrustFrac * flicker;
      f.scale.set(Math.max(0.001, len), 0.4 + 0.6 * Math.min(1, len * 1.6), 0.4 + 0.6 * Math.min(1, len * 1.6));
      f.visible = len > 0.01;
    }
    if (model.lamp) model.lamp.color.setHex(Math.sin(performance.now() * 0.012) > 0 ? TOY.bombLamp : 0x5a1a1a);
  }
  const flash = cv.hitFlash;
  cv.hitFlash = Math.max(0, cv.hitFlash - dt * 3.5);
  cv.body.scale.setScalar(1 + 0.1 * flash);
  for (const m of cv.toonMats) m.emissive.setScalar(flash * 0.55);
}

// ---------------------------------------------------------------------------
// Sparks + shockwave rings
// ---------------------------------------------------------------------------
class SparkPool {
  readonly points: THREE.Points;
  private readonly n: number;
  private alive = 0;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly col: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;

  constructor(n: number) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.col = new Float32Array(n * 3);
    const geom = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3);
    this.colAttr = new THREE.BufferAttribute(this.col, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', this.posAttr);
    geom.setAttribute('color', this.colAttr);
    geom.setDrawRange(0, 0);
    const mat = new THREE.PointsMaterial({
      size: 0.11,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geom, mat);
    this.points.frustumCulled = false;
  }

  burst(x: number, y: number, z: number, count: number, speed: number, colorA: number, colorB: number, up = 1): void {
    const a = new THREE.Color(colorA);
    const b = new THREE.Color(colorB);
    for (let k = 0; k < count && this.alive < this.n; k++) {
      const i = this.alive++;
      const ang = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.65);
      this.pos[i * 3] = x;
      this.pos[i * 3 + 1] = y;
      this.pos[i * 3 + 2] = z;
      this.vel[i * 3] = Math.cos(ang) * v;
      this.vel[i * 3 + 1] = Math.sin(ang) * v * 0.8 * up + speed * 0.35;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * speed * 0.7;
      this.life[i] = 0.35 + Math.random() * 0.5;
      const c = a.clone().lerp(b, Math.random());
      this.col[i * 3] = c.r;
      this.col[i * 3 + 1] = c.g;
      this.col[i * 3 + 2] = c.b;
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.points.geometry.setDrawRange(0, this.alive);
  }

  update(dt: number): void {
    if (this.alive === 0) return;
    let i = 0;
    while (i < this.alive) {
      this.life[i] -= dt;
      if (this.life[i] <= 0 || this.pos[i * 3 + 1] < DESK_Y - 1) {
        const last = --this.alive;
        for (let k = 0; k < 3; k++) {
          this.pos[i * 3 + k] = this.pos[last * 3 + k];
          this.vel[i * 3 + k] = this.vel[last * 3 + k];
          this.col[i * 3 + k] = this.col[last * 3 + k];
        }
        this.life[i] = this.life[last];
        continue;
      }
      this.vel[i * 3 + 1] -= 14 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      i++;
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.points.geometry.setDrawRange(0, this.alive);
  }

  clear(): void {
    this.alive = 0;
    this.points.geometry.setDrawRange(0, 0);
  }
}

interface Ring {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshBasicMaterial;
  maxScale: number;
  life: number;
  duration: number;
}

// ---------------------------------------------------------------------------
// Screen-space console layout (1 unit = 1 design pixel at scale 1)
// ---------------------------------------------------------------------------
const BELT_W = 442;
const BELT_H = 46;

interface ConsoleLayout {
  readonly w: number;
  readonly h: number;
  readonly s: number;
  readonly deckH: number;
  /** Portrait phones: belt row above a knob + readout + lever row, all on the deck */
  readonly stacked: boolean;
  readonly band: number;
  readonly beltY: number;
  readonly itemGap: number;
  readonly itemPx: number;
  readonly knobX: number;
  readonly knobY: number;
  readonly leverX: number;
  readonly leverY: number;
}

function computeLayout(w: number, h: number): ConsoleLayout {
  const stacked = w / h < 1.05;
  const s = stacked ? clamp(w / 520, 0.72, 1.05) : clamp(Math.min(w / 900, h / 640), 0.72, 1.15);
  const deckH = (stacked ? 252 : 136) * s;
  return {
    w,
    h,
    s,
    deckH,
    stacked,
    band: deckH / h,
    beltY: stacked ? 159 * s : deckH * 0.52,
    itemGap: (stacked ? 118 : 126) * s,
    itemPx: (stacked ? 64 : 68) * s,
    knobX: (stacked ? 64 : 98) * s,
    knobY: 68 * s,
    leverX: w - (stacked ? 78 : 98) * s,
    leverY: (stacked ? 8 : 24) * s,
  };
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
interface ItemVisual {
  uid: string;
  part: PartId;
  model: PartModel;
  hit: THREE.Mesh;
  label: THREE.Sprite | null;
  slide: number;
  bob: number;
  dragging: boolean;
}

interface DebrisVisual {
  group: THREE.Group;
  part: PartModel | null;
}

type Drag =
  | { kind: 'item'; uid: string; pointerId: number; startX: number; startY: number; startTime: number; hover: SlotId | null }
  | { kind: 'knob'; pointerId: number; lastX: number; lastY: number };

interface Framing {
  cx: number;
  cy: number;
  /** Visible world width at the rail plane */
  width: number;
}

export function createClashScene(
  canvas: HTMLCanvasElement,
  callbacks: SceneCallbacks,
  testMode: boolean,
): ClashSceneHandle {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !testMode, powerPreference: 'high-performance' });
  const pixelRatio = (): number => (testMode ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.setPixelRatio(pixelRatio());
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.autoClear = false;

  // ---- world ---------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd9d9d4);
  const camera = new THREE.PerspectiveCamera(FOV_DEG, 16 / 9, 0.5, 220);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8b8b2, 1.15));
  const key = new THREE.DirectionalLight(0xfffdf8, 1.5);
  key.position.set(4.5, 10, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(testMode ? 1024 : 2048, testMode ? 1024 : 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 40;
  key.shadow.camera.left = -9;
  key.shadow.camera.right = 9;
  key.shadow.camera.top = 8;
  key.shadow.camera.bottom = -6;
  key.shadow.bias = -0.0005;
  scene.add(key);

  // Desk + punch-hole backdrop: the matte Teenage Engineering test bench
  const desk = new THREE.Mesh(G('desk', () => new THREE.PlaneGeometry(180, 140)), createMatteToonMaterial(PALETTE.deskSurface));
  desk.rotation.x = -Math.PI / 2;
  desk.position.y = DESK_Y;
  desk.receiveShadow = true;
  scene.add(desk);

  const backdrop = new THREE.Mesh(
    G('backdrop', () => new THREE.PlaneGeometry(140, 100)),
    new THREE.MeshToonMaterial({ color: 0xe6e6e1, map: makeDotTexture(280, 200) }),
  );
  backdrop.position.set(0, 22, -2.6);
  scene.add(backdrop);

  for (const sx of [1, -1]) {
    const column = toy(G('gantry-col', () => new THREE.BoxGeometry(0.4, 4.9, 0.4)), PALETTE.bodyWhite, 2.4);
    column.position.set(sx * 6.35, 1.75, -2.3);
    const strip = toy(G('gantry-strip', () => new THREE.BoxGeometry(0.1, 3.6, 0.08)), PALETTE.safetyOrange, 1.4);
    strip.position.set(sx * 6.35, 1.75, -2.06);
    scene.add(column, strip);
  }
  const beam = toy(G('gantry-beam', () => new THREE.BoxGeometry(13.1, 0.4, 0.4)), PALETTE.bodyWhite, 2.4);
  beam.position.set(0, 4.4, -2.3);
  scene.add(beam);

  // LED "predicted impact" board hanging from the beam
  const led = createLedBoard();
  const ledMat = new THREE.MeshBasicMaterial({ map: led.texture });
  const ledBezel = toy(G('led-bezel', () => new THREE.BoxGeometry(3.7, 1.14, 0.1)), PALETTE.charcoal, 2.2);
  ledBezel.position.set(0, 3.4, -2.36);
  const ledMesh = new THREE.Mesh(G('led-panel', () => new THREE.PlaneGeometry(3.46, 0.92)), ledMat);
  ledMesh.position.set(0, 3.4, -2.3);
  const readyLampMat = new THREE.MeshBasicMaterial({ color: 0x3a3d43 });
  const readyLamp = new THREE.Mesh(G('ready-lamp', () => new THREE.SphereGeometry(0.08, 12, 10)), readyLampMat);
  readyLamp.position.set(2.05, 3.4, -2.3);
  scene.add(ledBezel, ledMesh, readyLamp);

  // Single rail bed
  const bed = toy(G('bed', () => new THREE.BoxGeometry(11.8, 0.35, 1.5)), PALETTE.bodyWhite, 2.6);
  bed.position.set(0, -0.175, 0);
  const lane = new THREE.Mesh(G('lane', () => new THREE.BoxGeometry(11.6, 0.012, 1.2)), createMatteToonMaterial(0x2a2c30));
  lane.position.y = 0.006;
  const guide = new THREE.Mesh(G('guide', () => new THREE.BoxGeometry(11.6, 0.035, 0.1)), createMatteToonMaterial(PALETTE.safetyOrange));
  guide.position.y = 0.02;
  scene.add(bed, lane, guide);
  for (let i = 0; i < 19; i++) {
    const tie = new THREE.Mesh(G('tie', () => new THREE.BoxGeometry(0.1, 0.014, 1.14)), createMatteToonMaterial(PALETTE.bodyShade));
    tie.position.set(-5.22 + i * 0.58, 0.014, 0);
    scene.add(tie);
  }
  for (const sx of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      const hazard = new THREE.Mesh(
        G('hazard', () => new THREE.BoxGeometry(0.15, 0.016, 1.2)),
        createMatteToonMaterial(i % 2 === 0 ? PALETTE.calibYellow : PALETTE.charcoal),
      );
      hazard.position.set(sx * (5.24 + i * 0.16), 0.018, 0);
      scene.add(hazard);
    }
  }

  // Machines, wall, debris
  const player = createCarVisual(scene, PALETTE.bodyWhite, PALETTE.safetyOrange, 'UNIT-0', PLAYER_PLATE);
  const enemy = createCarVisual(scene, TOY.enemyShell, TOY.enemyAccent, '@GHOST', ENEMY_PLATE);
  const wallGroup = new THREE.Group();
  scene.add(wallGroup);
  const wall: (THREE.Group | null)[] = [];
  const debris = new Map<number, DebrisVisual>();

  const sparks = new SparkPool(360);
  scene.add(sparks.points);

  const rings: Ring[] = [];
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(G('ring', () => new THREE.RingGeometry(0.4, 0.5, 40)), mat);
    mesh.visible = false;
    scene.add(mesh);
    rings.push({ mesh, mat, maxScale: 5, life: 0, duration: 0.3 });
  }
  const spawnRing = (x: number, y: number, z: number, color: number, maxScale: number, duration: number): void => {
    const ring = rings.reduce((a, b) => (a.life <= 0 ? a : b.life < a.life ? b : a));
    ring.mat.color.setHex(color);
    ring.maxScale = maxScale;
    ring.duration = duration;
    ring.life = duration;
    ring.mesh.position.set(x, y, z);
    ring.mesh.visible = true;
  };

  // ---- console (screen-space overlay) --------------------------------------
  const consoleScene = new THREE.Scene();
  // Parked well in front of the deck so pointer rays START outside every hit proxy
  // (a ray starting inside a sphere only meets back faces, which get culled)
  const consoleCamera = new THREE.OrthographicCamera(0, 1280, 720, 0, 0.1, 500);
  consoleCamera.position.set(0, 0, 200);
  const consoleRoot = new THREE.Group();
  consoleScene.add(consoleRoot);
  consoleScene.add(new THREE.HemisphereLight(0xffffff, 0xa8a8a2, 1.4));
  const consoleKey = new THREE.DirectionalLight(0xffffff, 1.5);
  consoleKey.position.set(-0.35, 0.7, 1);
  consoleScene.add(consoleKey);

  const deckMesh = new THREE.Mesh(G('deck', () => new THREE.BoxGeometry(1, 1, 4)), createMatteToonMaterial(PALETTE.bodyWhite));
  const deckEdge = new THREE.Mesh(G('deck-edge', () => new THREE.BoxGeometry(1, 2.4, 2.4)), new THREE.MeshBasicMaterial({ color: PALETTE.charcoal }));
  consoleRoot.add(deckMesh, deckEdge);

  // Conveyor belt
  const beltGroup = new THREE.Group();
  consoleRoot.add(beltGroup);
  const beltBase = toy(G('belt', () => new THREE.BoxGeometry(BELT_W, BELT_H, 8)), PALETTE.charcoal, 2.4);
  beltGroup.add(beltBase);
  for (const sx of [1, -1]) {
    const roller = toy(G('roller', () => new THREE.CylinderGeometry(27, 27, 44, 18)), PALETTE.bodyShade, 2.2);
    roller.rotation.x = Math.PI / 2;
    roller.position.x = sx * (BELT_W / 2);
    beltGroup.add(roller);
  }
  const beltDashes: THREE.Mesh[] = [];
  for (let i = 0; i < 16; i++) {
    const dash = new THREE.Mesh(G('dash', () => new THREE.BoxGeometry(20, 3, 1.5)), new THREE.MeshBasicMaterial({ color: 0x5a5d63 }));
    beltGroup.add(dash);
    beltDashes.push(dash);
  }
  const glowTexture = makeGlowTexture();
  const guidedGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture, color: 0xffd000, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  guidedGlow.visible = false;
  consoleRoot.add(guidedGlow);

  // Red launch lever
  const leverGroup = new THREE.Group();
  consoleRoot.add(leverGroup);
  const leverBase = toy(G('lever-base', () => new THREE.BoxGeometry(66, 14, 46)), PALETTE.charcoal, 2.2);
  leverBase.position.set(0, 7, -8);
  const leverPivot = new THREE.Group();
  leverPivot.position.set(0, 12, 0);
  const leverShaft = toy(G('lever-shaft', () => new THREE.CylinderGeometry(5, 6, 80, 10)), PALETTE.bodyShade, 2);
  leverShaft.position.y = 40;
  const leverKnob = toy(G('lever-knob', () => new THREE.SphereGeometry(19, 20, 16)), PALETTE.ledRed, 2.6);
  leverKnob.position.y = 86;
  const leverKnobMat = leverKnob.material as THREE.MeshToonMaterial;
  const leverHit = new THREE.Mesh(G('lever-hit', () => new THREE.SphereGeometry(48, 10, 8)), new THREE.MeshBasicMaterial({ visible: false }));
  leverHit.position.y = 80;
  leverHit.userData.kind = 'lever';
  leverPivot.add(leverShaft, leverKnob, leverHit);
  leverGroup.add(leverBase, leverPivot);

  // Overclock knob with heat-gauge arc
  const knobGroup = new THREE.Group();
  consoleRoot.add(knobGroup);
  const tickAngle = (value: number): number => Math.PI * ((value - 1) * 1.5 - 0.75);
  const zoneRing = (v0: number, v1: number, color: number): THREE.Mesh => {
    const a0 = tickAngle(v0);
    const a1 = tickAngle(v1);
    const mesh = new THREE.Mesh(G(`zone-${v0}`, () => new THREE.RingGeometry(35, 41, 24, 1, Math.PI / 2 - a1, a1 - a0)), new THREE.MeshBasicMaterial({ color }));
    mesh.position.z = -1;
    return mesh;
  };
  knobGroup.add(zoneRing(1, 1.2, 0x1f7a44), zoneRing(1.2, 1.4, 0x8a7212), zoneRing(1.4, 2, 0x8a2424));
  const knobTicks: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i <= 20; i++) {
    const a = tickAngle(1 + i * 0.05);
    const mat = new THREE.MeshBasicMaterial({ color: TOY.tickOff });
    const tick = new THREE.Mesh(G('knob-tick', () => new THREE.BoxGeometry(4, 10, 2)), mat);
    tick.position.set(Math.sin(a) * 47, Math.cos(a) * 47, 1);
    tick.rotation.z = -a;
    knobGroup.add(tick);
    knobTicks.push(mat);
  }
  const knobBody = toy(G('knob-body', () => new THREE.CylinderGeometry(30, 30, 18, 26)), PALETTE.charcoal, 2.4);
  knobBody.rotation.x = Math.PI / 2;
  const knobCap = toy(G('knob-cap', () => new THREE.CylinderGeometry(23, 23, 4, 26)), 0x3a3d43, 1.6);
  knobCap.rotation.x = Math.PI / 2;
  knobCap.position.z = 10;
  const knobNeedle = new THREE.Group();
  knobNeedle.position.z = 13;
  const needle = toy(G('knob-needle', () => new THREE.BoxGeometry(4, 17, 3)), 0xf2f2ee, 1.2);
  needle.position.y = 11;
  knobNeedle.add(needle);
  const knobHit = new THREE.Mesh(G('knob-hit', () => new THREE.CircleGeometry(54, 20)), new THREE.MeshBasicMaterial({ visible: false }));
  knobHit.position.z = 6;
  knobHit.userData.kind = 'knob';
  knobGroup.add(knobBody, knobCap, knobNeedle, knobHit);
  let knobLabel: THREE.Sprite | null = null;

  const overlayLed = new THREE.Mesh(G('overlay-led', () => new THREE.PlaneGeometry(236, 66)), ledMat);
  consoleRoot.add(overlayLed);

  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
  const flashQuad = new THREE.Mesh(G('quad', () => new THREE.PlaneGeometry(1, 1)), flashMat);
  flashQuad.renderOrder = 900;
  consoleScene.add(flashQuad);

  // Spotlight mask: dark everywhere except two round holes (guided item + the chassis)
  const spotMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uSpotA: { value: new THREE.Vector2(-1, -1) },
      uSpotB: { value: new THREE.Vector2(-1, -1) },
      uRadiusA: { value: 0 },
      uRadiusB: { value: 0 },
      uDark: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec2 uResolution;
      uniform vec2 uSpotA;
      uniform vec2 uSpotB;
      uniform float uRadiusA;
      uniform float uRadiusB;
      uniform float uDark;
      varying vec2 vUv;
      void main() {
        vec2 px = vUv * uResolution;
        float a = length(px - uSpotA) / max(uRadiusA, 1.0);
        float b = length(px - uSpotB) / max(uRadiusB, 1.0);
        float lit = max(smoothstep(1.0, 0.3, a), smoothstep(1.0, 0.3, b));
        gl_FragColor = vec4(0.02, 0.025, 0.03, uDark * (1.0 - lit));
      }
    `,
  });
  const spotQuad = new THREE.Mesh(G('quad', () => new THREE.PlaneGeometry(1, 1)), spotMat);
  spotQuad.renderOrder = 950;
  consoleScene.add(spotQuad);

  // ---- layout + camera -----------------------------------------------------
  let layout = computeLayout(1280, 720);
  let vw = 1280;
  let vh = 720;

  const applyLayout = (): void => {
    const w = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.round(canvas.clientHeight || window.innerHeight));
    layout = computeLayout(w, h);
    vw = w;
    vh = h;
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    consoleCamera.right = w;
    consoleCamera.top = h;
    consoleCamera.updateProjectionMatrix();
    const s = layout.s;
    consoleRoot.scale.set(s, s, 1);
    const wLocal = w / s;
    const deckDesign = layout.deckH / s;
    deckMesh.scale.set(wLocal, deckDesign, 1);
    deckMesh.position.set(wLocal / 2, deckDesign / 2, -8);
    deckEdge.scale.set(wLocal, 1, 1);
    deckEdge.position.set(wLocal / 2, deckDesign, -7);
    beltGroup.position.set(wLocal / 2, layout.beltY / s - BELT_H / 2 - 8, -3);
    leverGroup.position.set(layout.leverX / s, layout.leverY / s, 2);
    knobGroup.position.set(layout.knobX / s, layout.knobY / s, 2);
    // Portrait keeps the joule readout between the knob and the lever; the 3D board
    // hanging from the gantry would only be cropped by the narrow view
    overlayLed.position.set(wLocal / 2, 64, -2);
    overlayLed.scale.setScalar(0.8);
    overlayLed.visible = layout.stacked;
    ledBezel.visible = ledMesh.visible = readyLamp.visible = !layout.stacked;
    flashQuad.scale.set(w, h, 1);
    flashQuad.position.set(w / 2, h / 2, 40);
    spotQuad.scale.set(w, h, 1);
    spotQuad.position.set(w / 2, h / 2, 50);
    spotMat.uniforms.uResolution.value.set(w, h);
    updateOutlineResolution(w * s, h * s);
  };
  applyLayout();

  const project = (x: number, y: number, z: number): ScreenPoint => {
    const p = new THREE.Vector3(x, y, z).project(camera);
    const r = canvas.getBoundingClientRect();
    return { x: r.left + (p.x * 0.5 + 0.5) * r.width, y: r.top + (-p.y * 0.5 + 0.5) * r.height };
  };
  const overlayPoint = (x: number, y: number): ScreenPoint => {
    const r = canvas.getBoundingClientRect();
    return { x: r.left + x * layout.s, y: r.top + (r.height - y * layout.s) };
  };

  // ---- state ---------------------------------------------------------------
  let mode: 'build' | 'clash' = 'build';
  let build: BuildView = callbacks.getBuild();
  let clash: Clash | null = null;
  let doneReported = false;
  let simAcc = 0;
  let hitstop = 0;
  let slowmo = 0;
  let slowmoEase = 1;
  let firstImpact = true;
  let focusTrack = 0;
  let focusAnchor = 0;
  let focusY = 0.5;
  let focusT = 0;
  let trauma = 0;
  let flashT = 0;
  let slotFlash = 0;
  let leverT = 0;
  let leverShake = 0;
  let leverWiggle = false;
  let leverLocked = true;
  let spotDark = 0;
  let spotDarkTarget = 0;
  let ledShown = 0;
  let ledTarget = 0;
  let ledDanger = false;
  let beltScroll = 0;
  let timeSec = 0;
  let knobRaw = 1;
  let knobValue = 1;
  let prevTime = performance.now();
  let rafId = 0;
  const framing: Framing = { cx: 0, cy: 1.4, width: 14 };

  const items = new Map<string, ItemVisual>();
  let drag: Drag | null = null;
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  const addTrauma = (amount: number): void => {
    trauma = Math.min(1, trauma + amount);
  };

  // ---- debris / wall helpers ----------------------------------------------
  const spawnDebrisVisual = (d: DebrisState): DebrisVisual => {
    if (d.kind === 'part' && d.part) {
      const model = acquirePart(worldPool, d.part);
      scene.add(model.group);
      return { group: model.group, part: model };
    }
    const group = acquireJunk(d.variant);
    scene.add(group);
    return { group, part: null };
  };

  const clearDebris = (): void => {
    for (const vis of debris.values()) {
      if (vis.part) releasePart(worldPool, vis.part);
      else releaseJunk(vis.group);
    }
    debris.clear();
  };

  const layoutWall = (): void => {
    for (const b of wallLayout()) {
      const group = wall[b.id] ?? acquireJunk(b.id);
      group.userData.junkId = b.id;
      group.visible = true;
      group.position.set(b.x, b.y, 0);
      group.rotation.set(0, 0, 0);
      if (group.parent !== wallGroup) wallGroup.add(group);
      wall[b.id] = group;
    }
  };

  // ---- console sync --------------------------------------------------------
  /** Offers withdrawn after a pick (rounds 2-5 are 3-pick-1) shrink away instead of vanishing */
  const leaving = new Map<string, { model: PartModel; t: number }>();

  const syncConveyor = (): boolean => {
    const keep = new Set(build.conveyor.map((i) => i.uid));
    for (const [uid, it] of items) {
      if (keep.has(uid)) continue;
      it.hit.removeFromParent();
      if (it.label) disposeSprite(it.label);
      if (testMode) releasePart(overlayPool, it.model);
      else {
        // Same uid re-offered while an earlier copy is still shrinking: retire that one first
        const stale = leaving.get(uid);
        if (stale) releasePart(overlayPool, stale.model);
        leaving.set(uid, { model: it.model, t: 0 });
      }
      items.delete(uid);
    }
    let added = false;
    for (const item of build.conveyor) {
      let it = items.get(item.uid);
      if (!it) {
        const model = acquirePart(overlayPool, item.part);
        model.flames.forEach((f) => {
          f.scale.setScalar(0);
          f.visible = false;
        });
        // Proxy lives inside the scaled model group: 0.5 model units ~= a 43px grab radius on the belt
        const hit = new THREE.Mesh(G('item-hit', () => new THREE.SphereGeometry(0.5, 8, 6)), new THREE.MeshBasicMaterial({ visible: false }));
        hit.userData.kind = 'item';
        model.group.add(hit);
        consoleRoot.add(model.group);
        // Test mode parks items on the belt at once: screen points read by a smoke test must be
        // hittable the same frame they are sampled (the glide-in is up to 1900 px/s at its start)
        it = {
          uid: item.uid,
          part: item.part,
          model,
          hit,
          label: null,
          slide: testMode ? 1 : 0,
          bob: Math.random() * 6.28,
          dragging: false,
        };
        items.set(item.uid, it);
        added = true;
      }
      // Pooled models are recycled between parts, so re-stamp the hit proxy every sync
      it.part = item.part;
      it.hit.userData.uid = item.uid;
      // Name tags live in console space (the model group is scaled ~87x) and track the belt slot
      if (build.labelsVisible && !it.label) {
        it.label = chipSprite(PART_SPECS[it.part].label, 22);
        consoleRoot.add(it.label);
      } else if (!build.labelsVisible && it.label) {
        disposeSprite(it.label);
        it.label = null;
      }
    }
    return added;
  };

  const setKnob = (value: number): void => {
    knobRaw = value;
    knobValue = value;
    knobNeedle.rotation.z = -tickAngle(value);
    for (let i = 0; i <= 20; i++) {
      const v = 1 + i * 0.05;
      const lit = v <= value + 1e-6;
      knobTicks[i].color.setHex(lit ? (v > 1.4 ? PALETTE.ledRed : v > 1.2 ? PALETTE.calibYellow : PALETTE.ledGreen) : TOY.tickOff);
    }
    const text = `${value.toFixed(2)}x`;
    if (knobLabel?.userData.text !== text) {
      if (knobLabel) disposeSprite(knobLabel);
      knobLabel = textSprite(text, PLAYER_PLATE, 34, 30);
      knobLabel.userData.text = text;
      knobLabel.position.set(0, -52, 8);
      knobGroup.add(knobLabel);
    }
  };

  // ---- build phase ---------------------------------------------------------
  const refreshBuild = (): void => {
    build = callbacks.getBuild();
    mode = 'build';
    clash = null;
    doneReported = false;
    simAcc = 0;
    hitstop = 0;
    slowmo = 0;
    slowmoEase = 1;
    firstImpact = true;
    focusT = 0;
    trauma = 0;
    flashT = 0;
    callbacks.onRoar(0, 0);
    clearDebris();
    sparks.clear();
    rings.forEach((r) => {
      r.life = 0;
      r.mesh.visible = false;
    });

    player.root.position.set(-SPAWN_X, 0, 0);
    player.tilt.rotation.set(0, 0, 0);
    player.body.rotation.y = 0;
    player.body.scale.setScalar(1);
    player.hitFlash = 0;
    player.thrustFrac = 0;
    player.hpGroup.visible = false;
    enemy.hpGroup.visible = false;
    carSetParts(player, build.loadout);
    carSetCaptured(player, []);

    const ghost = build.target.kind === 'ghost' ? build.target : null;
    enemy.root.visible = ghost !== null;
    wallGroup.visible = build.target.kind === 'wall';
    if (ghost) {
      enemy.root.position.set(SPAWN_X, 0, 0);
      enemy.tilt.rotation.set(0, 0, 0);
      enemy.body.rotation.y = Math.PI;
      enemy.body.scale.setScalar(1);
      enemy.hitFlash = 0;
      enemy.thrustFrac = 0;
      carSetParts(enemy, ghost.loadout);
      carSetCaptured(enemy, []);
      carSetName(enemy, ghost.name, ENEMY_PLATE);
    }
    if (wallGroup.visible) layoutWall();

    const added = syncConveyor();
    knobGroup.visible = build.knobVisible;
    setKnob(build.overclock);
    leverLocked = build.leverLocked;
    leverWiggle = build.leverWiggle;
    leverT = 0;
    spotDarkTarget = build.spotlight ? 0.8 : 0;
    ledDanger = false;
    if (added) callbacks.onAudio('offer');
  };

  const setPrediction = (joules: number, danger = false): void => {
    ledTarget = Math.max(0, joules);
    ledDanger = danger;
  };

  const flashSlots = (): void => {
    slotFlash = 0.6;
  };

  // ---- clash playback ------------------------------------------------------
  const impactFocus = (x: number, y: number, force: boolean): void => {
    if (!firstImpact && !force) return;
    firstImpact = false;
    hitstop = HITSTOP_SEC;
    slowmo = SLOWMO_SEC;
    slowmoEase = 0;
    focusTrack = x;
    focusAnchor = x;
    focusY = y;
    focusT = HITSTOP_SEC + SLOWMO_SEC + 0.12;
  };

  const carScreen = (side: 'player' | 'enemy'): ScreenPoint => {
    const cv = side === 'player' ? player : enemy;
    return project(cv.root.position.x, cv.root.position.y + 0.8, 0);
  };

  const onSimEvent = (ev: ClashEvent): void => {
    let screen: ScreenPoint = { x: vw / 2, y: vh / 2 };
    switch (ev.type) {
      case 'hit': {
        screen = project(ev.x, ev.y, 0.4);
        sparks.burst(ev.x, ev.y, 0.4, 48, 9, 0xffd000, 0xff5a1f);
        spawnRing(ev.x, ev.y, 0.5, 0xffffff, 6, 0.34);
        addTrauma(0.5 + Math.min(0.45, ev.joules / 2600));
        flashT = Math.max(flashT, ev.crit ? 0.5 : 0.34);
        impactFocus(ev.x, ev.y, ev.joules >= 1500 || ev.crit);
        break;
      }
      case 'wall_break': {
        screen = project(ev.x, ev.y, 0.3);
        sparks.burst(ev.x, ev.y, 0.2, ev.cause === 'topple' ? 8 : 18, 5.5, 0xffffff, 0xffd000);
        addTrauma(ev.cause === 'topple' ? 0.1 : 0.34);
        if (firstImpact) {
          flashT = Math.max(flashT, 0.34);
          impactFocus(ev.x, ev.y, false);
        }
        const g = wall[ev.index];
        if (g) {
          wall[ev.index] = null;
          releaseJunk(g);
        }
        break;
      }
      case 'break': {
        screen = carScreen(ev.car);
        const cv = ev.car === 'player' ? player : enemy;
        sparks.burst(cv.root.position.x, 1, 0.3, 14, 5, 0xffffff, 0xffd000);
        addTrauma(0.22);
        break;
      }
      case 'shakeoff': {
        screen = carScreen(ev.car);
        const cv = ev.car === 'player' ? player : enemy;
        sparks.burst(cv.root.position.x, 1, 0.3, 16, 5, 0xff8a00, 0xffd000);
        addTrauma(0.3);
        break;
      }
      case 'second_slam': {
        screen = project(ev.x, 0.2, 0.4);
        sparks.burst(ev.x, 0.2, 0.3, 28, 7, 0xd8d8d4, 0xffffff);
        spawnRing(ev.x, 0.15, 0.5, 0xffd000, 4.5, 0.3);
        addTrauma(0.62);
        break;
      }
      case 'bomb_blast': {
        screen = project(ev.x, ev.y, 0.4);
        sparks.burst(ev.x, ev.y, 0.5, 70, 12, 0xffd000, 0xff3b30);
        spawnRing(ev.x, ev.y, 0.6, 0xffd000, 9, 0.42);
        spawnRing(ev.x, ev.y, 0.7, 0xffffff, 6, 0.3);
        addTrauma(0.95);
        flashT = 0.8;
        impactFocus(ev.x, ev.y, true);
        break;
      }
      case 'magnet_yank': {
        screen = project(ev.x, ev.y, 0.4);
        sparks.burst(ev.x, ev.y, 0.4, 20, 6, 0x2f6bff, 0xffffff);
        spawnRing(ev.x, ev.y, 0.5, 0x2f6bff, 3, 0.26);
        addTrauma(0.2);
        break;
      }
      case 'out_of_bounds':
        screen = carScreen(ev.car);
        addTrauma(0.6);
        break;
      case 'core_destroyed':
        screen = carScreen(ev.car);
        addTrauma(0.8);
        flashT = 0.6;
        break;
      case 'end':
        screen = { x: vw / 2, y: vh * 0.3 };
        break;
    }
    callbacks.onClashEvent(ev, screen);
  };

  const carSync = (cv: CarVisual, snap: CarSnapshot, dt: number): void => {
    cv.root.position.set(snap.x, snap.y, 0);
    // Pitch is nose-up in each machine's own frame, so the enemy mirrors in world space
    cv.tilt.rotation.z = snap.side === 'player' ? snap.pitch : -snap.pitch;
    const parts: Partial<Record<SlotId, PartId>> = {};
    let partsHp = 0;
    for (const slot of SLOT_IDS) {
      const p = snap.parts[slot];
      if (p) {
        parts[slot] = p.id;
        partsHp += p.hp;
      }
    }
    carSetParts(cv, parts);
    carSetCaptured(cv, snap.captured);
    cv.hitFlash = Math.max(cv.hitFlash, snap.hitFlash);
    cv.thrustFrac = snap.thrustMax > 0 ? snap.thrustNow / snap.thrustMax : 0;
    cv.wheelSpin += (snap.vx * dt * (snap.side === 'player' ? 1 : -1)) / WHEEL_RADIUS;
    const ratio = clamp((snap.hp + partsHp) / Math.max(1, snap.maxHp), 0, 1);
    cv.hpFill.scale.x = Math.max(0.001, ratio);
    cv.hpFill.position.x = -0.55 * (1 - ratio);
    cv.hpFillMat.color.setHex(ratio > 0.5 ? PALETTE.ledGreen : ratio > 0.25 ? PALETTE.calibYellow : PALETTE.ledRed);
  };

  const syncWorld = (snap: ClashSnapshot, dt: number): void => {
    carSync(player, snap.player, dt);
    if (snap.enemy && enemy.root.visible) carSync(enemy, snap.enemy, dt);
    if (wallGroup.visible) {
      for (const b of snap.blocks) {
        const g = wall[b.id];
        if (!g) continue;
        g.position.set(b.x, b.y, 0);
        g.rotation.z = b.tilt;
      }
    }
    const seen = new Set<number>();
    for (const d of snap.debris) {
      seen.add(d.id);
      let vis = debris.get(d.id);
      if (!vis) {
        vis = spawnDebrisVisual(d);
        debris.set(d.id, vis);
      }
      vis.group.position.set(d.x, d.y, d.z);
      vis.group.rotation.set(d.roll, 0, d.rot);
    }
    for (const [id, vis] of debris) {
      if (seen.has(id)) continue;
      if (vis.part) releasePart(worldPool, vis.part);
      else releaseJunk(vis.group);
      debris.delete(id);
    }
  };

  const playClash = (next: Clash): void => {
    clash = next;
    mode = 'clash';
    doneReported = false;
    simAcc = 0;
    hitstop = 0;
    slowmo = 0;
    slowmoEase = 1;
    firstImpact = true;
    focusT = 0;
    clearDebris();
    sparks.clear();
    callbacks.onAudio('ignition');
    player.hpGroup.visible = true;
    enemy.hpGroup.visible = enemy.root.visible;
    syncWorld(next.getSnapshot(), 0);
  };

  const stepSim = (dtReal: number): void => {
    if (!clash || doneReported) return;
    let scale = 1;
    if (hitstop > 0) {
      hitstop -= dtReal;
      scale = 0;
    } else if (slowmo > 0) {
      slowmo -= dtReal;
      scale = SLOWMO_SCALE;
    } else {
      slowmoEase = Math.min(1, slowmoEase + dtReal / 0.3);
      scale = SLOWMO_SCALE + (1 - SLOWMO_SCALE) * (1 - (1 - slowmoEase) ** 2);
    }
    const dtSim = dtReal * scale;
    simAcc += dtSim;
    let guard = 0;
    while (simAcc >= DT && !clash.isDone() && guard++ < 96) {
      const events = clash.step();
      simAcc -= DT;
      for (const ev of events) onSimEvent(ev);
    }
    const snap = clash.getSnapshot();
    vfxDt = dtSim;
    syncWorld(snap, dtSim);
    for (const cv of [player, enemy]) {
      if (cv.root.visible) carAnimate(cv, dtSim, false);
    }
    callbacks.onClashFrame(snap);
    const level = Math.max(snap.player.thrustNow, snap.enemy?.thrustNow ?? 0);
    callbacks.onRoar(clamp(level / 260, 0, 1), clamp(Math.max(Math.abs(snap.player.vx), Math.abs(snap.enemy?.vx ?? 0)) / 12, 0, 1));
    if (clash.isDone() && !doneReported) {
      doneReported = true;
      callbacks.onRoar(0, 0);
      const result = clash.getResult();
      if (result) callbacks.onClashDone(result, snap);
    }
  };

  // ---- per-frame updates ---------------------------------------------------
  const idle = (dt: number): void => {
    for (const cv of [player, enemy]) {
      if (!cv.root.visible) continue;
      cv.root.position.y = Math.sin(timeSec * 3 + (cv === player ? 0 : 1.3)) * 0.008;
      carAnimate(cv, dt, true);
    }
  };

  const updateMarkers = (): void => {
    const dragging = drag && drag.kind === 'item' ? drag : null;
    const pulse = 0.55 + 0.45 * Math.sin(timeSec * 6);
    for (const slot of SLOT_IDS) {
      const m = player.markers[slot];
      const occupied = build.loadout[slot] !== undefined;
      let color: number = PALETTE.ledGreen;
      let opacity = 0;
      let scale = 1;
      if (slotFlash > 0) {
        color = PALETTE.calibYellow;
        opacity = Math.sin(timeSec * 40) > 0 ? 0.95 : 0.25;
        scale = 1.12;
      } else if (dragging) {
        if (dragging.hover === slot) {
          opacity = 1;
          scale = 1.16;
          color = occupied ? PALETTE.calibYellow : PALETTE.ledGreen;
        } else {
          opacity = occupied ? 0.4 : 0.5 + 0.4 * pulse;
          color = occupied ? PALETTE.calibYellow : PALETTE.ledGreen;
        }
      } else if (build.spotlight && !occupied) {
        opacity = 0.35 + 0.45 * pulse;
        scale = 1 + 0.05 * pulse;
      }
      m.mat.color.setHex(color);
      m.mat.opacity = opacity;
      m.lines.scale.setScalar(scale);
      const on = opacity > 0.01;
      m.lines.visible = on;
      const halo = m.lines.userData.halo as THREE.LineSegments;
      halo.visible = on;
      halo.scale.setScalar(scale);
    }
  };

  const updateConsole = (dt: number): void => {
    // Belt scroll
    beltScroll = (beltScroll + dt * 46) % (BELT_W / 16);
    for (let i = 0; i < beltDashes.length; i++) {
      const x = -BELT_W / 2 + ((i + 0.5) * (BELT_W / 16) + beltScroll) % BELT_W;
      beltDashes[i].position.set(x, 0, 4.6);
    }

    // Items glide in from the right, bob on the belt; the guided one bounces under a glow
    const s = layout.s;
    const list = build.conveyor;
    const gap = layout.itemGap / s;
    const itemBaseY = beltGroup.position.y + BELT_H / 2 + (layout.itemPx / s) * 0.52;
    const cxLocal = vw / 2 / s;
    const itemScale = layout.itemPx / s / 0.78;
    let glowX = 0;
    let glowY = 0;
    let guidedVisible = false;
    for (let i = 0; i < list.length; i++) {
      const it = items.get(list[i].uid);
      if (!it) continue;
      const baseX = cxLocal + (i - (list.length - 1) / 2) * gap;
      it.slide = Math.min(1, it.slide + dt * 3.2);
      const eased = 1 - (1 - it.slide) ** 3;
      const guided = build.guidedUid === it.uid;
      // Test mode parks the offers completely: a sampled screen point stays hittable whatever
      // the delay before the pointer lands (the guided bounce peaks near 100 px/s)
      const bob = testMode ? 0 : guided ? Math.abs(Math.sin(timeSec * 5.2)) * 16 : Math.sin(timeSec * 2.4 + it.bob) * 2;
      it.model.group.scale.setScalar(itemScale);
      if (it.dragging) {
        it.model.group.scale.setScalar(itemScale * 1.25);
        it.model.group.rotation.y = 0;
        if (it.label) it.label.visible = false;
        continue;
      }
      const x = baseX + (1 - eased) * 170;
      it.model.group.position.set(x, itemBaseY + bob, 4);
      it.model.group.rotation.y = testMode
        ? 0
        : guided
          ? Math.sin(timeSec * 1.6) * 0.5
          : Math.sin(timeSec * 0.9 + it.bob) * 0.35;
      if (it.label) {
        it.label.visible = true;
        it.label.position.set(x, beltGroup.position.y, 6);
      }
      if (guided) {
        guidedVisible = true;
        glowX = baseX;
        glowY = itemBaseY - 6;
      }
    }
    guidedGlow.visible = guidedVisible;
    if (guidedVisible) {
      guidedGlow.position.set(glowX, glowY, 2);
      const gs = 150 + 26 * Math.sin(timeSec * 6);
      guidedGlow.scale.set(gs, gs * 0.5, 1);
    }

    // Withdrawn offers pop out in place
    for (const [uid, gone] of leaving) {
      gone.t += dt * 5;
      if (gone.t >= 1) {
        releasePart(overlayPool, gone.model);
        leaving.delete(uid);
        continue;
      }
      gone.model.group.scale.setScalar(Math.max(0.02, itemScale * (1 - gone.t)));
    }
  };

  const updateLever = (dt: number): void => {
    leverShake = Math.max(0, leverShake - dt);
    let pull = 0;
    if (leverT > 0) {
      leverT = Math.max(0, leverT - dt);
      const p = 1 - leverT / LEVER_ANIM_SEC;
      pull = p < 0.2 ? (p / 0.2) * 1.3 : p < 0.5 ? 1.3 : 1.3 * (1 - (p - 0.5) / 0.5);
    }
    const rest = 0.16 + (leverWiggle ? Math.sin(timeSec * 9) * 0.1 : 0) + leverShake * Math.sin(timeSec * 60) * 0.3;
    leverPivot.rotation.z = rest;
    leverPivot.rotation.x = pull;
    leverKnob.scale.setScalar(1 + pull * 0.3);
    leverKnobMat.color.setHex(leverLocked ? 0x5a5c60 : PALETTE.ledRed);
    readyLampMat.color.setHex(leverLocked ? 0x3a3d43 : PALETTE.ledGreen);
  };

  const updateSpotMask = (dt: number): void => {
    spotDark += (spotDarkTarget - spotDark) * Math.min(1, dt * 5);
    spotMat.uniforms.uDark.value = spotDark;
    spotQuad.visible = spotDark > 0.01;
    if (!spotQuad.visible) return;
    const a = project(-SPAWN_X, 0.85, 0);
    spotMat.uniforms.uSpotA.value.set(a.x, vh - a.y);
    spotMat.uniforms.uRadiusA.value = Math.max(170, vw * 0.13);
    const guided = build.guidedUid ? items.get(build.guidedUid) : undefined;
    if (guided) {
      spotMat.uniforms.uSpotB.value.set(guided.model.group.position.x * layout.s, guided.model.group.position.y * layout.s);
    }
    spotMat.uniforms.uRadiusB.value = guided ? Math.max(120, vw * 0.1) : 0;
  };

  const updateLed = (dt: number): void => {
    ledShown += (ledTarget - ledShown) * Math.min(1, dt * 7);
    if (Math.abs(ledTarget - ledShown) < 0.5) ledShown = ledTarget;
    led.draw(ledShown, ledDanger && Math.abs(ledTarget - ledShown) < 1);
  };

  const render = (): void => {
    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(consoleScene, consoleCamera);
  };

  // ---- camera --------------------------------------------------------------
  const framingTarget = (): Framing => {
    const aspect = vw / vh;
    const portrait = aspect < 1.05;
    // World rectangle that must stay clear of the console band. Portrait build frames the
    // player's machine large (the opponent is revealed when the camera widens for the clash)
    const x0 = portrait && mode === 'build' ? -5.4 : portrait ? -4.3 : -6.95;
    const x1 = portrait && mode === 'build' ? -1.4 : portrait ? 4.3 : -x0;
    const y0 = -0.7;
    const y1 = portrait && mode === 'build' ? 3.2 : 4.75;
    const usable = aspect / (1 - layout.band);
    const rw = x1 - x0;
    const rh = y1 - y0;
    const width = rw / rh > usable ? rw : rh * usable;
    const visibleHeight = width / aspect;
    // The usable band sits above the console: shift the scene up by half the band
    const cy = (y0 + y1) / 2 - (layout.band / 2) * visibleHeight;
    const out: Framing = { cx: (x0 + x1) / 2, cy, width };
    if (portrait && mode === 'clash') {
      // A phone cannot hold the whole rail: pan with the midpoint of the fight so a machine
      // driven off either end stays on screen (the rail runs to +-5.9, this frame to +-4.3)
      const foeX = enemy.root.visible ? enemy.root.position.x : SPAWN_X;
      const limit = Math.max(0, 6.6 - out.width / 2);
      out.cx = clamp((player.root.position.x + foeX) / 2, -limit, limit);
    }
    if (focusT > 0) {
      const punch = portrait ? 0.58 : 0.42;
      out.width = width * punch;
      const limit = Math.max(0, 6.6 - out.width / 2);
      out.cx = clamp(focusTrack, -limit, limit);
      out.cy = focusY + 0.25;
    }
    return out;
  };

  const updateCamera = (dtReal: number): void => {
    const target = framingTarget();
    if (testMode && mode === 'build') {
      // Screen points read by the smoke test must not depend on an easing curve
      framing.cx = target.cx;
      framing.cy = target.cy;
      framing.width = target.width;
    } else {
      const rate = focusT > 0 ? 16 : 4.5;
      const k = 1 - Math.exp(-rate * dtReal);
      framing.cx += (target.cx - framing.cx) * k;
      framing.cy += (target.cy - framing.cy) * k;
      framing.width += (target.width - framing.width) * k;
    }
    if (focusT > 0) {
      focusT = Math.max(0, focusT - dtReal);
      // Follow-through: ride partway with the machine as it ploughs on or is shoved back,
      // while keeping the impact site (the wall, the opponent) in frame
      const ride = focusAnchor * 0.6 + player.root.position.x * 0.4;
      focusTrack += (ride - focusTrack) * (1 - Math.exp(-22 * dtReal));
    }
    if (trauma > 0) trauma = Math.max(0, trauma - dtReal * 1.9);

    const visibleHeight = framing.width / (vw / vh);
    const dist = visibleHeight / 2 / Math.tan(THREE.MathUtils.degToRad(FOV_DEG / 2));
    camera.position.set(framing.cx, framing.cy, 0).addScaledVector(CAM_DIR, dist);
    camera.lookAt(framing.cx, framing.cy, 0);
    if (trauma > 0) {
      // Trauma shake: amplitude grows quadratically so small hits stay calm
      const amp = trauma * trauma * visibleHeight * 0.04;
      const t = timeSec;
      camera.position.x += (Math.sin(t * 61.7) * 0.6 + Math.sin(t * 37.1 + 1.3) * 0.4) * amp;
      camera.position.y += (Math.sin(t * 53.3 + 0.7) * 0.6 + Math.sin(t * 29.7) * 0.4) * amp * 0.7;
      camera.lookAt(framing.cx, framing.cy, 0);
      camera.rotateZ(trauma * trauma * 0.03 * Math.sin(t * 43.1));
    }
    camera.updateMatrixWorld();
  };

  // ---- input ---------------------------------------------------------------
  type Pick = { kind: 'lever' } | { kind: 'knob' } | { kind: 'item'; uid: string };

  const pickConsole = (ev: PointerEvent): Pick | null => {
    const r = canvas.getBoundingClientRect();
    pointerNdc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(pointerNdc, consoleCamera);
    const targets: THREE.Object3D[] = [leverHit];
    if (knobGroup.visible) targets.push(knobHit);
    for (const it of items.values()) targets.push(it.hit);
    const hit = raycaster.intersectObjects(targets, false)[0];
    return hit ? (hit.object.userData as Pick) : null;
  };

  const slotScreenPoints = (): Record<SlotId, ScreenPoint> => {
    player.root.updateWorldMatrix(true, true);
    const out = {} as Record<SlotId, ScreenPoint>;
    const v = new THREE.Vector3();
    for (const slot of SLOT_IDS) {
      player.slots[slot].getWorldPosition(v);
      out[slot] = project(v.x, v.y, v.z);
    }
    return out;
  };

  const nearestSlot = (cx: number, cy: number): SlotId | null => {
    const pts = slotScreenPoints();
    let best: SlotId | null = null;
    let bestD = Math.max(40, 60 * layout.s);
    for (const slot of SLOT_IDS) {
      const d = Math.hypot(pts[slot].x - cx, pts[slot].y - cy);
      if (d < bestD) {
        bestD = d;
        best = slot;
      }
    }
    return best;
  };

  const pullLever = (): void => {
    if (leverLocked) {
      leverShake = 0.45;
      callbacks.onAudio('locked');
      return;
    }
    if (leverT > LEVER_ANIM_SEC * 0.5) return;
    leverT = LEVER_ANIM_SEC;
    leverWiggle = false;
    callbacks.onAudio('lever');
    callbacks.onLeverPull();
  };

  const onPointerDown = (ev: PointerEvent): void => {
    callbacks.onUserGesture();
    if (mode !== 'build' || drag) return;
    const pick = pickConsole(ev);
    if (!pick) return;
    ev.preventDefault();
    if (pick.kind === 'lever') {
      pullLever();
      return;
    }
    canvas.setPointerCapture(ev.pointerId);
    if (pick.kind === 'knob') {
      drag = { kind: 'knob', pointerId: ev.pointerId, lastX: ev.clientX, lastY: ev.clientY };
      return;
    }
    const it = items.get(pick.uid);
    if (!it) return;
    it.dragging = true;
    drag = {
      kind: 'item',
      uid: pick.uid,
      pointerId: ev.pointerId,
      startX: ev.clientX,
      startY: ev.clientY,
      startTime: performance.now(),
      hover: null,
    };
    canvas.style.cursor = 'grabbing';
  };

  const onPointerMove = (ev: PointerEvent): void => {
    if (!drag) {
      if (mode !== 'build') return;
      const pick = pickConsole(ev);
      canvas.style.cursor = pick ? (pick.kind === 'item' ? 'grab' : 'pointer') : 'default';
      return;
    }
    if (ev.pointerId !== drag.pointerId) return;
    if (drag.kind === 'knob') {
      // Drag up (or right) to push the needle clockwise into the red
      const delta = drag.lastY - ev.clientY + (ev.clientX - drag.lastX) * 0.6;
      drag.lastX = ev.clientX;
      drag.lastY = ev.clientY;
      knobRaw = clamp(knobRaw + delta * 0.006, OVERCLOCK_MIN, OVERCLOCK_MAX);
      const snapped = snapOverclock(knobRaw);
      if (snapped !== knobValue) {
        setKnob(snapped);
        callbacks.onOverclockChange(snapped);
      }
      return;
    }
    const it = items.get(drag.uid);
    if (!it) return;
    const r = canvas.getBoundingClientRect();
    it.model.group.position.set((ev.clientX - r.left) / layout.s, (r.height - (ev.clientY - r.top)) / layout.s, 40);
    drag.hover = nearestSlot(ev.clientX, ev.clientY);
  };

  const finishPointer = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const d = drag;
    drag = null;
    if (canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId);
    canvas.style.cursor = 'default';
    if (d.kind === 'knob') return;
    const it = items.get(d.uid);
    if (it) it.dragging = false;
    const moved = Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY);
    const isTap = ev.type === 'pointerup' && moved < 12 && performance.now() - d.startTime < 600;
    if (isTap) {
      callbacks.onInstall(d.uid, null);
    } else if (d.hover) {
      callbacks.onInstall(d.uid, d.hover);
    }
    // A drop that missed every socket just glides back to the belt on the next frame
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', finishPointer);
  canvas.addEventListener('pointercancel', finishPointer);

  // ---- factory portrait ----------------------------------------------------
  let portraitDot: THREE.CanvasTexture | null = null;

  const capturePortrait = (loadout: Loadout): string => {
    const pw = 640;
    const ph = 480;
    portraitDot ??= makeDotTexture(46, 34);
    const stage = new THREE.Scene();
    stage.background = new THREE.Color(0xe9e9e4);
    stage.add(new THREE.HemisphereLight(0xffffff, 0xb8b8b2, 1.3));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(3, 6, 5);
    const fill = new THREE.DirectionalLight(0xffffff, 0.7);
    fill.position.set(-4, 2, -3);
    const back = new THREE.Mesh(
      G('portrait-back', () => new THREE.PlaneGeometry(34, 26)),
      new THREE.MeshToonMaterial({ color: 0xe6e6e1, map: portraitDot }),
    );
    back.position.set(0, 4, -3);
    const floor = new THREE.Mesh(G('portrait-floor', () => new THREE.PlaneGeometry(34, 24)), createMatteToonMaterial(PALETTE.deskSurface));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    const shadow = new THREE.Mesh(
      G('portrait-shadow', () => new THREE.PlaneGeometry(2.8, 1.7)),
      new THREE.MeshBasicMaterial({ map: glowTexture, color: 0x1e1f22, transparent: true, opacity: 0.32, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.004;
    stage.add(keyLight, fill, back, floor, shadow);

    const car = createCarVisual(stage, PALETTE.bodyWhite, PALETTE.safetyOrange, 'UNIT-0', PLAYER_PLATE);
    carSetParts(car, loadout);
    for (const slot of SLOT_IDS) car.pop[slot] = 1;
    car.thrustFrac = 0.55; // plume lit for the photo
    carAnimate(car, 0.016, false);
    car.wheels.forEach((w) => (w.rotation.z = 0.5));

    const cam = new THREE.PerspectiveCamera(26, pw / ph, 0.1, 60);
    cam.position.set(2.7, 2.2, 5.4);
    cam.lookAt(0, 0.8, 0);

    const size = new THREE.Vector2();
    renderer.getSize(size);
    renderer.setPixelRatio(1);
    renderer.setSize(pw, ph, false);
    renderer.clear();
    renderer.render(stage, cam);
    // Read back in the same task: the drawing buffer is still intact
    const url = canvas.toDataURL('image/jpeg', 0.9);
    carSetParts(car, {});
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(size.x, size.y, false);
    render();
    return url;
  };

  // ---- test bridge points --------------------------------------------------
  const getScreenPoints = (): ProtoBScreenPoints => {
    camera.updateMatrixWorld();
    const slots = slotScreenPoints();
    const parts: Record<string, ScreenPoint> = {};
    for (const [uid, it] of items) {
      parts[uid] = overlayPoint(it.model.group.position.x, it.model.group.position.y);
    }
    return {
      lever: overlayPoint(leverGroup.position.x, leverGroup.position.y + 84),
      knob: knobGroup.visible ? overlayPoint(knobGroup.position.x, knobGroup.position.y) : null,
      parts,
      slots,
    };
  };

  // ---- frame loop ----------------------------------------------------------
  let vfxDt = 0;

  const frame = (now: number): void => {
    rafId = requestAnimationFrame(frame);
    const dtReal = Math.min(0.1, Math.max(0, (now - prevTime) / 1000));
    prevTime = now;
    timeSec += dtReal;
    if (canvas.clientWidth !== vw || canvas.clientHeight !== vh) applyLayout();

    if (slotFlash > 0) slotFlash = Math.max(0, slotFlash - dtReal);
    if (mode === 'clash') {
      stepSim(dtReal);
    } else {
      vfxDt = dtReal;
      idle(dtReal);
      updateMarkers();
    }

    sparks.update(vfxDt);
    for (const ring of rings) {
      if (ring.life <= 0) continue;
      ring.life -= vfxDt;
      const t = 1 - Math.max(0, ring.life) / ring.duration;
      ring.mesh.scale.setScalar(1 + t * ring.maxScale);
      ring.mat.opacity = (1 - t) * (1 - t) * 0.9;
      ring.mesh.visible = ring.life > 0;
    }
    flashT = Math.max(0, flashT - dtReal * 4.5);
    flashMat.opacity = Math.min(0.6, flashT * 1.3);

    updateConsole(dtReal);
    updateLever(dtReal);
    updateSpotMask(dtReal);
    updateLed(dtReal);
    updateCamera(dtReal);
    render();
  };

  const handle: ClashSceneHandle = {
    refreshBuild,
    setPrediction,
    playClash,
    flashSlots,
    kick: (strength) => addTrauma(strength),
    getScreenPoints,
    getConsoleHeight: () => layout.deckH,
    isPortrait: () => layout.stacked,
    capturePortrait,
    dispose() {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', finishPointer);
      canvas.removeEventListener('pointercancel', finishPointer);
      renderer.dispose();
    },
  };

  refreshBuild();
  rafId = requestAnimationFrame(frame);
  return handle;
}
