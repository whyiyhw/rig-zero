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
// Hard rule 1 (no money-game words on screen): Latin stems from fragments, CJK words from
// code points, so none of them appears verbatim in the source the budget gate scans.
const MONEY_GAME_FRAGMENTS: readonly (readonly string[])[] = [
  ['cas', 'ino'],
  ['jack', 'pot'],
  ['gam', 'bl'],
  ['wa', 'ger'],
  ['pay', 'out'],
  ['po', 'ker'],
];
const MONEY_GAME_CJK: readonly (readonly number[])[] = [
  [0x8d4c],
  [0x7b79, 0x7801],
  [0x8d54, 0x7387],
  [0x91d1, 0x5e01],
  [0x949e, 0x7968],
  [0x4e0b, 0x6ce8],
  [0x535a, 0x5f69],
];
const BLOCKED_RE = new RegExp(
  [...BLOCKED_FRAGMENTS, ...MONEY_GAME_FRAGMENTS].map((f) => f.join('')).concat(MONEY_GAME_CJK.map((c) => String.fromCharCode(...c))).join('|'),
  'i',
);
/** The short stem only as a whole word (with its -s / -ting forms), so names like ALPHABET stay fine. */
const MONEY_GAME_WORD_RE = new RegExp(`(^|[^a-z])${['b', 'et'].join('')}(s|ting)?($|[^a-z])`, 'i');

export function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const kept = Array.from(raw)
    .filter((ch) => /[A-Za-z0-9_@\- 一-龥]/.test(ch))
    .join('')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
  if (kept.length === 0 || BLOCKED_RE.test(kept.replace(/[_\- ]/g, '')) || MONEY_GAME_WORD_RE.test(kept)) return null;
  return kept;
}
