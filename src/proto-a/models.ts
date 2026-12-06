import * as THREE from 'three';
import { attachSmoothNormals, createOutlineMaterial } from '@scene/toonOutline';
import { TIER_COUNT, TIER_RADIUS, type BlueprintId, type BodyKind } from './core';

/**
 * Procedural "designer toy" unit library for PROTO-A.
 *
 * Every tier is a multi-part composite (body + trims + face + hardware) in a saturated
 * palette with glossy PBR highlights and a thin inverted-hull ink line — never a flat ball.
 * Templates are built once per tier and cloned per instance (geometry + materials shared).
 */

/** Saturated toy palette (hex). */
const INK = 0x141416;
const CHARCOAL = 0x1e1f22;
const GUNMETAL = 0x2a2c31;
const OFFWHITE = 0xf4f3ee;
const YELLOW = 0xffd000;
const LIME = 0xa8f000;
const ORANGE = 0xff6b1a;
const DEEP_ORANGE = 0xe05510;
const PEACH = 0xffb347;
const CYAN = 0x19b8ff;
const MAGENTA = 0xff3fa4;
const VIOLET = 0x7b5cff;
const GREEN = 0x22e568;
const RED = 0xff2e2e;
const COPPER = 0xd9622b;
const STEEL = 0xd9dde3;
const RUST = 0x4a4038;


/** Inner half depth of the chamber; models are squashed in z to stay inside it. */
const MAX_HALF_DEPTH = 0.78;

const materialCache = new Map<string, THREE.MeshStandardMaterial>();
/** Image-based lighting for the glossy toy units. The matte chassis opts out on purpose. */
let toyEnvironment: THREE.Texture | null = null;
const TOY_ENV_INTENSITY = 0.55;

/** Attaches studio reflections to every toy material (called by the scene after PMREM). */
export function setToyEnvironment(texture: THREE.Texture | null): void {
  toyEnvironment = texture;
  for (const material of materialCache.values()) {
    material.envMap = texture;
    material.needsUpdate = true;
  }
}

/** Current IBL texture, so materials built outside this module can match the toys. */
export function getToyEnvironment(): THREE.Texture | null {
  return toyEnvironment;
}

/** Gives uncached materials (pearl, crystal) the same reflections. */
function gloss(group: THREE.Object3D): void {
  group.traverse((node) => {
    const material = (node as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (material?.isMeshStandardMaterial && !material.envMap) {
      material.envMap = toyEnvironment;
      material.envMapIntensity = TOY_ENV_INTENSITY;
      material.needsUpdate = true;
    }
  });
}

function surface(
  color: number,
  extra: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterial {
  const key = `${color}:${JSON.stringify(extra)}`;
  let material = materialCache.get(key);
  if (!material) {
    material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.34,
      metalness: 0.04,
      envMap: toyEnvironment ?? undefined,
      envMapIntensity: TOY_ENV_INTENSITY,
      ...extra,
    });
    materialCache.set(key, material);
  }
  return material;
}

const metal = (color: number): THREE.MeshStandardMaterial => surface(color, { roughness: 0.26, metalness: 0.75 });
const glow = (color: number, intensity = 0.9): THREE.MeshStandardMaterial =>
  surface(color, { emissive: color, emissiveIntensity: intensity, roughness: 0.25 });

interface PartOptions {
  readonly pos?: readonly [number, number, number];
  readonly rot?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
  /** Inverted-hull ink thickness in px; 0 (default) adds no outline. */
  readonly ink?: number;
}

