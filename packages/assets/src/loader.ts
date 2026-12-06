/**
 * RIG-0 v2 asset loader.
 *
 * Reads `manifest.json` (v2). Entries marked `ready` are real optimized GLBs
 * that Vite bundles through `import.meta.glob`; everything else (and any GLB that
 * fails to load) falls back to the procedural toy geometry. An `AssetLoader` is an
 * instance: it owns its cache, so two scenes never share (or double free) objects.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'meshoptimizer/meshopt_decoder.module.js';
import type { AssetEntry, AssetLoadReport, ManifestV2 } from '@core/contracts';
import type { ChassisId, PartId, StarLevel } from '@core/clashTypes';
import manifestJson from '../manifest.json';
import {
  SHARED_ASSET_FLAG,
  addMountPoints,
  buildJunkBlock,
  buildProceduralChassis,
  buildProceduralPart,
  buildStarDecor,
} from './proceduralParts';

export const MANIFEST = manifestJson as unknown as ManifestV2;

/** Bundled GLB urls keyed by `../glb/<name>.glb`; empty until Batch 4B lands real models. */
const GLB_URLS = import.meta.glob('../glb/*.glb', { query: '?url', import: 'default' }) as Record<
  string,
  () => Promise<string>
>;

export type SwapListener = (id: string) => void;

export interface AssetLoader {
  readonly manifest: ManifestV2;
  /** Live counters; a getter so a handle captured early still reports the truth. */
  readonly report: AssetLoadReport;
  /** Loads every manifest `ready` GLB (never rejects) and resolves the final report. */
  preloadReady(): Promise<AssetLoadReport>;
  /** Fires after a `ready` GLB finishes loading so the scene can rebuild what it shows. */
  onSwap(listener: SwapListener): () => void;
  entry(id: string): AssetEntry | undefined;
  /** True when a real GLB (not the procedural fallback) backs this id. */
  hasGlb(id: string): boolean;
  createPart(id: PartId, star?: StarLevel): THREE.Group;
  createChassis(id: ChassisId): THREE.Group;
  createJunk(variant?: number): THREE.Group;
  dispose(): void;
}

export function chassisAssetId(id: ChassisId): string {
  return `chassis_${id}`;
}

/** Lightweight PMREM room IBL so PBR / Tripo materials never render black. */
export interface RoomEnvironmentHandle {
  readonly texture: THREE.Texture;
  dispose(): void;
}

export function applyRoomEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  intensity = 0.7,
): RoomEnvironmentHandle {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const target = pmrem.fromScene(room, 0.04);
  scene.environment = target.texture;
  scene.environmentIntensity = intensity;
  room.dispose();
  pmrem.dispose();
  return {
    texture: target.texture,
    dispose() {
      if (scene.environment === target.texture) scene.environment = null;
      target.dispose();
    },
  };
}

export function createAssetLoader(manifest: ManifestV2 = MANIFEST): AssetLoader {
  const entries = new Map<string, AssetEntry>(manifest.assets.map((a) => [a.id, a]));
  const expected = manifest.assets.filter((a) => a.status === 'ready');
  const loaded = new Map<string, THREE.Object3D>();
  const failed = new Set<string>();
  const listeners = new Set<SwapListener>();
  let started: Promise<AssetLoadReport> | null = null;
  let disposed = false;

  const report: AssetLoadReport = {
    get readyExpected() {
      return expected.length;
    },
    get readyLoaded() {
      return loaded.size;
    },
    get failedIds() {
      return [...failed];
    },
  };

  const gltf = new GLTFLoader();
  gltf.setMeshoptDecoder(MeshoptDecoder);

  async function loadOne(entry: AssetEntry): Promise<void> {
    const key = `../${entry.path}`;
    const resolveUrl = GLB_URLS[key];
    if (!resolveUrl) {
      failed.add(entry.id);
      return;
    }
    try {
      const url = await resolveUrl();
      const result = await gltf.loadAsync(url);
      if (disposed) {
        result.scene.traverse(disposeGltfNode);
        return;
      }
      result.scene.userData[SHARED_ASSET_FLAG] = true;
      loaded.set(entry.id, result.scene);
      failed.delete(entry.id);
      for (const fn of [...listeners]) fn(entry.id);
    } catch {
      failed.add(entry.id);
    }
  }

  function instance(id: string): THREE.Group | null {
    const src = loaded.get(id);
    if (!src) return null;
    const wrap = new THREE.Group();
    wrap.name = `glb_${id}`;
    const clone = src.clone(true);
    clone.userData[SHARED_ASSET_FLAG] = true;
    wrap.add(clone);
    wrap.userData[SHARED_ASSET_FLAG] = false;
    return wrap;
  }

  return {
    manifest,
    report,
    preloadReady() {
      if (!started) {
        // Preload-flagged entries first, then the rest, all in parallel and all settled.
        const order = [...expected].sort((a, b) => Number(b.preload) - Number(a.preload));
        started = Promise.all(order.map(loadOne)).then(() => report);
      }
      return started;
    },
    onSwap(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    entry: (id) => entries.get(id),
    hasGlb: (id) => loaded.has(id),
    createPart(id, star = 1) {
      const g = instance(id) ?? buildProceduralPart(id);
      g.name = `part_${id}`;
      const decor = buildStarDecor(star);
      if (decor) g.add(decor);
      return g;
    },
    createChassis(id) {
      const g = instance(chassisAssetId(id));
      if (!g) return buildProceduralChassis(id);
      g.name = `chassis_${id}`;
      addMountPoints(g);
      return g;
    },
    createJunk(variant = 0) {
      return instance('junk_wall_block') ?? buildJunkBlock(variant);
    },
    dispose() {
      disposed = true;
      listeners.clear();
      for (const root of loaded.values()) root.traverse(disposeGltfNode);
      loaded.clear();
    },
  };
}

function disposeGltfNode(node: THREE.Object3D): void {
  const mesh = node as THREE.Mesh;
  if (!mesh.isMesh) return;
  mesh.geometry.dispose();
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const m of mats) {
    const std = m as THREE.MeshStandardMaterial;
    std.map?.dispose();
    std.normalMap?.dispose();
    std.roughnessMap?.dispose();
    std.metalnessMap?.dispose();
    std.emissiveMap?.dispose();
    m.dispose();
  }
}
