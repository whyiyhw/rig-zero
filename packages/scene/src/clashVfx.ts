/**
 * RIG-0 v2 clash VFX. Every effect is a short-lived group of shared primitive
 * geometries with its own (disposed-on-expiry) unlit material, owned by one
 * `ClashVfx` instance. Nothing is cached at module level.
 */
import * as THREE from 'three';
import type { OilZoneSnapshot, Side } from '@core/clashTypes';

export type Anchor = () => THREE.Vector3;

const VFX_Z = 0.75;
const GOLD = 0xffc21a;

interface Fx {
  age: number;
  readonly life: number;
  readonly obj: THREE.Object3D;
  readonly mats: THREE.Material[];
  readonly step: (t: number, dt: number, age: number) => void;
}

interface Slick {
  readonly mesh: THREE.Mesh;
  readonly sheen: THREE.Mesh;
}

export class ClashVfx {
  private readonly fx: Fx[] = [];
  private readonly root = new THREE.Group();
  private readonly slicks: Slick[] = [];
  private readonly slickMats: THREE.MeshBasicMaterial[] = [];
  private readonly crowns = new Map<string, { fx: Fx }>();
  private disposed = false;

  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly sphere = new THREE.SphereGeometry(1, 8, 6);
  private readonly ring = new THREE.RingGeometry(0.88, 1, 36);
  private readonly disc = new THREE.CircleGeometry(1, 28);
  private readonly cone = new THREE.ConeGeometry(1, 1, 8);
  private readonly cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
  private readonly plane = new THREE.PlaneGeometry(1, 1);
  private readonly geos: THREE.BufferGeometry[];

  constructor(private readonly scene: THREE.Scene) {
    this.root.name = 'clash_vfx';
    scene.add(this.root);
    this.geos = [this.box, this.sphere, this.ring, this.disc, this.cone, this.cyl, this.plane];
  }

  // ---- plumbing --------------------------------------------------------

