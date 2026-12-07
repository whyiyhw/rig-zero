/**
 * RIG-0 v2 procedural toy-factory geometry.
 *
 * Every one of the 27 parts, the 3 chassis and the junk wall block is built from
 * primitives with the shared matte Toon + inverted-hull outline look, so the game
 * is fully playable (and photographable) before any Tripo GLB lands.
 *
 * Conventions: chassis-local space, +x = nose, +y = up, camera sees the +z face.
 * Parts are centred on their slot anchor; chassis sit on the rail at y = 0 and
 * carry six `slot:<SlotId>` anchors at the `@core` SLOT_OFFSETS.
 *
 * Nothing here is cached at module level: each call returns fresh geometry and
 * materials that the caller owns (see `disposeObject3D`).
 */
import * as THREE from 'three';
import { PALETTE, createOutlinedMesh } from '@scene/toonOutline';
import { PART_IDS, SLOT_IDS, type ChassisId, type PartId, type SlotId, type StarLevel } from '@core/clashTypes';
import { SLOT_OFFSETS } from '@core/parts';

export const SLOT_ANCHOR_PREFIX = 'slot:';
export const STAR_DECOR_NAME = 'star_decor';

export const TOY_COLORS = {
  ...PALETTE,
  cyan: 0x2fc4ff,
  purple: 0x8d5cf6,
  pink: 0xff6fa8,
  red: 0xe5322d,
  gold: 0xffc21a,
  steel: 0xb9bcc4,
  duck: 0xffd83a,
  rubber: 0xff8fb1,
} as const;
const C = TOY_COLORS;

type Vec3 = readonly [number, number, number];

function add(
  g: THREE.Object3D,
  geom: THREE.BufferGeometry,
  color: number,
  pos: Vec3 = [0, 0, 0],
  rot: Vec3 = [0, 0, 0],
  thick = 2.2,
): THREE.Mesh {
  const m = createOutlinedMesh(geom, color, thick);
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  g.add(m);
  return m;
}

const HALF_PI = Math.PI / 2;
/** Cylinder whose axis runs along the nose (+x). */
const cylX = (rt: number, rb: number, len: number, seg = 18) => new THREE.CylinderGeometry(rt, rb, len, seg);
const ALONG_X: Vec3 = [0, 0, -HALF_PI];
/** Cylinder facing the camera (axis +z). */
const FACE_Z: Vec3 = [HALF_PI, 0, 0];
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const sph = (r: number, ws = 16, hs = 12) => new THREE.SphereGeometry(r, ws, hs);

function wedgeGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  // Tip low at the nose (+x), rising toward the tail so it scoops under a rival.
  const s = new THREE.Shape();
  s.moveTo(w * 0.5, 0);
  s.lineTo(-w * 0.5, 0);
  s.lineTo(-w * 0.5, h);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  geo.translate(0, -h * 0.5, -d * 0.5);
  return geo;
}

function helixGeometry(len: number, radius: number, turns: number, tube: number): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const n = turns * 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3((t - 0.5) * len, Math.sin(a) * radius, Math.cos(a) * radius));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, tube, 8, false);
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

type PartBuilder = (g: THREE.Group) => void;