/** One shadow-casting mesh with an optional ink line (the outline never takes raycasts). */
function part(geometry: THREE.BufferGeometry, material: THREE.Material, opts: PartOptions = {}): THREE.Mesh {
  const ink = opts.ink ?? 0;
  if (ink > 0) attachSmoothNormals(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (opts.pos) mesh.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
  if (opts.rot) mesh.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
  if (opts.scale) mesh.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
  if (ink > 0) {
    const outline = new THREE.Mesh(geometry, createOutlineMaterial(ink));
    outline.raycast = () => {};
    mesh.add(outline);
  }
  return mesh;
}

const Z_AXIS = Math.PI / 2;

// ---------------------------------------------------------------------------
// Units — every dimension is relative to the collision radius `r`
// ---------------------------------------------------------------------------

/** T1 — a lime screw worm: ribbed capsule, thread rings, two eyes, a tail tip. */
function screwWorm(r: number): THREE.Group {
  const g = new THREE.Group();
  const bodyR = r * 0.6;
  g.add(part(new THREE.CapsuleGeometry(bodyR, r * 0.72, 6, 20), surface(LIME), { rot: [0, 0, Z_AXIS], ink: 1.8 }));
  const thread = new THREE.TorusGeometry(bodyR * 1.01, r * 0.085, 8, 30);
  const rubber = surface(CHARCOAL, { roughness: 0.55 });
  for (const tx of [-0.27, 0, 0.27]) {
    g.add(part(thread, rubber, { pos: [tx * r, 0, 0], rot: [0, Z_AXIS, 0] }));
  }
  const eye = new THREE.SphereGeometry(r * 0.17, 14, 10);
  const pupil = new THREE.SphereGeometry(r * 0.085, 10, 8);
  for (const sy of [0.2, -0.2]) {
    g.add(part(eye, surface(OFFWHITE, { roughness: 0.2 }), { pos: [r * 0.58, sy * r, bodyR * 0.8] }));
    g.add(part(pupil, surface(INK, { roughness: 0.2 }), { pos: [r * 0.62, sy * r, bodyR * 0.8 + r * 0.13] }));
  }
  g.add(part(new THREE.SphereGeometry(r * 0.2, 12, 10), surface(YELLOW), { pos: [-r * 0.92, 0, 0] }));
  return g;
}

/** T2 — an orange wind-up duck: plump body, upright head, beak, wing, belly and a steel key. */
function windUpDuck(r: number): THREE.Group {
  const g = new THREE.Group();
  const body = surface(ORANGE);
  g.add(
    part(new THREE.SphereGeometry(r * 0.72, 32, 22), body, {
      pos: [-r * 0.08, -r * 0.28, 0],
      scale: [1.08, 0.86, 0.9],
      ink: 2,
    }),
  );
  // Tail wedge: a four-sided taper entering the body along its surface normal, so only the tip breaks
  // out (a grazing box shows up as a flat panel on the flank when the duck spins) and perks up-left.
  g.add(
    part(new THREE.CylinderGeometry(r * 0.09, r * 0.21, r * 0.46, 4, 1, false, Math.PI / 4), body, {
      pos: [-r * 0.8, -r * 0.1, 0],
      rot: [0, 0, Math.PI / 2 + 0.4],
      scale: [0.38, 1, 0.714],
      ink: 1.4,
    }),
  );
  g.add(part(new THREE.SphereGeometry(r * 0.42, 24, 18), body, { pos: [r * 0.4, r * 0.5, 0], ink: 2 }));
  g.add(part(new THREE.BoxGeometry(r * 0.36, r * 0.18, r * 0.3), surface(YELLOW), { pos: [r * 0.78, r * 0.46, 0], ink: 1.4 }));
  const eye = new THREE.SphereGeometry(r * 0.14, 14, 12);
  const pupil = new THREE.SphereGeometry(r * 0.065, 8, 8);
  const wing = new THREE.SphereGeometry(r * 0.36, 16, 12);
  for (const sz of [1, -1]) {
    // Eyes sit low and forward: a spinning duck then never shows the far eye peeking over the crown.
    g.add(part(eye, surface(OFFWHITE, { roughness: 0.2 }), { pos: [r * 0.56, r * 0.54, sz * r * 0.26] }));
    g.add(part(pupil, surface(INK, { roughness: 0.2 }), { pos: [r * 0.62, r * 0.55, sz * r * 0.355] }));
    g.add(part(wing, surface(DEEP_ORANGE), { pos: [-r * 0.18, -r * 0.22, sz * r * 0.62], scale: [1, 0.62, 0.22], rot: [0, 0, 0.25] }));
  }
  g.add(part(new THREE.SphereGeometry(r * 0.5, 18, 12), surface(PEACH), { pos: [r * 0.08, -r * 0.42, r * 0.54], scale: [1, 0.7, 0.3] }));
  // Wind-up key rooted in the back: stem plus the classic double-loop bow, facing the player.
  g.add(part(new THREE.CylinderGeometry(r * 0.045, r * 0.045, r * 0.4, 10), metal(STEEL), { pos: [-r * 0.42, r * 0.44, 0] }));
  const bow = new THREE.TorusGeometry(r * 0.11, r * 0.04, 8, 20);
  for (const sx of [-1, 1]) {
    g.add(part(bow, metal(STEEL), { pos: [-r * 0.42 + sx * r * 0.1, r * 0.68, 0] }));
  }
  return g;
}

/** T3 — a cyan capacitor can: white crimp rim, minus stripe, plus mark, terminal and leads. */
function capacitorCan(r: number): THREE.Group {
  const g = new THREE.Group();
  const R = r * 0.82;
  const cyan = surface(CYAN);
  const mark = surface(OFFWHITE, { roughness: 0.4 });
  const stripe = surface(CHARCOAL, { roughness: 0.5 });
  g.add(part(new THREE.CylinderGeometry(R, R, r * 0.9, 40), cyan, { rot: [Z_AXIS, 0, 0], ink: 2 }));
  g.add(part(new THREE.TorusGeometry(R * 0.93, r * 0.042, 8, 56), mark, { pos: [0, 0, r * 0.452] }));
  g.add(part(new THREE.TorusGeometry(R, r * 0.03, 8, 56), metal(STEEL), { pos: [0, 0, r * 0.3] }));
  g.add(part(new THREE.CylinderGeometry(R, R, r * 0.04, 40), metal(STEEL), { pos: [0, 0, -r * 0.45], rot: [Z_AXIS, 0, 0] }));
  g.add(part(new THREE.BoxGeometry(r * 0.2, r * 1.3, r * 0.03), stripe, { pos: [-r * 0.36, 0, r * 0.462] }));
  g.add(part(new THREE.BoxGeometry(r * 0.14, r * 0.05, r * 0.02), mark, { pos: [-r * 0.36, 0, r * 0.485] }));
  g.add(part(new THREE.BoxGeometry(r * 0.26, r * 0.07, r * 0.02), mark, { pos: [r * 0.38, 0, r * 0.465] }));
  g.add(part(new THREE.BoxGeometry(r * 0.07, r * 0.26, r * 0.02), mark, { pos: [r * 0.38, 0, r * 0.465] }));
  g.add(part(new THREE.CylinderGeometry(r * 0.17, r * 0.19, r * 0.2, 18), surface(ORANGE), { pos: [r * 0.2, r * 0.88, 0] }));
  const lead = new THREE.CylinderGeometry(r * 0.04, r * 0.04, r * 0.3, 8);
  for (const sx of [-1, 1]) {
    g.add(part(lead, metal(STEEL), { pos: [sx * r * 0.26, -r * 0.87, 0] }));
  }
  const bolt = new THREE.CylinderGeometry(r * 0.055, r * 0.055, r * 0.04, 10);
  for (const a of [0.5, 2.64, 3.64, 5.78]) {
    g.add(part(bolt, stripe, { pos: [Math.cos(a) * R * 0.62, Math.sin(a) * R * 0.62, r * 0.465], rot: [Z_AXIS, 0, 0] }));
  }
  return g;
}

/** T4 — a magenta mag-core cube: charcoal cage, yellow corner nodes, glowing core. */
function magCoreCube(r: number): THREE.Group {
  const g = new THREE.Group();
  const cage = new THREE.Group();
  const h = r * 0.62;
  const t = r * 0.13;
  const dark = surface(CHARCOAL, { roughness: 0.4, metalness: 0.3 });
  const edgeX = new THREE.BoxGeometry(2 * h, t, t);
  const edgeY = new THREE.BoxGeometry(t, 2 * h, t);
  const edgeZ = new THREE.BoxGeometry(t, t, 2 * h);
  const node = new THREE.SphereGeometry(r * 0.15, 14, 10);
  const corner = surface(YELLOW);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        cage.add(part(node, corner, { pos: [sx * h, sy * h, sz * h] }));
        if (sz === 1) cage.add(part(edgeX, dark, { pos: [0, sy * h, sx * h] }));
        if (sy === 1) cage.add(part(edgeY, dark, { pos: [sx * h, 0, sz * h] }));
        if (sx === 1) cage.add(part(edgeZ, dark, { pos: [sy * h, sz * h, 0] }));
      }
    }
  }
  cage.add(part(new THREE.SphereGeometry(r * 0.46, 24, 18), glow(MAGENTA, 0.6), { ink: 1.6 }));
  cage.rotation.set(0.62, 0.48, 0.12);
  g.add(cage);
  return g;
}