  private basic(color: number, opacity = 1, additive = false): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1 || additive,
      opacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: false,
    });
  }

  private spawn(obj: THREE.Object3D, life: number, mats: THREE.Material[], step: Fx['step']): Fx {
    const fx: Fx = { age: 0, life, obj, mats, step };
    this.root.add(obj);
    this.fx.push(fx);
    return fx;
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.raycast = () => {};
    m.renderOrder = 10;
    return m;
  }

  private kill(fx: Fx): void {
    this.root.remove(fx.obj);
    for (const m of fx.mats) m.dispose();
  }

  /** Radiating particles with gravity; one shared material fades them all out. */
  private particles(
    x: number,
    y: number,
    color: number,
    count: number,
    speed: number,
    life: number,
    size: number,
    opts: { gravity?: number; geo?: THREE.BufferGeometry; spread?: number; dirX?: number; additive?: boolean } = {},
  ): void {
    const mat = this.basic(color, 1, opts.additive ?? false);
    const g = new THREE.Group();
    const geo = opts.geo ?? this.box;
    const vel: THREE.Vector3[] = [];
    const meshes: THREE.Mesh[] = [];
    for (let i = 0; i < count; i++) {
      const m = this.mesh(geo, mat);
      m.scale.setScalar(size * (0.6 + Math.random() * 0.8));
      m.position.set(x, y, VFX_Z + (Math.random() - 0.5) * 0.3);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.65);
      const spread = opts.spread ?? 1;
      const dx = opts.dirX !== undefined ? opts.dirX * (0.5 + Math.random() * 0.8) + Math.cos(a) * 0.3 * spread : Math.cos(a) * spread;
      vel.push(new THREE.Vector3(dx * s, Math.abs(Math.sin(a)) * s * 0.9 + s * 0.15, (Math.random() - 0.5) * s * 0.3));
      g.add(m);
      meshes.push(m);
    }
    const grav = opts.gravity ?? 6;
    this.spawn(g, life, [mat], (t, dt) => {
      mat.opacity = 1 - t * t;
      mat.transparent = true;
      meshes.forEach((m, i) => {
        vel[i].y -= grav * dt;
        m.position.addScaledVector(vel[i], dt);
        m.rotation.x += dt * 8;
        m.rotation.z += dt * 6;
        m.scale.multiplyScalar(1 - dt * 0.9);
      });
    });
  }

  private expandingRing(x: number, y: number, color: number, r0: number, r1: number, life: number, additive = true): void {
    const mat = this.basic(color, 1, additive);
    const m = this.mesh(this.ring, mat);
    m.position.set(x, y, VFX_Z);
    this.spawn(m, life, [mat], (t) => {
      const e = 1 - (1 - t) * (1 - t);
      m.scale.setScalar(r0 + (r1 - r0) * e);
      mat.opacity = 1 - t;
      mat.transparent = true;
    });
  }

  private flash(x: number, y: number, color: number, size: number, life = 0.18): void {
    const mat = this.basic(color, 1, true);
    const m = this.mesh(this.sphere, mat);
    m.position.set(x, y, VFX_Z);
    this.spawn(m, life, [mat], (t) => {
      m.scale.setScalar(size * (0.5 + t));
      mat.opacity = 1 - t;
    });
  }

  private segment(obj: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, thick: number): void {
    const dir = b.clone().sub(a);
    const len = Math.max(0.0001, dir.length());
    obj.position.copy(a).addScaledVector(dir, 0.5);
    obj.scale.set(thick, len, thick);
    obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  }

  // ---- impacts ---------------------------------------------------------

  impact(x: number, y: number, energy: number, crit: boolean): void {
    const k = Math.min(1, energy / 900);
    this.flash(x, y, crit ? GOLD : 0xffffff, 0.35 + k * 0.5);
    this.expandingRing(x, y, crit ? GOLD : 0xff7a2a, 0.15, 0.7 + k * 1.1, 0.32);
    this.particles(x, y, crit ? GOLD : 0xffa23a, 6 + Math.round(k * 22), 4 + k * 5, 0.55, 0.06);
    this.particles(x, y, 0xffffff, 4, 6, 0.3, 0.035, { gravity: 2 });
  }

  shockwave(x: number, y: number, radius: number, color = 0xff8a2a): void {
    this.expandingRing(x, y, color, 0.2, radius, 0.55);
    this.expandingRing(x, y, 0xffffff, 0.1, radius * 0.7, 0.35);
    const mat = this.basic(color, 0.4, true);
    const d = this.mesh(this.disc, mat);
    d.position.set(x, y, VFX_Z - 0.1);
    this.spawn(d, 0.4, [mat], (t) => {
      d.scale.setScalar(radius * (0.2 + 0.8 * t));
      mat.opacity = 0.4 * (1 - t);
    });
  }

  /** Bomb: radial shockwave + fireball + smoke. */
  blast(x: number, y: number, radius: number): void {
    this.shockwave(x, y, Math.max(1, radius), 0xff7a1a);
    this.flash(x, y, 0xfff0b0, Math.max(0.8, radius * 0.5), 0.3);
    this.particles(x, y, 0xff5a1f, 24, 6, 0.7, 0.1, { geo: this.sphere, gravity: 2, additive: true });
    this.particles(x, y, 0x2a2b30, 14, 3, 1.0, 0.16, { geo: this.sphere, gravity: -1 });
  }

  explosion(x: number, y: number): void {
    this.blast(x, y, 1.9);
    this.particles(x, y, GOLD, 16, 8, 0.9, 0.07);
  }

  dust(x: number, y: number, count = 8): void {
    this.particles(x, y, 0xcfcfca, count, 2.2, 0.6, 0.09, { geo: this.sphere, gravity: -0.4 });
  }

  wallBreak(x: number, y: number): void {
    this.dust(x, y, 10);
    this.particles(x, y, 0xededeb, 8, 4, 0.7, 0.08, { gravity: 9 });
    this.particles(x, y, 0xff5a1f, 5, 3, 0.7, 0.07, { gravity: 9 });
  }

  partBurst(x: number, y: number, color = 0xffd000): void {
    this.particles(x, y, color, 12, 5, 0.65, 0.07, { gravity: 9 });
    this.dust(x, y, 4);
  }

  // ---- oil -------------------------------------------------------------

  /** Droplets fly out of the nozzle toward the target stretch of rail. */
  oilSpray(fromX: number, x0: number, x1: number): void {
    const mat = this.basic(0x15161b);
    const g = new THREE.Group();
    const dir = Math.sign((x0 + x1) / 2 - fromX) || 1;
    const targets: number[] = [];
    const meshes: THREE.Mesh[] = [];
    for (let i = 0; i < 14; i++) {
      const m = this.mesh(this.sphere, mat);
      m.scale.set(0.06, 0.08, 0.06);
      m.position.set(fromX, 0.55, VFX_Z);
      g.add(m);
      meshes.push(m);
      targets.push(x0 + Math.random() * (x1 - x0));
    }
    this.spawn(g, 0.7, [mat], (t) => {
      meshes.forEach((m, i) => {
        const u = Math.min(1, t * 1.4 - i * 0.02);
        const tx = targets[i];
        m.position.x = fromX + (tx - fromX) * Math.max(0, u);
        m.position.y = 0.55 * (1 - u) + Math.sin(Math.max(0, u) * Math.PI) * 0.45 + 0.04;
        m.visible = u > 0;
      });
      void dir;
    });
  }

  oilSlip(x: number, y: number): void {
    this.expandingRing(x, y + 0.05, 0x6fa8ff, 0.2, 0.9, 0.45, false);
    this.particles(x, y, 0x15161b, 5, 1.8, 0.5, 0.07, { geo: this.sphere, gravity: 3 });
  }

  /** Keeps one slick mesh per live oil zone; lit slicks flicker orange. */
  syncOil(zones: readonly OilZoneSnapshot[], time: number): void {
    while (this.slicks.length < zones.length) {
      const dark = this.basic(0x14151a, 0.88);
      const sheen = this.basic(0x7a5cff, 0.35, true);
      this.slickMats.push(dark, sheen);
      const mesh = this.mesh(this.plane, dark);
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 1;
      const sh = this.mesh(this.plane, sheen);
      sh.rotation.x = -Math.PI / 2;
      sh.renderOrder = 2;
      this.root.add(mesh, sh);
      this.slicks.push({ mesh, sheen: sh });
    }
    this.slicks.forEach((s, i) => {
      const z = zones[i];
      s.mesh.visible = s.sheen.visible = !!z;
      if (!z) return;
      const w = Math.max(0.01, z.x1 - z.x0);
      const fade = Math.min(1, z.left / 0.5);
      s.mesh.position.set((z.x0 + z.x1) / 2, 0.025, 0.1);
      s.mesh.scale.set(w, 1.5, 1);
      s.sheen.position.set((z.x0 + z.x1) / 2, 0.035, 0.1);
      s.sheen.scale.set(w * (0.6 + 0.1 * Math.sin(time * 3 + i)), 1.0, 1);
      const dark = s.mesh.material as THREE.MeshBasicMaterial;
      const sheen = s.sheen.material as THREE.MeshBasicMaterial;
      dark.opacity = 0.88 * fade;
      dark.color.setHex(z.lit ? 0x3a1a0a : 0x14151a);
      sheen.color.setHex(z.lit ? (Math.floor(time * 12) % 2 ? 0xff7a1a : 0xffd000) : 0x7a5cff);
      sheen.opacity = (z.lit ? 0.7 : 0.35) * fade;
    });
  }

  /** Flames licking at `at` for `life` seconds (rocket / oil ignition and burn damage). */
  burn(at: Anchor, life = 0.9): void {
    const matA = this.basic(0xff5a1f, 0.9, true);
    const matB = this.basic(0xffd000, 0.9, true);
    const g = new THREE.Group();
    const cones: THREE.Mesh[] = [];
    for (let i = 0; i < 5; i++) {
      const m = this.mesh(this.cone, i % 2 ? matB : matA);
      g.add(m);
      cones.push(m);
    }
    this.spawn(g, life, [matA, matB], (t, _dt, age) => {
      const p = at();
      g.position.set(p.x, p.y, VFX_Z);
      cones.forEach((c, i) => {
        const w = 0.09 + 0.04 * Math.sin(age * 20 + i);
        const h = 0.3 + 0.2 * Math.abs(Math.sin(age * 14 + i * 1.7));
        c.scale.set(w, h * (1 - t * 0.4), w);
        c.position.set((i - 2) * 0.12, 0.1 + h * 0.5, 0);
      });
      matA.opacity = matB.opacity = 0.9 * (1 - t * t);
    });
  }

  // ---- front parts -----------------------------------------------------

  /** Buzzsaw teeth and sparks at the cut. */
  sawSparks(x: number, y: number, dir: number): void {
    this.particles(x, y, 0xffe066, 12, 6, 0.4, 0.04, { gravity: 8, dirX: dir, additive: true });
    this.particles(x, y, 0xb9bcc4, 4, 4, 0.7, 0.07, { geo: this.cone, gravity: 9, dirX: dir });
    this.flash(x, y, 0xfff4c0, 0.22, 0.12);
  }

  /** A rope that shoots from `a` to `b`, then reels back. */
  tether(a: Anchor, b: Anchor, kind: 'grapple' | 'magnet', life = 0.7): void {
    const color = kind === 'grapple' ? 0xff5a1f : 0x6a7bff;
    const mat = this.basic(color, 1, kind === 'magnet');
    const capMat = this.basic(kind === 'grapple' ? 0xe5322d : 0xffffff, 1, kind === 'magnet');
    const g = new THREE.Group();
    const beams: THREE.Mesh[] = [];
    const n = kind === 'magnet' ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const m = this.mesh(this.cyl, mat);
      g.add(m);
      beams.push(m);
    }
    const cap = this.mesh(this.sphere, capMat);
    cap.scale.set(0.16, 0.16, 0.1);
    g.add(cap);
    this.spawn(g, life, [mat, capMat], (t, _dt, age) => {
      const pa = a();
      const pb = b();
      const reach = t < 0.35 ? t / 0.35 : 1 - (t - 0.35) / 0.65;
      const tip = pa.clone().lerp(pb, Math.max(0.02, reach));
      pa.z = tip.z = VFX_Z;
      beams.forEach((m, i) => {
        const off = n === 1 ? 0 : Math.sin(age * 28 + i * 2.1) * 0.12;
        this.segment(m, pa.clone().add(new THREE.Vector3(0, off, 0)), tip.clone().add(new THREE.Vector3(0, -off, 0)), kind === 'grapple' ? 0.035 : 0.022);
      });
      cap.position.copy(tip);
      cap.visible = kind === 'grapple' || t < 0.6;
    });
  }

  /** Magnet yank: pulsing field rings at the stolen slot. */
  magnetPull(x: number, y: number): void {
    this.expandingRing(x, y, 0x6a7bff, 0.9, 0.2, 0.4);
    this.expandingRing(x, y, 0xffffff, 0.6, 0.12, 0.3);
    this.flash(x, y, 0xb8c0ff, 0.28, 0.2);
  }

  /** mag_thief: purple flash on both machines and a swap arc between them. */
  thiefSwap(a: Anchor, b: Anchor): void {
    const pa = a();
    const pb = b();
    this.flash(pa.x, pa.y, 0xc79bff, 0.5, 0.3);
    this.flash(pb.x, pb.y, 0xc79bff, 0.5, 0.3);
    this.particles(pa.x, pa.y, 0xc79bff, 8, 3, 0.5, 0.05, { additive: true });
    this.particles(pb.x, pb.y, 0xc79bff, 8, 3, 0.5, 0.05, { additive: true });
    const mat = this.basic(0xc79bff, 1, true);
    const m = this.mesh(this.cyl, mat);
    this.spawn(m, 0.35, [mat], (t) => {
      const s = a();
      const e = b();
      s.z = e.z = VFX_Z;
      const arcY = Math.sin(t * Math.PI) * 0.6;
      s.y += arcY;
      e.y += arcY;
      this.segment(m, s, e, 0.04 * (1 - t));
      mat.opacity = 1 - t;
    });
  }

  // ---- core / toy parts ------------------------------------------------

  reflectFlare(x: number, y: number, dir: number): void {
    this.flash(x, y, 0xffffff, 0.45, 0.22);
    this.expandingRing(x, y, 0x2fc4ff, 0.2, 1.0, 0.4);
    const mat = this.basic(0xb8ecff, 1, true);
    const g = new THREE.Group();
    const rays: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const r = this.mesh(this.box, mat);
      r.rotation.z = (i / 6) * Math.PI * 2;
      g.add(r);
      rays.push(r);
    }
    g.position.set(x, y, VFX_Z);
    this.spawn(g, 0.35, [mat], (t) => {
      rays.forEach((r) => {
        const a = r.rotation.z;
        const d = 0.25 + t * 0.8;
        r.position.set(Math.cos(a) * d * dir, Math.sin(a) * d, 0);
        r.scale.set(0.5 * (1 - t), 0.035, 0.035);
      });
      mat.opacity = 1 - t;
    });
  }

  /** Two toast slices orbit a shimmering disc, then pop away. */
  toastShield(at: Anchor): void {
    const slice = this.basic(0xe8a24a);
    const shield = this.basic(0xffd000, 0.35, true);
    const g = new THREE.Group();
    const a = this.mesh(this.box, slice);
    const b = this.mesh(this.box, slice);
    a.scale.set(0.24, 0.28, 0.05);
    b.scale.set(0.24, 0.28, 0.05);
    const d = this.mesh(this.disc, shield);
    d.scale.setScalar(0.5);
    g.add(a, b, d);
    this.spawn(g, 0.7, [slice, shield], (t, _dt, age) => {
      const p = at();
      g.position.set(p.x, p.y, VFX_Z);
      a.position.set(Math.cos(age * 10) * 0.5, Math.sin(age * 10) * 0.5, 0);
      b.position.set(-a.position.x, -a.position.y, 0);
      a.rotation.z = b.rotation.z = age * 6;
      shield.opacity = 0.35 * (1 - t);
      g.scale.setScalar(1 + t * 0.4);
    });
  }

  /** mini_welder: a steel plate with a sweeping highlight. */
  plateShimmer(at: Anchor): void {
    const plate = this.basic(0xb9bcc4, 0.85);
    const sheen = this.basic(0xffffff, 0.9, true);
    const g = new THREE.Group();
    const p = this.mesh(this.box, plate);
    p.scale.set(0.5, 0.36, 0.05);
    const s = this.mesh(this.box, sheen);
    s.scale.set(0.08, 0.4, 0.06);
    g.add(p, s);
    this.spawn(g, 0.8, [plate, sheen], (t) => {
      const c = at();
      g.position.set(c.x, c.y, VFX_Z);
      s.position.x = -0.28 + 0.56 * Math.min(1, t * 2);
      sheen.opacity = t < 0.5 ? 0.9 : 0;
      plate.opacity = 0.85 * (1 - Math.max(0, t - 0.6) / 0.4);
    });
    this.flash(at().x, at().y, 0x2fc4ff, 0.2, 0.2);
  }

  /** chrono_watch: icy ring plus shards. */
  freezeRing(x: number, y: number): void {
    this.expandingRing(x, y, 0x9be8ff, 0.2, 1.3, 0.6);
    this.expandingRing(x, y, 0xffffff, 0.1, 0.8, 0.4);
    this.particles(x, y, 0x9be8ff, 8, 2.5, 0.8, 0.09, { geo: this.cone, gravity: 1, additive: true });
  }

  /** scream_chicken: three staggered sonic rings. */
  sonicRing(x: number, y: number, dir: number): void {
    for (let i = 0; i < 3; i++) {
      const mat = this.basic(0xff6fa8, 1, true);
      const m = this.mesh(this.ring, mat);
      m.position.set(x + dir * 0.1, y, VFX_Z);
      m.scale.setScalar(0.01);
      const delay = i * 0.08;
      this.spawn(m, 0.55 + delay, [mat], (_t, _dt, age) => {
        const u = Math.max(0, (age - delay) / 0.55);
        m.scale.set(0.2 + u * 1.1, 0.2 + u * 1.1, 1);
        m.position.x = x + dir * (0.1 + u * 0.7);
        mat.opacity = Math.max(0, 1 - u);
      });
    }
  }

  /** gas_canister missile streak across the rail. */
  missile(from: THREE.Vector3, toX: number): void {
    const body = this.basic(0xededeb);
    const flame = this.basic(0xff7a1a, 0.9, true);
    const g = new THREE.Group();
    const dir = Math.sign(toX - from.x) || 1;
    const m = this.mesh(this.cone, body);
    m.scale.set(0.09, 0.34, 0.09);
    m.rotation.z = -Math.PI / 2 * dir;
    const f = this.mesh(this.cone, flame);
    f.scale.set(0.08, 0.34, 0.08);
    f.rotation.z = Math.PI / 2 * dir;
    f.position.x = -0.3 * dir;
    g.add(m, f);
    g.position.set(from.x, from.y, VFX_Z);
    const dist = Math.abs(toX - from.x);
    this.spawn(g, 0.55, [body, flame], (t, dt) => {
      g.position.x = from.x + dir * dist * t;
      g.position.y = from.y + Math.sin(t * Math.PI) * 0.18;
      if (Math.random() < 0.7) this.particles(g.position.x - dir * 0.3, g.position.y, 0xffa23a, 1, 1.2, 0.35, 0.05, { gravity: 0.5, additive: true });
      void dt;
    });
    // detonation at the end of the streak
    const end = new THREE.Vector3(toX, from.y, 0);
    const delay = this.basic(0xffffff, 0, false);
    let boomed = false;
    this.spawn(new THREE.Group(), 0.55, [delay], (t) => {
      if (t > 0.97 && !boomed) {
        boomed = true;
        this.blast(end.x, end.y, 0.9);
      }
    });
  }

  /** firework crackers: small bright darts toward the rival. */
  crackers(from: THREE.Vector3, dir: number, count: number): void {
    const mat = this.basic(0xffd000, 1, true);
    const g = new THREE.Group();
    const darts: THREE.Mesh[] = [];
    const n = Math.min(8, Math.max(1, count));
    for (let i = 0; i < n; i++) {
      const m = this.mesh(this.sphere, mat);
      m.scale.set(0.07, 0.05, 0.05);
      g.add(m);
      darts.push(m);
    }
    this.spawn(g, 0.65, [mat], (t) => {
      darts.forEach((m, i) => {
        const u = Math.max(0, t * 1.3 - i * 0.05);
        m.position.set(from.x + dir * u * (1.8 + i * 0.15), from.y + Math.sin(u * Math.PI) * (0.25 + i * 0.05), VFX_Z);
        m.visible = u > 0 && u < 1;
        const c = i % 3 === 0 ? 0xff5a1f : i % 3 === 1 ? 0xffd000 : 0xffffff;
        mat.color.setHex(c);
      });
      mat.opacity = 1 - t * t;
    });
    this.particles(from.x + dir * 1.7, from.y, 0xffd000, 10, 4, 0.5, 0.05, { additive: true, gravity: 4 });
  }

  /** thermo shrapnel: metal shards spraying outward. */
  shrapnel(x: number, y: number): void {
    this.flash(x, y, 0xffd9a0, 0.4, 0.15);
    this.particles(x, y, 0xb9bcc4, 14, 7, 0.8, 0.07, { geo: this.cone, gravity: 10 });
    this.particles(x, y, 0xff5a1f, 6, 4, 0.5, 0.05, { additive: true });
  }

  // ---- persistent ------------------------------------------------------

  /** Golden aura that follows a crown beacon until cleared. */
  setCrown(key: string, at: Anchor | null): void {
    const cur = this.crowns.get(key);
    if (!at) {
      if (cur) {
        cur.fx.age = cur.fx.life;
        this.crowns.delete(key);
      }
      return;
    }
    if (cur) return;
    const ringMat = this.basic(GOLD, 0.8, true);
    const glowMat = this.basic(0xfff1a8, 0.22, true);
    const g = new THREE.Group();
    const ring = this.mesh(this.ring, ringMat);
    const glow = this.mesh(this.disc, glowMat);
    g.add(glow, ring);
    for (let i = 0; i < 8; i++) {
      const ray = this.mesh(this.box, ringMat);
      ray.userData.a = (i / 8) * Math.PI * 2;
      g.add(ray);
    }
    const fx = this.spawn(g, 1e9, [ringMat, glowMat], (_t, _dt, age) => {
      const p = at();
      g.position.set(p.x, p.y + 0.15, VFX_Z - 0.2);
      const pulse = 0.5 + 0.06 * Math.sin(age * 5);
      ring.scale.setScalar(pulse);
      glow.scale.setScalar(pulse * 0.95);
      g.children.forEach((c) => {
        const a = c.userData.a as number | undefined;
        if (a === undefined) return;
        const aa = a + age * 0.6;
        c.position.set(Math.cos(aa) * (pulse + 0.1), Math.sin(aa) * (pulse + 0.1), 0);
        c.scale.set(0.12, 0.03, 0.03);
        c.rotation.z = aa;
      });
    });
    this.crowns.set(key, { fx });
  }

  // ---- loop ------------------------------------------------------------

  update(dt: number): void {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.age += dt;
      const t = Math.min(1, f.age / f.life);
      f.step(t, dt, f.age);
      if (f.age >= f.life) {
        this.kill(f);
        this.fx.splice(i, 1);
      }
    }
  }

  /** Drops every transient effect (a new clash is starting). */
  clear(): void {
    for (const f of this.fx) this.kill(f);
    this.fx.length = 0;
    this.crowns.clear();
    for (const s of this.slicks) s.mesh.visible = s.sheen.visible = false;
  }

  /** Which side's crown effects to drop (used when a car loses its crown part). */
  clearSide(side: Side): void {
    this.setCrown(side, null);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.scene.remove(this.root);
    for (const m of this.slickMats) m.dispose();
    for (const g of this.geos) g.dispose();
  }
}
