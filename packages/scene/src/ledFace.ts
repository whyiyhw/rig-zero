/**
 * The little LED face on each machine's body panel: a 16x8 dot-matrix screen whose expression
 * follows the simulation (focused while charging, startled in the air, dizzy when thrust is cut,
 * happy on a win, flat X eyes once out or destroyed).
 *
 * The face hangs off the car's chassis root, not off any chassis geometry: its spot is derived
 * from the chassis bounds and a ray cast at the side panel, so it keeps working when a chassis is
 * swapped for a scanned model. It is a plain textured plane, drawn with textures shared by both
 * faces; there are no per-frame allocations.
 */
import * as THREE from 'three';
import type { CarSnapshot } from '@core/clashTypes';

export type Expression = 'idle' | 'blink' | 'focus' | 'panic' | 'dizzy' | 'happy' | 'down';

/** 16 columns x 8 rows; `#` is a lit LED. */
const BITMAPS: Readonly<Record<Expression | 'dizzy2', readonly string[]>> = {
  idle: [
    '................',
    '...##......##...',
    '...##......##...',
    '...##......##...',
    '................',
    '................',
    '.....#....#.....',
    '......####......',
  ],
  blink: [
    '................',
    '................',
    '................',
    '..####....####..',
    '................',
    '................',
    '.....#....#.....',
    '......####......',
  ],
  focus: [
    '................',
    '..##........##..',
    '...###....###...',
    '....##....##....',
    '....##....##....',
    '................',
    '.....######.....',
    '................',
  ],
  panic: [
    '................',
    '..###......###..',
    '..#.#......#.#..',
    '..###......###..',
    '................',
    '......####......',
    '......#..#......',
    '......####......',
  ],
  dizzy: [
    '..####....####..',
    '.....#........#.',
    '...#.#....#.#...',
    '...###....###...',
    '................',
    '....#.#.#.#.#...',
    '...#.#.#.#.#....',
    '................',
  ],
  dizzy2: [
    '..###....###....',
    '..#.#....#.#....',
    '..#........#....',
    '..####....####..',
    '................',
    '...#.#.#.#.#....',
    '....#.#.#.#.#...',
    '................',
  ],
  happy: [
    '................',
    '...##......##...',
    '..#..#....#..#..',
    '................',
    '................',
    '..#..........#..',
    '...##......##...',
    '.....######.....',
  ],
  down: [
    '................',
    '..#.#......#.#..',
    '...#........#...',
    '..#.#......#.#..',
    '................',
    '................',
    '.....######.....',
    '....#......#....',
  ],
};

const COLORS: Readonly<Record<Expression | 'dizzy2', string>> = {
  idle: '#22e568',
  blink: '#22e568',
  focus: '#22e568',
  panic: '#ffd000',
  dizzy: '#52d6ff',
  dizzy2: '#52d6ff',
  happy: '#22e568',
  down: '#ff2e2e',
};

const COLS = 16;
const ROWS = 8;
const PX = 8;
const TEX_W = COLS * PX;
const TEX_H = ROWS * PX;