/** T5 — a violet turbine: back plate, nine pitched blades, yellow hub, LED rings. */
function turbine(r: number): THREE.Group {
  const g = new THREE.Group();
  g.add(
    part(new THREE.CylinderGeometry(r * 0.82, r * 0.82, r * 0.1, 36), surface(GUNMETAL, { roughness: 0.5, metalness: 0.4 }), {
      pos: [0, 0, -r * 0.14],
      rot: [Z_AXIS, 0, 0],
    }),
  );
  const blade = new THREE.BoxGeometry(r * 0.2, r * 0.52, r * 0.05);
  const bladeMat = surface(OFFWHITE, { roughness: 0.3 });
  for (let i = 0; i < 9; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i / 9) * Math.PI * 2;
    arm.add(part(blade, bladeMat, { pos: [0, r * 0.5, r * 0.02], rot: [0, 0.6, 0] }));
    g.add(arm);
  }
  g.add(part(new THREE.TorusGeometry(r * 0.86, r * 0.1, 12, 48), surface(VIOLET), { ink: 2 }));
  g.add(part(new THREE.CylinderGeometry(r * 0.27, r * 0.27, r * 0.3, 24), surface(YELLOW), { rot: [Z_AXIS, 0, 0], pos: [0, 0, r * 0.06], ink: 1.6 }));
  g.add(part(new THREE.CylinderGeometry(r * 0.1, r * 0.1, r * 0.06, 16), glow(GREEN, 1), { rot: [Z_AXIS, 0, 0], pos: [0, 0, r * 0.23] }));
  g.add(part(new THREE.TorusGeometry(r * 0.37, r * 0.035, 8, 36), glow(GREEN, 0.8), { pos: [0, 0, r * 0.14] }));
  return g;
}

