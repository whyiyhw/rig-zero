import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '..');
const MAX_JS_GZIP_BYTES = 500 * 1024;
const MAX_PRELOAD_GLB_BYTES = 1.5 * 1024 * 1024;
const MAX_TOTAL_GLB_BYTES = 3.0 * 1024 * 1024;
const WARN_SINGLE_GLB_BYTES = 95 * 1024;

const FORBIDDEN_GAMBLING_RE =
  /\b(bets?|betting|jackpots?|casinos?|gambl\w*|wager\w*|payouts?|poker\s*chips?)\b|赌博?|筹码|赔率|金币|钞票/i;
const FORBIDDEN_CDN_RE =
  /https?:\/\/(cdn\.|unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com)/i;
const FORBIDDEN_THREE_RE =
  /(?:from\s+|import\s*\(?\s*|require\s*\(\s*)['"]three(?:\/[^'"]*)?['"]|\bexport\b[^;]*\bfrom\s+['"]three(?:\/[^'"]*)?['"]/;
const FORBIDDEN_DOM_WORKER_RE = /\b(window|document|Worker|self\.postMessage)\b/;

let failed = false;

function fail(msg) {
  console.error(`[check-budget] FAIL: ${msg}`);
  failed = true;
}

function warn(msg) {
  console.warn(`[check-budget] WARN: ${msg}`);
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

function isTestFile(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  return /(^|\/)__tests__\//.test(normalized) || /\.test\.[cm]?[jt]sx?$/i.test(normalized);
}

/**
 * Use TypeScript's real lexer (`ts.createScanner`) so regex literals, comments,
 * strings, and `${...}` template expressions are never mis-tokenized.
 */
function stripCommentsWithTs(source) {
  const scanner = ts.createScanner(ts.ScriptTarget.ES2022, false, ts.LanguageVariant.Standard, source);
  const templateBraceDepths = [];
  const chunks = [];
  let prevTok = ts.SyntaxKind.Unknown;
  let token = scanner.scan();

  while (token !== ts.SyntaxKind.EndOfFileToken) {
    if (
      (token === ts.SyntaxKind.SlashToken || token === ts.SyntaxKind.SlashEqualsToken) &&
      prevTok !== ts.SyntaxKind.Identifier &&
      prevTok !== ts.SyntaxKind.NumericLiteral &&
      prevTok !== ts.SyntaxKind.StringLiteral &&
      prevTok !== ts.SyntaxKind.NoSubstitutionTemplateLiteral &&
      prevTok !== ts.SyntaxKind.TemplateTail &&
      prevTok !== ts.SyntaxKind.CloseParenToken &&
      prevTok !== ts.SyntaxKind.CloseBracketToken &&
      prevTok !== ts.SyntaxKind.CloseBraceToken &&
      prevTok !== ts.SyntaxKind.TrueKeyword &&
      prevTok !== ts.SyntaxKind.FalseKeyword &&
      prevTok !== ts.SyntaxKind.NullKeyword &&
      prevTok !== ts.SyntaxKind.ThisKeyword
    ) {
      token = scanner.reScanSlashToken();
    } else if (token === ts.SyntaxKind.TemplateHead) {
      templateBraceDepths.push(1);
    } else if (token === ts.SyntaxKind.OpenBraceToken && templateBraceDepths.length > 0) {
      templateBraceDepths[templateBraceDepths.length - 1]++;
    } else if (token === ts.SyntaxKind.CloseBraceToken && templateBraceDepths.length > 0) {
      const top = --templateBraceDepths[templateBraceDepths.length - 1];
      if (top === 0) {
        templateBraceDepths.pop();
        token = scanner.reScanTemplateToken(false);
      }
    }

    if (
      token === ts.SyntaxKind.SingleLineCommentTrivia ||
      token === ts.SyntaxKind.MultiLineCommentTrivia
    ) {
      chunks.push(' ');
    } else {
      chunks.push(scanner.getTokenText());
    }

    if (
      token !== ts.SyntaxKind.WhitespaceTrivia &&
      token !== ts.SyntaxKind.NewLineTrivia &&
      token !== ts.SyntaxKind.SingleLineCommentTrivia &&
      token !== ts.SyntaxKind.MultiLineCommentTrivia
    ) {
      prevTok = token;
    }
    token = scanner.scan();
  }
  return chunks.join('');
}

/** AST-accurate stripper for i18n.ts so template `${...}` expressions and regex literals never desync. */
function stripI18nAstStrings(source) {
  const commentFree = stripCommentsWithTs(source);
  const sf = ts.createSourceFile('i18n.ts', commentFree, ts.ScriptTarget.ES2022, true);
  const blanks = [];
  function visit(node) {
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      !ts.isImportDeclaration(node.parent) &&
      !ts.isExportDeclaration(node.parent) &&
      !ts.isExternalModuleReference(node.parent) &&
      !(ts.isCallExpression(node.parent) && node.parent.expression.getText(sf) === 'import')
    ) {
      blanks.push([node.getStart(sf), node.getEnd()]);
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const start = node.getStart(sf);
      const end = node.getEnd();
      const raw = commentFree.slice(start, end);
      const innerStart = start + 1;
      const innerEnd = raw.endsWith('${') ? end - 2 : end - 1;
      if (innerEnd > innerStart) blanks.push([innerStart, innerEnd]);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  blanks.sort((a, b) => a[0] - b[0]);
  let out = '';
  let cursor = 0;
  for (const [s, e] of blanks) {
    if (s < cursor) continue;
    out += commentFree.slice(cursor, s) + ' ';
    cursor = e;
  }
  return out + commentFree.slice(cursor);
}

// 1. Check built JS gzip size across ALL emitted chunks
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
    if (totalGzip > MAX_JS_GZIP_BYTES * 0.8) {
      warn(`Built JS gzip ${(totalGzip / 1024).toFixed(1)}KB exceeds 80% watermark (400.0KB)`);
    }
  }
}

// 2. Check manifest.json GLB preload, total, tris & orphan budgets
const manifestPath = path.join(ROOT, 'packages/assets/manifest.json');
if (!fs.existsSync(manifestPath)) {
  fail('packages/assets/manifest.json missing');
} else {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const assetsRoot = path.join(ROOT, 'packages/assets');
  const maxTris = manifest.budgets?.maxTrisPerModel ?? 2500;
  const registeredAbsPaths = new Set();
  const glbSizes = [];
  let preloadBytes = 0;
  let totalBytes = 0;

  for (const item of manifest.assets ?? []) {
    if (!item.path) continue;
    const assetFull = path.resolve(assetsRoot, item.path);
    registeredAbsPaths.add(assetFull);
    if (!fs.existsSync(assetFull)) {
      if (item.status === 'ready') {
        fail(`Asset marked ready but missing on disk: ${item.path}`);
      }
      continue;
    }
    const sz = fs.statSync(assetFull).size;
    totalBytes += sz;
    if (item.preload) preloadBytes += sz;
    glbSizes.push({ path: path.relative(assetsRoot, assetFull).split(path.sep).join('/'), sz });

    if (sz > WARN_SINGLE_GLB_BYTES) {
      warn(`GLB "${item.id}" (${(sz / 1024).toFixed(1)}KB) exceeds 95KB single-asset target`);
    }
    if (item.status === 'ready') {
      if (typeof item.tripoMeta?.tris !== 'number') {
        fail(`Ready GLB "${item.id}" missing numeric tripoMeta.tris`);
      } else if (item.tripoMeta.tris > maxTris) {
        fail(`Ready GLB "${item.id}" tris ${item.tripoMeta.tris} exceeds maxTrisPerModel=${maxTris}`);
      }
    }
  }

  // Scan packages/assets/glb for unregistered orphan GLBs using canonical resolved paths
  const glbDir = path.join(assetsRoot, 'glb');
  for (const orphanFull of walkFiles(glbDir, ['.glb'])) {
    const resolved = path.resolve(orphanFull);
    if (!registeredAbsPaths.has(resolved)) {
      const relFromAssets = path.relative(assetsRoot, resolved).split(path.sep).join('/');
      const sz = fs.statSync(resolved).size;
      totalBytes += sz;
      glbSizes.push({ path: `${relFromAssets} (ORPHAN)`, sz });
      fail(`Unregistered orphan GLB in packages/assets: ${relFromAssets}`);
    }
  }

  if (preloadBytes > MAX_PRELOAD_GLB_BYTES) {
    fail(`Preload GLB ${(preloadBytes / 1024 / 1024).toFixed(2)}MB exceeds 1.5MB`);
  } else {
    pass(`Preload GLB ${(preloadBytes / 1024).toFixed(1)}KB <= 1.5MB`);
    if (preloadBytes > MAX_PRELOAD_GLB_BYTES * 0.8) {
      warn(`Preload GLB ${(preloadBytes / 1024).toFixed(1)}KB exceeds 80% watermark (1.2MB)`);
    }
  }

  if (totalBytes > MAX_TOTAL_GLB_BYTES) {
    fail(`Total GLB ${(totalBytes / 1024 / 1024).toFixed(2)}MB exceeds 3.0MB`);
  } else {
    pass(`Total GLB ${(totalBytes / 1024).toFixed(1)}KB <= 3.0MB`);
    if (totalBytes > MAX_TOTAL_GLB_BYTES * 0.8) {
      warn(`Total GLB ${(totalBytes / 1024).toFixed(1)}KB exceeds 80% watermark (2.4MB)`);
    }
  }

  if (glbSizes.length > 0) {
    glbSizes.sort((a, b) => b.sz - a.sz);
    const summary = glbSizes.map((g) => `${g.path}:${(g.sz / 1024).toFixed(1)}KB`).join(', ');
    console.log(`[check-budget] GLB breakdown: ${summary}`);
  }
}

// 3. Scan runtime directories + root HTML entries for gambling wording & external CDN links
// Skip test files; NEVER strip // comments so https:// URLs remain intact.
const runtimeExts = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs', '.html', '.css', '.json', '.svg'];
const runtimeTargets = [
  path.join(ROOT, 'src'),
  path.join(ROOT, 'packages'),
  path.join(ROOT, 'public'),
  path.join(ROOT, 'functions'),
];
const runtimeFiles = [...runtimeTargets.flatMap((d) => walkFiles(d, runtimeExts))];
for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith('.html')) {
    runtimeFiles.push(path.join(ROOT, entry.name));
  }
}