const PART_BUILDERS: Readonly<Record<PartId, PartBuilder>> = {
  rocket(g) {
    add(g, cylX(0.17, 0.17, 0.46), C.bodyWhite, [0, 0, 0], ALONG_X);
    add(g, cylX(0.0, 0.17, 0.26), C.safetyOrange, [0.35, 0, 0], [0, 0, -HALF_PI]);
    add(g, cylX(0.19, 0.13, 0.12), C.charcoal, [-0.28, 0, 0], [0, 0, HALF_PI]);
    add(g, box(0.22, 0.2, 0.06), C.calibYellow, [-0.18, 0.2, 0], [0, 0, 0.35]);
    add(g, box(0.22, 0.2, 0.06), C.calibYellow, [-0.18, -0.2, 0], [0, 0, -0.35]);
    add(g, new THREE.TorusGeometry(0.17, 0.035, 8, 20), C.safetyOrange, [0.05, 0, 0], [0, HALF_PI, 0], 1.6);
  },
  firework(g) {
    const cols = [C.safetyOrange, C.calibYellow, C.red];
    const ys: Vec3[] = [[0, 0.12, 0], [0, -0.1, 0.1], [0, -0.1, -0.1]];
    ys.forEach((p, i) => {
      add(g, cylX(0.1, 0.1, 0.46, 14), cols[i], p, ALONG_X);
      add(g, cylX(0.0, 0.1, 0.1, 14), C.bodyWhite, [p[0] + 0.28, p[1], p[2]], ALONG_X);
      add(g, cylX(0.015, 0.015, 0.14, 6), C.charcoal, [p[0] - 0.3, p[1], p[2]], ALONG_X, 1.2);
    });
    add(g, box(0.1, 0.34, 0.34), C.charcoal, [0, 0, 0], [0, 0, 0], 1.6).scale.set(0.5, 0.7, 0.6);
  },
  twin_turbo(g) {
    for (const y of [0.15, -0.15]) {
      add(g, cylX(0.2, 0.2, 0.34, 20), C.bodyWhite, [0, y, 0], ALONG_X);
      add(g, cylX(0.2, 0.2, 0.05, 20), C.safetyOrange, [0.2, y, 0], ALONG_X, 1.6);
      add(g, cylX(0.15, 0.15, 0.03, 18), C.smokedAcrylic, [0.23, y, 0], ALONG_X, 1.2);
      add(g, box(0.02, 0.26, 0.04), C.steel, [0.25, y, 0], [0, 0, 0], 1);
      add(g, box(0.02, 0.26, 0.04), C.steel, [0.25, y, 0], [0, 0, HALF_PI], 1);
    }
    add(g, box(0.2, 0.1, 0.3), C.charcoal, [-0.1, 0, 0], [0, 0, 0], 1.6);
  },
  nitro_brake(g) {
    add(g, cylX(0.18, 0.18, 0.4), C.bodyWhite, [0.02, 0, 0], ALONG_X);
    add(g, cylX(0.185, 0.185, 0.08), C.cyan, [0.02, 0, 0], ALONG_X, 1.6);
    add(g, cylX(0.26, 0.12, 0.18), C.charcoal, [-0.3, 0, 0], [0, 0, HALF_PI]);
    add(g, cylX(0.0, 0.14, 0.16), C.cyan, [0.28, 0, 0], ALONG_X);
    add(g, cylX(0.04, 0.04, 0.1, 8), C.calibYellow, [0.05, 0.22, 0], [0, 0, 0], 1.4);
    add(g, sph(0.06, 10, 8), C.calibYellow, [0.05, 0.3, 0], [0, 0, 0], 1.4);
  },
  gas_canister(g) {
    add(g, cylX(0.2, 0.2, 0.48, 20), C.red, [0, 0, 0], ALONG_X);
    add(g, sph(0.2, 20, 10), C.red, [0.24, 0, 0]);
    add(g, sph(0.2, 20, 10), C.red, [-0.24, 0, 0]);
    add(g, cylX(0.205, 0.205, 0.07, 20), C.calibYellow, [0, 0, 0], ALONG_X, 1.6);
    add(g, cylX(0.05, 0.05, 0.1, 10), C.charcoal, [0, 0.24, 0], [0, 0, 0], 1.4);
    add(g, cylX(0.04, 0.07, 0.12, 10), C.steel, [-0.4, 0, 0], [0, 0, HALF_PI], 1.4);
  },
  warp_thruster(g) {
    add(g, new THREE.TorusGeometry(0.2, 0.07, 10, 28), C.purple, [0, 0, 0], [0, HALF_PI, 0]);
    add(g, cylX(0.14, 0.14, 0.04, 20), C.ledGreen, [0, 0, 0], ALONG_X, 1.2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + HALF_PI;
      add(g, box(0.3, 0.05, 0.1), C.charcoal, [-0.12, Math.sin(a) * 0.26, Math.cos(a) * 0.26], [a, 0, 0], 1.4);
    }
    add(g, cylX(0.0, 0.1, 0.18), C.calibYellow, [-0.34, 0, 0], [0, 0, HALF_PI]);
  },
  anvil(g) {
    add(g, box(0.5, 0.1, 0.32), C.charcoal, [0, -0.17, 0]);
    add(g, box(0.22, 0.16, 0.26), C.charcoal, [0, -0.04, 0]);
    add(g, box(0.62, 0.17, 0.36), C.charcoal, [0, 0.1, 0]);
    add(g, cylX(0.0, 0.17, 0.2, 4), C.charcoal, [0.4, 0.1, 0], ALONG_X).scale.set(1, 1, 1.6);
    add(g, box(0.5, 0.03, 0.38), C.calibYellow, [0, 0.2, 0], [0, 0, 0], 1.4);
  },
  spring(g) {
    add(g, helixGeometry(0.5, 0.14, 4.5, 0.04), C.calibYellow, [0, 0, 0], [0, 0, 0], 2);
    add(g, cylX(0.2, 0.2, 0.05, 18), C.charcoal, [-0.3, 0, 0], ALONG_X);
    add(g, cylX(0.2, 0.2, 0.05, 18), C.charcoal, [0.3, 0, 0], ALONG_X);
    add(g, cylX(0.06, 0.06, 0.5, 8), C.steel, [0, 0, 0], ALONG_X, 1.2);
  },
  wedge(g) {
    add(g, wedgeGeometry(0.72, 0.34, 0.54), C.calibYellow, [0, 0, 0], [0, 0, 0], 2.4);
    for (let i = -1; i <= 1; i++) {
      add(g, box(0.1, 0.04, 0.05), C.charcoal, [i * 0.17, -0.02 + i * 0.07, 0.28], [0, 0, 0.45], 1.4);
    }
  },
  oil_sprayer(g) {
    add(g, cylX(0.2, 0.2, 0.34, 18), C.charcoal, [-0.05, 0, 0], [0, 0, 0]);
    add(g, cylX(0.205, 0.205, 0.05, 18), C.calibYellow, [-0.05, 0.04, 0], [0, 0, 0], 1.6);
    add(g, cylX(0.05, 0.05, 0.26, 10), C.safetyOrange, [0.25, 0.06, 0], ALONG_X, 1.6);
    add(g, cylX(0.09, 0.09, 0.05, 12), C.charcoal, [0.4, 0.06, 0], ALONG_X, 1.4);
    const drop = add(g, sph(0.07, 12, 10), C.calibYellow, [-0.05, 0.25, 0], [0, 0, 0], 1.6);
    drop.scale.set(1, 1.35, 1);
  },
  buzzsaw(g) {
    add(g, cylX(0.28, 0.28, 0.06, 28), C.steel, [0, 0, 0], FACE_Z);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      add(g, box(0.1, 0.1, 0.05), C.bodyWhite, [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0], [0, 0, a + Math.PI / 4], 1.4);
    }
    add(g, cylX(0.1, 0.1, 0.09, 14), C.safetyOrange, [0, 0, 0], FACE_Z, 1.6);
    add(g, cylX(0.035, 0.035, 0.11, 8), C.charcoal, [0, 0, 0], FACE_Z, 1);
  },
  suction_grapple(g) {
    add(g, cylX(0.2, 0.08, 0.2, 20), C.safetyOrange, [0.25, 0, 0], ALONG_X);
    add(g, cylX(0.22, 0.22, 0.04, 20), C.red, [0.36, 0, 0], ALONG_X, 1.6);
    add(g, cylX(0.07, 0.07, 0.4, 10), C.charcoal, [-0.05, 0, 0], ALONG_X);
    add(g, new THREE.TorusGeometry(0.12, 0.035, 8, 18), C.calibYellow, [-0.22, 0, 0], [0, HALF_PI, 0], 1.4);
  },
  bomb(g) {
    add(g, sph(0.24, 22, 16), C.charcoal);
    add(g, new THREE.TorusGeometry(0.245, 0.03, 8, 28), C.calibYellow, [0, 0, 0], [0, 0, 0], 1.4);
    add(g, cylX(0.06, 0.06, 0.09, 10), C.steel, [0, 0.26, 0], [0, 0, 0], 1.4);
    add(g, cylX(0.015, 0.015, 0.14, 6), C.safetyOrange, [0.04, 0.35, 0], [0, 0, -0.5], 1.2);
    add(g, sph(0.04, 8, 6), C.calibYellow, [0.1, 0.42, 0], [0, 0, 0], 1.2);
  },
  magnet(g) {
    add(g, new THREE.TorusGeometry(0.18, 0.09, 10, 24, Math.PI), C.red, [0.02, 0, 0], [0, 0, -HALF_PI]);
    add(g, box(0.16, 0.1, 0.18), C.bodyWhite, [0.2, 0.18, 0], [0, 0, 0], 1.6);
    add(g, box(0.16, 0.1, 0.18), C.bodyWhite, [0.2, -0.18, 0], [0, 0, 0], 1.6);
    add(g, box(0.14, 0.2, 0.2), C.charcoal, [-0.2, 0, 0], [0, 0, 0], 1.6);
  },
  reflect_mirror(g) {
    add(g, cylX(0.26, 0.26, 0.08, 6), C.safetyOrange, [0, 0, 0], FACE_Z);
    add(g, cylX(0.21, 0.21, 0.1, 6), C.cyan, [0, 0, 0.0], FACE_Z, 1.4);
    add(g, box(0.05, 0.4, 0.04), C.bodyWhite, [-0.06, 0.02, 0.06], [0, 0, 0.5], 1);
    add(g, cylX(0.04, 0.04, 0.2, 8), C.charcoal, [0, -0.3, 0], [0, 0, 0], 1.4);
  },
  mag_thief(g) {
    add(g, sph(0.2, 18, 14), C.purple, [-0.04, 0, 0]);
    add(g, box(0.42, 0.1, 0.06), C.charcoal, [-0.04, 0.05, 0.19], [0, 0, 0], 1.2); // bandit mask
    add(g, sph(0.035, 8, 6), C.calibYellow, [0.04, 0.05, 0.23], [0, 0, 0], 1);
    add(g, sph(0.035, 8, 6), C.calibYellow, [-0.12, 0.05, 0.23], [0, 0, 0], 1);
    for (let i = -1; i <= 1; i++) {
      add(g, cylX(0.0, 0.045, 0.2, 8), C.steel, [0.28, i * 0.1, 0], ALONG_X, 1.4);
    }
    add(g, new THREE.TorusGeometry(0.14, 0.03, 8, 14, Math.PI), C.red, [-0.2, 0.2, 0], [0, 0, 0], 1.2);
  },
  microwave_core(g) {
    add(g, box(0.56, 0.42, 0.44), C.bodyWhite);
    add(g, box(0.34, 0.26, 0.04), C.smokedAcrylic, [-0.06, 0, 0.23], [0, 0, 0], 1.2);
    add(g, box(0.06, 0.34, 0.04), C.charcoal, [0.2, 0, 0.23], [0, 0, 0], 1.2);
    add(g, sph(0.035, 8, 6), C.ledGreen, [0.2, 0.12, 0.26], [0, 0, 0], 1);
    add(g, cylX(0.04, 0.04, 0.03, 10), C.safetyOrange, [0.2, -0.05, 0.26], FACE_Z, 1);
    add(g, box(0.34, 0.03, 0.34), C.calibYellow, [-0.06, 0.225, 0], [0, 0, 0], 1);
  },
  chrono_watch(g) {
    add(g, cylX(0.22, 0.22, 0.08, 28), C.gold, [0, 0, 0], FACE_Z);
    add(g, cylX(0.18, 0.18, 0.09, 28), C.bodyWhite, [0, 0, 0.01], FACE_Z, 1.4);
    add(g, box(0.02, 0.15, 0.03), C.charcoal, [0, 0.07, 0.07], [0, 0, 0], 1);
    add(g, box(0.1, 0.02, 0.03), C.charcoal, [0.04, 0, 0.07], [0, 0, 0.5], 1);
    add(g, cylX(0.04, 0.04, 0.08, 10), C.gold, [0, 0.26, 0], [0, 0, 0], 1.4);
    add(g, box(0.2, 0.12, 0.05), C.charcoal, [0, -0.26, 0], [0, 0, 0], 1.4);
  },
  duck_head(g) {
    add(g, sph(0.22, 20, 16), C.duck, [-0.03, -0.04, 0]);
    add(g, sph(0.15, 18, 14), C.duck, [0.1, 0.16, 0]);
    add(g, box(0.18, 0.06, 0.2), C.safetyOrange, [0.27, 0.13, 0], [0, 0, 0], 1.6);
    add(g, sph(0.03, 8, 6), C.charcoal, [0.15, 0.22, 0.12], [0, 0, 0], 1);
    add(g, sph(0.03, 8, 6), C.charcoal, [0.15, 0.22, -0.12], [0, 0, 0], 1);
  },
  scream_chicken(g) {
    add(g, sph(0.19, 18, 14), C.bodyWhite, [0, -0.12, 0]).scale.set(1, 1.1, 1);
    add(g, sph(0.12, 16, 12), C.bodyWhite, [0.06, 0.12, 0]);
    add(g, cylX(0.0, 0.05, 0.16, 8), C.safetyOrange, [0.2, 0.1, 0], ALONG_X, 1.4);
    add(g, box(0.05, 0.1, 0.05), C.red, [0.04, 0.27, 0], [0, 0, 0.2], 1.2);
    add(g, box(0.05, 0.08, 0.05), C.red, [-0.03, 0.26, 0], [0, 0, -0.2], 1.2);
    add(g, sph(0.025, 8, 6), C.charcoal, [0.12, 0.15, 0.1], [0, 0, 0], 1);
    add(g, box(0.04, 0.16, 0.04), C.safetyOrange, [-0.05, -0.34, 0], [0, 0, 0], 1.2);
    add(g, box(0.04, 0.16, 0.04), C.safetyOrange, [0.08, -0.34, 0], [0, 0, 0], 1.2);
  },
  toaster_eject(g) {
    add(g, box(0.54, 0.3, 0.42), C.steel, [0, -0.08, 0]);
    add(g, box(0.18, 0.02, 0.3), C.charcoal, [-0.12, 0.08, 0], [0, 0, 0], 1);
    add(g, box(0.18, 0.02, 0.3), C.charcoal, [0.12, 0.08, 0], [0, 0, 0], 1);
    add(g, box(0.15, 0.2, 0.05), C.calibYellow, [-0.12, 0.2, 0], [0, 0, 0.1], 1.6);
    add(g, box(0.15, 0.2, 0.05), C.safetyOrange, [0.12, 0.2, 0], [0, 0, -0.1], 1.6);
    add(g, box(0.1, 0.05, 0.04), C.red, [0.2, -0.08, 0.22], [0, 0, 0], 1);
  },
  inflatable_hammer(g) {
    add(g, cylX(0.05, 0.05, 0.5, 10), C.calibYellow, [-0.02, -0.04, 0]);
    add(g, cylX(0.2, 0.2, 0.5, 18), C.pink, [0, 0.16, 0], FACE_Z).rotation.set(0, 0, HALF_PI);
    add(g, cylX(0.205, 0.205, 0.08, 18), C.calibYellow, [0, 0.16, 0], [0, 0, HALF_PI], 1.6);
    add(g, sph(0.07, 10, 8), C.safetyOrange, [0, -0.3, 0], [0, 0, 0], 1.6);
  },
  mini_welder(g) {
    add(g, box(0.34, 0.2, 0.26), C.safetyOrange, [-0.06, -0.12, 0]);
    add(g, cylX(0.0, 0.07, 0.24, 10), C.charcoal, [0.22, -0.1, 0], ALONG_X);
    add(g, sph(0.05, 8, 6), C.cyan, [0.35, -0.1, 0], [0, 0, 0], 1);
    add(g, sph(0.19, 18, 14, ), C.charcoal, [-0.08, 0.12, 0]).scale.set(1, 0.85, 0.85);
    add(g, box(0.18, 0.06, 0.04), C.cyan, [-0.0, 0.14, 0.15], [0, 0, 0], 1);
  },
  crown_beacon(g) {
    add(g, cylX(0.2, 0.22, 0.12, 20), C.gold, [0, -0.18, 0]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      add(g, cylX(0.0, 0.065, 0.24, 8), C.gold, [Math.cos(a) * 0.17, -0.02, Math.sin(a) * 0.17], [0, 0, 0], 1.6);
    }
    add(g, sph(0.05, 10, 8), C.red, [0, -0.16, 0.22], [0, 0, 0], 1);
    add(g, cylX(0.07, 0.09, 0.1, 12), C.charcoal, [0, 0.0, 0], [0, 0, 0], 1.4);
    add(g, sph(0.09, 14, 10), C.red, [0, 0.12, 0], [0, 0, 0], 1.6);
  },
  bumper_pad(g) {
    // A fat rubber bumper on two steel brackets, nose forward.
    add(g, cylX(0.2, 0.2, 0.5, 20), C.rubber, [0.06, 0, 0], FACE_Z).rotation.set(HALF_PI, 0, 0);
    add(g, box(0.12, 0.42, 0.46), C.cyan, [0.24, 0, 0]);
    add(g, box(0.05, 0.3, 0.38), C.calibYellow, [0.31, 0, 0], [0, 0, 0], 1.4);
    for (const z of [0.14, -0.14]) add(g, box(0.26, 0.06, 0.06), C.steel, [-0.12, -0.06, z], [0, 0, 0], 1.2);
  },
  jet_skates(g) {
    // Two roller skates with a small jet nozzle each.
    for (const z of [0.12, -0.12]) {
      add(g, box(0.36, 0.14, 0.14), C.purple, [0, 0.04, z]);
      add(g, box(0.14, 0.14, 0.14), C.purple, [-0.11, 0.17, z], [0, 0, 0], 1.6);
      for (const x of [0.12, -0.12]) add(g, cylX(0.05, 0.05, 0.04, 12), C.charcoal, [x, -0.08, z], FACE_Z, 1.2);
      add(g, cylX(0.05, 0.07, 0.12, 12), C.safetyOrange, [-0.24, 0.04, z], [0, 0, HALF_PI], 1.4);
    }
  },
  party_horn(g) {
    // A striped party horn pointing forward with a curled paper tongue.
    add(g, cylX(0.04, 0.16, 0.46, 18), C.pink, [0.02, 0, 0], ALONG_X);
    for (const x of [-0.1, 0.06]) add(g, cylX(0.11 + x * 0.3, 0.11 + x * 0.3, 0.04, 18), C.calibYellow, [x, 0, 0], ALONG_X, 1.2);
    add(g, new THREE.TorusGeometry(0.08, 0.02, 8, 16, Math.PI * 1.5), C.cyan, [-0.3, 0.04, 0], [0, 0, 0], 1);
    add(g, box(0.08, 0.16, 0.08), C.charcoal, [-0.04, -0.2, 0], [0, 0, 0], 1.2);
  },
};

