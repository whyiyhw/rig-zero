import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const ASSETS_DIR = path.resolve(import.meta.dirname, '..');
const RAW_DIR = path.join(ASSETS_DIR, 'raw');
const OUT_DIR = path.join(ASSETS_DIR, 'glb');
const MANIFEST_PATH = path.join(ASSETS_DIR, 'manifest.json');

async function main() {
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.encoder': MeshoptEncoder,
  });

  let processed = 0;
  for (const entry of manifest.assets) {
    const rawFile = path.join(RAW_DIR, `${entry.id}.glb`);
    if (!fs.existsSync(rawFile)) continue;

    const doc = await io.read(rawFile);
    await doc.transform(
      dedup(),
      weld(),
      simplify({ simplifier: MeshoptSimplifier, ratio: 0.35, error: 0.01 }),
      prune(),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    );

    // Normalize bounding box to targetExtent and bottom_center y=0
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
    const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    const maxDim = Math.max(size[0], size[1], size[2], 1e-5);
    const targetMax = Math.max(...(entry.targetExtent ?? [1, 1, 1]));
    const scale = targetMax / maxDim;
    const cx = (min[0] + max[0]) * 0.5;
    const cz = (min[2] + max[2]) * 0.5;
    const cy = entry.attachOrigin === 'bottom_center' ? min[1] : (min[1] + max[1]) * 0.5;

    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const v = [0, 0, 0];
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, v);
          pos.setElement(i, [(v[0] - cx) * scale, (v[1] - cy) * scale, (v[2] - cz) * scale]);
        }
      }
    }

    const outFile = path.join(ASSETS_DIR, entry.path);
    await io.write(outFile, doc);
    entry.status = 'ready';
    const szKB = (fs.statSync(outFile).size / 1024).toFixed(1);
    console.log(`[optimize] ${entry.id} -> ${entry.path} (${szKB} KB)`);
    processed++;
  }

  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`[optimize] done, processed ${processed} raw GLB(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
