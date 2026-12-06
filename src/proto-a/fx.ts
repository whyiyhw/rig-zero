import * as THREE from 'three';

/**
 * Presentation-only juice for PROTO-A: one GPU point cloud for all sparks plus small pools
 * of additive rings and flashes. Everything lives in chamber coordinates. Uses Math.random —
 * never consulted by the deterministic core.
 */

const MAX_PARTICLES = 480;
const RING_POOL = 10;
const FLASH_POOL = 8;

const POINT_VERTEX = /* glsl */ `
  attribute vec4 aColor;
  attribute float aSize;
  uniform float uScale;
  varying vec4 vColor;
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const POINT_FRAGMENT = /* glsl */ `
  varying vec4 vColor;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    float a = 1.0 - d * d;
    gl_FragColor = vec4(vColor.rgb * (1.0 - d * 0.4), vColor.a * a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function radialTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const easeOutCubic = (k: number): number => 1 - (1 - k) ** 3;

export interface Fx {
  /** Radial spark burst. `power` is the launch speed in chamber units/s. */
  burst(x: number, y: number, color: number, count: number, power: number): void;
  /** Expanding glowing ring from ~0 to `radius` chamber units. */
  ring(x: number, y: number, radius: number, color: number): void;
  /** Soft additive flash of the given radius. */
  flash(x: number, y: number, radius: number, color: number): void;
  /** A couple of falling embers (overclock drop trail). */
  embers(x: number, y: number, color: number): void;
  update(dt: number): void;
  /** Feeds the projection used to keep spark sizes constant on screen. */
  setViewport(heightPx: number, fovDeg: number): void;
  dispose(): void;
}

export function createFx(parent: THREE.Object3D): Fx {
  // --- sparks -------------------------------------------------------------
  const positions = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 4);
  const sizes = new Float32Array(MAX_PARTICLES);
  const velocities = new Float32Array(MAX_PARTICLES * 3);
  const life = new Float32Array(MAX_PARTICLES);
  const maxLife = new Float32Array(MAX_PARTICLES);
  let cursor = 0;

  const geometry = new THREE.BufferGeometry();
  const positionAttr = new THREE.BufferAttribute(positions, 3);
  const colorAttr = new THREE.BufferAttribute(colors, 4);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);
  positionAttr.setUsage(THREE.DynamicDrawUsage);
  colorAttr.setUsage(THREE.DynamicDrawUsage);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', positionAttr);
  geometry.setAttribute('aColor', colorAttr);
  geometry.setAttribute('aSize', sizeAttr);

  const pointMaterial = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 900 } },
    vertexShader: POINT_VERTEX,
    fragmentShader: POINT_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, pointMaterial);
  points.frustumCulled = false;
  points.renderOrder = 20;
  parent.add(points);

  const tint = new THREE.Color();
  const WHITE = new THREE.Color(0xffffff);

  const spawn = (x: number, y: number, color: number, vx: number, vy: number, size: number, seconds: number, white: number): void => {
    const i = cursor;
    cursor = (cursor + 1) % MAX_PARTICLES;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = 0.2;
    velocities[i * 3] = vx;
    velocities[i * 3 + 1] = vy;
    velocities[i * 3 + 2] = 0;
    tint.setHex(color).lerp(WHITE, white);
    colors[i * 4] = tint.r;
    colors[i * 4 + 1] = tint.g;
    colors[i * 4 + 2] = tint.b;
    colors[i * 4 + 3] = 1;
    sizes[i] = size;
    life[i] = seconds;
    maxLife[i] = seconds;
  };

  // --- rings --------------------------------------------------------------
  const ringGeometry = new THREE.RingGeometry(0.84, 1, 64);
  const rings = Array.from({ length: RING_POOL }, () => {
    const material = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(ringGeometry, material);
    mesh.visible = false;
    mesh.renderOrder = 18;
    mesh.raycast = () => {};
    parent.add(mesh);
    return { mesh, material, t: 1, dur: 0.4, r0: 0, r1: 1 };
  });
  let ringCursor = 0;

  // --- flashes ------------------------------------------------------------
  const flashTexture = radialTexture();
  const flashes = Array.from({ length: FLASH_POOL }, () => {
    const material = new THREE.MeshBasicMaterial({
      map: flashTexture,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    mesh.visible = false;
    mesh.renderOrder = 19;
    mesh.raycast = () => {};
    parent.add(mesh);
    return { mesh, material, t: 1 };
  });
  let flashCursor = 0;

  return {
    burst(x, y, color, count, power) {
      for (let n = 0; n < count; n++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = power * (0.3 + 0.7 * Math.random());
        spawn(
          x,
          y,
          color,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed * 0.85 + power * 0.22,
          0.07 + 0.13 * Math.random(),
          0.32 + 0.45 * Math.random(),
          Math.random() < 0.3 ? 0.85 : 0.08,
        );
      }
    },

    ring(x, y, radius, color) {
      const slot = rings[ringCursor];
      ringCursor = (ringCursor + 1) % RING_POOL;
      slot.t = 0;
      slot.dur = 0.42;
      slot.r0 = radius * 0.12;
      slot.r1 = radius * 1.08;
      slot.material.color.setHex(color).lerp(WHITE, 0.25);
      slot.mesh.position.set(x, y, 0.18);
      slot.mesh.visible = true;
    },

    flash(x, y, radius, color) {
      const slot = flashes[flashCursor];
      flashCursor = (flashCursor + 1) % FLASH_POOL;
      slot.t = 0;
      slot.material.color.setHex(color).lerp(WHITE, 0.7);
      slot.mesh.position.set(x, y, 0.22);
      slot.mesh.scale.setScalar(radius * 3.1);
      slot.mesh.visible = true;
    },

    embers(x, y, color) {
      for (let n = 0; n < 2; n++) {
        spawn(
          x + (Math.random() - 0.5) * 0.3,
          y + (Math.random() - 0.5) * 0.3,
          color,
          (Math.random() - 0.5) * 1.6,
          1.2 + Math.random() * 2.2,
          0.06 + 0.08 * Math.random(),
          0.22 + 0.2 * Math.random(),
          0.5,
        );
      }
    },

    update(dt) {
      for (let i = 0; i < MAX_PARTICLES; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) {
          sizes[i] = 0;
          colors[i * 4 + 3] = 0;
          continue;
        }
        velocities[i * 3 + 1] -= 11 * dt;
        velocities[i * 3] *= 1 - 1.6 * dt;
        velocities[i * 3 + 1] *= 1 - 0.6 * dt;
        positions[i * 3] += velocities[i * 3] * dt;
        positions[i * 3 + 1] += velocities[i * 3 + 1] * dt;
        if (positions[i * 3 + 1] < 0.03) {
          positions[i * 3 + 1] = 0.03;
          velocities[i * 3 + 1] *= -0.35;
        }
        const k = life[i] / maxLife[i];
        colors[i * 4 + 3] = Math.min(1, k * 1.6);
      }
      positionAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;

      for (const slot of rings) {
        if (slot.t >= 1) continue;
        slot.t = Math.min(1, slot.t + dt / slot.dur);
        const radius = slot.r0 + (slot.r1 - slot.r0) * easeOutCubic(slot.t);
        slot.mesh.scale.setScalar(Math.max(0.001, radius));
        slot.material.opacity = (1 - slot.t) ** 2 * 0.95;
        if (slot.t >= 1) slot.mesh.visible = false;
      }

      for (const slot of flashes) {
        if (slot.t >= 1) continue;
        slot.t = Math.min(1, slot.t + dt / 0.24);
        slot.material.opacity = (1 - slot.t) ** 1.5 * 0.9;
        if (slot.t >= 1) slot.mesh.visible = false;
      }
    },

    setViewport(heightPx, fovDeg) {
      pointMaterial.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
    },

    dispose() {
      geometry.dispose();
      pointMaterial.dispose();
      ringGeometry.dispose();
      for (const slot of rings) slot.material.dispose();
      for (const slot of flashes) {
        slot.mesh.geometry.dispose();
        slot.material.dispose();
      }
      flashTexture.dispose();
    },
  };
}