/** Gold rim (Lv.2) or dual halos (Lv.3); camera-facing, unlit so they always read. */
export function buildStarDecor(star: StarLevel): THREE.Group | null {
  if (star < 2) return null;
  const g = new THREE.Group();
  g.name = STAR_DECOR_NAME;
  const mat = () => new THREE.MeshBasicMaterial({ color: C.gold });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.022, 8, 40), mat());
  rim.position.z = 0.24;
  g.add(rim);
  if (star >= 3) {
    const outer = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.018, 8, 40), new THREE.MeshBasicMaterial({ color: 0xfff1a8 }));
    outer.position.z = 0.24;
    outer.userData.spin = 0.9;
    g.add(outer);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), mat());
      stud.position.set(Math.cos(a) * 0.43, Math.sin(a) * 0.43, 0.24);
      outer.add(stud);
      stud.position.z = 0;
    }
    outer.position.z = 0.24;
  }
  g.userData.star = star;
  return g;
}

export function buildProceduralPart(id: PartId): THREE.Group {
  const g = new THREE.Group();
  g.name = `part_${id}`;
  PART_BUILDERS[id](g);
  return g;
}

export function buildProceduralPartWithStar(id: PartId, star: StarLevel): THREE.Group {
  const g = buildProceduralPart(id);
  const decor = buildStarDecor(star);
  if (decor) g.add(decor);
  return g;
}

