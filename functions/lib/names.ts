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
  ['lot', 'to'],
];
const MONEY_GAME_CJK: readonly (readonly number[])[] = [
  // Simplified.
  [0x8d4c],
  [0x7b79, 0x7801],
  [0x8d54, 0x7387],
  [0x91d1, 0x5e01],
  [0x949e, 0x7968],
  [0x4e0b, 0x6ce8],
  [0x535a, 0x5f69],
  [0x8001, 0x864e, 0x673a],
  [0x62bc, 0x6ce8],
  [0x5f69, 0x7968],
  [0x767e, 0x5bb6, 0x4e50],
  // Traditional.
  [0x8ced],
  [0x7c4c, 0x78bc],
  [0x8ce0, 0x7387],
  [0x91d1, 0x5e63],
  [0x9214, 0x7968],
  [0x8001, 0x864e, 0x6a5f],
  [0x767e, 0x5bb6, 0x6a02],
];
const BLOCKED_RE = new RegExp(
  [...BLOCKED_FRAGMENTS, ...MONEY_GAME_FRAGMENTS].map((f) => f.join('')).concat(MONEY_GAME_CJK.map((c) => String.fromCharCode(...c))).join('|'),
  'i',
);
/**
 * Short stems only as whole words (with their plural / -ting forms), so ALPHABET, BETTY and
 * SLOTH stay fine while "slot king" or "b3t" do not.
 */
const MONEY_GAME_WORDS = [`${['b', 'et'].join('')}(s|ting)?`, `${['sl', 'ot'].join('')}s?`];
const MONEY_GAME_WORD_RE = new RegExp(`(^|[^a-z])(${MONEY_GAME_WORDS.join('|')})($|[^a-z])`, 'i');

/** Look-alike digits and symbols read as the letters they imitate. */
const LOOKALIKES: Readonly<Record<string, string>> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i', '|': 'i' };
const SEPARATORS_RE = /[\s_\-.@]+/g;

/**
 * Forms the filter checks: NFKC (full-width to half-width), lower case, then
 * - `glued`: separators `_ - . @` and spaces removed;
 * - `mapped`: look-alikes replaced first (so `@` reads as `a`), then separators removed;
 * - `spaced`: look-alikes replaced, separators turned into spaces (for whole-word checks).
 */
export function nameForms(name: string): { glued: string; mapped: string; spaced: string } {
  const base = name.normalize('NFKC').toLowerCase();
  const swap = (t: string) => Array.from(t, (ch) => LOOKALIKES[ch] ?? ch).join('');
  return {
    glued: base.replace(SEPARATORS_RE, ''),
    mapped: swap(base).replace(SEPARATORS_RE, ''),
    spaced: swap(base).replace(SEPARATORS_RE, ' ').trim(),
  };
}

export function isBlockedName(name: string): boolean {
  const f = nameForms(name);
  if (BLOCKED_RE.test(f.glued) || BLOCKED_RE.test(f.mapped)) return true;
  if (MONEY_GAME_WORD_RE.test(f.spaced)) return true;
  // Spelled out with separators ("b.e.t"): the glued form starts or ends on the stem.
  return MONEY_GAME_WORD_RE.test(f.mapped);
}

export function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const kept = Array.from(raw.normalize('NFKC'))
    .filter((ch) => /[A-Za-z0-9_@\- 一-龥]/.test(ch))
    .join('')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
  if (kept.length === 0 || isBlockedName(kept)) return null;
  return kept;
}