/** T6 — the pearl ZERO CORE: clearcoat sphere, LED band, tilted orbit with satellites, red "0". */
function zeroCore(r: number): THREE.Group {
  const g = new THREE.Group();
  const pearl = new THREE.MeshPhysicalMaterial({
    color: 0xfaf7ef,
    roughness: 0.24,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.18,
  });
  g.add(part(new THREE.SphereGeometry(r * 0.84, 48, 32), pearl, { ink: 2.2 }));
  g.add(part(new THREE.TorusGeometry(r * 0.87, r * 0.06, 12, 64), glow(GREEN, 1.1)));
  const orbit = new THREE.Group();
  orbit.rotation.set(1.15, 0.3, 0);
  orbit.add(part(new THREE.TorusGeometry(r * 0.98, r * 0.04, 8, 64), surface(CHARCOAL, { roughness: 0.35, metalness: 0.5 })));
  const satellite = new THREE.SphereGeometry(r * 0.085, 12, 10);
  for (const a of [0.4, 2.5, 4.6]) {
    orbit.add(part(satellite, surface(ORANGE), { pos: [Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98, 0] }));
  }
  g.add(orbit);
  g.add(part(new THREE.TorusGeometry(r * 0.3, r * 0.085, 14, 40), surface(RED, { roughness: 0.25 }), { pos: [0, 0, r * 0.74], ink: 1.6 }));
  g.add(part(new THREE.SphereGeometry(r * 0.07, 12, 10), glow(GREEN, 1.4), { pos: [0, 0, r * 0.74] }));
  return g;
}