export const PROCEDURAL_PART_IDS: readonly PartId[] = PART_IDS;

// ---------------------------------------------------------------------------
// Chassis
// ---------------------------------------------------------------------------

/** Adds the six `slot:<id>` anchors at the core SLOT_OFFSETS (no-op for ones already present). */
export function addMountPoints(root: THREE.Object3D): void {
  for (const slot of SLOT_IDS) {
    const name = SLOT_ANCHOR_PREFIX + slot;
    if (root.getObjectByName(name)) continue;
    const anchor = new THREE.Object3D();
    anchor.name = name;
    const [x, y] = SLOT_OFFSETS[slot];
    anchor.position.set(x, y, 0);
    root.add(anchor);
  }
}

export function mountPointOf(root: THREE.Object3D, slot: SlotId): THREE.Object3D | null {
  return root.getObjectByName(SLOT_ANCHOR_PREFIX + slot) ?? null;
}

/** Shelves + struts that hold the six slot positions to the deck. */
function addRacks(g: THREE.Group, deckTop: number, color: number): void {
  for (const slot of SLOT_IDS) {
    const [x, y] = SLOT_OFFSETS[slot];
    const shelfY = y - 0.24;
    if (shelfY <= deckTop + 0.02) continue;
    add(g, box(0.4, 0.04, 0.44), color, [x, shelfY, 0], [0, 0, 0], 1.6);
    add(g, box(0.04, shelfY - deckTop, 0.04), C.charcoal, [x - 0.14, (shelfY + deckTop) / 2, 0.16], [0, 0, 0], 1.2);
    add(g, box(0.04, shelfY - deckTop, 0.04), C.charcoal, [x + 0.14, (shelfY + deckTop) / 2, 0.16], [0, 0, 0], 1.2);
  }
}

