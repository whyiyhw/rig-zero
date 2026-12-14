/**
 * RIG-0 v2 stage: fixed-camera 2.5D rail, gantry sockets, console deck and the
 * clash replay. Implements the frozen `ClashSceneHandle` from `@core/contracts`.
 *
 * Everything lives in the instance returned by `createClashScene`: the part
 * pool, VFX, textures, render loop and pointer listeners are all released by
 * `dispose()`. There are no module-level Three.js caches in this file.
 */
import * as THREE from 'three';
import {
  PART_IDS,
  SLOT_IDS,
  type ChassisId,
  type Clash,
  type ClashEvent,
  type ClashSnapshot,
  type DebrisState,
  type PartId,
  type Side,
  type SlotId,
  type StarLevel,
} from '@core/clashTypes';
import { CAR_HALF, CLASH_TICK_HZ, TRACK_END, TRACK_HALF } from '@core/clash';
import { OVERCLOCK_RED_MIN, SLOT_OFFSETS } from '@core/parts';
import { MESSAGES, formatMessage, type Locale } from '@core/i18n';
import type {
  AssetLoadReport,
  BuildView,
  ClashCue,
  ClashSceneHandle,
  ClashScreenPoints,
  PortraitParams,
  SceneCallbacks,
  ScreenBox,
  ScreenPoint,
  InspectTarget,
} from '@core/contracts';
import { applyRoomEnvironment, createAssetLoader, type AssetLoader, type RoomEnvironmentHandle } from '@assets/loader';
import { SHARED_ASSET_FLAG, STAR_DECOR_NAME, disposeObject3D } from '@assets/proceduralParts';
import { PALETTE, updateOutlineResolution } from './toonOutline';
import { SIDE_MARKER_GAP_PX, clampMarkerTipPx, prepReserveAbove, sideMarkerSize } from '@core/layout';
import {
  applyFraming,
  PREP_BAR_PX,
  computeFraming,
  computeSettleFraming,
  settleFramedBox,
  NO_INSETS,
  type StageInsets,
  type WorldBox,
  consoleHeightFor,
  isPortraitViewport,
  pickMountedSlot,
  resolveMountedDrop,
  slotUnderPoint,
  machineZone,
  insideZone,
  SLOT_HIT_TOLERANCE_PX,
  projectToCanvasPx,
  slotWorld,
  type Framing,
} from './stageLayout';
import { createConsoleDeck, zoneOf, type ConsoleDeck } from './consoleDeck';
import { ClashVfx, type Anchor } from './clashVfx';
import { createTextLabel, type TextLabel } from './labelTexture';
import { DESK_LEVEL, createStageDressing } from './stageDressing';
import { PartCallouts } from './partCallout';
import { CalloutPlanner, slotOfPart, type CalloutPlan } from './calloutRules';
import { LedFaceSet, expressionFor, type LedFace } from './ledFace';
import { PlaybackClock, prefersReducedMotion } from './playbackClock';

export interface ClashSceneOptions {
  readonly locale?: Locale;
  /** Share a loader (the entry owns it then). Omitted: the scene creates and frees its own. */
  readonly loader?: AssetLoader;
}

/** Height (m) the camera treats as "the car" when framing a verdict. */
const CAR_VIEW_H = 1.3;

type AudioTagCue = Readonly<Record<string, ClashCue>>;
const TAG_CUE: AudioTagCue = {
  quack: 'quack',
  anvil: 'slam',
  spring: 'spring',
  bomb: 'bomb',
  saw: 'saw',
  oil: 'oil',
  thief: 'thief',
  mirror: 'mirror',
  watch: 'watch',
  toast: 'toast',
  weld: 'weld',
  hammer: 'hammer',
  chicken: 'chicken',
};

interface PartSlotView {
  readonly id: PartId;
  readonly star: StarLevel;
}

// ---------------------------------------------------------------------------
// Instance-scoped `part:star` pool
// ---------------------------------------------------------------------------

class ObjectPool {
  private readonly templates = new Map<string, THREE.Object3D>();
  private readonly free = new Map<string, THREE.Object3D[]>();

  constructor(private readonly factory: (key: string) => THREE.Object3D) {}

  /** Clones share geometry + materials with the template, so a pooled object costs no GPU memory. */
  acquire(key: string): THREE.Object3D {
    const spare = this.free.get(key)?.pop();
    if (spare) {
      spare.visible = true;
      return spare;
    }
    let tpl = this.templates.get(key);
    if (!tpl) {
      tpl = this.factory(key);
      this.templates.set(key, tpl);
    }
    const obj = tpl.clone(true);
    obj.userData[SHARED_ASSET_FLAG] = true; // geometry belongs to the template
    return obj;
  }

  release(key: string, obj: THREE.Object3D): void {
    obj.removeFromParent();
    obj.position.set(0, 0, 0);
    obj.rotation.set(0, 0, 0);
    obj.scale.set(1, 1, 1);
    obj.visible = false;
    let list = this.free.get(key);
    if (!list) {
      list = [];
      this.free.set(key, list);
    }
    if (list.length < 12) list.push(obj);
  }

  /** Forgets every template (a real GLB replaced a procedural one). Live clones keep working. */
  reset(): void {
    for (const t of this.templates.values()) {
      t.userData[SHARED_ASSET_FLAG] = false;
      disposeObject3D(t);
    }
    this.templates.clear();
    this.free.clear();
  }

  dispose(): void {
    this.reset();
  }
}

// ---------------------------------------------------------------------------
// Car view
// ---------------------------------------------------------------------------

interface CarView {
  readonly side: Side;
  readonly facing: 1 | -1;
  readonly root: THREE.Group;
  readonly pivot: THREE.Group;
  readonly inner: THREE.Group;
  chassisKey: string | null;
  chassisObj: THREE.Object3D | null;
  readonly parts: Map<SlotId, { key: string; obj: THREE.Object3D }>;
  spinners: THREE.Object3D[];
  readonly face: LedFace;
}

const PIVOT_Y = 0.35;

function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (o.userData[SHARED_ASSET_FLAG]) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const t = (mat as THREE.MeshBasicMaterial).map;
      if (t) t.dispose();
      mat.dispose();
    }
  });
}