/** Ghost-rival interference block: gunmetal chunk, rust facets, bent plate, nail and bolt. */
function scrapBlock(r: number): THREE.Group {
  const g = new THREE.Group();
  const cast = (color: number): THREE.MeshStandardMaterial =>
    surface(color, { roughness: 0.82, metalness: 0.4, flatShading: true });
  g.add(part(new THREE.DodecahedronGeometry(r, 0), cast(RUST), { rot: [0.3, 0.5, 0.1], ink: 1.8 }));
  g.add(part(new THREE.TetrahedronGeometry(r * 0.52, 0), cast(0xb5602f), { pos: [r * 0.3, r * 0.45, r * 0.4], rot: [0.4, 0.2, 0.8] }));
  g.add(part(new THREE.BoxGeometry(r * 0.5, r * 0.34, r * 0.06), cast(0x8b949c), { pos: [-r * 0.25, -r * 0.35, r * 0.8], rot: [0, 0, 0.4] }));
  g.add(part(new THREE.BoxGeometry(r * 0.3, r * 0.07, r * 0.02), surface(YELLOW), { pos: [-r * 0.25, -r * 0.33, r * 0.85], rot: [0, 0, 0.4] }));
  g.add(part(new THREE.CylinderGeometry(r * 0.03, r * 0.03, r * 0.4, 6), metal(STEEL), { pos: [-r * 0.36, r * 0.7, r * 0.1], rot: [0, 0, 0.7] }));
  g.add(part(new THREE.CylinderGeometry(r * 0.07, r * 0.07, r * 0.03, 8), metal(STEEL), { pos: [-r * 0.489, r * 0.853, r * 0.1], rot: [0, 0, 0.7] }));
  g.add(part(new THREE.CylinderGeometry(r * 0.11, r * 0.11, r * 0.08, 6), surface(ORANGE), { pos: [r * 0.25, -r * 0.2, r * 0.85], rot: [Z_AXIS, 0, 0] }));
  g.add(part(new THREE.SphereGeometry(r * 0.075, 10, 8), glow(RED, 1.3), { pos: [r * 0.3, r * 0.75, r * 0.3] }));
  return g;
}

// ---------------------------------------------------------------------------
// Bolt-on blueprint parts (unit scale ~1.2)
// ---------------------------------------------------------------------------