function wheel(g: THREE.Group, x: number, z: number, r: number, hub: number): void {
  add(g, cylX(r, r, 0.14, 20), C.charcoal, [x, r, z], FACE_Z, 1.8);
  add(g, cylX(r * 0.5, r * 0.5, 0.16, 14), hub, [x, r, z], FACE_Z, 1.4);
}

const CHASSIS_BUILDERS: Readonly<Record<ChassisId, (g: THREE.Group) => void>> = {
  standard(g) {
    add(g, box(1.9, 0.18, 0.92), C.charcoal, [0, 0.25, 0], [0, 0, 0], 2.4);
    add(g, box(1.7, 0.05, 0.84), C.bodyWhite, [0, 0.365, 0], [0, 0, 0], 1.8);
    add(g, box(0.34, 0.1, 0.9), C.safetyOrange, [0.98, 0.26, 0], [0, 0, 0], 2);
    for (const x of [-0.62, 0.62]) for (const z of [-0.5, 0.5]) wheel(g, x, z, 0.17, C.safetyOrange);
    addRacks(g, 0.39, C.bodyShade);
    addMountPoints(g);
  },
  feather(g) {
    add(g, box(1.8, 0.1, 0.62), C.charcoal, [0, 0.3, 0], [0, 0, 0], 2.2);
    add(g, box(1.6, 0.04, 0.56), C.calibYellow, [0, 0.37, 0], [0, 0, 0], 1.8);
    add(g, box(0.5, 0.05, 1.08), C.bodyWhite, [0.78, 0.3, 0], [0, 0, 0.0], 2);
    add(g, box(0.4, 0.28, 0.05), C.calibYellow, [-1.06, 0.5, 0.42], [0, 0, 0], 1.8);
    add(g, box(0.4, 0.28, 0.05), C.calibYellow, [-1.06, 0.5, -0.42], [0, 0, 0], 1.8);
    for (const x of [-0.7, 0.7]) for (const z of [-0.38, 0.38]) wheel(g, x, z, 0.22, C.calibYellow);
    addRacks(g, 0.4, C.charcoal);
    addMountPoints(g);
  },
  crawler(g) {
    add(g, box(2.0, 0.26, 0.86), C.calibYellow, [0, 0.36, 0], [0, 0, 0], 2.6);
    add(g, box(1.8, 0.06, 0.76), C.charcoal, [0, 0.52, 0], [0, 0, 0], 1.8);
    for (const z of [-0.56, 0.56]) {
      add(g, box(2.3, 0.34, 0.24), C.charcoal, [0, 0.19, z], [0, 0, 0], 2.4);
      for (let i = -5; i <= 5; i++) add(g, box(0.07, 0.05, 0.26), C.steel, [i * 0.2, 0.37, z], [0, 0, 0], 1);
      add(g, cylX(0.2, 0.2, 0.26, 18), C.safetyOrange, [-1.02, 0.2, z], FACE_Z, 1.6);
      add(g, cylX(0.2, 0.2, 0.26, 18), C.safetyOrange, [1.02, 0.2, z], FACE_Z, 1.6);
    }
    add(g, box(0.5, 0.08, 0.8), C.safetyOrange, [1.2, 0.3, 0], [0, 0, 0], 2);
    addRacks(g, 0.55, C.bodyShade);
    addMountPoints(g);
  },
};