function drawFace(bits: readonly string[], color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = TEX_W;
  c.height = TEX_H;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#141416';
    g.beginPath();
    g.roundRect(0, 0, TEX_W, TEX_H, 12);
    g.fill();
    g.fillStyle = '#1b2026';
    g.beginPath();
    g.roundRect(4, 4, TEX_W - 8, TEX_H - 8, 9);
    g.fill();
    for (let r = 0; r < ROWS; r++) {
      for (let col = 0; col < COLS; col++) {
        const on = bits[r][col] === '#';
        const cx = col * PX + PX / 2;
        const cy = r * PX + PX / 2;
        if (on) {
          g.shadowColor = color;
          g.shadowBlur = 8;
          g.fillStyle = color;
          g.beginPath();
          g.arc(cx, cy, 3.2, 0, Math.PI * 2);
          g.fill();
          g.shadowBlur = 0;
        } else {
          g.fillStyle = '#2a323a';
          g.beginPath();
          g.arc(cx, cy, 1.4, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

/** Expression for a car snapshot. `won` is true once the verdict went to this car. */
export function expressionFor(snap: Pick<CarSnapshot, 'destroyed' | 'out' | 'launched' | 'y' | 'vy' | 'stun' | 'slipping' | 'thrustNow' | 'vx'>, won: boolean): Exclude<Expression, 'blink'> {
  if (snap.destroyed || snap.out) return 'down';
  if (won) return 'happy';
  if (snap.launched || snap.y > 0.3 || Math.abs(snap.vy) > 2) return 'panic';
  if (snap.stun > 0 || snap.slipping) return 'dizzy';
  if (snap.thrustNow > 0 && Math.abs(snap.vx) > 0.4) return 'focus';
  return 'idle';
}

/** Textures shared by every face of one scene. */
export class LedFaceSet {
  private readonly textures: Record<Expression | 'dizzy2', THREE.CanvasTexture>;
  private readonly geometry = new THREE.PlaneGeometry(0.42, 0.21);
  private readonly faces: LedFace[] = [];

  constructor() {
    const t = {} as Record<Expression | 'dizzy2', THREE.CanvasTexture>;
    for (const k of Object.keys(BITMAPS) as (Expression | 'dizzy2')[]) t[k] = drawFace(BITMAPS[k], COLORS[k]);
    this.textures = t;
  }

  create(): LedFace {
    const f = new LedFace(this.geometry, this.textures);
    this.faces.push(f);
    return f;
  }

  dispose(): void {
    for (const f of this.faces) f.dispose();
    this.faces.length = 0;
    this.geometry.dispose();
    for (const t of Object.values(this.textures)) t.dispose();
  }
}

/** Minimum time a non-terminal expression stays up, so a flickering input does not flicker the face. */
const HOLD = 0.14;
const BLINK_PERIOD = 3.4;
const BLINK_LEN = 0.12;

const rayTmp = new THREE.Raycaster();
const boxTmp = new THREE.Box3();
const bbTmp = new THREE.Box3();
const invTmp = new THREE.Matrix4();
const mtxTmp = new THREE.Matrix4();
const p0 = new THREE.Vector3();
const p1 = new THREE.Vector3();
const dirTmp = new THREE.Vector3();

export class LedFace {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;
  private current: Expression | 'dizzy2' = 'idle';
  private base: Exclude<Expression, 'blink'> = 'idle';
  private since = 0;
  private phase = Math.random() * BLINK_PERIOD;

  constructor(
    geometry: THREE.PlaneGeometry,
    private readonly textures: Record<Expression | 'dizzy2', THREE.CanvasTexture>,
  ) {
    this.material = new THREE.MeshBasicMaterial({ map: textures.idle, toneMapped: false });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'led_face';
    this.mesh.raycast = () => {};
  }

  /**
   * Hangs the face on `host` (the car's chassis root), on the side panel that faces the camera
   * (`sign` is +1 for a car whose local +z faces it, -1 for the mirrored enemy). Position comes
   * from the chassis bounds plus a ray at the panel, never from the chassis' inner structure.
   */
  mount(host: THREE.Object3D, chassis: THREE.Object3D, sign: 1 | -1): void {
    host.updateWorldMatrix(true, true);
    invTmp.copy(chassis.matrixWorld).invert();
    boxTmp.makeEmpty();
    chassis.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (!m.geometry.boundingBox) return;
      mtxTmp.multiplyMatrices(invTmp, m.matrixWorld);
      boxTmp.union(bbTmp.copy(m.geometry.boundingBox).applyMatrix4(mtxTmp));
    });
    if (boxTmp.isEmpty()) boxTmp.set(new THREE.Vector3(-0.9, 0, -0.45), new THREE.Vector3(0.9, 0.6, 0.45));
    const fx = (boxTmp.min.x + boxTmp.max.x) / 2 - 0.05;
    const fy = boxTmp.min.y + (boxTmp.max.y - boxTmp.min.y) * 0.4;
    // the side panel is the outermost surface in front of the face's footprint
    let z = sign === 1 ? boxTmp.max.z : boxTmp.min.z;
    let best = -Infinity;
    for (const dx of [-0.17, 0, 0.17]) {
      p0.set(fx + dx, fy, sign * 4);
      p1.set(fx + dx, fy, sign * 3);
      host.localToWorld(p0);
      host.localToWorld(p1);
      dirTmp.subVectors(p1, p0).normalize();
      rayTmp.set(p0, dirTmp);
      rayTmp.far = 10;
      const hits = rayTmp.intersectObject(chassis, true);
      if (hits.length > 0) {
        const lz = host.worldToLocal(hits[0].point.clone()).z * sign;
        if (lz > best) best = lz;
      }
    }
    if (best > -Infinity) z = best * sign; // `best` is measured outward, `z` is a local coordinate
    this.mesh.position.set(fx, fy, z + sign * 0.012);
    this.mesh.rotation.set(0, sign === 1 ? 0 : Math.PI, 0);
    if (this.mesh.parent !== host) host.add(this.mesh);
  }

  /** `now` is wall seconds. */
  update(target: Exclude<Expression, 'blink'>, now: number): void {
    let shown = target;
    const holdable = this.base === 'focus' || this.base === 'panic' || this.base === 'dizzy';
    if (holdable && target !== this.base && now - this.since < HOLD) shown = this.base;
    if (shown !== this.base) {
      this.base = shown;
      this.since = now;
    }
    let tex: Expression | 'dizzy2' = shown;
    if (shown === 'idle' && (now + this.phase) % BLINK_PERIOD < BLINK_LEN) tex = 'blink';
    else if (shown === 'dizzy' && Math.floor(now * 7) % 2 === 1) tex = 'dizzy2';
    if (tex !== this.current) {
      this.current = tex;
      this.material.map = this.textures[tex];
    }
  }

  /** Back to a neutral face (a new clash or the prep page). */
  reset(): void {
    this.base = 'idle';
    this.current = 'idle';
    this.material.map = this.textures.idle;
  }

  get expression(): Expression | 'dizzy2' {
    return this.current;
  }

  dispose(): void {
    this.material.dispose();
    this.mesh.removeFromParent();
  }
}
