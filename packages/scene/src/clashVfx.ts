/**
 * RIG-0 v2 clash VFX. Every effect is a short-lived group of shared procedural
 * geometries with its own (disposed-on-expiry) unlit material, owned by one
 * `ClashVfx` instance. Nothing is cached at module level.
 */
import * as THREE from 'three';
import { TRACK_END } from '@core/clash';
import type { OilZoneSnapshot, Side } from '@core/clashTypes';
import { DESK_LEVEL } from './stageDressing';

export type Anchor = () => THREE.Vector3;

const VFX_Z = 0.75;
const GOLD = 0xffc21a;
const INK = 0x141416;
const MAX_SCARS = 16;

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

interface Scar {
  readonly obj: THREE.Object3D;
  readonly mats: THREE.Material[];
}

interface Thruster {
  readonly group: THREE.Group;
  readonly outer: THREE.Mesh;
  readonly inner: THREE.Mesh;
  readonly outerMat: THREE.MeshBasicMaterial;
  readonly innerMat: THREE.MeshBasicMaterial;
  sparkTimer: number;
  phase: number;
}

function makeStarGeo(points = 10, outerR = 1, innerR = 0.42): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? outerR : innerR * (0.88 + (i % 3) * 0.08);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

function makeShardGeo(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.55, -0.28);
  s.lineTo(0.45, -0.4);
  s.lineTo(0.6, 0.15);
  s.lineTo(-0.08, 0.48);
  s.lineTo(-0.62, 0.18);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