export function buildProceduralChassis(id: ChassisId): THREE.Group {
  const g = new THREE.Group();
  g.name = `chassis_${id}`;
  CHASSIS_BUILDERS[id](g);
  return g;
}

// ---------------------------------------------------------------------------
// Junk
// ---------------------------------------------------------------------------

const JUNK_COLORS = [C.bodyWhite, C.safetyOrange, C.calibYellow, C.cyan] as const;

/** Wall brick; the bottom face sits on y = 0 so physics `y` places it on the rail. */
export function buildJunkBlock(variant = 0): THREE.Group {
  const g = new THREE.Group();
  g.name = 'junk_wall_block';
  const c = JUNK_COLORS[Math.abs(Math.trunc(variant)) % JUNK_COLORS.length];
  add(g, box(0.6, 0.42, 0.54), c, [0, 0.21, 0], [0, 0, 0], 2.4);
  add(g, box(0.62, 0.07, 0.56), C.charcoal, [0, 0.21, 0], [0, 0, 0], 1.6);
  add(g, cylX(0.05, 0.05, 0.02, 10), C.charcoal, [-0.2, 0.34, 0.28], FACE_Z, 1);
  add(g, cylX(0.05, 0.05, 0.02, 10), C.charcoal, [0.2, 0.34, 0.28], FACE_Z, 1);
  return g;
}

// ---------------------------------------------------------------------------
// Disposal
// ---------------------------------------------------------------------------

/** Marks a subtree whose geometry/materials belong to somebody else (a loader cache). */
export const SHARED_ASSET_FLAG = 'sharedAsset';

function isSharedOutline(mat: THREE.Material): boolean {
  return mat instanceof THREE.ShaderMaterial && mat.side === THREE.BackSide;
}

/**
 * Frees geometry + materials of a subtree built by this module. Skips subtrees
 * flagged `userData.sharedAsset`, and the process-wide outline shader / toon
 * gradient texture that `toonOutline.ts` shares.
 */
export function disposeObject3D(root: THREE.Object3D): void {
  if (root.userData[SHARED_ASSET_FLAG]) return;
  for (const child of [...root.children]) disposeObject3D(child);
  const mesh = root as THREE.Mesh;
  if (mesh.isMesh) {
    mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (isSharedOutline(m)) continue;
      const map = (m as THREE.MeshToonMaterial).map;
      if (map) map.dispose();
      m.dispose();
    }
  }
}