function gearGeometry(outerR: number, rootR: number, teeth: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const outline: readonly (readonly [number, number])[] = [
      [a0, rootR],
      [a0 + step * 0.22, outerR],
      [a0 + step * 0.46, outerR],
      [a0 + step * 0.7, rootR],
    ];
    for (const [angle, radius] of outline) {
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0 && angle === a0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
  }
  shape.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, rootR * 0.3, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

export interface BlueprintModel {
  readonly group: THREE.Group;
  /** Child nodes that keep rotating while mounted, with their angular speed (rad/s). */
  readonly spin: readonly { readonly node: THREE.Object3D; readonly speed: number }[];
}

const mount = (group: THREE.Group, spin: { node: THREE.Object3D; speed: number }[] = []): BlueprintModel => ({ group, spin });

/** Builds the 3D part that snaps onto the chassis once a blueprint is chosen. */
export function buildBlueprintPart(id: BlueprintId): BlueprintModel {
  const g = new THREE.Group();
  const dark = surface(CHARCOAL, { roughness: 0.4, metalness: 0.3 });
  switch (id) {
    case 'mag_coil': {
      g.add(part(new THREE.CylinderGeometry(0.2, 0.2, 1.15, 16), surface(COPPER), { rot: [0, 0, Z_AXIS], ink: 1.8 }));
      const ring = new THREE.TorusGeometry(0.34, 0.065, 8, 24);
      const winding = surface(0x3a2f2a, { roughness: 0.4, metalness: 0.5 });
      for (let i = 0; i < 6; i++) {
        g.add(part(ring, winding, { pos: [-0.4 + i * 0.16, 0, 0], rot: [0, Z_AXIS, 0] }));
      }
      const cap = new THREE.CylinderGeometry(0.4, 0.4, 0.1, 20);
      for (const sx of [-1, 1]) {
        g.add(part(cap, surface(YELLOW), { pos: [sx * 0.6, 0, 0], rot: [0, 0, Z_AXIS] }));
      }
      g.add(part(new THREE.BoxGeometry(1.0, 0.16, 0.16), dark, { pos: [0, -0.48, -0.1] }));
      return mount(g);
    }
    case 'cooling_fan': {
      const frameMat = surface(OFFWHITE, { roughness: 0.4 });
      for (const [w, h, x, y] of [
        [1.24, 0.14, 0, 0.55],
        [1.24, 0.14, 0, -0.55],
        [0.14, 0.96, 0.55, 0],
        [0.14, 0.96, -0.55, 0],
      ] as const) {
        g.add(part(new THREE.BoxGeometry(w, h, 0.16), frameMat, { pos: [x, y, 0], ink: 1.2 }));
      }
      g.add(part(new THREE.CylinderGeometry(0.5, 0.5, 0.04, 28), dark, { rot: [Z_AXIS, 0, 0], pos: [0, 0, -0.05] }));
      const rotor = new THREE.Group();
      const blade = new THREE.BoxGeometry(0.2, 0.42, 0.04);
      const bladeMat = surface(OFFWHITE, { roughness: 0.3 });
      for (let i = 0; i < 5; i++) {
        const arm = new THREE.Group();
        arm.rotation.z = (i / 5) * Math.PI * 2;
        arm.add(part(blade, bladeMat, { pos: [0, 0.3, 0.04], rot: [0, 0.5, 0] }));
        rotor.add(arm);
      }
      rotor.add(part(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 18), surface(YELLOW), { rot: [Z_AXIS, 0, 0], pos: [0, 0, 0.08] }));
      rotor.add(part(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 12), glow(GREEN, 1.2), { rot: [Z_AXIS, 0, 0], pos: [0, 0, 0.19] }));
      g.add(rotor);
      return mount(g, [{ node: rotor, speed: 9 }]);
    }
    case 'gearbox': {
      g.add(part(new THREE.BoxGeometry(1.15, 0.85, 0.4), dark, { pos: [0, 0, -0.1], ink: 1.8 }));
      g.add(part(new THREE.BoxGeometry(0.9, 0.07, 0.03), surface(YELLOW), { pos: [0, -0.33, 0.115] }));
      const big = part(gearGeometry(0.36, 0.29, 12, 0.1), surface(ORANGE), { pos: [-0.18, 0.06, 0.14] });
      const small = part(gearGeometry(0.24, 0.19, 9, 0.1), surface(YELLOW), { pos: [0.33, 0.24, 0.14] });
      g.add(big, small);
      return mount(g, [
        { node: big, speed: 1.6 },
        { node: small, speed: -2.1 },
      ]);
    }
    case 'splitter': {
      const pipe = surface(CHARCOAL, { roughness: 0.35, metalness: 0.45 });
      g.add(part(new THREE.CylinderGeometry(0.15, 0.15, 0.5, 14), pipe, { pos: [0, -0.35, 0], ink: 1.6 }));
      g.add(part(new THREE.SphereGeometry(0.22, 18, 14), pipe, { ink: 1.6 }));
      g.add(part(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 14), surface(YELLOW), { pos: [0, -0.5, 0] }));
      const outlet = new THREE.CylinderGeometry(0.13, 0.13, 0.55, 14);
      const flange = new THREE.CylinderGeometry(0.19, 0.19, 0.08, 14);
      for (const dir of [-1, 1]) {
        g.add(part(outlet, pipe, { pos: [dir * 0.2, 0.14, 0], rot: [0, 0, dir * -0.7] }));
        g.add(part(flange, surface(ORANGE), { pos: [dir * 0.377, 0.35, 0], rot: [0, 0, dir * -0.7] }));
      }
      return mount(g);
    }
    case 'prism': {
      g.add(part(new THREE.CylinderGeometry(0.36, 0.44, 0.12, 6), dark, { pos: [0, -0.5, 0], ink: 1.4 }));
      const crystal = new THREE.Group();
      crystal.add(
        part(
          new THREE.CylinderGeometry(0.42, 0.42, 0.62, 3),
          new THREE.MeshPhysicalMaterial({
            color: 0x8fe8ff,
            roughness: 0.05,
            metalness: 0,
            transparent: true,
            opacity: 0.62,
            emissive: CYAN,
            emissiveIntensity: 0.25,
          }),
          { rot: [Z_AXIS, 0, 0] },
        ),
      );
      crystal.add(part(new THREE.SphereGeometry(0.12, 16, 12), glow(CYAN, 1.6)));
      g.add(crystal);
      gloss(g);
      return mount(g, [{ node: crystal, speed: 1.5 }]);
    }
  }
}