let gamblingHits = 0;
let cdnHits = 0;
for (const f of runtimeFiles) {
  const rel = path.relative(ROOT, f);
  if (isTestFile(rel)) continue;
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

// 4. Verify packages/core isolation (zero three / DOM / Worker imports/references)
const coreFiles = walkFiles(path.join(ROOT, 'packages/core/src'), ['.ts', '.mts', '.cts']);
let coreViolations = 0;
for (const f of coreFiles) {
  const rel = path.relative(ROOT, f);
  if (isTestFile(rel)) continue;
  const raw = fs.readFileSync(f, 'utf8');
  const commentFree = stripCommentsWithTs(raw);
  const threeMatch = commentFree.match(FORBIDDEN_THREE_RE);
  if (threeMatch) {
    fail(`packages/core isolation violation "${threeMatch[0]}" in ${rel}`);
    coreViolations++;
    continue;
  }
  const checkText = path.basename(f) === 'i18n.ts' ? stripI18nAstStrings(raw) : commentFree;
  const domMatch = checkText.match(FORBIDDEN_DOM_WORKER_RE);
  if (domMatch) {
    fail(`packages/core isolation violation "${domMatch[0]}" in ${rel}`);
    coreViolations++;
  }
}
if (coreViolations === 0) pass('packages/core isolation verified (0 three/DOM/Worker refs)');

if (failed) {
  process.exit(1);
}
