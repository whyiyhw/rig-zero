import * as THREE from 'three';

export const PALETTE = {
  bodyWhite: 0xededeb,
  bodyShade: 0xd8d8d4,
  charcoal: 0x1e1f22,
  safetyOrange: 0xff5a1f,
  calibYellow: 0xffd000,
  ledGreen: 0x22e568,
  ledRed: 0xff2e2e,
  outlineInk: 0x141416,
  deskSurface: 0xcfcfca,
  smokedAcrylic: 0x1a1c20,
} as const;

let cachedGradientMap: THREE.DataTexture | null = null;

/** 3-step sharp toon gradient map with NearestFilter and zero mipmaps. */
export function getToonGradientMap(): THREE.DataTexture {
  if (cachedGradientMap) return cachedGradientMap;
  const data = new Uint8Array([
    130, 130, 130, 255,
    205, 205, 205, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  cachedGradientMap = tex;
  return tex;
}

export function createMatteToonMaterial(color: number): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: getToonGradientMap(),
  });
}

/**
 * Computes welded position-averaged smooth normals (`aSmoothNormal`) so inverted-hull
 * outlines stay continuous across hard edges and non-watertight Tripo meshes.
 */
export function attachSmoothNormals(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position');
  if (!pos) return geometry;
  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals();
  }
  const norm = geometry.getAttribute('normal');
  const accum = new Map<string, THREE.Vector3>();
  const keyOf = (i: number) =>
    `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;

  for (let i = 0; i < pos.count; i++) {
    const k = keyOf(i);
    let v = accum.get(k);
    if (!v) {
      v = new THREE.Vector3();
      accum.set(k, v);
    }
    v.x += norm.getX(i);
    v.y += norm.getY(i);
    v.z += norm.getZ(i);
  }
  for (const v of accum.values()) {
    if (v.lengthSq() > 1e-8) v.normalize();
  }

  const smooth = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = accum.get(keyOf(i))!;
    smooth[i * 3] = v.x;
    smooth[i * 3 + 1] = v.y;
    smooth[i * 3 + 2] = v.z;
  }
  geometry.setAttribute('aSmoothNormal', new THREE.BufferAttribute(smooth, 3));
  return geometry;
}

const outlineMatCache = new Map<number, THREE.ShaderMaterial>();

/** Screen-space constant-width inverted-hull outline using welded `aSmoothNormal`. */
export function createOutlineMaterial(thicknessPx = 2.6, colorHex: number = PALETTE.outlineInk): THREE.ShaderMaterial {
  const key = Math.round(thicknessPx * 100) * 10000000 + colorHex;
  const cached = outlineMatCache.get(key);
  if (cached) return cached;

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uThickness: { value: thicknessPx },
      uResolution: { value: new THREE.Vector2(1280, 720) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSmoothNormal;
      uniform float uThickness;
      uniform vec2 uResolution;
      void main() {
        vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec3 viewNorm = normalize(normalMatrix * aSmoothNormal);
        vec4 clipNorm = projectionMatrix * vec4(viewNorm, 0.0);
        vec2 offset = normalize(clipNorm.xy + vec2(1e-6)) * (uThickness / uResolution) * clipPos.w * 2.0;
        clipPos.xy += offset;
        gl_Position = clipPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
  });

  outlineMatCache.set(key, mat);
  return mat;
}

export function updateOutlineResolution(width: number, height: number): void {
  for (const mat of outlineMatCache.values()) {
    mat.uniforms.uResolution.value.set(Math.max(1, width), Math.max(1, height));
  }
}

export function createOutlinedMesh(
  geometry: THREE.BufferGeometry,
  color: number,
  thicknessPx = 2.6,
): THREE.Mesh {
  attachSmoothNormals(geometry);
  const mesh = new THREE.Mesh(geometry, createMatteToonMaterial(color));
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const outline = new THREE.Mesh(geometry, createOutlineMaterial(thicknessPx));
  outline.name = '__outline';
  outline.renderOrder = -1;
  outline.raycast = () => {};
  mesh.add(outline);
  return mesh;
}