function makeGearGeo(teeth = 8): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < teeth * 4; i++) {
    const a = (i / (teeth * 4)) * Math.PI * 2;
    const r = i % 4 < 2 ? 0.56 : 0.38;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

function makeFeatherGeo(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.5, 0);
  s.quadraticCurveTo(0, 0.34, 0.55, 0.06);
  s.quadraticCurveTo(0.1, -0.26, -0.5, 0);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

export class ClashVfx {
  private readonly fx: Fx[] = [];
  private readonly root = new THREE.Group();
  private readonly slicks: Slick[] = [];
  private readonly slickMats: THREE.MeshBasicMaterial[] = [];
  private readonly scars: Scar[] = [];
  private readonly thrusters = new Map<Side, Thruster>();
  private readonly crowns = new Map<string, { fx: Fx }>();
  private disposed = false;
  /** Physically where the rail stops: `shortTrack` moves the desk line inwards. */
  private railEnd = TRACK_END;

  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly sphere = new THREE.SphereGeometry(1, 8, 6);
  private readonly ring = new THREE.RingGeometry(0.88, 1, 36);
  private readonly ringThick = new THREE.RingGeometry(0.68, 1, 32);
  private readonly disc = new THREE.CircleGeometry(1, 28);
  private readonly cone = new THREE.ConeGeometry(1, 1, 8);
  private readonly cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
  private readonly plane = new THREE.PlaneGeometry(1, 1);
  private readonly streakGeo = new THREE.PlaneGeometry(1, 0.14);
  private readonly starGeo = makeStarGeo(10, 1, 0.42);
  private readonly shardGeo = makeShardGeo();
  private readonly gearGeo = makeGearGeo(8);
  private readonly featherGeo = makeFeatherGeo();
  private readonly tireGeo = new THREE.TorusGeometry(0.45, 0.2, 6, 14);
  private readonly iceGeo = new THREE.OctahedronGeometry(1, 0);
  private readonly geos: THREE.BufferGeometry[];

  constructor(private readonly scene: THREE.Scene) {
    this.root.name = 'clash_vfx';
    scene.add(this.root);
    this.geos = [
      this.box,
      this.sphere,
      this.ring,
      this.ringThick,
      this.disc,
      this.cone,
      this.cyl,
      this.plane,
      this.streakGeo,
      this.starGeo,
      this.shardGeo,
      this.gearGeo,
      this.featherGeo,
      this.tireGeo,
      this.iceGeo,
    ];
  }

  // ---- plumbing --------------------------------------------------------

  private basic(color: number, opacity = 1, additive = false, doubleSide = false): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1 || additive,
      opacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      toneMapped: false,
    });
  }

  private spawn(obj: THREE.Object3D, life: number, mats: THREE.Material[], step: Fx['step']): Fx {
    const fx: Fx = { age: 0, life, obj, mats, step };
    this.root.add(obj);
    this.fx.push(fx);
    return fx;
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, order = 10): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.raycast = () => {};
    m.renderOrder = order;
    return m;
  }

  private kill(fx: Fx): void {
    this.root.remove(fx.obj);
    for (const m of fx.mats) m.dispose();
  }

  private delayed(delay: number, fn: () => void): void {
    let fired = false;
    this.spawn(new THREE.Group(), delay + 0.02, [], (_t, _dt, age) => {
      if (!fired && age >= delay) {
        fired = true;
        fn();
      }
    });
  }

  /** Double-layered comic starburst with ink backing for punchy toon readability. */
  private starburst(
    x: number,
    y: number,
    innerColor: number,
    outerColor: number,
    size: number,
    life = 0.24,
    rotOffset = Math.random() * Math.PI,
  ): void {
    const inkMat = this.basic(INK, 1, false, true);
    const outMat = this.basic(outerColor, 1, false, true);
    const inMat = this.basic(innerColor, 1, true, true);
    const g = new THREE.Group();
    const back = this.mesh(this.starGeo, inkMat, 11);
    const mid = this.mesh(this.starGeo, outMat, 12);
    const core = this.mesh(this.starGeo, inMat, 13);
    back.scale.setScalar(1.18);
    core.scale.setScalar(0.58);
    core.rotation.z = 0.32;
    g.add(back, mid, core);
    g.position.set(x, y, VFX_Z + 0.08);
    g.rotation.z = rotOffset;
    this.spawn(g, life, [inkMat, outMat, inMat], (t) => {
      const pop = t < 0.2 ? 0.55 + (t / 0.2) * 0.65 : 1.2 - (t - 0.2) * 0.35;
      g.scale.setScalar(size * Math.max(0.1, pop));
      const fade = t > 0.55 ? 1 - (t - 0.55) / 0.45 : 1;
      inkMat.opacity = outMat.opacity = fade;
      inMat.opacity = fade;
      inkMat.transparent = outMat.transparent = fade < 1;
    });
  }

  /** Velocity-aligned spark needles that streak along their trajectory. */
  private sparkStreaks(
    x: number,
    y: number,
    color: number,
    count: number,
    speed: number,
    life: number,
    len: number,
    opts: { gravity?: number; dirX?: number; biasY?: number; spread?: number; additive?: boolean } = {},
  ): void {
    const mat = this.basic(color, 1, opts.additive ?? true, true);
    const g = new THREE.Group();
    const vel: THREE.Vector3[] = [];
    const meshes: THREE.Mesh[] = [];
    const spread = opts.spread ?? 1;
    const biasY = opts.biasY ?? 0.25;
    for (let i = 0; i < count; i++) {
      const m = this.mesh(this.streakGeo, mat, 12);
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.45 + Math.random() * 0.75);
      const dx =
        opts.dirX !== undefined
          ? opts.dirX * (0.55 + Math.random() * 0.85) + Math.cos(a) * 0.45 * spread
          : Math.cos(a) * spread;
      const dy = Math.sin(a) * 0.7 + biasY;
      const v = new THREE.Vector3(dx * s, dy * s, (Math.random() - 0.5) * s * 0.2);
      m.position.set(x, y, VFX_Z + (Math.random() - 0.5) * 0.2);
      m.scale.set(len * (0.6 + Math.random() * 0.9), 0.75 + Math.random() * 0.6, 1);
      m.rotation.z = Math.atan2(v.y, v.x);
      vel.push(v);
      meshes.push(m);
      g.add(m);
    }
    const grav = opts.gravity ?? 9;
    this.spawn(g, life, [mat], (t, dt) => {
      mat.opacity = 1 - t * t;
      mat.transparent = true;
      meshes.forEach((m, i) => {
        const v = vel[i];
        v.y -= grav * dt;
        m.position.addScaledVector(v, dt);
        m.rotation.z = Math.atan2(v.y, v.x);
        m.scale.x *= 1 - dt * 0.7;
      });
    });
  }

  /** Jagged electric arc jittering between two points. */
  private lightningArc(
    a: THREE.Vector3,
    b: THREE.Vector3,
    color: number,
    life = 0.24,
    jaggedness = 0.22,
    thick = 0.032,
  ): void {
    const segs = 5;
    const mat = this.basic(color, 1, true);
    const g = new THREE.Group();
    const bars: THREE.Mesh[] = [];
    for (let i = 0; i < segs; i++) {
      const m = this.mesh(this.cyl, mat, 13);
      bars.push(m);
      g.add(m);
    }
    const pts: THREE.Vector3[] = Array.from({ length: segs + 1 }, () => new THREE.Vector3());
    const pa = a.clone();
    const pb = b.clone();
    pa.z = pb.z = VFX_Z + 0.06;
    const perp = new THREE.Vector3(-(pb.y - pa.y), pb.x - pa.x, 0);
    if (perp.lengthSq() > 1e-6) perp.normalize();
    else perp.set(0, 1, 0);
    this.spawn(g, life, [mat], (t) => {
      pts[0].copy(pa);
      pts[segs].copy(pb);
      for (let i = 1; i < segs; i++) {
        const u = i / segs;
        pts[i].lerpVectors(pa, pb, u).addScaledVector(perp, (Math.random() - 0.5) * 2 * jaggedness);
      }
      for (let i = 0; i < segs; i++) this.segment(bars[i], pts[i], pts[i + 1], thick * (1 - t * 0.5));
      mat.opacity = 1 - t;
      mat.transparent = true;
    });
  }

  /**
   * Pure-visual mechanical wreckage (armor plates, gears, bolts, optional tires)
   * that bounces and tumbles across the rail (y = 0) and desk (DESK_LEVEL).
   */
  private bouncingShards(
    x: number,
    y: number,
    colors: readonly number[],
    count: number,
    speed: number,
    life: number,
    opts: { tires?: number; gears?: number; scale?: number; dirX?: number } = {},
  ): void {
    const mats = colors.map((c) => this.basic(c, 1, false, true));
    const rubberMat = opts.tires ? this.basic(INK, 1, false, true) : null;
    if (rubberMat) mats.push(rubberMat);
    const g = new THREE.Group();
    const items: { mesh: THREE.Mesh; vel: THREE.Vector3; spin: number }[] = [];
    const baseScale = opts.scale ?? 0.22;
    const tires = opts.tires ?? 0;
    const gears = opts.gears ?? Math.max(1, Math.floor(count / 4));
    for (let i = 0; i < count; i++) {
      const isTire = i < tires;
      const isGear = !isTire && i < tires + gears;
      const geo = isTire ? this.tireGeo : isGear ? this.gearGeo : i % 3 === 0 ? this.box : this.shardGeo;
      const mat = isTire && rubberMat ? rubberMat : mats[i % colors.length];
      const m = this.mesh(geo, mat, 11);
      const sc = baseScale * (isTire ? 1.4 : isGear ? 1.1 : 0.7 + Math.random() * 0.8);
      m.scale.set(sc, sc * (geo === this.box ? 0.55 : 1), sc);
      m.position.set(x + (Math.random() - 0.5) * 0.3, Math.max(0.08, y + (Math.random() - 0.5) * 0.2), VFX_Z + (Math.random() - 0.5) * 0.35);
      m.rotation.z = Math.random() * Math.PI * 2;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      const vx =
        opts.dirX !== undefined
          ? opts.dirX * (0.4 + Math.random() * 0.8) * s + Math.cos(a) * 0.35 * s
          : Math.cos(a) * s;
      const vy = Math.abs(Math.sin(a)) * s * 0.95 + s * 0.35;
      items.push({
        mesh: m,
        vel: new THREE.Vector3(vx, vy, (Math.random() - 0.5) * s * 0.25),
        spin: (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 11),
      });
      g.add(m);
    }
    this.spawn(g, life, mats, (t, dt) => {
      const fade = t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1;
      for (const m of mats) {
        m.opacity = fade;
        m.transparent = fade < 1;
      }
      for (const it of items) {
        it.vel.y -= 14 * dt;
        it.mesh.position.addScaledVector(it.vel, dt);
        const floor = (Math.abs(it.mesh.position.x) <= this.railEnd + 0.15 ? 0 : DESK_LEVEL) + 0.04;
        if (it.mesh.position.y <= floor && it.vel.y < 0) {
          it.mesh.position.y = floor;
          if (Math.abs(it.vel.y) > 0.75) {
            it.vel.y = -it.vel.y * 0.46;
            it.vel.x *= 0.72;
            it.vel.z *= 0.72;
            it.spin *= 0.68;
          } else {
            it.vel.y = 0;
            it.vel.x *= 0.84;
            it.vel.z *= 0.84;
            it.spin *= 0.82;
          }
        }
        it.mesh.rotation.z += it.spin * dt;
      }
    });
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
    opts: { gravity?: number; geo?: THREE.BufferGeometry; spread?: number; dirX?: number; additive?: boolean; doubleSide?: boolean } = {},
  ): void {
    const mat = this.basic(color, 1, opts.additive ?? false, opts.doubleSide ?? false);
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

  private expandingRing(x: number, y: number, color: number, r0: number, r1: number, life: number, additive = true, thick = false): void {
    const mat = this.basic(color, 1, additive);
    const m = this.mesh(thick ? this.ringThick : this.ring, mat);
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

  private pushScar(obj: THREE.Object3D, mats: THREE.Material[]): void {
    while (this.scars.length >= MAX_SCARS) {
      const old = this.scars.shift();
      if (old) {
        this.root.remove(old.obj);
        for (const m of old.mats) m.dispose();
      }
    }
    this.root.add(obj);
    this.scars.push({ obj, mats });
  }

  /** Scorched blast mark left on the rail/desk for the rest of the clash. */
  addScorch(x: number, radius: number): void {
    const darkMat = this.basic(INK, 0.72);
    const emberMat = this.basic(0xff6b21, 0.45, true);
    const g = new THREE.Group();
    const y = Math.abs(x) <= this.railEnd + 0.15 ? 0.018 : DESK_LEVEL + 0.018;
    const core = this.mesh(this.starGeo, darkMat, 1);
    core.rotation.x = -Math.PI / 2;
    core.rotation.z = Math.random() * Math.PI;
    core.scale.set(radius * 0.58, radius * 0.36, 1);
    const rim = this.mesh(this.ring, emberMat, 2);
    rim.rotation.x = -Math.PI / 2;
    rim.scale.set(radius * 0.62, radius * 0.38, 1);
    g.add(core, rim);
    g.position.set(x, y, 0.12);
    this.pushScar(g, [darkMat, emberMat]);
  }

  /** Comic crack decals stamped onto the workshop back wall during heavy hits. */
  addWallCrack(x: number, y: number, scale = 1): void {
    const mat = this.basic(INK, 0.65);
    const g = new THREE.Group();
    const rays = 6;
    for (let i = 0; i < rays; i++) {
      const m = this.mesh(this.box, mat, 1);
      const a = (i / rays) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const len = scale * (0.45 + Math.random() * 0.55);
      m.position.set(Math.cos(a) * len * 0.5, Math.sin(a) * len * 0.5, 0);
      m.rotation.z = a;
      m.scale.set(len, 0.045, 0.02);
      g.add(m);
    }
    const center = this.mesh(this.starGeo, mat, 1);
    center.scale.setScalar(scale * 0.22);
    g.add(center);
    g.position.set(x, Math.max(0.8, y), -3.72);
    this.pushScar(g, [mat]);
  }

  /** Broken slot emits trailing dark smoke and erratic short-circuit sparks. */
  addDamageSmoke(at: Anchor, life = 2.2): void {
    let acc = 0;
    this.spawn(new THREE.Group(), life, [], (_t, dt) => {
      acc += dt;
      if (acc < 0.13) return;
      acc = 0;
      const p = at();
      this.particles(p.x, p.y, 0x26282d, 2, 1.3, 0.55, 0.11, { geo: this.sphere, gravity: -1.8 });
      if (Math.random() < 0.55) {
        this.sparkStreaks(p.x, p.y, Math.random() < 0.5 ? GOLD : 0x62e8ff, 3, 4.2, 0.24, 0.28, { gravity: 10 });
      }
    });
  }

  /** Live thruster exhaust plume + red-zone overload arcs at the tail of a moving car. */
  syncThruster(side: Side, at: THREE.Vector3, facing: 1 | -1, thrustFrac: number, redZone: boolean, dt: number): void {
    let th = this.thrusters.get(side);
    if (!th) {
      const group = new THREE.Group();
      const outerMat = this.basic(0xff5a1f, 0.9, true);
      const innerMat = this.basic(0xfff4b8, 0.95, true);
      const outer = this.mesh(this.cone, outerMat, 9);
      const inner = this.mesh(this.cone, innerMat, 10);
      group.add(outer, inner);
      this.root.add(group);
      th = { group, outer, inner, outerMat, innerMat, sparkTimer: 0, phase: Math.random() * 6 };
      this.thrusters.set(side, th);
    }
    const active = thrustFrac > 0.02;
    th.group.visible = active;
    if (!active) return;
    th.phase += dt * 42;
    const flick = 0.82 + 0.3 * Math.sin(th.phase) + 0.15 * Math.cos(th.phase * 1.7);
    const len = (0.36 + thrustFrac * 0.65 + (redZone ? 0.28 : 0)) * flick;
    const rad = (0.14 + thrustFrac * 0.1 + (redZone ? 0.05 : 0)) * (0.9 + 0.15 * Math.cos(th.phase));
    th.group.position.set(at.x, at.y, VFX_Z * 0.25);
    th.outer.rotation.z = (Math.PI / 2) * facing;
    th.inner.rotation.z = (Math.PI / 2) * facing;
    th.outer.position.set(-facing * len * 0.45, 0, 0);
    th.inner.position.set(-facing * len * 0.28, 0, 0.02);
    th.outer.scale.set(rad, len, rad);
    th.inner.scale.set(rad * 0.52, len * 0.62, rad * 0.52);
    th.outerMat.color.setHex(redZone ? (Math.floor(th.phase) % 2 ? 0xff2d55 : 0xff7a1a) : 0xff6b21);
    th.sparkTimer += dt;
    if (redZone && th.sparkTimer > 0.085) {
      th.sparkTimer = 0;
      const arcEnd = new THREE.Vector3(at.x + facing * (0.4 + Math.random() * 0.9), at.y + (Math.random() - 0.3) * 0.5, 0);
      this.lightningArc(at, arcEnd, Math.random() < 0.5 ? 0xff2d55 : GOLD, 0.14, 0.14, 0.024);
    }
  }

  // ---- impacts ---------------------------------------------------------

  impact(x: number, y: number, energy: number, crit: boolean): void {
    const k = Math.min(1, energy / 900);
    this.flash(x, y, crit ? GOLD : 0xffffff, 0.42 + k * 0.55, 0.16);
    this.starburst(x, y, crit ? 0xffffff : 0xfff4b8, crit ? 0xff2d55 : GOLD, 0.5 + k * 0.7 + (crit ? 0.35 : 0), crit ? 0.3 : 0.22);
    this.expandingRing(x, y, crit ? GOLD : 0xff7a2a, 0.18, 0.95 + k * 1.35, 0.34, true, true);
    this.sparkStreaks(x, y, crit ? GOLD : 0xffa23a, 10 + Math.round(k * 16), 7 + k * 7, 0.38, 0.42 + k * 0.35);
    this.sparkStreaks(x, y, 0xffffff, 6 + Math.round(k * 6), 9 + k * 5, 0.26, 0.32, { gravity: 4 });
    // Keep dust low at wheel level so the machine silhouette and LED face stay crisp.
    this.dust(x, 0.08, 4 + Math.round(k * 4));
    if (crit || energy > 360) {
      this.bouncingShards(x, y, [0xededeb, 0xff5a1f, GOLD, 0x3a3d43], crit ? 10 : 5, 5 + k * 4, 1.3, {
        gears: crit ? 2 : 1,
        scale: 0.15 + k * 0.08,
      });
    }
    if (crit || energy > 450) {
      for (let i = 0; i < (crit ? 3 : 2); i++) {
        const a = Math.random() * Math.PI * 2;
        const r = 0.65 + k * 0.7;
        this.lightningArc(
          new THREE.Vector3(x, y, 0),
          new THREE.Vector3(x + Math.cos(a) * r, Math.max(0.08, y + Math.sin(a) * r), 0),
          crit ? 0xffd000 : 0x8be8ff,
          0.18,
          0.16,
          0.028,
        );
      }
    }
  }

  shockwave(x: number, y: number, radius: number, color = 0xff8a2a): void {
    this.expandingRing(x, y, color, 0.2, radius, 0.5, true, true);
    this.expandingRing(x, y, 0xffffff, 0.1, radius * 0.72, 0.32);
    const mat = this.basic(color, 0.18, true);
    const d = this.mesh(this.disc, mat);
    d.position.set(x, y, VFX_Z - 0.1);
    this.spawn(d, 0.32, [mat], (t) => {
      d.scale.setScalar(radius * 0.85 * (0.2 + 0.8 * t));
      mat.opacity = 0.18 * (1 - t);
    });
  }

  /** Bomb: mushroom cloud + comic starburst + radial shockwave + shrapnel. */
  blast(x: number, y: number, radius: number): void {
    const r = Math.max(1.1, radius);
    this.shockwave(x, y, r * 1.2, 0xff5a1f);
    this.expandingRing(x, y, GOLD, 0.25, r * 1.45, 0.42, true, true);
    this.starburst(x, y, 0xffffff, 0xff5a1f, r * 0.95, 0.34);
    this.flash(x, y, 0xfff0b0, Math.max(0.9, r * 0.6), 0.26);
    this.sparkStreaks(x, y, GOLD, 18, 9.5, 0.45, 0.55);
    this.particles(x, y, 0xff5a1f, 20, 6.5, 0.75, 0.14, { geo: this.sphere, gravity: 1.5, additive: true });
    // Mushroom cap rising above the blast.
    this.particles(x, y + 0.35, 0x26282d, 14, 3.2, 1.05, 0.22, { geo: this.sphere, gravity: -2.4 });
    this.bouncingShards(x, y, [0xff5a1f, 0x3a3d43, GOLD, 0xededeb], 14, 7.5, 1.6, { gears: 3, scale: 0.2 });
    this.addScorch(x, r * 0.95);
    this.addWallCrack(x, y + 0.7, 1.15);
  }

  /** Core destruction: total chassis shatter + multi-stage chain explosions. */
  explosion(x: number, y: number): void {
    this.blast(x, y, 2.2);
    this.starburst(x, y, 0xffffff, GOLD, 2.1, 0.42);
    this.bouncingShards(x, y, [0xededeb, 0x1e1f22, 0xff5a1f, GOLD], 22, 8.8, 2.1, {
      tires: 3,
      gears: 5,
      scale: 0.25,
    });
    this.addScorch(x, 1.6);
    this.addWallCrack(x, y + 0.9, 1.5);
    this.delayed(0.13, () => {
      if (this.disposed) return;
      this.starburst(x + 0.35, y + 0.25, 0xffffff, 0xff2d55, 1.35, 0.28);
      this.sparkStreaks(x + 0.35, y + 0.25, GOLD, 12, 8.5, 0.38, 0.48);
    });
    this.delayed(0.27, () => {
      if (this.disposed) return;
      this.starburst(x - 0.35, y + 0.18, 0xfff4b8, 0xff5a1f, 1.15, 0.28);
      this.particles(x - 0.35, y + 0.2, 0x26282d, 8, 2.8, 0.9, 0.18, { geo: this.sphere, gravity: -2.2 });
    });
  }

  dust(x: number, y: number, count = 8): void {
    this.particles(x, y, 0xcfcfca, count, 2.1, 0.5, 0.085, { geo: this.sphere, gravity: -0.35, spread: 1.4 });
  }

  wallBreak(x: number, y: number): void {
    this.starburst(x, y, 0xffffff, 0xff5a1f, 0.72, 0.22);
    this.dust(x, 0.1, 8);
    this.bouncingShards(x, y, [0xededeb, 0xff5a1f, 0x2fc4ff, GOLD], 10, 6.2, 1.35, { gears: 1, scale: 0.18 });
    this.sparkStreaks(x, y, 0xff9a3a, 8, 6.5, 0.3, 0.35);
  }

  partBurst(x: number, y: number, color = 0xffd000): void {
    this.starburst(x, y, 0xffffff, color, 0.78, 0.24);
    this.bouncingShards(x, y, [color, 0xededeb, 0x3a3d43], 10, 6.4, 1.45, { gears: 3, scale: 0.2 });
    this.sparkStreaks(x, y, color, 10, 7.2, 0.35, 0.38);
    this.lightningArc(
      new THREE.Vector3(x - 0.2, y, 0),
      new THREE.Vector3(x + 0.2, y + 0.45, 0),
      0x62e8ff,
      0.16,
      0.12,
      0.025,
    );
  }

  /** Spring / wedge upward launch: giant coil/slash wave + upward sonic cone + speed lines. */
  liftBurst(x: number, y: number, dir: number, part: 'spring' | 'wedge', vy: number): void {
    const k = Math.min(1.4, Math.max(0.7, Math.abs(vy) / 6));
    const baseY = Math.max(0.25, y * 0.45);
    const col = part === 'spring' ? GOLD : 0x2fc4ff;
    this.starburst(x, baseY, 0xffffff, col, 0.9 * k, 0.26);
    this.expandingRing(x, baseY, col, 0.25, 1.35 * k, 0.36, true, true);
    if (part === 'spring') {
      for (let i = 0; i < 3; i++) {
        this.delayed(i * 0.05, () => {
          if (!this.disposed) this.expandingRing(x, baseY + i * 0.28, GOLD, 0.22, 0.95 * k, 0.3, true, true);
        });
      }
    } else {
      const mat = this.basic(0x2fc4ff, 0.95, true, true);
      const slash = this.mesh(this.streakGeo, mat, 12);
      slash.position.set(x, baseY + 0.08, VFX_Z);
      slash.rotation.z = dir > 0 ? 0.62 : Math.PI - 0.62;
      slash.scale.set(1.9 * k, 1.5, 1);
      this.spawn(slash, 0.24, [mat], (t) => {
        slash.position.y = baseY + 0.08 + t * 0.9;
        slash.scale.x = (1.9 + t * 0.8) * k;
        mat.opacity = 1 - t;
      });
    }
    // Upward speed lines & sonic cone.
    const coneMat = this.basic(col, 0.6, true);
    const cone = this.mesh(this.cone, coneMat, 11);
    cone.position.set(x, baseY + 0.2, VFX_Z);
    this.spawn(cone, 0.3, [coneMat], (t) => {
      cone.position.y = baseY + 0.2 + t * 1.45 * k;
      cone.scale.set(0.45 * (1 - t * 0.4), 1.0 * k, 0.45);
      coneMat.opacity = 0.6 * (1 - t);
    });
    for (let i = 0; i < 6; i++) {
      const lMat = this.basic(0xffffff, 0.9, true, true);
      const line = this.mesh(this.streakGeo, lMat, 12);
      const ox = x + (i - 2.5) * 0.24;
      line.position.set(ox, 0.2, VFX_Z);
      line.rotation.z = Math.PI / 2;
      line.scale.set(0.75 * k, 0.7, 1);
      this.spawn(line, 0.28, [lMat], (t) => {
        line.position.y = 0.2 + t * (1.8 + (i % 2) * 0.6) * k;
        lMat.opacity = 1 - t;
      });
    }
    this.dust(x, 0.08, 8);
  }

  /** Heavy slam back onto the rail: shock dome + rail crater + flying chunks. */
  secondSlam(x: number, y: number, joules: number): void {
    const k = Math.min(1.5, Math.max(0.8, joules / 700));
    this.starburst(x, y + 0.15, 0xffffff, 0xff5a1f, 1.25 * k, 0.3);
    this.shockwave(x, y + 0.15, 1.65 * k, 0xffffff);
    this.expandingRing(x, y + 0.15, GOLD, 0.3, 1.8 * k, 0.4, true, true);
    this.sparkStreaks(x, y + 0.15, GOLD, 16, 8.5, 0.4, 0.45, { biasY: 0.55 });
    this.bouncingShards(x, y + 0.2, [0xededeb, 0x3a3d43, GOLD], 10, 6.2, 1.4, { gears: 1, scale: 0.18 });
    this.addScorch(x, 1.15 * k);
  }

  /** Cast anvil: vertical metallic impact pillar + scorch + white-hot sparks. */
  anvilSmash(x: number, y: number): void {
    const mat = this.basic(0xffffff, 0.9, true);
    const pillar = this.mesh(this.box, mat, 12);
    pillar.position.set(x, y + 0.6, VFX_Z);
    this.spawn(pillar, 0.24, [mat], (t) => {
      pillar.scale.set(0.28 * (1 - t * 0.5), 2.3 * (0.6 + t * 0.5), 0.1);
      mat.opacity = 1 - t;
    });
    this.starburst(x, y, 0xffffff, 0xb9bcc4, 1.0, 0.26);
    this.expandingRing(x, y, GOLD, 0.2, 1.25, 0.32, true, true);
    this.sparkStreaks(x, y, 0xffffff, 14, 8, 0.35, 0.42);
    this.addScorch(x, 0.85);
  }

  /** Duck head: manic yellow feathers and quack pop rings. */
  quackBurst(x: number, y: number): void {
    this.starburst(x, y + 0.25, 0xffffff, GOLD, 0.72, 0.22);
    this.expandingRing(x, y + 0.25, GOLD, 0.15, 1.05, 0.32);
    this.particles(x, y + 0.3, GOLD, 12, 4.8, 0.75, 0.16, {
      geo: this.featherGeo,
      gravity: 2.2,
      doubleSide: true,
    });
  }

  /** Inflatable hammer: comic squash starburst + orbiting dizzy stars over the victim. */
  hammerBonk(x: number, y: number, targetAt?: Anchor): void {
    this.starburst(x, y + 0.3, GOLD, 0xff2d55, 1.15, 0.28);
    this.expandingRing(x, y + 0.3, 0xff2d55, 0.2, 1.2, 0.32, true, true);
    this.sparkStreaks(x, y + 0.3, GOLD, 10, 6.5, 0.32, 0.34);
    const mat = this.basic(GOLD, 1, false, true);
    const g = new THREE.Group();
    const stars: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const m = this.mesh(this.starGeo, mat, 14);
      m.scale.setScalar(0.14);
      g.add(m);
      stars.push(m);
    }
    this.spawn(g, 0.95, [mat], (t, _dt, age) => {
      const p = targetAt ? targetAt() : new THREE.Vector3(x, y, 0);
      g.position.set(p.x, p.y + 0.72, VFX_Z + 0.1);
      stars.forEach((m, i) => {
        const a = age * 7 + (i / stars.length) * Math.PI * 2;
        m.position.set(Math.cos(a) * 0.42, Math.sin(a) * 0.13, 0);
        m.rotation.z = age * 9;
      });
      mat.opacity = t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1;
      mat.transparent = t > 0.75;
    });
  }

  // ---- oil -------------------------------------------------------------

  /** Droplets fly out of the nozzle toward the target stretch of rail. */
  oilSpray(fromX: number, x0: number, x1: number): void {
    const mat = this.basic(0x15161b);
    const g = new THREE.Group();
    const targets: number[] = [];
    const meshes: THREE.Mesh[] = [];
    for (let i = 0; i < 18; i++) {
      const m = this.mesh(this.sphere, mat);
      m.scale.set(0.08, 0.11, 0.08);
      m.position.set(fromX, 0.55, VFX_Z);
      g.add(m);
      meshes.push(m);
      targets.push(x0 + Math.random() * (x1 - x0));
    }
    this.spawn(g, 0.7, [mat], (t) => {
      meshes.forEach((m, i) => {
        const u = Math.min(1, t * 1.45 - i * 0.018);
        const tx = targets[i];
        m.position.x = fromX + (tx - fromX) * Math.max(0, u);
        m.position.y = 0.55 * (1 - u) + Math.sin(Math.max(0, u) * Math.PI) * 0.52 + 0.04;
        m.visible = u > 0;
      });
    });
  }

  /** Roaring wall of flames erupting across a lit oil slick. */
  oilFlameWall(x0: number, x1: number, life = 1.4): void {
    const matA = this.basic(0xff5a1f, 0.92, true);
    const matB = this.basic(GOLD, 0.92, true);
    const g = new THREE.Group();
    const cones: { mesh: THREE.Mesh; x: number; phase: number }[] = [];
    const n = 12;
    for (let i = 0; i < n; i++) {
      const m = this.mesh(this.cone, i % 2 ? matB : matA, 11);
      const px = x0 + ((x1 - x0) * (i + 0.5)) / n;
      g.add(m);
      cones.push({ mesh: m, x: px, phase: i * 1.3 });
    }
    this.spawn(g, life, [matA, matB], (t, _dt, age) => {
      for (const c of cones) {
        const h = 0.45 + 0.42 * Math.abs(Math.sin(age * 16 + c.phase));
        const w = 0.16 + 0.06 * Math.sin(age * 20 + c.phase);
        c.mesh.scale.set(w, h * (1 - t * 0.3), w);
        c.mesh.position.set(c.x, h * 0.45, VFX_Z * 0.5);
      }
      matA.opacity = matB.opacity = 0.92 * (1 - t * t);
    });
    this.particles((x0 + x1) / 2, 0.35, 0x26282d, 10, 2.5, 1.0, 0.16, { geo: this.sphere, gravity: -1.8 });
  }

  oilSlip(x: number, y: number): void {
    this.expandingRing(x, y + 0.05, 0x6fa8ff, 0.2, 1.05, 0.45, false, true);
    this.particles(x, y, 0x15161b, 8, 2.5, 0.55, 0.085, { geo: this.sphere, gravity: 3.5 });
  }

  /** Keeps one slick mesh per live oil zone; lit slicks flicker orange. */
  syncOil(zones: readonly OilZoneSnapshot[], time: number): void {
    while (this.slicks.length < zones.length) {
      const dark = this.basic(0x14151a, 0.88);
      const sheen = this.basic(0x7a5cff, 0.35, true);
      this.slickMats.push(dark, sheen);
      const mesh = this.mesh(this.plane, dark, 1);
      mesh.rotation.x = -Math.PI / 2;
      const sh = this.mesh(this.plane, sheen, 2);
      sh.rotation.x = -Math.PI / 2;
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
      sheen.opacity = (z.lit ? 0.78 : 0.35) * fade;
    });
  }

  /** Flames licking at `at` for `life` seconds (rocket / oil ignition and burn damage). */
  burn(at: Anchor, life = 0.9): void {
    const matA = this.basic(0xff5a1f, 0.92, true);
    const matB = this.basic(0xffd000, 0.92, true);
    const g = new THREE.Group();
    const cones: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const m = this.mesh(this.cone, i % 2 ? matB : matA);
      g.add(m);
      cones.push(m);
    }
    this.spawn(g, life, [matA, matB], (t, _dt, age) => {
      const p = at();
      g.position.set(p.x, p.y, VFX_Z);
      cones.forEach((c, i) => {
        const w = 0.11 + 0.05 * Math.sin(age * 22 + i);
        const h = 0.36 + 0.28 * Math.abs(Math.sin(age * 15 + i * 1.7));
        c.scale.set(w, h * (1 - t * 0.4), w);
        c.position.set((i - 2.5) * 0.12, 0.1 + h * 0.5, 0);
      });
      matA.opacity = matB.opacity = 0.92 * (1 - t * t);
    });
  }

  // ---- front parts -----------------------------------------------------

  /** Buzzsaw rooster-tail sparks + red-hot blade flash + bouncing steel shavings. */
  sawSparks(x: number, y: number, dir: number): void {
    this.sparkStreaks(x, y, 0xffe066, 18, 8.5, 0.34, 0.42, { dirX: -dir, biasY: 0.45, gravity: 10 });
    this.sparkStreaks(x, y, 0xff5a1f, 8, 7.2, 0.3, 0.34, { dirX: -dir, biasY: 0.65, gravity: 9 });
    this.bouncingShards(x, y, [0xb9bcc4, 0xffa23a], 5, 5, 0.85, { gears: 0, scale: 0.11, dirX: -dir });
    this.starburst(x, y, 0xffffff, 0xff8a2a, 0.48, 0.14);
  }

  /** Grapple rope or multi-strand magnet lightning tether. */
  tether(a: Anchor, b: Anchor, kind: 'grapple' | 'magnet', life = 0.7): void {
    const color = kind === 'grapple' ? 0xff5a1f : 0x6a7bff;
    const mat = this.basic(color, 1, kind === 'magnet');
    const capMat = this.basic(kind === 'grapple' ? 0xe5322d : 0xffffff, 1, kind === 'magnet');
    const g = new THREE.Group();
    const beams: THREE.Mesh[] = [];
    const n = kind === 'magnet' ? 4 : 1;
    for (let i = 0; i < n; i++) {
      const m = this.mesh(this.cyl, mat, 12);
      g.add(m);
      beams.push(m);
    }
    const cap = this.mesh(kind === 'grapple' ? this.starGeo : this.sphere, capMat, 13);
    cap.scale.setScalar(kind === 'grapple' ? 0.22 : 0.16);
    g.add(cap);
    let popped = false;
    this.spawn(g, life, [mat, capMat], (t, _dt, age) => {
      const pa = a();
      const pb = b();
      const reach = t < 0.35 ? t / 0.35 : 1 - (t - 0.35) / 0.65;
      const tip = pa.clone().lerp(pb, Math.max(0.02, reach));
      pa.z = tip.z = VFX_Z;
      if (!popped && t >= 0.35) {
        popped = true;
        this.starburst(tip.x, tip.y, 0xffffff, color, 0.48, 0.2);
        this.sparkStreaks(tip.x, tip.y, color, 8, 5, 0.25, 0.28);
      }
      beams.forEach((m, i) => {
        const off = n === 1 ? 0 : Math.sin(age * 36 + i * 1.9) * 0.16;
        this.segment(
          m,
          pa.clone().add(new THREE.Vector3(0, off, 0)),
          tip.clone().add(new THREE.Vector3(0, -off, 0)),
          kind === 'grapple' ? 0.042 : 0.026,
        );
      });
      cap.position.copy(tip);
      cap.rotation.z = age * 10;
      cap.visible = kind === 'grapple' || t < 0.65;
    });
  }

  /** Magnet yank: pulsing field rings + jagged arc burst at the stolen slot. */
  magnetPull(x: number, y: number): void {
    this.expandingRing(x, y, 0x6a7bff, 1.15, 0.15, 0.42, true, true);
    this.expandingRing(x, y, 0xffffff, 0.75, 0.1, 0.3);
    this.starburst(x, y, 0xffffff, 0x6a7bff, 0.65, 0.24);
    this.sparkStreaks(x, y, 0x9bd0ff, 10, 5.5, 0.3, 0.32);
  }

  /** mag_thief: violet gravity vortex on both machines and a heist snap arc. */
  thiefSwap(a: Anchor, b: Anchor): void {
    const pa = a();
    const pb = b();
    this.starburst(pa.x, pa.y, 0xffffff, 0xa855ff, 0.72, 0.28);
    this.starburst(pb.x, pb.y, 0xffffff, 0xa855ff, 0.85, 0.3);
    this.expandingRing(pb.x, pb.y, 0x141416, 1.1, 0.1, 0.42, false, true);
    this.expandingRing(pb.x, pb.y, 0xc79bff, 0.2, 1.2, 0.38, true, true);
    this.sparkStreaks(pa.x, pa.y, 0xc79bff, 10, 4.5, 0.35, 0.32);
    this.sparkStreaks(pb.x, pb.y, 0xc79bff, 12, 5.5, 0.38, 0.38);
    const mat = this.basic(0xc79bff, 1, true);
    const m = this.mesh(this.cyl, mat, 13);
    this.spawn(m, 0.38, [mat], (t) => {
      const s = a();
      const e = b();
      s.z = e.z = VFX_Z;
      const arcY = Math.sin(t * Math.PI) * 0.8;
      s.y += arcY;
      e.y += arcY;
      this.segment(m, s, e, 0.065 * (1 - t * 0.6));
      mat.opacity = 1 - t;
    });
  }

  // ---- core / toy parts ------------------------------------------------

  /** Reflect mirror: shattering prism barrier + ricochet laser beam toward the attacker. */
  reflectFlare(x: number, y: number, dir: number, targetX?: number): void {
    this.starburst(x, y, 0xffffff, 0x2fc4ff, 0.85, 0.25);
    this.expandingRing(x, y, 0x2fc4ff, 0.2, 1.35, 0.42, true, true);
    this.bouncingShards(x, y, [0xb8ecff, 0xffffff, 0x2fc4ff], 8, 5.5, 0.9, { gears: 0, scale: 0.15, dirX: dir });
    // Ricochet laser streak toward the rival.
    const tx = targetX ?? x + dir * 3.5;
    const beamMat = this.basic(0x9be8ff, 0.95, true);
    const coreMat = this.basic(0xffffff, 1, true);
    const g = new THREE.Group();
    const beam = this.mesh(this.cyl, beamMat, 12);
    const core = this.mesh(this.cyl, coreMat, 13);
    g.add(beam, core);
    const a = new THREE.Vector3(x, y, VFX_Z);
    const b = new THREE.Vector3(tx, y + 0.15, VFX_Z);
    this.segment(beam, a, b, 0.11);
    this.segment(core, a, b, 0.045);
    this.spawn(g, 0.26, [beamMat, coreMat], (t) => {
      const w = 1 - t;
      beam.scale.x = beam.scale.z = 0.11 * w;
      core.scale.x = core.scale.z = 0.045 * w;
      beamMat.opacity = 0.95 * w;
      coreMat.opacity = w;
    });
  }

  /** Two oversized golden toast slices launch high while a butter-gold shield shatters. */
  toastShield(at: Anchor): void {
    const slice = this.basic(0xe8a24a);
    const shield = this.basic(GOLD, 0.45, true);
    const g = new THREE.Group();
    const a = this.mesh(this.box, slice, 12);
    const b = this.mesh(this.box, slice, 12);
    a.scale.set(0.32, 0.36, 0.07);
    b.scale.set(0.32, 0.36, 0.07);
    const d = this.mesh(this.disc, shield, 11);
    d.scale.setScalar(0.65);
    g.add(a, b, d);
    const p0 = at();
    this.starburst(p0.x, p0.y, 0xffffff, GOLD, 0.72, 0.24);
    this.expandingRing(p0.x, p0.y, GOLD, 0.25, 1.15, 0.36, true, true);
    this.spawn(g, 0.8, [slice, shield], (t, _dt, age) => {
      const p = at();
      g.position.set(p.x, p.y, VFX_Z);
      const lift = Math.sin(Math.min(1, t * 1.1) * Math.PI) * 0.95;
      a.position.set(-0.28 - t * 0.5, lift, 0);
      b.position.set(0.28 + t * 0.5, lift * 0.85, 0);
      a.rotation.z = age * 9;
      b.rotation.z = -age * 8;
      shield.opacity = 0.45 * (1 - t);
      d.scale.setScalar(0.65 + t * 0.75);
      slice.opacity = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      slice.transparent = t > 0.7;
    });
  }

  /** mini_welder: blinding blue-white arc strobe + cascading slag sparks + steel plate. */
  plateShimmer(at: Anchor): void {
    const c0 = at();
    const plate = this.basic(0xb9bcc4, 0.9);
    const sheen = this.basic(0xffffff, 0.95, true);
    const g = new THREE.Group();
    const p = this.mesh(this.box, plate, 11);
    p.scale.set(0.58, 0.42, 0.05);
    const s = this.mesh(this.box, sheen, 12);
    s.scale.set(0.1, 0.48, 0.06);
    g.add(p, s);
    this.spawn(g, 0.8, [plate, sheen], (t) => {
      const c = at();
      g.position.set(c.x, c.y, VFX_Z);
      s.position.x = -0.32 + 0.64 * Math.min(1, t * 2.2);
      sheen.opacity = t < 0.5 ? 0.95 : 0;
      plate.opacity = 0.9 * (1 - Math.max(0, t - 0.6) / 0.4);
    });
    this.starburst(c0.x, c0.y, 0xffffff, 0x2fc4ff, 0.68, 0.22);
    this.bouncingShards(c0.x, c0.y, [0x9be8ff, GOLD, 0xffffff], 12, 5.2, 0.9, { gears: 0, scale: 0.1 });
  }

  /** nitro_brake: cryo vapor explosion + jagged ice crystal spikes. */
  cryoFreeze(x: number, y: number, targetAt?: Anchor): void {
    this.expandingRing(x, y, 0x9be8ff, 0.2, 1.5, 0.55, true, true);
    this.starburst(x, y, 0xffffff, 0x62e8ff, 0.85, 0.25);
    this.particles(x, y, 0xe8fbff, 12, 3.2, 0.65, 0.15, { geo: this.sphere, gravity: -0.6 });
    const mat = this.basic(0x9be8ff, 0.86, true);
    const g = new THREE.Group();
    for (let i = 0; i < 7; i++) {
      const m = this.mesh(this.iceGeo, mat, 12);
      const a = -Math.PI * 0.45 + (i / 6) * Math.PI * 0.9;
      m.position.set(Math.sin(a) * 0.45, Math.cos(a) * 0.28 + 0.1, 0);
      m.rotation.z = -a;
      m.scale.set(0.11, 0.36 + (i % 2) * 0.14, 0.11);
      g.add(m);
    }
    this.spawn(g, 0.85, [mat], (t) => {
      const p = targetAt ? targetAt() : new THREE.Vector3(x, y, 0);
      g.position.set(p.x, p.y, VFX_Z);
      const pop = t < 0.15 ? t / 0.15 : 1;
      g.scale.setScalar(pop);
      mat.opacity = 0.86 * (t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1);
    });
  }

  /** microwave_core: warped EM rings + high-voltage arcs wrapping the target. */
  microwaveZap(from: THREE.Vector3, targetAt: Anchor): void {
    const p = targetAt();
    this.shockwave(p.x, p.y, 1.2, 0xff7a1a);
    this.expandingRing(p.x, p.y, 0xb8ff3b, 0.2, 1.35, 0.45, true, true);
    for (let i = 0; i < 3; i++) {
      this.delayed(i * 0.06, () => {
        if (this.disposed) return;
        const tp = targetAt();
        this.lightningArc(from, tp, i % 2 ? 0xff7a1a : 0xd9ff42, 0.24, 0.26, 0.036);
        this.lightningArc(
          new THREE.Vector3(tp.x - 0.45, tp.y + 0.25, 0),
          new THREE.Vector3(tp.x + 0.45, tp.y - 0.15, 0),
          0xd9ff42,
          0.22,
          0.22,
          0.03,
        );
      });
    }
  }

  /** chrono_watch: giant spinning golden gear halo + icy time-ripple rings. */
  freezeRing(x: number, y: number): void {
    this.expandingRing(x, y, 0x9be8ff, 0.2, 1.5, 0.6, true, true);
    this.expandingRing(x, y, 0xffffff, 0.1, 1.0, 0.42);
    this.particles(x, y, 0x9be8ff, 10, 3.0, 0.8, 0.1, { geo: this.iceGeo, gravity: 1, additive: true });
    const gearMat = this.basic(GOLD, 0.82, true, true);
    const gear = this.mesh(this.gearGeo, gearMat, 12);
    gear.position.set(x, y + 0.15, VFX_Z - 0.05);
    this.spawn(gear, 0.72, [gearMat], (t, dt) => {
      gear.scale.setScalar(0.5 + t * 1.4);
      gear.rotation.z += dt * 7;
      gearMat.opacity = 0.82 * (1 - t);
    });
  }

  /** scream_chicken: 5 warped neon sonic cones + zigzag waves + fluttering feathers. */
  sonicRing(x: number, y: number, dir: number): void {
    for (let i = 0; i < 5; i++) {
      const mat = this.basic(i % 2 ? GOLD : 0xff4fa3, 1, true);
      const m = this.mesh(this.ringThick, mat, 12);
      m.position.set(x + dir * 0.12, y, VFX_Z);
      m.scale.setScalar(0.01);
      const delay = i * 0.065;
      this.spawn(m, 0.58 + delay, [mat], (_t, _dt, age) => {
        const u = Math.max(0, (age - delay) / 0.58);
        const wobble = 1 + 0.2 * Math.sin(age * 35 + i);
        m.scale.set((0.25 + u * 1.45) * wobble, (0.25 + u * 1.45) / wobble, 1);
        m.position.x = x + dir * (0.15 + u * 1.15);
        mat.opacity = Math.max(0, 1 - u);
      });
    }
    this.lightningArc(
      new THREE.Vector3(x, y, 0),
      new THREE.Vector3(x + dir * 1.35, y + 0.15, 0),
      0xff6fa8,
      0.26,
      0.2,
      0.032,
    );
    this.particles(x, y, 0xffe066, 14, 5.5, 0.85, 0.16, {
      geo: this.featherGeo,
      dirX: dir,
      gravity: 2.2,
      doubleSide: true,
    });
  }

  /** gas_canister missile corkscrewing across the rail with heavy smoke & fire. */
  missile(from: THREE.Vector3, toX: number): void {
    const body = this.basic(0xededeb);
    const band = this.basic(0xff2d55);
    const flame = this.basic(0xff7a1a, 0.95, true);
    const g = new THREE.Group();
    const dir = Math.sign(toX - from.x) || 1;
    const m = this.mesh(this.cone, body, 12);
    m.scale.set(0.12, 0.42, 0.12);
    m.rotation.z = (-Math.PI / 2) * dir;
    const stripe = this.mesh(this.box, band, 12);
    stripe.scale.set(0.14, 0.16, 0.14);
    const f = this.mesh(this.cone, flame, 11);
    f.scale.set(0.11, 0.42, 0.11);
    f.rotation.z = (Math.PI / 2) * dir;
    f.position.x = -0.34 * dir;
    g.add(m, stripe, f);
    g.position.set(from.x, from.y, VFX_Z);
    const dist = Math.abs(toX - from.x);
    let boomed = false;
    this.spawn(g, 0.55, [body, band, flame], (t) => {
      g.position.x = from.x + dir * dist * t;
      g.position.y = from.y + Math.sin(t * Math.PI) * 0.35 + Math.sin(t * Math.PI * 5) * 0.14;
      g.rotation.z = Math.cos(t * Math.PI * 5) * 0.25;
      if (Math.random() < 0.85) {
        this.particles(g.position.x - dir * 0.35, g.position.y, 0xffa23a, 1, 1.5, 0.32, 0.08, { gravity: 0.4, additive: true });
        this.particles(g.position.x - dir * 0.4, g.position.y, 0x3a3d43, 1, 1.1, 0.45, 0.11, { geo: this.sphere, gravity: -1.4 });
      }
      if (t > 0.97 && !boomed) {
        boomed = true;
        this.blast(toX, from.y, 1.15);
      }
    });
  }

  /** firework crackers: multi-color rockets popping into bright starburst shells. */
  crackers(from: THREE.Vector3, dir: number, count: number): void {
    const cols = [0xff5a1f, GOLD, 0x2fc4ff, 0xff2d55, 0x22e568];
    const mats = cols.map((c) => this.basic(c, 1, true));
    const g = new THREE.Group();
    const darts: THREE.Mesh[] = [];
    const n = Math.min(10, Math.max(3, count + 2));
    for (let i = 0; i < n; i++) {
      const m = this.mesh(this.cone, mats[i % cols.length], 12);
      m.scale.set(0.08, 0.22, 0.08);
      m.rotation.z = (-Math.PI / 2) * dir;
      g.add(m);
      darts.push(m);
    }
    let popped = false;
    this.spawn(g, 0.65, mats, (t) => {
      darts.forEach((m, i) => {
        const u = Math.max(0, t * 1.35 - i * 0.045);
        m.position.set(
          from.x + dir * u * (1.8 + i * 0.16),
          from.y + Math.sin(u * Math.PI) * (0.35 + (i % 3) * 0.14),
          VFX_Z,
        );
        m.visible = u > 0 && u < 1;
      });
      for (const mt of mats) mt.opacity = 1 - t * t;
      if (!popped && t > 0.55) {
        popped = true;
        const bx = from.x + dir * 1.85;
        this.starburst(bx, from.y + 0.2, 0xffffff, cols[0], 0.72, 0.26);
        this.sparkStreaks(bx, from.y + 0.2, GOLD, 10, 6.5, 0.4, 0.35);
        this.sparkStreaks(bx + dir * 0.35, from.y + 0.35, 0x2fc4ff, 8, 6.0, 0.38, 0.32);
      }
    });
  }

  /** thermo shrapnel: razor-sharp metal shards + sparks spraying outward. */
  shrapnel(x: number, y: number): void {
    this.starburst(x, y, 0xffffff, 0xff5a1f, 0.75, 0.22);
    this.bouncingShards(x, y, [0xb9bcc4, 0xff5a1f, GOLD], 14, 7.8, 1.35, { gears: 2, scale: 0.16 });
    this.sparkStreaks(x, y, 0xff7a1a, 12, 8.2, 0.36, 0.38);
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

  /** Drops every transient effect, thruster flame and battle scar (a new clash is starting). */
  clear(): void {
    for (const f of this.fx) this.kill(f);
    this.fx.length = 0;
    this.crowns.clear();
    for (const s of this.slicks) s.mesh.visible = s.sheen.visible = false;
    for (const sc of this.scars) {
      this.root.remove(sc.obj);
      for (const m of sc.mats) m.dispose();
    }
    this.scars.length = 0;
    for (const th of this.thrusters.values()) th.group.visible = false;
  }

  /** Moves the rail/desk boundary for `shortTrack`; effects spawned afterwards land in the right place. */
  setRailEnd(end: number): void {
    this.railEnd = end;
  }

  /** Which side's crown and thruster effects to drop. */
  clearSide(side: Side): void {
    this.setCrown(side, null);
    const th = this.thrusters.get(side);
    if (th) th.group.visible = false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.scene.remove(this.root);
    for (const m of this.slickMats) m.dispose();
    for (const th of this.thrusters.values()) {
      this.root.remove(th.group);
      th.outerMat.dispose();
      th.innerMat.dispose();
    }
    this.thrusters.clear();
    for (const g of this.geos) g.dispose();
  }
}
