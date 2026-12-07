/**
 * Shared nickname filter for public boards (ghost pool, daily leaderboard).
 */

const NAME_MAX = 16;

// ---------------------------------------------------------------------------
// Nickname filter: built at runtime from fragments so the source carries no plain word list.
// ---------------------------------------------------------------------------

const BLOCKED_FRAGMENTS: readonly (readonly string[])[] = [
  ['fu', 'ck'],
  ['sh', 'it'],
  ['bi', 'tch'],
  ['cu', 'nt'],
  ['nig', 'ger'],
  ['傻', '逼'],
  ['操', '你'],
  ['他', '妈'],
];
const BLOCKED_RE = new RegExp(BLOCKED_FRAGMENTS.map((f) => f.join('')).join('|'), 'i');

export function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const kept = Array.from(raw)
    .filter((ch) => /[A-Za-z0-9_@\- 一-龥]/.test(ch))
    .join('')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
  if (kept.length === 0 || BLOCKED_RE.test(kept.replace(/[_\- ]/g, ''))) return null;
  return kept;
}