// ---------------------------------------------------------------------------
// Instance factory
// ---------------------------------------------------------------------------

const SCRAP_SLOT = TIER_COUNT;
const templates: (THREE.Group | null)[] = new Array<THREE.Group | null>(SCRAP_SLOT + 1).fill(null);
const ringGeometries: (THREE.RingGeometry | null)[] = new Array<THREE.RingGeometry | null>(SCRAP_SLOT + 1).fill(null);

function squashToChamberDepth(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const depth = box.max.z - box.min.z;
  if (depth > MAX_HALF_DEPTH * 2) group.scale.z = (MAX_HALF_DEPTH * 2) / depth;
}

function templateFor(kind: BodyKind, tier: number): THREE.Group {
  const slot = kind === 'scrap' ? SCRAP_SLOT : tier;
  let template = templates[slot];
  if (!template) {
    template = buildTemplate(kind, tier);
    gloss(template);
    squashToChamberDepth(template);
    templates[slot] = template;
  }
  return template;
}

function buildTemplate(kind: BodyKind, tier: number): THREE.Group {
  const r = kind === 'scrap' ? 0.34 : TIER_RADIUS[tier];
  switch (tier) {
    case 0:
      return screwWorm(r);
    case 1:
      return windUpDuck(r);
    case 2:
      return capacitorCan(r);
    case 3:
      return magCoreCube(r);
    case 4:
      return turbine(r);
    default:
      return kind === 'scrap' ? scrapBlock(r) : zeroCore(r);
  }
}

export interface UnitVisual {
  /** Position / rotate this root (chamber coordinates). */
  readonly root: THREE.Group;
  /** Collision radius in core units. */
  readonly radius: number;
  /** Additive halo shown only while the unit is overclocked. */
  readonly overclockRing: THREE.Mesh;
  readonly overclockMaterial: THREE.MeshBasicMaterial;
}

/** Fresh instance of a unit or scrap block (shares geometry + materials with its template). */
export function createUnitVisual(kind: BodyKind, tier: number): UnitVisual {
  const root = new THREE.Group();
  root.add(templateFor(kind, tier).clone());

  const slot = kind === 'scrap' ? SCRAP_SLOT : tier;
  const radius = kind === 'scrap' ? 0.34 : TIER_RADIUS[tier];
  let ringGeometry = ringGeometries[slot];
  if (!ringGeometry) {
    ringGeometry = new THREE.RingGeometry(radius * 1.04, radius * 1.24, 40);
    ringGeometries[slot] = ringGeometry;
  }
  const overclockMaterial = new THREE.MeshBasicMaterial({
    color: YELLOW,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const overclockRing = new THREE.Mesh(ringGeometry, overclockMaterial);
  overclockRing.visible = false;
  overclockRing.raycast = () => {};
  root.add(overclockRing);

  return { root, radius, overclockRing, overclockMaterial };
}
