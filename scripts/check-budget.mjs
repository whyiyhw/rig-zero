import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
const MAX_JS_GZIP_BYTES = 500 * 1024;
const MAX_PRELOAD_GLB_BYTES = 1.5 * 1024 * 1024;
const MAX_TOTAL_GLB_BYTES = 3.0 * 1024 * 1024;

const FORBIDDEN_GAMBLING_RE =
  /\b(bets?|betting|jackpots?|casinos?|gambl\w*|wager\w*|payouts?|poker\s*chips?)\b|赌博?|筹码|赔率|金币|钞票/i;
const FORBIDDEN_CDN_RE =
  /https?:\/\/(cdn\.|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com)/i;
const FORBIDDEN_CORE_IMPORT_RE =
  /from\s+['"]three['"]|\b(window|document|Worker|self\.postMessage)\b/;

let failed = false;

function fail(msg) {
  console.error(`[check-budget] FAIL: ${msg}`);
  failed = true;
}

function pass(msg) {
  console.log(`[check-budget] OK: ${msg}`);
}

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (!exts || exts.some((e) => entry.name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

// 1. Check built entry JS gzip size
const distDir = path.join(ROOT, 'dist');
if (!fs.existsSync(distDir)) {
  fail('dist/ directory not found. Run npm run build first.');
} else {
  const jsFiles = walkFiles(distDir, ['.js']);
  let totalGzip = 0;
  for (const f of jsFiles) {
    const raw = fs.readFileSync(f);
    const gz = zlib.gzipSync(raw, { level: 9 }).length;
    totalGzip += gz;
  }
  if (totalGzip > MAX_JS_GZIP_BYTES) {
    fail(`Built JS gzip total ${(totalGzip / 1024).toFixed(1)}KB exceeds 500KB budget`);
  } else {
    pass(`Built JS gzip total ${(totalGzip / 1024).toFixed(1)}KB <= 500KB (${jsFiles.length} chunks)`);
  }
}

// 2. Check manifest.json GLB preload & total budgets
const manifestPath = path.join(ROOT, 'packages/assets/manifest.json');
if (!fs.existsSync(manifestPath)) {
  fail('packages/assets/manifest.json missing');
} else {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  let preloadBytes = 0;
  let totalBytes = 0;
  for (const item of manifest.assets ?? []) {
    if (!item.path) continue;
    const assetFull = path.join(ROOT, 'packages/assets', item.path);
    if (!fs.existsSync(assetFull)) {
      if (item.status === 'ready') {
        fail(`Asset marked ready but missing on disk: ${item.path}`);
      }
      continue;
    }
    const sz = fs.statSync(assetFull).size;
    totalBytes += sz;
    if (item.preload) preloadBytes += sz;
  }
  if (preloadBytes > MAX_PRELOAD_GLB_BYTES) {
    fail(`Preload GLB ${(preloadBytes / 1024 / 1024).toFixed(2)}MB exceeds 1.5MB`);
  } else {
    pass(`Preload GLB ${(preloadBytes / 1024).toFixed(1)}KB <= 1.5MB`);
  }
  if (totalBytes > MAX_TOTAL_GLB_BYTES) {
    fail(`Total GLB ${(totalBytes / 1024 / 1024).toFixed(2)}MB exceeds 3.0MB`);
  } else {
    pass(`Total GLB ${(totalBytes / 1024).toFixed(1)}KB <= 3.0MB`);
  }
}

// 3. Scan runtime directories for gambling wording & external CDN links
const runtimeTargets = [
  path.join(ROOT, 'src'),
  path.join(ROOT, 'packages'),
  path.join(ROOT, 'public'),
];
const runtimeFiles = [
  ...runtimeTargets.flatMap((d) => walkFiles(d, ['.ts', '.js', '.mjs', '.html', '.css', '.json'])),
];
const indexHtml = path.join(ROOT, 'index.html');
if (fs.existsSync(indexHtml)) runtimeFiles.push(indexHtml);

let gamblingHits = 0;
let cdnHits = 0;
for (const f of runtimeFiles) {
  const rel = path.relative(ROOT, f);
  const content = fs.readFileSync(f, 'utf8');
  const gMatch = content.match(FORBIDDEN_GAMBLING_RE);
  if (gMatch) {
    fail(`Forbidden gambling term "${gMatch[0]}" in ${rel}`);
    gamblingHits++;
  }
  const cMatch = content.match(FORBIDDEN_CDN_RE);
  if (cMatch) {
    fail(`Forbidden external CDN URL "${cMatch[0]}" in ${rel}`);
    cdnHits++;
  }
}
if (gamblingHits === 0) pass('Zero forbidden gambling terms in runtime sources');
if (cdnHits === 0) pass('Zero external CDN URLs in runtime sources');

// 4. Verify packages/core isolation (zero three / DOM / Worker imports)
const coreFiles = walkFiles(path.join(ROOT, 'packages/core/src'), ['.ts']);
let coreViolations = 0;
for (const f of coreFiles) {
  if (f.includes('__tests__')) continue;
  const rel = path.relative(ROOT, f);
  const content = fs.readFileSync(f, 'utf8');
  const m = content.match(FORBIDDEN_CORE_IMPORT_RE);
  if (m) {
    fail(`packages/core isolation violation "${m[0]}" in ${rel}`);
    coreViolations++;
  }
}
if (coreViolations === 0) pass('packages/core isolation verified (0 three/DOM/Worker refs)');

if (failed) {
  process.exit(1);
}