export function createClashScene(
  canvas: HTMLCanvasElement,
  callbacks: SceneCallbacks,
  options: ClashSceneOptions = {},
): ClashSceneHandle {
  let disposed = false;
  let locale: Locale = options.locale ?? 'zh';
  const ownLoader = !options.loader;
  const loader = options.loader ?? createAssetLoader();

  canvas.style.touchAction = 'none';
  canvas.style.userSelect = 'none';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2));
  renderer.autoClear = false;
  renderer.setClearColor(PALETTE.deskSurface, 1);

  let W = Math.max(1, canvas.clientWidth || canvas.width || 390);
  let H = Math.max(1, canvas.clientHeight || canvas.height || 844);
  renderer.setSize(W, H, false);

  // ---- scenes ----------------------------------------------------------
  const stage = new THREE.Scene();
  stage.background = new THREE.Color(0xe4e4df);
  const env: RoomEnvironmentHandle = applyRoomEnvironment(renderer, stage);
  stage.add(new THREE.HemisphereLight(0xffffff, 0xb8b8b0, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(-3, 6, 7);
  stage.add(key);

  const overlay = new THREE.Scene();
  overlay.environment = env.texture;
  overlay.add(new THREE.AmbientLight(0xffffff, 1.5));
  const overlaySun = new THREE.DirectionalLight(0xffffff, 2.2);
  overlaySun.position.set(-300, 500, 700);
  overlay.add(overlaySun);
  const overlayCam = new THREE.OrthographicCamera(0, W, H, 0, -2000, 2000);

  const pool = new ObjectPool((k) => {
    const [kind, a, b] = k.split(':');
    if (kind === 'c') return loader.createChassis(a as ChassisId);
    if (kind === 'j') return loader.createJunk(Number(a));
    return loader.createPart(a as PartId, Number(b) as StarLevel);
  });

  const deck: ConsoleDeck = createConsoleDeck(W, Math.max(1, H - PREP_BAR_PX), {
    locale,
    makePart: (part, star = 1) => loader.createPart(part, star),
  });
  deck.scene.environment = env.texture;

  const vfx = new ClashVfx(stage);

  // ---- static stage dressing ------------------------------------------
  // the rail is a raised bed: a machine that leaves its end lands on the desk 0.35 m below.
  // `shortTrack` shrinks it, so the bed, the two calib lines and the end bumpers live in one group
  // that is rebuilt whenever the clash runs on a shorter rail.
  const railGeos: THREE.BufferGeometry[] = [];
  const railMats: THREE.Material[] = [];
  let railGroup = new THREE.Group();
  let railSpanEnd = TRACK_END;
  stage.add(railGroup);
  const railBox = (w: number, h: number, d: number, color: number, x: number, y: number, z: number): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mat = new THREE.MeshToonMaterial({ color });
    railGeos.push(geo);
    railMats.push(mat);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    railGroup.add(m);
    return m;
  };
  const buildRail = (half: number, end: number): void => {
    railGroup.removeFromParent();
    for (const g of railGeos) g.dispose();
    for (const m of railMats) m.dispose();
    railGeos.length = 0;
    railMats.length = 0;
    railGroup = new THREE.Group();
    stage.add(railGroup);
    railSpanEnd = end;
    railBox(2 * end, -DESK_LEVEL, 1.7, 0x454952, 0, DESK_LEVEL / 2, 0);
    railBox(2 * end, 0.04, 0.06, PALETTE.calibYellow, 0, 0.01, 0.82);
    railBox(2 * end, 0.04, 0.06, PALETTE.calibYellow, 0, 0.01, -0.82);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) railBox(0.12, 0.1, 1.7, i % 2 ? PALETTE.charcoal : PALETTE.safetyOrange, s * (half + i * 0.12), 0.01, 0);
    }
  };
  buildRail(TRACK_HALF, TRACK_END);
  // workshop wall, floor, props and the machines' contact shadows
  const dressing = createStageDressing(stage);

  // gantry (build mode only)
  const gantry = new THREE.Group();
  stage.add(gantry);
  const gBeam = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.16, 0.3), new THREE.MeshToonMaterial({ color: PALETTE.charcoal }));
  gBeam.position.set(0, 2.75, -0.3);
  gantry.add(gBeam);
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.8, 0.3), new THREE.MeshToonMaterial({ color: PALETTE.charcoal }));
    post.position.set(s * 2.6, 1.4, -0.3);
    gantry.add(post);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.6), new THREE.MeshToonMaterial({ color: PALETTE.safetyOrange }));
    foot.position.set(s * 2.6, 0.05, -0.3);
    gantry.add(foot);
  }
  const namePlate: TextLabel = createTextLabel(3.0, 0.46, 768, 118, {
    color: '#ffd000',
    background: 'rgba(20,21,24,0.92)',
    border: '#ff5a1f',
  });
  namePlate.mesh.position.set(0, 2.38, -0.1);
  gantry.add(namePlate.mesh);

  // sockets
  interface Socket {
    readonly group: THREE.Group;
    readonly ring: THREE.Mesh;
    readonly ringMat: THREE.MeshBasicMaterial;
    readonly cross: THREE.Group;
    /** White pulsing halo around the previewed card's target socket. */
    readonly halo: THREE.Mesh;
  }
  const sockets = new Map<SlotId, Socket>();
  const SOCKET_R = 0.26;
  const SOCKET_TUBE = 0.022;
  /** Crash-lab quiet ring: pale yellow while the order still takes parts, steel grey once it is full. */
  const SOCKET_RING_OPEN = 0xd6bd58;
  /** Rings rest at this scale (smaller than the torus geometry) so neighbours never overlap the parts. */
  const RING_REST = 0.82;
  const socketGeo = new THREE.TorusGeometry(SOCKET_R, SOCKET_TUBE, 8, 36);
  const crossGeo = new THREE.BoxGeometry(0.3, 0.025, 0.02);
  const crossMat = new THREE.MeshBasicMaterial({ color: 0x555a63 });
  const haloGeo = new THREE.TorusGeometry(SOCKET_R, 0.05, 8, 40);
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, depthTest: false, depthWrite: false, transparent: true, opacity: 0.95 });
  for (const slot of SLOT_IDS) {
    const ringMat = new THREE.MeshBasicMaterial({ color: PALETTE.calibYellow, toneMapped: false });
    const ring = new THREE.Mesh(socketGeo, ringMat);
    // drawn after the machine: while a card is dragged or previewed nothing may hide a socket
    ring.renderOrder = 20;
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.renderOrder = 21;
    halo.visible = false;
    const group = new THREE.Group();
    const [sx, sy] = SLOT_OFFSETS[slot];
    group.position.set(sx, sy, 0.42);
    group.add(ring, halo);
    const cross = new THREE.Group();
    const a = new THREE.Mesh(crossGeo, crossMat);
    a.rotation.z = Math.PI / 4;
    const b = new THREE.Mesh(crossGeo, crossMat);
    b.rotation.z = -Math.PI / 4;
    cross.add(a, b);
    group.add(cross);
    gantry.add(group);
    a.renderOrder = 20;
    b.renderOrder = 20;
    sockets.set(slot, { group, ring, ringMat, cross, halo });
  }

  // spotlight dimmer sits behind the machine, in front of the backdrop
  const dimMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false });
  const dimMesh = new THREE.Mesh(new THREE.PlaneGeometry(80, 40), dimMat);
  dimMesh.position.set(0, 2, -0.6);
  dimMesh.renderOrder = -5;
  stage.add(dimMesh);
  let dimTarget = 0;

  // ---- cars / debris / wall -------------------------------------------
  const faces = new LedFaceSet();
  const makeCar = (side: Side): CarView => {
    const root = new THREE.Group();
    const pivot = new THREE.Group();
    const inner = new THREE.Group();
    pivot.position.y = PIVOT_Y;
    inner.position.y = -PIVOT_Y;
    root.add(pivot);
    pivot.add(inner);
    root.rotation.y = side === 'player' ? 0 : Math.PI;
    stage.add(root);
    return { side, facing: side === 'player' ? 1 : -1, root, pivot, inner, chassisKey: null, chassisObj: null, parts: new Map(), spinners: [], face: faces.create() };
  };
  const player = makeCar('player');
  const enemy = makeCar('enemy');
  enemy.root.visible = false;

  // ---- identity markers (`BuildView.sideMarkers`, crash lab only) -------
  // A textured sprite over each car: a blue drop with a person silhouette (player) and an orange
  // diamond with a car silhouette (rival), black outline plus a thin white rim. Created lazily the
  // first time the markers turn on (the main mode never builds the canvas textures). Placed every
  // frame, so they follow a flipped or falling car without lag; sizes are screen px at any zoom via
  // `sideMarkerSize(canvasW)`. In the clash the tip sits SIDE_MARKER_GAP_PX above the car's box (the
  // box `getScreenPoints().machines` reports); on the build page the tip stays under `markerTopPx`
  // (Y only, `clampMarkerTipPx`). Sprite material and texture are freed by hand in `dispose()` —
  // the stage traverse only releases Meshes, and a sprite's geometry is the shared renderer one,
  // never disposed.
  type MarkerSprite = { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; tex: THREE.CanvasTexture };
  const markerCanvas = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement => {
    const cv = document.createElement('canvas');
    cv.width = w * 2;
    cv.height = h * 2;
    const c = cv.getContext('2d')!;
    c.scale(2, 2);
    draw(c);
    return cv;
  };
  const strokeFill = (c: CanvasRenderingContext2D, path: Path2D, fill: string): void => {
    // white rim outside the black outline: widest white stroke, then black, then the fill
    c.lineJoin = 'round';
    c.strokeStyle = '#ffffff';
    c.lineWidth = 9;
    c.stroke(path);
    c.strokeStyle = '#101216';
    c.lineWidth = 4;
    c.stroke(path);
    c.fillStyle = fill;
    c.fill(path);
  };
  const drawPlayerMarker = (): HTMLCanvasElement => {
    // 36x44 desktop base: a map-pin drop, tip at the bottom centre, a white person in the round head
    return markerCanvas(36, 44, (c) => {
      const cx = 18;
      const cy = 15;
      const r = 12.5;
      const tipY = 42;
      const drop = new Path2D();
      drop.moveTo(cx, tipY);
      drop.bezierCurveTo(cx - r * 0.92, tipY - r * 1.5, cx - r, cy + r * 0.42, cx - r, cy);
      drop.arc(cx, cy, r, Math.PI, 0, false);
      drop.bezierCurveTo(cx + r, cy + r * 0.42, cx + r * 0.92, tipY - r * 1.5, cx, tipY);
      drop.closePath();
      strokeFill(c, drop, '#2f6bff');
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(cx, cy - 2.5, 4.6, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.arc(cx, cy + 8.2, 6.8, Math.PI, 0, false);
      c.closePath();
      c.fill();
    });
  };
  const drawRivalMarker = (): HTMLCanvasElement => {
    // 40x42 desktop base: a solid diamond with a small car silhouette and no crosshair — a cross
    // would read as "I am aiming", which the watch-only clash page must not suggest
    return markerCanvas(40, 42, (c) => {
      const dia = new Path2D();
      dia.moveTo(20, 2.5);
      dia.lineTo(37.5, 21);
      dia.lineTo(20, 39.5);
      dia.lineTo(2.5, 21);
      dia.closePath();
      strokeFill(c, dia, '#ff5a1f');
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.roundRect(9, 20, 22, 6, 2.5);
      c.fill();
      c.beginPath();
      c.moveTo(13, 20);
      c.lineTo(15.5, 15.5);
      c.lineTo(25, 15.5);
      c.lineTo(28.5, 20);
      c.closePath();
      c.fill();
      for (const wx of [14.5, 26]) {
        c.beginPath();
        c.arc(wx, 26, 3.2, 0, Math.PI * 2);
        c.fill();
      }
    });
  };
  let markerSprites: { player: MarkerSprite; rival: MarkerSprite } | null = null;
  const markerTmpA = new THREE.Vector3();
  const markerTmpB = new THREE.Vector3();
  const ensureMarkers = (): void => {
    if (markerSprites) return;
    const mk = (cv: HTMLCanvasElement): MarkerSprite => {
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, toneMapped: false, transparent: true });
      const sprite = new THREE.Sprite(mat);
      sprite.center.set(0.5, 0); // the tip is the anchor
      sprite.renderOrder = 20;
      sprite.visible = false;
      stage.add(sprite);
      return { sprite, mat, tex };
    };
    markerSprites = { player: mk(drawPlayerMarker()), rival: mk(drawRivalMarker()) };
  };
  let markerPpu = 0; // last measured screen px per metre at the cars; reused by the clash framing lift
  function updateMarkers(): void {
    if (!build?.sideMarkers) {
      if (markerSprites) for (const m of Object.values(markerSprites)) m.sprite.visible = false;
      return;
    }
    ensureMarkers();
    if (!markerSprites) return;
    const sizes = sideMarkerSize(W);
    const swap = !!build.markerSwap;
    const placed: Array<{ kind: 'player' | 'rival'; x: number; w: number; ppu: number }> = [];
    for (const side of ['player', 'enemy'] as const) {
      const car = side === 'player' ? player : enemy;
      const kind: 'player' | 'rival' = swap ? (side === 'player' ? 'rival' : 'player') : side === 'player' ? 'player' : 'rival';
      const m = markerSprites[kind];
      const size = kind === 'player' ? sizes.player : sizes.rival;
      const show = car.root.visible && (side === 'player' || mode === 'clash');
      m.sprite.visible = show;
      if (!show) continue;
      const p = car.root.position;
      // screen px per world metre at the car
      const a = projectToCanvasPx(stageCam, markerTmpA.set(p.x, p.y + CAR_VIEW_H, 0), W, stageHeight());
      const b = projectToCanvasPx(stageCam, markerTmpB.set(p.x + 1, p.y + CAR_VIEW_H, 0), W, stageHeight());
      const ppu = Math.max(1e-3, Math.abs(b.x - a.x));
      markerPpu = ppu;
      m.sprite.scale.set(size.w / ppu, size.h / ppu, 1);
      let worldY: number;
      if (mode === 'clash') {
        worldY = carBox(car).y1 + SIDE_MARKER_GAP_PX / ppu;
      } else {
        worldY = p.y + CAR_VIEW_H + 0.45;
        const limit = build.markerTopPx;
        if (limit !== undefined) {
          const tip = projectToCanvasPx(stageCam, markerTmpA.set(p.x, worldY, 0), W, stageHeight());
          worldY -= (clampMarkerTipPx(tip.y, size.h, limit) - tip.y) / ppu;
        }
      }
      m.sprite.position.set(p.x, worldY, 0);
      if (mode === 'clash') {
        const scr = projectToCanvasPx(stageCam, markerTmpA.set(p.x, worldY, 0), W, stageHeight());
        placed.push({ kind, x: scr.x, w: size.w, ppu });
      }
    }
    // The two markers can collide when the cars touch: nudge the right-hand one right until a 6 px gap
    if (placed.length === 2) {
      const [l, r] = placed[0].x <= placed[1].x ? [placed[0], placed[1]] : [placed[1], placed[0]];
      const need = (l.w + r.w) / 2 + 6;
      const dx = r.x - l.x;
      if (dx < need) {
        const sp = markerSprites[r.kind].sprite;
        sp.position.x += (need - dx) / r.ppu;
      }
    }
  }
  const debris = new Map<number, { key: string; obj: THREE.Object3D }>();
  const blocks = new Map<number, { key: string; obj: THREE.Object3D }>();

  function collectSpinners(car: CarView): void {
    const list: THREE.Object3D[] = [];
    for (const { obj } of car.parts.values()) {
      obj.traverse((o) => {
        if (o.name === STAR_DECOR_NAME) list.push(o);
        if (typeof o.userData.spin === 'number') list.push(o);
      });
    }
    car.spinners = list;
  }

  function syncCar(car: CarView, chassis: ChassisId, parts: Partial<Record<SlotId, PartSlotView>>): void {
    const ck = `c:${chassis}`;
    if (car.chassisKey !== ck || !car.chassisObj) {
      if (car.chassisObj && car.chassisKey) pool.release(car.chassisKey, car.chassisObj);
      car.chassisObj = pool.acquire(ck);
      car.chassisKey = ck;
      car.inner.add(car.chassisObj);
      // the enemy is mirrored (root turned half a circle): its camera-facing side is local -z
      car.face.mount(car.inner, car.chassisObj, car.facing);
    }
    let changed = false;
    for (const slot of SLOT_IDS) {
      const want = parts[slot];
      const wantKey = want ? `p:${want.id}:${want.star}` : null;
      const have = car.parts.get(slot);
      if (have && have.key === wantKey) continue;
      changed = true;
      if (have) {
        pool.release(have.key, have.obj);
        car.parts.delete(slot);
      }
      if (want && wantKey) {
        const obj = pool.acquire(wantKey);
        const [x, y] = SLOT_OFFSETS[slot];
        obj.position.set(x, y, 0);
        car.inner.add(obj);
        car.parts.set(slot, { key: wantKey, obj });
      }
    }
    if (changed) collectSpinners(car);
    let crownSlot: SlotId | null = null;
    for (const slot of SLOT_IDS) if (parts[slot]?.id === 'crown_beacon') crownSlot = slot;
    if (crownSlot) {
      const s = crownSlot;
      vfx.setCrown(car.side, () => slotWorld({ x: car.root.position.x, y: car.root.position.y }, s, car.facing));
    } else {
      vfx.setCrown(car.side, null);
    }
  }

  function carAnchor(car: CarView, slot?: SlotId): Anchor {
    return () => {
      if (slot) return slotWorld({ x: car.root.position.x, y: car.root.position.y }, slot, car.facing);
      return new THREE.Vector3(car.root.position.x, car.root.position.y + 0.55, 0);
    };
  }
  const carOf = (side: Side): CarView => (side === 'player' ? player : enemy);
  const callouts = new PartCallouts(stage, locale, (side, slot, out) => {
    const car = carOf(side);
    if (slot) {
      const [dx, dy] = SLOT_OFFSETS[slot];
      out.set(car.root.position.x + dx * car.facing, car.root.position.y + dy, 0);
    } else out.set(car.root.position.x, car.root.position.y + 0.55, 0);
  });

  // ---- render state ----------------------------------------------------
  type Mode = 'build' | 'clash';
  let mode: Mode = 'build';
  let build: BuildView | null = null;
  let lastBuildLocale: Locale | null = null;
  let lastOfferIds = '';
  let gestured = false;
  const stageCam = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  const buildCam = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  const camFrom: Framing = computeFraming(W, Math.max(1, H - PREP_BAR_PX), 'build', 0, 0, 0, prepReserveAbove(1, false));
  const camNow = { x: camFrom.x, y: camFrom.y, z: camFrom.z, lookX: camFrom.lookX, lookY: camFrom.lookY };
  let kickAmt = 0;
  let kickDir: 1 | -1 = 1;
  let slotFlash = 0;
  let hoverSlot: SlotId | null = null;
  let slotPulse: { slot: SlotId; t: number } | null = null;
  /** 0 until the first hit lands, then eases to 1: the camera closes in on the clash. */
  let contacted = false;
  let settleSide: Side | null = null;
  let contactT = 0;
  /** DOM covering the battle canvas (top bar, HP bars, result panel), in canvas CSS px. */
  let battleInsets: StageInsets = NO_INSETS;
  const settleTmp = new THREE.Box3();
  /** World box of a settled machine (rail plane), from the meshes actually drawn. */
  const meshTmp = new THREE.Box3();
  function carBox(car: CarView): WorldBox {
    const p = car.root.position;
    settleTmp.makeEmpty();
    car.root.updateWorldMatrix(true, true);
    car.root.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox;
      if (!bb || bb.isEmpty()) return;
      meshTmp.copy(bb).applyMatrix4(m.matrixWorld);
      // ignore stray far-flung helpers (glows, trails): a machine is never wider than ~5 m
      if (Math.abs(meshTmp.min.x - p.x) > 3 || Math.abs(meshTmp.max.x - p.x) > 3) return;
      settleTmp.union(meshTmp);
    });
    if (settleTmp.isEmpty()) return { x0: p.x - CAR_HALF, x1: p.x + CAR_HALF, y0: p.y, y1: p.y + CAR_VIEW_H };
    return { x0: settleTmp.min.x, x1: settleTmp.max.x, y0: Math.max(settleTmp.min.y, p.y - 1), y1: Math.min(settleTmp.max.y, p.y + 3) };
  }
  /** The machine the verdict is about (the player on a wall round). */
  const settleCar = (side: Side): CarView => (side === 'player' || enemy.root.visible ? carOf(side) : player);
  /** What should be seen around it: the rail it stood on or flew off, what is left of the wall. */
  /** A wall round's target: the blocks still standing on the rail, right of the player's box; null = none. */
  function standingWall(a: WorldBox): WorldBox | null {
    let b: WorldBox | null = null;
    for (const rec of blocks.values()) {
      const o = rec.obj.position;
      if (o.y < -0.2 || o.y > 3 || o.x < a.x0 || o.x > railSpanEnd + 1) continue;
      b = b
        ? { x0: Math.min(b.x0, o.x - 0.3), x1: Math.max(b.x1, o.x + 0.3), y0: Math.min(b.y0, o.y - 0.25), y1: Math.max(b.y1, o.y + 0.42) }
        : { x0: o.x - 0.3, x1: o.x + 0.3, y0: o.y - 0.25, y1: o.y + 0.42 };
    }
    return b;
  }
  /** What the player's machine is up against: the opposing machine, or (wall round) what is still standing of the wall. */
  function targetBox(playerBox: WorldBox): WorldBox | null {
    return enemy.root.visible ? carBox(enemy) : standingWall(playerBox);
  }
  /** Both machines (a wall round: the player and the standing wall) as one world box, for the battle camera. */
  function pairBox(): WorldBox {
    const a = carBox(player);
    const b = targetBox(a);
    if (!b) return a;
    return { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0, 0), y1: Math.max(a.y1, b.y1) };
  }

  function settleContext(side: Side): WorldBox {
    const b = carBox(settleCar(side));
    let x0 = b.x0;
    let x1 = b.x1;
    // the rail line is always part of the context: above a machine that fell below it, below one in the air
    let y1 = Math.max(b.y1, 0.1);
    const y0 = Math.min(b.y0, -0.1);
    const cx = (b.x0 + b.x1) / 2;
    // flew past the end of the rail: keep the rail end in the frame
    if (cx > railSpanEnd) x0 = Math.min(x0, railSpanEnd - 0.6);
    if (cx < -railSpanEnd) x1 = Math.max(x1, -railSpanEnd + 0.6);
    if (side === 'enemy' && !enemy.root.visible) {
      // wall round: the blocks still standing near the rail
      for (const rec of blocks.values()) {
        const o = rec.obj.position;
        if (o.y < -0.2 || o.y > 3 || Math.abs(o.x - b.x1) > 3) continue;
        x0 = Math.min(x0, o.x - 0.3);
        x1 = Math.max(x1, o.x + 0.3);
        y1 = Math.max(y1, o.y + 0.42);
      }
    }
    return { x0, x1, y0, y1 };
  }
  /** Hit-stop and the verdict slow-motion: pacing only, the solver still steps whole ticks. */
  const clock = new PlaybackClock();
  /** Whose fall the slow-motion camera follows. */
  let slowSide: Side = 'enemy';
  /** The side the verdict went to (its LED face turns happy). */
  let winnerSide: Side | null = null;
  let shakeT = 0;

  /** Canvas height the prep page works with: everything above the DOM start-battle bar (hub hides bar). */
  const prepHeight = (): number => Math.max(1, H - (build?.hubMode ? 0 : PREP_BAR_PX));
  const deckHeight = (): number => (build?.hubMode ? 0 : consoleHeightFor(W, prepHeight()));
  /** Stage height on the prep page (above the deck). */
  /** DOM rows (info strip, overclock, chips) stacked between the deck and the stage. */
  const prepReserve = (): number => (build ? (build.prepReservePx ?? prepReserveAbove(build.round, build.knobVisible)) : prepReserveAbove(1, false));
  const prepStageHeight = (): number => Math.max(1, prepHeight() - deckHeight() - prepReserve());
  const buildFraming = (): Framing => computeFraming(W, prepHeight(), 'build', 0, 0, 0, prepReserve(), 0, NO_INSETS, null, Boolean(build?.hubMode));
  /** Battle page: the stage fills the canvas; no deck, no bar. */
  function stageHeight(): number {
    return mode === 'clash' ? H : prepStageHeight();
  }

  function resize(): void {
    renderer.setSize(W, H, false);
    overlayCam.right = W;
    overlayCam.top = H;
    overlayCam.updateProjectionMatrix();
    if (!build?.hubMode) deck.resize(W, prepHeight());
    const f = buildFraming();
    applyFraming(buildCam, f, W / prepStageHeight());
    // A mid-clash resize (mobile URL bar) must not touch the run, mode or battlefield.
    if (mode === 'build') {
      camNow.x = f.x;
      camNow.y = f.y;
      camNow.z = f.z;
      camNow.lookX = f.lookX;
      camNow.lookY = f.lookY;
    }
  }

  // ---- labels ----------------------------------------------------------
  function drawNamePlate(): void {
    if (!build) return;
    if (build.plate !== undefined) {
      namePlate.setText(build.plate);
      return;
    }
    const m = MESSAGES[locale];
    const round = formatMessage(m.hud.roundOf, { n: build.round, total: 6 });
    const tail = build.target.kind === 'ghost' ? `  ${build.target.name}` : '';
    namePlate.setText(`${m.chassis[build.chassis].name} | ${round}${tail}`);
  }

  // ---- build refresh ---------------------------------------------------
  function refreshBuild(): void {
    if (disposed) return;
    if (drag) {
      clearPress(drag);
      if (drag.kind === 'part') deck.endDrag(drag.uid);
      moveMarker.visible = false;
      try {
        canvas.releasePointerCapture(drag.pointerId);
      } catch {
        // already released
      }
      drag = null;
      hoverSlot = null;
    }
    const b = callbacks.getBuild();
    build = b;
    if (lastBuildLocale !== b.locale) {
      locale = b.locale;
      lastBuildLocale = b.locale;
      callouts.setLocale(locale);
    }
    mode = 'build';
    stopRun(false);
    clearBattlefield();
    // Leaving a `shortTrack` clash restores the stock rail: the prep page always stands on the full bed.
    if (railSpanEnd !== TRACK_END) {
      buildRail(TRACK_HALF, TRACK_END);
      dressing.setRailEnd(TRACK_END);
      vfx.setRailEnd(TRACK_END);
    }
    winnerSide = null;
    player.face.reset();
    player.root.position.set(0, 0, 0);
    player.inner.position.y = -PIVOT_Y;
    player.pivot.rotation.z = 0;
    player.root.scale.setScalar(1);
    enemy.root.visible = false;
    vfx.setCrown('enemy', null);
    const parts: Partial<Record<SlotId, PartSlotView>> = {};
    for (const slot of SLOT_IDS) {
      const id = b.loadout[slot];
      if (id) parts[slot] = { id, star: b.stars[slot] ?? 1 };
    }
    syncCar(player, b.chassis, parts);
    const open = new Set<SlotId>(b.unlockedSlots);
    for (const [slot, s] of sockets) {
      const unlocked = open.has(slot);
      s.cross.visible = !unlocked;
      s.ringMat.color.setHex(unlocked ? PALETTE.calibYellow : 0x6a6e76);
      s.ring.scale.setScalar(unlocked ? 1 : 0.8);
    }
    gantry.visible = true;
    dimTarget = b.spotlight ? 0.62 : 0;
    if (!b.hubMode) deck.resize(W, prepHeight());
    const f = buildFraming();
    applyFraming(buildCam, f, W / prepStageHeight());
    camNow.x = f.x;
    camNow.y = f.y;
    camNow.z = f.z;
    camNow.lookX = f.lookX;
    camNow.lookY = f.lookY;
    namePlate.mesh.visible = false; // the top bar already says round and opponent
    deck.setBuild(b);
    deck.setLocale(locale);
    deck.setPrediction(lastJoules, lastDanger);
    drawNamePlate();
    const ids = b.conveyor.map((o) => o.uid).join(',');
    if (ids && ids !== lastOfferIds && gestured) callbacks.onAudio('offer');
    lastOfferIds = ids;
  }

  let lastJoules = 0;
  let lastDanger = false;

  function clearBattlefield(): void {
    vfx.clear();
    callouts.clear();
    dressing.resetProps();
    impactFlashLeft = 0;
    impactOverlay.visible = false;
    player.inner.position.y = -PIVOT_Y;
    enemy.inner.position.y = -PIVOT_Y;
    for (const d of debris.values()) pool.release(d.key, d.obj);
    debris.clear();
    for (const bl of blocks.values()) pool.release(bl.key, bl.obj);
    blocks.clear();
  }

  // ---- clash playback --------------------------------------------------
  interface Run {
    clash: Clash;
    doneFired: boolean;
  }
  let run: Run | null = null;
  let lastSnap: ClashSnapshot | null = null;

  function stopRun(emitSilence: boolean): void {
    if (run && emitSilence) callbacks.onRoar(0, 0);
    run = null;
  }

  function toScreen(x: number, y: number): ScreenPoint {
    return projectToCanvasPx(stageCam, new THREE.Vector3(x, y, 0), W, stageHeight());
  }

  function playClash(clash: Clash): void {
    if (disposed) return;
    stopRun(false);
    clearBattlefield();
    mode = 'clash';
    contacted = false;
    settleSide = null;
    contactT = 0;
    gantry.visible = false;
    dimTarget = 0;
    clock.reset();
    planner.reset();
    lastSnap = null;
    winnerSide = null;
    player.face.reset();
    enemy.face.reset();
    run = { clash, doneFired: false };
    const initial = clash.getSnapshot();
    lastSnap = initial;
    // `shortTrack` runs on a shorter rail: rebuild the bed and move the desk line inwards so the
    // camera, the shadows and the falling debris all agree with the solver's new bounds.
    if (initial.rail.end !== railSpanEnd) {
      buildRail(initial.rail.half, initial.rail.end);
      dressing.setRailEnd(initial.rail.end);
      vfx.setRailEnd(initial.rail.end);
    }
    applySnapshot(initial);
    // The glide into the battle shot starts where the prep page left the player's machine: the
    // camera first looks at it at its spawn point (same size, centred), then widens to the pair.
    const sx = player.root.position.x;
    const prepH = prepStageHeight();
    const t = Math.tan((buildCam.fov * Math.PI) / 360);
    // same pixels per metre as the prep stage, and the machine at the same height on screen
    camNow.z = camNow.z * (H / Math.max(1, prepH));
    const ppm = H / (2 * camNow.z * t);
    const dy = (H / 2 - prepH / 2) / ppm;
    camNow.lookY -= dy;
    camNow.y -= dy;
    camNow.x = sx;
    camNow.lookX = sx;
  }

  function applySnapshot(s: ClashSnapshot): void {
    const sync = (car: CarView, snap: ClashSnapshot['player']): void => {
      const parts: Partial<Record<SlotId, PartSlotView>> = {};
      for (const slot of SLOT_IDS) {
        const p = snap.parts[slot];
        if (p) parts[slot] = { id: p.id, star: p.star };
      }
      syncCar(car, snap.chassis, parts);
      car.root.visible = true;
      // a machine that left the rail keeps falling in the simulation; on screen it lands on the desk
      car.root.position.set(snap.x, snap.out ? Math.max(snap.y, DESK_LEVEL) : snap.y, 0);
      car.pivot.rotation.z = snap.pitch;
      const squash = 1 + Math.min(0.12, snap.hitFlash * 0.08);
      car.root.scale.set(squash, 2 - squash, 1);
      if (snap.destroyed) vfx.setCrown(car.side, null);
    };
    sync(player, s.player);
    if (s.enemy) sync(enemy, s.enemy);
    else enemy.root.visible = false;

    // debris
    const seen = new Set<number>();
    for (const d of s.debris) {
      seen.add(d.id);
      let rec = debris.get(d.id);
      if (!rec) {
        const key = debrisKey(d);
        rec = { key, obj: pool.acquire(key) };
        stage.add(rec.obj);
        debris.set(d.id, rec);
      }
      const junk = d.kind === 'junk';
      rec.obj.position.set(d.x, d.y - (junk ? 0.21 : 0), d.z);
      rec.obj.rotation.set(d.roll, 0, d.rot);
    }
    for (const [id, rec] of [...debris]) {
      if (!seen.has(id)) {
        pool.release(rec.key, rec.obj);
        debris.delete(id);
      }
    }
    // wall blocks
    const seenB = new Set<number>();
    for (const b of s.blocks) {
      seenB.add(b.id);
      let rec = blocks.get(b.id);
      if (!rec) {
        const key = `j:${b.row + b.col}`;
        rec = { key, obj: pool.acquire(key) };
        stage.add(rec.obj);
        blocks.set(b.id, rec);
      }
      rec.obj.position.set(b.x, b.y - 0.21, 0);
      rec.obj.rotation.z = b.tilt;
    }
    for (const [id, rec] of [...blocks]) {
      if (!seenB.has(id)) {
        pool.release(rec.key, rec.obj);
        blocks.delete(id);
      }
    }
    vfx.syncOil(s.oil, nowSec());
  }

  function debrisKey(d: DebrisState): string {
    if (d.kind === 'part' && d.part && PART_IDS.includes(d.part)) return `p:${d.part}:1`;
    return `j:${d.variant & 3}`;
  }

  const nowSec = (): number => performance.now() / 1000;

  function audio(cue: ClashCue, intensity?: number, step?: number): void {
    callbacks.onAudio(cue, intensity, step);
  }

  function handleEvent(ev: ClashEvent, snap: ClashSnapshot, prevSnap: ClashSnapshot | null): void {
    const pc = carOf('player');
    const ec = carOf('enemy');
    const pos = (side: Side): THREE.Vector3 => carAnchor(carOf(side))();
    const dirOf = (side: Side): 1 | -1 => carOf(side).facing;
    const reduced = prefersReducedMotion();
    let side: Side = 'player';
    let at: ScreenPoint = toScreen(pc.root.position.x, 0.6);
    const point = (x: number, y: number): void => {
      at = toScreen(x, y);
    };
    if (ev.type === 'hit') contacted = true;
    switch (ev.type) {
      case 'shakeoff': {
        side = ev.car;
        const p = slotWorld(carOf(ev.car).root.position, ev.slot, dirOf(ev.car));
        vfx.partBurst(p.x, p.y);
        vfx.addDamageSmoke(carAnchor(carOf(ev.car), ev.slot), 2.2);
        audio('break', 0.5);
        kick(0.35, -dirOf(ev.car));
        dressing.jolt(p.x, 0.35, reduced);
        point(p.x, p.y);
        break;
      }
      case 'oil_spray': {
        side = ev.car;
        vfx.oilSpray(pos(ev.car).x + dirOf(ev.car) * 0.9, ev.x0, ev.x1);
        audio('oil', 0.7);
        point((ev.x0 + ev.x1) / 2, 0.1);
        break;
      }
      case 'oil_slip': {
        side = ev.car;
        const p = pos(ev.car);
        vfx.oilSlip(p.x, 0.1);
        audio('oil', 0.4);
        point(p.x, p.y);
        break;
      }
      case 'oil_ignite': {
        side = ev.car;
        vfx.burn(carAnchor(carOf(ev.car)), 1.6);
        for (const z of snap.oil) {
          if (z.lit) vfx.oilFlameWall(z.x0, z.x1, 1.4);
        }
        audio('ignition', 0.8);
        const p = pos(ev.car);
        point(p.x, p.y);
        break;
      }
      case 'grapple': {
        side = ev.car;
        vfx.tether(carAnchor(carOf(ev.car), 'front'), carAnchor(carOf(ev.target)), 'grapple');
        audio('grapple', 0.8);
        const p = pos(ev.target);
        point(p.x, p.y);
        break;
      }
      case 'magnet_yank': {
        side = ev.car;
        vfx.tether(carAnchor(carOf(ev.car), 'core'), carAnchor(carOf(ev.target), ev.slot), 'magnet');
        vfx.magnetPull(ev.x, ev.y);
        audio('magnet', 0.9);
        point(ev.x, ev.y);
        break;
      }
      case 'thief_steal': {
        side = ev.car;
        vfx.thiefSwap(carAnchor(carOf(ev.car), 'core'), carAnchor(carOf(ev.target), ev.slot));
        audio('thief', 0.9);
        const p = pos(ev.target);
        point(p.x, p.y);
        break;
      }
      case 'hit': {
        point(ev.x, ev.y);
        vfx.impact(ev.x, ev.y, ev.energy, ev.crit);
        const k = Math.min(1, ev.energy / 1200);
        audio('hit', k, ev.combo);
        for (const t of ev.tags) {
          if (t === 'anvil') vfx.anvilSmash(ev.x, ev.y);
          else if (t === 'quack') vfx.quackBurst(ev.x, ev.y);
          else if (t === 'hammer') vfx.hammerBonk(ev.x, ev.y);
          const cue = TAG_CUE[t];
          if (cue) audio(cue, Math.max(0.5, k));
        }
        kick(Math.min(1, 0.38 + k * 0.68), ev.playerDealt >= ev.enemyDealt ? 1 : -1);
        dressing.jolt(ev.x, Math.min(1, 0.42 + k * 0.58), reduced);
        if (ev.crit || ev.energy > 450) triggerImpactFrame(ev.crit ? 0.92 : 0.65, ev.crit ? 0xffd000 : 0xffffff);
        if (ev.crit || ev.energy > 500) clock.hitStop(0.11);
        break;
      }
      case 'reflect': {
        side = ev.car;
        const p = pos(ev.car);
        const other: Side = ev.car === 'player' ? 'enemy' : 'player';
        const tx = enemy.root.visible ? pos(other).x : p.x + dirOf(ev.car) * 3;
        vfx.reflectFlare(p.x, p.y + 0.1, dirOf(ev.car), tx);
        audio('mirror', Math.min(1, ev.amount / 40 + 0.4));
        point(p.x, p.y);
        break;
      }
      case 'lift': {
        side = ev.car;
        const p = pos(ev.target);
        vfx.liftBurst(p.x, p.y, dirOf(ev.car), ev.part, ev.vy);
        audio('spring', Math.min(1, ev.vy / 7 + 0.3));
        kick(0.34, dirOf(ev.car));
        dressing.jolt(p.x, 0.36, reduced);
        point(p.x, p.y);
        break;
      }
      case 'saw': {
        side = ev.car;
        const sp = slotWorld(carOf(ev.car).root.position, 'front', dirOf(ev.car));
        vfx.sawSparks(sp.x + dirOf(ev.car) * 0.3, sp.y, dirOf(ev.car));
        audio('saw', Math.min(1, 0.4 + ev.segments * 0.2));
        point(sp.x, sp.y);
        break;
      }
      case 'scream': {
        side = ev.car;
        const sp = slotWorld(carOf(ev.car).root.position, 'top', dirOf(ev.car));
        vfx.sonicRing(sp.x, sp.y, dirOf(ev.car));
        audio('chicken', 0.7);
        point(sp.x, sp.y);
        break;
      }
      case 'burn': {
        side = ev.car;
        vfx.burn(carAnchor(carOf(ev.car)), 0.5);
        audio('ignition', 0.3);
        const p = pos(ev.car);
        point(p.x, p.y);
        break;
      }
      case 'shrapnel': {
        side = ev.car;
        const p = pos(ev.car);
        vfx.shrapnel(p.x, p.y);
        audio('shrapnel', 0.7);
        point(p.x, p.y);
        break;
      }
      case 'cracker': {
        side = ev.car;
        const sp = slotWorld(carOf(ev.car).root.position, 'back', dirOf(ev.car));
        vfx.crackers(sp, dirOf(ev.car), ev.count);
        audio('shrapnel', 0.5);
        point(sp.x, sp.y);
        break;
      }
      case 'missile': {
        side = ev.car;
        const other: Side = ev.car === 'player' ? 'enemy' : 'player';
        const sp = slotWorld(carOf(ev.car).root.position, 'back', dirOf(ev.car));
        vfx.missile(sp, pos(other).x);
        audio('missile', 0.8);
        point(sp.x, sp.y);
        break;
      }
      case 'stall': {
        side = ev.car;
        const p = pos(ev.car);
        const other: Side = ev.car === 'player' ? 'enemy' : 'player';
        if (ev.cause === 'nitro') vfx.cryoFreeze(p.x, p.y, carAnchor(carOf(ev.car)));
        else if (ev.cause === 'microwave') vfx.microwaveZap(pos(other), carAnchor(carOf(ev.car)));
        else if (ev.cause === 'hammer') vfx.hammerBonk(p.x, p.y + 0.4, carAnchor(carOf(ev.car)));
        else vfx.dust(p.x, 0.1, 6);
        audio(ev.cause === 'hammer' ? 'hammer' : ev.cause === 'microwave' ? 'weld' : ev.cause === 'nitro' ? 'watch' : 'locked', 0.6);
        point(p.x, p.y);
        break;
      }
      case 'toast_block': {
        side = ev.car;
        vfx.toastShield(carAnchor(carOf(ev.car), 'top'));
        audio('toast', 0.8);
        const p = pos(ev.car);
        point(p.x, p.y);
        break;
      }
      case 'chrono_save': {
        side = ev.car;
        const p = pos(ev.car);
        vfx.freezeRing(p.x, p.y);
        audio('watch', 0.9);
        point(p.x, p.y);
        break;
      }
      case 'weld_plate': {
        side = ev.car;
        vfx.plateShimmer(carAnchor(carOf(ev.car), 'top'));
        audio('weld', 0.7);
        const p = pos(ev.car);
        point(p.x, p.y);
        break;
      }
      case 'wall_break': {
        vfx.wallBreak(ev.x, ev.y);
        audio('wall', Math.min(1, ev.joules / 800 + 0.3), ev.combo);
        point(ev.x, ev.y);
        kick(0.45, 1);
        dressing.jolt(ev.x, 0.45, reduced);
        break;
      }
      case 'break': {
        side = ev.car;
        const p = slotWorld(carOf(ev.car).root.position, ev.slot, dirOf(ev.car));
        vfx.partBurst(p.x, p.y, ev.cause === 'burn' ? 0xff5a1f : 0xffd000);
        vfx.addDamageSmoke(carAnchor(carOf(ev.car), ev.slot), 2.2);
        audio(ev.cause === 'bomb' ? 'bomb' : ev.cause === 'saw' ? 'saw' : ev.cause === 'slam' ? 'slam' : 'break', 0.7);
        kick(0.32, -dirOf(ev.car));
        dressing.jolt(p.x, 0.3, reduced);
        point(p.x, p.y);
        break;
      }
      case 'second_slam': {
        side = ev.car;
        vfx.secondSlam(ev.x, 0.1, ev.joules);
        audio('slam', Math.min(1, ev.joules / 800 + 0.4), ev.combo);
        point(ev.x, 0.5);
        kick(0.68, dirOf(ev.car));
        triggerImpactFrame(0.68, 0xffffff);
        dressing.jolt(ev.x, 0.72, reduced);
        break;
      }
      case 'bomb_blast': {
        side = ev.car;
        vfx.blast(ev.x, ev.y, ev.radius);
        audio('bomb', Math.min(1, ev.energy / 800 + 0.5), ev.combo);
        point(ev.x, ev.y);
        kick(0.95, dirOf(ev.car));
        triggerImpactFrame(0.95, 0xffd000);
        dressing.jolt(ev.x, 0.95, reduced);
        clock.hitStop(0.14);
        break;
      }
      case 'out_of_bounds': {
        side = ev.car;
        audio('out');
        const p = pos(ev.car);
        point(p.x, p.y);
        startVerdictSlowmo(ev.car);
        break;
      }
      case 'core_destroyed': {
        side = ev.car;
        const p = pos(ev.car);
        vfx.explosion(p.x, p.y);
        audio('destroyed', 1);
        point(p.x, p.y);
        kick(1, dirOf(ev.car));
        triggerImpactFrame(1, 0xffffff);
        dressing.jolt(p.x, 1, reduced);
        dressing.setAlarm(1);
        clock.hitStop(0.18);
        startVerdictSlowmo(ev.car);
        break;
      }
      case 'end': {
        side = ev.winner;
        winnerSide = ev.winner;
        audio(ev.winner === 'player' ? 'win' : 'lose');
        break;
      }
    }
    void ec;
    calloutFor(ev, snap, prevSnap);
    callbacks.onClashEvent(ev, side, at);
  }

  /** The slow-motion starts on the first car to leave the rail or break apart; the camera follows it. */
  function startVerdictSlowmo(loser: Side): void {
    if (!clock.verdict(prefersReducedMotion())) return;
    slowSide = loser === 'enemy' && !enemy.root.visible ? 'player' : loser;
  }

  const planner = new CalloutPlanner();
  const plans: CalloutPlan[] = [];
  /** Every event that fires a part's effect gets a short name tag over that part. */
  function calloutFor(ev: ClashEvent, snap: ClashSnapshot, prevSnap: ClashSnapshot | null): void {
    if (ev.type === 'hit') callouts.setAvoid(ev.x, ev.y);
    plans.length = 0;
    planner.plan(ev, snap, plans, prevSnap);
    for (const p of plans) {
      if (p.side === 'enemy' && !enemy.root.visible) continue;
      const slot = slotOfPart(snap, p.side, p.part) ?? (prevSnap ? slotOfPart(prevSnap, p.side, p.part) : null);
      callouts.show(p.part, p.side, slot, nowSec(), p.priority);
    }
  }

  function stepRun(dt: number): void {
    if (!run) return;
    const r = run;
    clock.advance(dt, CLASH_TICK_HZ);
    let guard = 14;
    while (clock.acc >= 1 && guard-- > 0 && !r.clash.isDone()) {
      const prev = lastSnap;
      const evs = r.clash.step();
      clock.acc -= 1;
      const snap = r.clash.getSnapshot();
      lastSnap = snap;
      for (const ev of evs) handleEvent(ev, snap, prev);
    }
    if (clock.acc > 3) clock.acc = 3;
    const snap = r.clash.getSnapshot();
    lastSnap = snap;
    applySnapshot(snap);
    callbacks.onClashFrame(snap);
    const p = snap.player;
    const alive = !p.destroyed && !p.out && !r.clash.isDone();
    const level = alive && p.thrustMax > 0 ? Math.min(1, p.thrustNow / p.thrustMax) : 0;
    callbacks.onRoar(level, Math.min(1, Math.abs(p.vx) / 10));
    if (r.clash.isDone() && !r.doneFired) {
      r.doneFired = true;
      const result = r.clash.getResult();
      // The verdict recentres the camera on the side that got knocked about.
      if (result) settleSide = result.winner === 'player' ? 'enemy' : 'player';
      callbacks.onRoar(0, 0);
      if (result) callbacks.onClashDone(result, snap);
    }
  }

  // ---- kick / flash ----------------------------------------------------
  const impactOverlay = new THREE.Group();
  impactOverlay.visible = false;
  overlay.add(impactOverlay);
  const impactFlashGeo = new THREE.PlaneGeometry(1, 1);
  const impactFlashMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const impactFlashQuad = new THREE.Mesh(impactFlashGeo, impactFlashMat);
  impactFlashQuad.position.set(W / 2, H / 2, 120);
  impactFlashQuad.scale.set(W, H, 1);
  impactOverlay.add(impactFlashQuad);
  const spikeShape = new THREE.Shape();
  spikeShape.moveTo(0, 0.56);
  spikeShape.lineTo(-0.045, 1.15);
  spikeShape.lineTo(0.045, 1.15);
  spikeShape.closePath();
  const impactSpikeGeo = new THREE.ShapeGeometry(spikeShape);
  const impactSpikeMat = new THREE.MeshBasicMaterial({
    color: 0xffd000,
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const impactSpikes = new THREE.Group();
  impactSpikes.position.set(W / 2, H / 2, 130);
  for (let i = 0; i < 18; i++) {
    const sp = new THREE.Mesh(impactSpikeGeo, impactSpikeMat);
    sp.rotation.z = (i / 18) * Math.PI * 2 + (i % 2) * 0.08;
    sp.scale.setScalar(0.85 + (i % 3) * 0.14);
    impactSpikes.add(sp);
  }
  impactSpikes.scale.set(W * 0.54, H * 0.54, 1);
  impactOverlay.add(impactSpikes);
  let impactFlashLeft = 0;
  let impactFlashDur = 0.08;
  let impactStrength = 0;

  function triggerImpactFrame(strength: number, color: number): void {
    if (prefersReducedMotion()) return;
    impactStrength = Math.max(impactStrength, Math.min(1, strength));
    impactFlashDur = 0.075 + impactStrength * 0.035;
    impactFlashLeft = impactFlashDur;
    impactFlashMat.color.setHex(color);
    impactSpikeMat.color.setHex(color === 0xffffff ? 0xff5a1f : 0xffffff);
    impactSpikes.rotation.z = Math.random() * Math.PI;
    impactOverlay.visible = true;
  }

  function kick(strength: number, dir = 1): void {
    kickAmt = Math.max(kickAmt, Math.min(1, Math.max(0, strength)));
    kickDir = dir >= 0 ? 1 : -1;
    shakeT = 0;
  }

  // ---- input -----------------------------------------------------------
  type Drag =
    | { kind: 'part'; uid: string; pointerId: number; sx: number; sy: number; moved: boolean; ghost: THREE.Object3D; press: number }
    | { kind: 'mounted'; from: SlotId; pointerId: number; sx: number; sy: number; moved: boolean; press: number }
    | { kind: 'slotTap'; slot: SlotId; uid: string; pointerId: number; sx: number; sy: number; moved: boolean }
    | { kind: 'knob'; pointerId: number }
    | { kind: 'lever'; pointerId: number }
    | null;
  let drag: Drag = null;
  /** A held press that has not moved becomes an info request (touch has no hover). */
  const LONG_PRESS_MS = 420;
  /**
   * Drag preview: 76px disc, lifted 70px above the fingertip so the finger never hides the socket.
   * The disc's CENTRE is the aim point for a card from the belt: a card drops where the player sees
   * it, i.e. when that centre is inside a ring (`slotUnderPoint`). Re-arranging an installed part
   * draws its marker under the finger, so there the finger is the aim point.
   */
  const GHOST_PX = 76;
  const GHOST_LIFT_PX = 70;
  const aimOf = (p: ScreenPoint): ScreenPoint => ({ x: p.x, y: p.y - GHOST_LIFT_PX });
  const optionsFor = (uid: string | null | undefined): Readonly<Record<SlotId, 'new' | 'star' | 'replace' | null>> | null =>
    uid ? (build?.offerSlots?.[uid] ?? null) : null;
  /** Socket under `p` that can take `uid` (null = none, or that socket refuses it). */
  const legalSlotFor = (uid: string, p: ScreenPoint): { slot: SlotId | null; refused: boolean } => {
    const all = slotScreenPoints();
    const r = slotRadiusPx();
    const opts = optionsFor(uid);
    // Round-1 coaching points at the tail socket only; a hidden ring is never a target.
    const shown = (slot: SlotId): boolean => !build?.guide || slot === 'back';
    const takes = (slot: SlotId): boolean => shown(slot) && (opts ? opts[slot] !== null : !!build?.unlockedSlots.includes(slot));
    const legal = SLOT_IDS.filter(takes);
    const pick = legal.length > 0 ? slotUnderPoint(p, all, r, SLOT_HIT_TOLERANCE_PX, legal) : null;
    if (pick) return { slot: pick, refused: false };
    const any = slotUnderPoint(p, all, r, SLOT_HIT_TOLERANCE_PX, SLOT_IDS.filter(shown));
    return { slot: null, refused: any !== null };
  };
  let dragUid: string | null = null;
  let dragFrom: SlotId | null = null;
  function announceDrag(uid: string | null, from: SlotId | null): void {
    if (uid === dragUid && from === dragFrom) return;
    dragUid = uid;
    dragFrom = from;
    callbacks.onDragState?.(uid || from ? { uid, from } : null);
  }
  function setHover(slot: SlotId | null, uid: string | null, from: SlotId | null): void {
    if (slot === hoverSlot) return;
    hoverSlot = slot;
    if (!callbacks.onDragHover) return;
    if (!slot) callbacks.onDragHover(null);
    else {
      const pt = slotScreenPoints()[slot];
      callbacks.onDragHover({ slot, x: pt.x, y: pt.y, uid, from });
    }
  }
  const clearPress = (d: NonNullable<Drag>): void => {
    if ('press' in d && d.press) {
      window.clearTimeout(d.press);
      d.press = 0;
    }
  };
  function fireLongPress(d: NonNullable<Drag>): void {
    if (drag !== d || disposed) return;
    if (d.kind === 'part') {
      if (d.moved) return;
      d.press = 0;
      deck.endDrag(d.uid);
      d.ghost.scale.setScalar(1);
      drag = null;
      hoverSlot = null;
      try {
        canvas.releasePointerCapture(d.pointerId);
      } catch {
        // already released
      }
      callbacks.onInspect?.({ kind: 'offer', uid: d.uid });
    } else if (d.kind === 'mounted') {
      if (d.moved) return;
      d.press = 0;
      moveMarker.visible = false;
      drag = null;
      hoverSlot = null;
      try {
        canvas.releasePointerCapture(d.pointerId);
      } catch {
        // already released
      }
      callbacks.onInspect?.({ kind: 'mounted', slot: d.from });
    }
  }
  // Drag marker for re-arranging an installed part (the part itself stays on the chassis).
  const moveMarkerGeo = new THREE.RingGeometry(20, 27, 32);
  const moveMarkerMat = new THREE.MeshBasicMaterial({ color: PALETTE.calibYellow, transparent: true, opacity: 0.9, depthTest: false });
  const moveMarker = new THREE.Mesh(moveMarkerGeo, moveMarkerMat);
  moveMarker.visible = false;
  moveMarker.position.z = 150;
  overlay.add(moveMarker);

  const localPoint = (e: PointerEvent): ScreenPoint => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / Math.max(1, r.width)) * W, y: ((e.clientY - r.top) / Math.max(1, r.height)) * H };
  };

  /** Centres of the drawn socket rings (their real world position, not the bare slot offset). */
  const ringWorld = new THREE.Vector3();
  function slotScreenPoints(): Record<SlotId, ScreenPoint> {
    const out = {} as Record<SlotId, ScreenPoint>;
    for (const slot of SLOT_IDS) {
      const sk = sockets.get(slot);
      if (sk) {
        sk.group.updateWorldMatrix(true, false);
        sk.group.getWorldPosition(ringWorld);
        out[slot] = projectToCanvasPx(buildCam, ringWorld, W, prepStageHeight());
      } else out[slot] = projectToCanvasPx(buildCam, slotWorld({ x: 0, y: 0 }, slot), W, prepStageHeight());
    }
    return out;
  }
  /** Drawn ring radius in canvas px (outer edge of the torus at rest scale). */
  function slotRadiusPx(): number {
    const sk = sockets.get('back');
    if (!sk) return 24;
    sk.group.updateWorldMatrix(true, false);
    sk.group.getWorldPosition(ringWorld);
    const a = projectToCanvasPx(buildCam, ringWorld, W, prepStageHeight());
    const b = projectToCanvasPx(buildCam, ringWorld.clone().add(new THREE.Vector3((SOCKET_R + SOCKET_TUBE) * RING_REST, 0, 0)), W, prepStageHeight());
    return Math.max(8, Math.hypot(b.x - a.x, b.y - a.y));
  }

  function applyKnob(p: ScreenPoint): void {
    const v = deck.knobFromPointer(p.x, p.y);
    if (Math.abs(v - lastKnob) < 1e-6) return;
    lastKnob = v;
    deck.setKnobValue(v);
    callbacks.onOverclockChange(v);
    const idx = Math.round((v - 1) / 0.05);
    const zone = zoneOf(v);
    audio('knob', zone === 'red' ? 1 : zone === 'yellow' ? 0.6 : 0.3, idx);
  }
  let lastKnob = 1;

  const onDown = (e: PointerEvent): void => {
    gestured = true;
    callbacks.onUserGesture();
    if (disposed || drag || mode !== 'build' || !build || build.hubMode) return;
    const p = localPoint(e);
    const hit = deck.hitTest(p.x, p.y);
    if (!hit) {
      // A previewed card: tapping one of the lit sockets installs it right there.
      const pv = build.previewUid;
      if (pv) {
        const lit = legalSlotFor(pv, p);
        if (lit.slot) {
          e.preventDefault();
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch {
            // synthetic pointers may not be capturable
          }
          drag = { kind: 'slotTap', slot: lit.slot, uid: pv, pointerId: e.pointerId, sx: p.x, sy: p.y, moved: false };
          return;
        }
      }
      const from = callbacks.onMovePart ? pickMountedSlot(p, slotScreenPoints(), build.loadout, slotRadiusPx() + SLOT_HIT_TOLERANCE_PX) : null;
      if (from && build.unlockedSlots.includes(from)) {
        e.preventDefault();
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // synthetic pointers may not be capturable; the drag still works over the canvas
        }
        const md: Drag = { kind: 'mounted', from, pointerId: e.pointerId, sx: p.x, sy: p.y, moved: false, press: 0 };
        md.press = window.setTimeout(() => fireLongPress(md), LONG_PRESS_MS);
        drag = md;
      }
      return;
    }
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // synthetic pointers may not be capturable; the drag still works over the canvas
    }
    if (hit.kind === 'lever') {
      drag = { kind: 'lever', pointerId: e.pointerId };
      if (build.leverLocked) {
        audio('locked');
      } else {
        deck.pullLever();
        audio('lever');
        callbacks.onLeverPull();
      }
      return;
    }
    if (hit.kind === 'knob') {
      drag = { kind: 'knob', pointerId: e.pointerId };
      lastKnob = build.overclock;
      applyKnob(p);
      return;
    }
    const ghost = deck.beginDrag(hit.uid, overlay);
    if (!ghost) return;
    // A small preview floating above the finger: it must never hide the socket being aimed at.
    ghost.scale.setScalar(GHOST_PX / Math.max(1, deck.layout.itemScale));
    ghost.position.set(p.x, H - (p.y - GHOST_LIFT_PX), 160);
    const pd: Drag = { kind: 'part', uid: hit.uid, pointerId: e.pointerId, sx: p.x, sy: p.y, moved: false, ghost, press: 0 };
    pd.press = window.setTimeout(() => fireLongPress(pd), LONG_PRESS_MS);
    drag = pd;
  };

  let hoverKey = '';
  const onMove = (e: PointerEvent): void => {
    if (!drag && e.pointerType === 'mouse' && mode === 'build' && build && callbacks.onHoverPart) {
      const hp = localPoint(e);
      const dh = deck.hitTest(hp.x, hp.y);
      let key = '';
      let target: InspectTarget | null = null;
      if (dh && dh.kind === 'part') {
        key = `o:${dh.uid}`;
        target = { kind: 'offer', uid: dh.uid };
      } else {
        const slot = pickMountedSlot(hp, slotScreenPoints(), build.loadout);
        if (slot) {
          key = `m:${slot}`;
          target = { kind: 'mounted', slot };
        }
      }
      if (key !== hoverKey) {
        hoverKey = key;
        callbacks.onHoverPart(target);
      }
    }
    if (!drag || e.pointerId !== drag.pointerId) return;
    const p = localPoint(e);
    if (drag.kind === 'lever') return;
    if (drag.kind === 'knob') {
      applyKnob(p);
      return;
    }
    if (drag.kind === 'slotTap') {
      if (Math.hypot(p.x - drag.sx, p.y - drag.sy) > 12) drag.moved = true;
      return;
    }
    if (drag.kind === 'mounted') {
      if (Math.hypot(p.x - drag.sx, p.y - drag.sy) > 8) {
        drag.moved = true;
        clearPress(drag);
        announceDrag(null, drag.from);
      }
      if (drag.moved) {
        moveMarker.visible = true;
        moveMarker.position.set(p.x, H - p.y, 150);
        const slot = slotUnderPoint(p, slotScreenPoints(), slotRadiusPx());
        setHover(slot && slot !== drag.from && build?.unlockedSlots.includes(slot) ? slot : null, null, drag.from);
      }
      return;
    }
    if (Math.hypot(p.x - drag.sx, p.y - drag.sy) > 8) {
      drag.moved = true;
      clearPress(drag);
      announceDrag(drag.uid, null);
    }
    drag.ghost.position.set(p.x, H - (p.y - GHOST_LIFT_PX), 160);
    setHover(drag.moved ? legalSlotFor(drag.uid, aimOf(p)).slot : null, drag.uid, null);
  };

  const endDrag = (e: PointerEvent, cancelled: boolean): void => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    if (d.kind !== 'slotTap') clearPress(d);
    drag = null;
    hoverSlot = null;
    callbacks.onDragHover?.(null);
    announceDrag(null, null);
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      // already released
    }
    if (d.kind === 'knob' || d.kind === 'lever') return;
    if (d.kind === 'slotTap') {
      if (cancelled || d.moved || !build) return;
      audio('snap');
      kick(0.35);
      callbacks.onInstall(d.uid, d.slot);
      return;
    }
    if (d.kind === 'mounted') {
      moveMarker.visible = false;
      if (cancelled || !build) return;
      if (!d.moved) {
        callbacks.onInspect?.({ kind: 'mounted', slot: d.from });
        return;
      }
      const at = localPoint(e);
      const slots = slotScreenPoints();
      const r = slotRadiusPx();
      const drop = resolveMountedDrop(d.from, at, slots, build.unlockedSlots, r + SLOT_HIT_TOLERANCE_PX);
      if (drop.kind === 'move') {
        audio('snap');
        kick(0.35);
        callbacks.onMovePart?.(d.from, drop.to);
      } else if (drop.locked) {
        audio('locked');
        flashSlots();
      } else if (!insideZone(at, machineZone(slots, build.unlockedSlots, r * 2 + 16))) {
        // Released off the machine: this round's pick comes off; an earlier part only says why not.
        if (build.undoSlots?.includes(d.from)) {
          audio('offer');
          callbacks.onUninstall?.(d.from);
        } else {
          audio('locked');
          callbacks.onRemoveDenied?.(d.from);
        }
      }
      return;
    }
    const p = localPoint(e);
    deck.endDrag(d.uid);
    d.ghost.scale.setScalar(1);
    if (cancelled || !build) return;
    if (!d.moved) {
      // First tap previews (the HUD shows the stat card); the host installs on the confirming tap.
      if (callbacks.onInspect) callbacks.onInspect({ kind: 'offer', uid: d.uid });
      else callbacks.onInstall(d.uid, null);
      return;
    }
    const aim = legalSlotFor(d.uid, aimOf(p));
    if (aim.slot) {
      audio('snap');
      kick(0.35);
      callbacks.onInstall(d.uid, aim.slot);
    } else if (aim.refused) {
      audio('locked');
      flashSlots();
    }
  };
  const onUp = (e: PointerEvent): void => endDrag(e, false);
  const onCancel = (e: PointerEvent): void => endDrag(e, true);

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);

  // ---- loader hot swap -------------------------------------------------
  const offSwap = loader.onSwap(() => {
    if (disposed) return;
    pool.reset();
    const rebuild = (car: CarView): void => {
      for (const { key: k, obj } of car.parts.values()) {
        obj.removeFromParent();
        void k;
      }
      car.parts.clear();
      car.spinners = [];
      car.chassisObj?.removeFromParent();
      car.chassisObj = null;
      car.chassisKey = null;
    };
    rebuild(player);
    rebuild(enemy);
    for (const d of debris.values()) d.obj.removeFromParent();
    debris.clear();
    for (const b of blocks.values()) b.obj.removeFromParent();
    blocks.clear();
    deck.rebuildModels();
    if (mode === 'build') refreshBuild();
  });
  void loader.preloadReady().catch(() => undefined);

  // ---- frame loop ------------------------------------------------------
  let raf = 0;
  let last = performance.now();
  let elapsed = 0;

  function updateFaces(): void {
    if (mode === 'build') {
      player.face.update('idle', elapsed);
      return;
    }
    const snap = lastSnap;
    if (!snap) return;
    player.face.update(expressionFor(snap.player, winnerSide === 'player'), elapsed);
    if (snap.enemy && enemy.root.visible) enemy.face.update(expressionFor(snap.enemy, winnerSide === 'enemy'), elapsed);
  }

  function frame(): void {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    elapsed += dt;

    const cw = Math.max(1, canvas.clientWidth);
    const ch = Math.max(1, canvas.clientHeight);
    if (cw !== W || ch !== H) {
      W = cw;
      H = ch;
      resize();
    }

    stepRun(dt);
    vfx.update(dt);
    callouts.update(dt, camNow.z, W / stageHeight());
    const reduced = prefersReducedMotion();
    dressing.update(dt, elapsed, reduced);
    updateFaces();
    dressing.setShadow('player', player.root.position.x, player.root.position.y, player.root.visible);
    dressing.setShadow('enemy', enemy.root.position.x, enemy.root.position.y, mode === 'clash' && enemy.root.visible);

    if (mode === 'clash' && lastSnap) {
      const playerRed = (build?.overclock ?? 1) >= OVERCLOCK_RED_MIN;
      const enemyRed = !!run && run.clash.target.kind === 'ghost' && run.clash.target.build.overclock >= OVERCLOCK_RED_MIN;
      const syncSideThruster = (car: CarView, cs: ClashSnapshot['player'] | null, red: boolean): void => {
        if (!cs || cs.destroyed || cs.out || !car.root.visible) {
          vfx.clearSide(car.side);
          car.inner.position.y = -PIVOT_Y;
          return;
        }
        const frac = cs.thrustMax > 0 ? Math.min(1.3, cs.thrustNow / cs.thrustMax) : 0;
        const tail = slotWorld(car.root.position, 'back', car.facing);
        vfx.syncThruster(car.side, tail, car.facing, frac, red, dt);
        car.inner.position.y = -PIVOT_Y + (red && !reduced && cs.thrustNow > 0 ? Math.sin(elapsed * 58) * 0.018 : 0);
      };
      syncSideThruster(player, lastSnap.player, playerRed);
      syncSideThruster(enemy, lastSnap.enemy, enemyRed);
      const lowHp =
        lastSnap.player.hp < lastSnap.player.maxHp * 0.35 ||
        (!!lastSnap.enemy && lastSnap.enemy.hp < lastSnap.enemy.maxHp * 0.35);
      const alarm = lastSnap.player.destroyed || lastSnap.enemy?.destroyed ? 1 : playerRed || enemyRed || lowHp ? 0.58 : 0;
      dressing.setAlarm(alarm);
    } else {
      dressing.setAlarm(0);
    }

    if (impactFlashLeft > 0) {
      impactFlashLeft = Math.max(0, impactFlashLeft - dt);
      const u = impactFlashDur > 0 ? impactFlashLeft / impactFlashDur : 0;
      impactFlashQuad.position.set(W / 2, H / 2, 120);
      impactFlashQuad.scale.set(W, H, 1);
      impactSpikes.position.set(W / 2, H / 2, 130);
      impactSpikes.scale.set(W * 0.54, H * 0.54, 1);
      impactFlashMat.opacity = 0.28 * impactStrength * u;
      impactSpikeMat.opacity = 0.85 * u;
      impactOverlay.visible = impactFlashLeft > 0;
      if (impactFlashLeft <= 0) impactStrength = 0;
    } else {
      impactOverlay.visible = false;
    }

    // camera
    let f: Framing;
    if (mode === 'build') {
      f = buildFraming();
    } else {
      const px = player.root.position.x;
      // A wall round has no enemy car: frame the whole wall (x 2.4 .. 4.3), not a point past the player.
      const ex = enemy.root.visible ? enemy.root.position.x : Math.max(px + 1.4, 3.6);
      if (settleSide) {
        // Verdict: the machine that was knocked about (a wall round: the player plus what is left of
        // the wall) sits whole between the top bar and the result panel.
        f = computeSettleFraming(W, H, battleInsets, settleContext(settleSide), carBox(settleCar(settleSide)));
      } else {
        // With side markers the pair box grows a screen-px top pad (marker height + gap) so the
        // framed span leaves room for the markers instead of letting them run under `.lab-track`.
        const pb = pairBox();
        const markerLift = build?.sideMarkers && markerPpu > 0
          ? (Math.max(sideMarkerSize(W).player.h, sideMarkerSize(W).rival.h) + SIDE_MARKER_GAP_PX) / markerPpu
          : 0;
        f = computeFraming(
          W, H, 'clash', (px + ex) / 2, Math.abs(ex - px), contactT, 0, 0, battleInsets,
          pb ? { x0: pb.x0, x1: pb.x1, y0: pb.y0, y1: pb.y1 + markerLift } : null,
        );
      }
    }
    contactT += ((contacted ? 1 : 0) - contactT) * (1 - Math.exp(-dt * 2.5));
    // Verdict slow-motion: a scripted push-in on the machine that just lost (fixed camera rig, no
    // free look). It eases in fast, eases out into the normal verdict framing, and the loser is
    // the centre of the shot so it cannot leave the frame.
    let pushing = false;
    if (mode === 'clash' && clock.slowActive && !settleSide) {
      const amt = clock.slowAmount; // 1 -> 0
      const w = Math.min(1, (1 - amt) / 0.1) * Math.min(1, amt / 0.4);
      const loser = carOf(slowSide).root.position;
      const fy = loser.y + 0.5;
      const nx = f.lookX + (loser.x - f.lookX) * w;
      const ny = f.lookY + (fy - f.lookY) * w;
      f = { ...f, x: f.x + (nx - f.lookX), y: f.y + (ny - f.lookY), lookX: nx, lookY: ny, z: f.z * (1 - 0.34 * w) };
      pushing = w > 0.02;
    }
    // Pulling out (the pair spreads after a hit) must be quick or a machine slips past an edge;
    // closing in stays gentle. The push-in follows the falling machine closely.
    const k = mode === 'build' ? 1 : 1 - Math.exp(-dt * (pushing || f.z > camNow.z + 0.01 ? 14 : 5));
    camNow.x += (f.x - camNow.x) * k;
    camNow.y += (f.y - camNow.y) * k;
    camNow.z += (f.z - camNow.z) * k;
    camNow.lookX += (f.lookX - camNow.lookX) * k;
    camNow.lookY += (f.lookY - camNow.lookY) * k;
    kickAmt = Math.max(0, kickAmt - dt * (mode === 'clash' ? 2.4 : 3.0));
    shakeT += dt;
    const clashJolt = mode === 'clash' && !reduced;
    const shakeX = clashJolt
      ? kickAmt * 0.26 * Math.sin(shakeT * 88 + 0.4) * Math.cos(shakeT * 39)
      : kickAmt * (reduced ? 0.015 : 0.05) * Math.sin(shakeT * 70);
    const shakeY = clashJolt
      ? kickAmt * 0.2 * Math.sin(shakeT * 105 + 1.9)
      : shakeX * 0.6;
    const zPunch = clashJolt ? kickAmt * 0.62 : kickAmt * (reduced ? 0 : 0.24);
    applyFraming(
      stageCam,
      { ...f, x: camNow.x + shakeX, y: camNow.y + shakeY, z: camNow.z - zPunch, lookX: camNow.lookX, lookY: camNow.lookY },
      W / stageHeight(),
    );
    if (clashJolt && kickAmt > 0.01) {
      stageCam.rotation.z += kickDir * kickAmt * 0.045 * Math.sin(shakeT * 54);
    }

    // sockets: yellow only marks a target the player can act on right now; steel otherwise
    slotFlash = Math.max(0, slotFlash - dt);
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4);
    const open = new Set<SlotId>(build?.unlockedSlots ?? []);
    const quiet = !!build?.quietSockets;
    const full = quiet && build?.capacity !== undefined && (build?.undoSlots?.length ?? 0) >= (build?.capacity ?? 0);
    const placing = quiet ? drag?.kind === 'part' : !!drag || (build?.conveyor.length ?? 0) > 0;
    const guide = build?.guide ?? null;
    if (slotPulse) {
      slotPulse.t += dt;
      if (slotPulse.t > 0.42) slotPulse = null;
    }
    // While a card is dragged (or previewed), every socket says what it would do with it:
    // green = install, gold = star up, orange = replace, dark = cannot take it.
    const liveUid = drag && drag.kind === 'part' && drag.moved ? drag.uid : (build?.previewUid ?? null);
    const opts = optionsFor(liveUid);
    const target = !drag ? (build?.previewSlot ?? null) : null;
    // Rings sit on top of the machine while they are the thing to aim at.
    crossMat.depthTest = !opts;
    for (const [slot, s] of sockets) {
      // quiet sockets (crash lab): positions the chassis does not have vanish outright — no grey ✗,
      // no dark ring; the slot pips in the HUD carry the capacity story instead
      s.group.visible = mode === 'build' && (!quiet || open.has(slot)) && (!guide || ((guide === 'slot' || !!opts) && slot === 'back'));
      s.ringMat.depthTest = !opts;
      s.halo.visible = false;
      if (opts) {
        const kind = guide && slot !== 'back' ? null : opts[slot];
        let color = kind === 'star' ? 0xffd000 : kind === 'replace' ? 0xff7a1a : kind === 'new' ? 0x2fd27a : 0x4a4e56;
        // Options stay small so neighbouring rings never overlap; the target pulses, the hovered one swells.
        let scale = kind ? RING_REST + pulse * 0.05 : 0.6;
        if (kind && target === slot) {
          scale = 1.0 + pulse * 0.1;
          s.halo.visible = true;
          s.halo.scale.setScalar(scale * (1.16 + pulse * 0.06));
        }
        if (kind && hoverSlot === slot) scale = 1.15;
        if (!quiet && slotFlash > 0 && Math.floor(slotFlash * 10) % 2 === 0) color = 0xffa000;
        if (slotPulse && slotPulse.slot === slot) {
          const k = slotPulse.t / 0.42;
          scale = k < 0.5 ? 1.5 - 1.36 * (k / 0.5) : 0.82 + 0.18 * ((k - 0.5) / 0.5);
          color = 0xffffff;
        }
        s.ringMat.color.setHex(color);
        s.ring.scale.setScalar(scale);
        s.cross.visible = !kind;
        continue;
      }
      s.cross.visible = !open.has(slot);
      if (!open.has(slot)) continue;
      // quiet sockets: a thin pale ring while the order still takes parts, grey once it is full —
      // never the bright placing yellow, never the flash (the HUD slot pips carry those signals)
      let color = quiet ? (full ? 0x7d8794 : SOCKET_RING_OPEN) : placing ? PALETTE.calibYellow : 0x7d8794;
      let scale = RING_REST * (quiet ? 0.72 : 1) * (1 + pulse * (guide === 'slot' ? 0.2 : 0.06));
      if (!quiet && slotFlash > 0 && Math.floor(slotFlash * 10) % 2 === 0) color = 0xffa000;
      if (hoverSlot === slot) {
        color = 0xffffff;
        scale = 1.15;
      }
      if (slotPulse && slotPulse.slot === slot) {
        // ring snaps tight: wide -> 0.82 -> rest
        const k = slotPulse.t / 0.42;
        scale = k < 0.5 ? 1.5 - 1.36 * (k / 0.5) : 0.82 + 0.18 * ((k - 0.5) / 0.5);
        color = 0xffffff;
      }
      s.ringMat.color.setHex(color);
      s.ring.scale.setScalar(scale);
    }
    // spotlight
    dimMat.opacity += (dimTarget - dimMat.opacity) * (1 - Math.exp(-dt * 8));
    // star halos spin
    for (const car of [player, enemy]) {
      for (const o of car.spinners) o.rotation.z += dt * (typeof o.userData.spin === 'number' ? (o.userData.spin as number) : 0.5);
    }

    deck.update(dt, elapsed);

    updateMarkers();

    // ---- draw ----
    const stageH = stageHeight();
    const battle = mode === 'clash';
    // Prep page, bottom-up: DOM bar strip, then the deck, then the stage. Battle page: stage only.
    const barH = battle || build?.hubMode ? 0 : PREP_BAR_PX;
    const consoleH = battle ? 0 : deckHeight();
    const reserve = battle ? 0 : prepReserve();
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    renderer.clear();
    renderer.setScissorTest(true);

    renderer.setViewport(0, barH + consoleH + reserve, W, stageH);
    renderer.setScissor(0, barH + consoleH + reserve, W, stageH);
    updateOutlineResolution(W, stageH);
    renderer.render(stage, stageCam);

    if (!battle && !build?.hubMode) {
      renderer.clearDepth();
      renderer.setViewport(0, barH, W, consoleH);
      renderer.setScissor(0, barH, W, consoleH);
      updateOutlineResolution(W, consoleH);
      deck.camera.top = consoleH;
      deck.camera.updateProjectionMatrix();
      renderer.render(deck.scene, deck.camera);
    }

    if ((drag && drag.kind === 'part') || (battle && impactOverlay.visible)) {
      renderer.clearDepth();
      renderer.setViewport(0, 0, W, H);
      renderer.setScissor(0, 0, W, H);
      updateOutlineResolution(W, H);
      renderer.render(overlay, overlayCam);
    }
  }

  // ---- portrait --------------------------------------------------------
  let portrait: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; env: RoomEnvironmentHandle } | null = null;

  function ensurePortrait(): NonNullable<typeof portrait> {
    if (portrait) return portrait;
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const r = new THREE.WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(1);
    r.setSize(640, 480, false);
    r.setClearColor(0xe9e9e4, 1);
    const sc = new THREE.Scene();
    sc.background = new THREE.Color(0xe9e9e4);
    const penv = applyRoomEnvironment(r, sc);
    sc.add(new THREE.HemisphereLight(0xffffff, 0xb8b8b0, 1.5));
    const dl = new THREE.DirectionalLight(0xffffff, 2.6);
    dl.position.set(-3, 6, 7);
    sc.add(dl);
    portrait = { renderer: r, scene: sc, env: penv };
    return portrait;
  }

  function capturePortrait(params: PortraitParams): string {
    if (disposed) return '';
    const p = ensurePortrait();
    const root = new THREE.Group();
    const rig = new THREE.Group();
    root.add(rig);
    const chassis = loader.createChassis(params.chassis);
    rig.add(chassis);
    let crown = false;
    for (const slot of SLOT_IDS) {
      const id = params.loadout[slot];
      if (!id) continue;
      const star = (params.stars[slot] ?? 1) as StarLevel;
      const obj = loader.createPart(id, star);
      const [x, y] = SLOT_OFFSETS[slot];
      obj.position.set(x, y, 0);
      rig.add(obj);
      if (id === 'crown_beacon') crown = true;
    }
    rig.rotation.y = -0.14;
    const extras: THREE.Object3D[] = [];
    // studio floor
    const floorMesh = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.08, 48), new THREE.MeshToonMaterial({ color: 0xcfcfca }));
    floorMesh.position.y = -0.05;
    root.add(floorMesh);
    extras.push(floorMesh);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(2.2, 40), new THREE.MeshBasicMaterial({ color: PALETTE.calibYellow, transparent: true, opacity: 0.35 }));
    disc.position.set(0, 1.0, -1.4);
    root.add(disc);
    extras.push(disc);
    if (crown) {
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.05, 10, 60), new THREE.MeshBasicMaterial({ color: 0xffc21a }));
      halo.position.set(0, 1.0, -1.3);
      root.add(halo);
      extras.push(halo);
      const halo2 = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.03, 10, 60), new THREE.MeshBasicMaterial({ color: 0xfff1a8 }));
      halo2.position.copy(halo.position);
      root.add(halo2);
      extras.push(halo2);
    }
    const badge = createTextLabel(2.5, 0.38, 640, 96, { color: '#ffd000', background: 'rgba(20,21,24,0.92)', border: '#ff5a1f' });
    badge.setText(`${MESSAGES[params.locale].chassis[params.chassis].name}`);
    badge.mesh.position.set(0, -0.32, 1.7);
    root.add(badge.mesh);
    p.scene.add(root);

    const cam = new THREE.PerspectiveCamera(30, 4 / 3, 0.1, 60);
    cam.position.set(0.15, 1.35, 5.6);
    cam.lookAt(0, 0.65, 0);
    cam.updateMatrixWorld(true);

    updateOutlineResolution(640, 480);
    p.renderer.render(p.scene, cam);
    const url = p.renderer.domElement.toDataURL('image/png');
    updateOutlineResolution(W, stageHeight());

    p.scene.remove(root);
    for (const o of rig.children) disposeObject3D(o);
    for (const o of extras) disposeTree(o);
    badge.dispose();
    return url;
  }

  // ---- handle ----------------------------------------------------------
  function flashSlots(): void {
    slotFlash = 0.7;
  }

  /** Canvas-px box around a rail-plane world box, its corners projected half a machine's depth either way. */
  function screenBoxOf(b: WorldBox): ScreenBox {
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let bottom = -Infinity;
    for (const x of [b.x0, b.x1])
      for (const y of [b.y0, b.y1])
        for (const z of [-0.5, 0.5]) {
          const p = projectToCanvasPx(stageCam, new THREE.Vector3(x, y, z), W, stageHeight());
          l = Math.min(l, p.x);
          r = Math.max(r, p.x);
          t = Math.min(t, p.y);
          bottom = Math.max(bottom, p.y);
        }
    return { l, t, r, b: bottom };
  }

  function getScreenPoints(): ClashScreenPoints {
    const d = deck.getPoints();
    const base = { lever: d.lever, knob: d.knob, parts: d.parts, slots: slotScreenPoints(), slotRadius: slotRadiusPx(), dragLift: GHOST_LIFT_PX };
    if (mode !== 'clash') return { ...base, machines: null };
    const playerBox = carBox(player);
    const target = targetBox(playerBox);
    return {
      ...base,
      machines: {
        player: screenBoxOf(playerBox),
        target: target ? screenBoxOf(target) : null,
        view: { l: battleInsets.left, t: battleInsets.top, r: W - battleInsets.right, b: H - battleInsets.bottom },
      },
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onCancel);
    offSwap();
    if (run) callbacks.onRoar(0, 0);
    run = null;
    clearBattlefield();
    vfx.dispose();
    callouts.dispose();
    faces.dispose();
    dressing.dispose();
    deck.dispose();
    for (const car of [player, enemy]) {
      for (const { obj } of car.parts.values()) obj.removeFromParent();
      car.parts.clear();
      car.chassisObj?.removeFromParent();
    }
    pool.dispose();
    namePlate.dispose();
    stage.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) mat.dispose();
    });
    moveMarkerGeo.dispose();
    moveMarkerMat.dispose();
    impactFlashGeo.dispose();
    impactFlashMat.dispose();
    impactSpikeGeo.dispose();
    impactSpikeMat.dispose();
    socketGeo.dispose();
    crossGeo.dispose();
    haloGeo.dispose();
    haloMat.dispose();
    crossMat.dispose();
    for (const s of sockets.values()) s.ringMat.dispose();
    if (markerSprites) {
      // sprites are not Meshes: the traverse above never reaches their material or texture
      for (const m of Object.values(markerSprites)) {
        m.mat.dispose();
        m.tex.dispose();
        m.sprite.removeFromParent();
      }
      markerSprites = null;
    }
    dimMat.dispose();
    dimMesh.geometry.dispose();
    env.dispose();
    overlay.clear();
    stage.clear();
    if (portrait) {
      portrait.env.dispose();
      portrait.renderer.dispose();
      portrait.renderer.forceContextLoss();
      portrait = null;
    }
    renderer.dispose();
    renderer.forceContextLoss();
    if (ownLoader) loader.dispose();
  }

  // initial state
  applyFraming(buildCam, buildFraming(), W / prepStageHeight());
  refreshBuild();
  raf = requestAnimationFrame(frame);

  return {
    refreshBuild,
    setPrediction(joules, danger = false) {
      lastJoules = joules;
      lastDanger = danger;
      deck.setPrediction(joules, danger);
    },
    playClash,
    flashSlots,
    pulseSlot(slot) {
      slotPulse = { slot, t: 0 };
    },
    kick,
    getScreenPoints,
    getConsoleHeight: () => (mode === 'clash' || build?.hubMode ? 0 : consoleHeightFor(W, prepHeight()) + PREP_BAR_PX),
    getBuildConsoleHeight: () => {
      const cw = Math.max(1, canvas.clientWidth || W);
      const ch = Math.max(1, canvas.clientHeight || H);
      return consoleHeightFor(cw, Math.max(1, ch - PREP_BAR_PX)) + PREP_BAR_PX;
    },
    syncPrepReserve(reservePx) {
      if (disposed || mode !== 'build' || !build || build.hubMode) return;
      const cw = Math.max(1, canvas.clientWidth || W);
      const ch = Math.max(1, canvas.clientHeight || H);
      build = { ...build, prepReservePx: Math.max(0, reservePx) };
      if (cw !== W || ch !== H) {
        W = cw;
        H = ch;
        resize();
        return;
      }
      const f = buildFraming();
      applyFraming(buildCam, f, W / prepStageHeight());
      camNow.x = f.x;
      camNow.y = f.y;
      camNow.z = f.z;
      camNow.lookX = f.lookX;
      camNow.lookY = f.lookY;
    },
    isPortrait: () => isPortraitViewport(W, H),
    getSettleFocus() {
      if (mode !== 'clash' || !settleSide) return null;
      const toRect = (b: WorldBox): { l: number; t: number; r: number; b: number } => {
        const a = toScreen(b.x0, b.y0);
        const c = toScreen(b.x1, b.y1);
        return { l: Math.min(a.x, c.x), t: Math.min(a.y, c.y), r: Math.max(a.x, c.x), b: Math.max(a.y, c.y) };
      };
      const ctx = settleContext(settleSide);
      const car = carBox(settleCar(settleSide));
      // report the box the camera actually framed (context, or the machine alone)
      const framed = settleFramedBox(ctx, car, W, H, battleInsets);
      return { width: W, height: H, insets: battleInsets, box: toRect(framed), car: toRect(car) };
    },
    setBattleInsets(next) {
      battleInsets = { top: Math.max(0, next.top), right: Math.max(0, next.right), bottom: Math.max(0, next.bottom), left: Math.max(0, next.left) };
    },
    setLocale(next) {
      if (disposed) return;
      locale = next;
      callouts.setLocale(next);
      deck.setLocale(next);
      drawNamePlate();
    },
    get readyAssets(): AssetLoadReport {
      return loader.report;
    },
    capturePortrait,
    dispose,
  };
}
