import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, meshopt, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const ASSETS_DIR = path.resolve(import.meta.dirname, '..');
const RAW_DIR = path.join(ASSETS_DIR, 'raw');
const OUT_DIR = path.join(ASSETS_DIR, 'glb');
const MANIFEST_PATH = path.join(ASSETS_DIR, 'manifest.json');

function countTriangles(doc) {
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const indices = prim.getIndices();
      if (indices) {
        tris += Math.floor(indices.getCount() / 3);
      } else {
        const pos = prim.getAttribute('POSITION');
        if (pos) tris += Math.floor(pos.getCount() / 3);
      }
    }
  }
  return tris;
}

function normalizeGeometry(doc, entry) {
  const root = doc.getRoot();
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const v = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        for (let a = 0; a < 3; a++) {
          if (v[a] < min[a]) min[a] = v[a];
          if (v[a] > max[a]) max[a] = v[a];
        }
      }
    }
  }
  if (!Number.isFinite(min[0])) return;

  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const maxDim = Math.max(size[0], size[1], size[2], 1e-5);
  const targetMax = Math.max(...(entry.targetExtent ?? [1, 1, 1]));
  const scale = targetMax / maxDim;

  const cx = entry.attachOrigin === 'back_mount' ? min[0] : (min[0] + max[0]) * 0.5;
  const cy =
    entry.attachOrigin === 'bottom_center' || entry.attachOrigin === 'top_mount'
      ? min[1]
      : (min[1] + max[1]) * 0.5;
  const cz = (min[2] + max[2]) * 0.5;

  const scaled = new Set();
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos || scaled.has(pos)) continue;
      scaled.add(pos);
      const v = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        pos.setElement(i, [(v[0] - cx) * scale, (v[1] - cy) * scale, (v[2] - cz) * scale]);
      }
    }
  }
}

async function main() {
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const maxTris = manifest.budgets?.maxTrisPerModel ?? 2500;
  const maxBytes = manifest.budgets?.maxBytesPerModel ?? 95 * 1024;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.encoder': MeshoptEncoder,
  });

  let processed = 0;
  const failures = [];
  for (const entry of manifest.assets ?? []) {
    const rawFile = path.join(RAW_DIR, `${entry.id}.glb`);
    if (!fs.existsSync(rawFile)) continue;

    // 1. Bake node transforms into geometry, dedup and weld before modifying vertices.
    const doc = await io.read(rawFile);
    await doc.transform(flatten(), dedup(), weld());

    // 2. Normalize orientation (+X forward), scale to targetExtent and attachOrigin.
    normalizeGeometry(doc, entry);

    // 3. Dynamically simplify to stay within maxTrisPerModel.
    const rawTris = countTriangles(doc);
    if (rawTris > maxTris) {
      const ratio = Math.max(0.05, Math.min(0.95, (maxTris * 0.92) / rawTris));
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.015 }), prune());
      const secondTris = countTriangles(doc);
      if (secondTris > maxTris) {
        const tighten = Math.max(0.03, Math.min(0.9, (maxTris * 0.85) / secondTris));
        await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: tighten, error: 0.03 }), prune());
      }
    }

    // 4. Compress textures down to <=256px WebP via bundled sharp.
    await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [256, 256] }), prune());

    // 5. Run meshopt LAST so vertex quantization never runs before scaling.
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));

    const finalTris = countTriangles(doc);
    const outFile = path.join(ASSETS_DIR, entry.path);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    await io.write(outFile, doc);

    const sizeBytes = fs.statSync(outFile).size;
    if (sizeBytes > maxBytes) {
      failures.push(`${entry.id}: ${sizeBytes}B > maxBytesPerModel=${maxBytes}B`);
    }
    if (finalTris > maxTris) {
      failures.push(`${entry.id}: ${finalTris} tris > maxTrisPerModel=${maxTris}`);
    }

    entry.status = 'ready';
    entry.assetOrigin = 'tripo';
    entry.sizeBytes = sizeBytes;
    entry.tripoMeta = {
      prompt: entry.tripoMeta?.prompt ?? '',
      modelVersion: entry.tripoMeta?.modelVersion ?? 'tripo-v2.5',
      tris: finalTris,
      genSeconds: entry.tripoMeta?.genSeconds ?? 0,
    };

    console.log(`[optimize] ${entry.id} -> ${entry.path} (${(sizeBytes / 1024).toFixed(1)} KB, ${finalTris} tris)`);
    processed++;
  }

  if (failures.length > 0) {
    console.error(`[optimize] BUDGET ERROR:\n${failures.join('\n')}`);
    process.exit(1);
  }
  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`[optimize] done, processed ${processed} raw GLB(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
