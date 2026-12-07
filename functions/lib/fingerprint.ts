/**
 * Canonical fingerprint of a replay-accepted clash log (daily board de-duplication).
 *
 * Per clash: round, seed, opponent code, and the player's build as chassis + overclock +
 * the sorted multiset of part:star. Slot positions and code version are left out on purpose:
 * re-encoding the same parts into other slots (or as a legacy code) is the cheapest way to
 * make a copied log look new, and it must not work. The client's `won` claim is left out too
 * (the replay decides it).
 */

import type { ClashLogEntry } from '../../packages/core/src/runReplay';
import { decodeVsCode } from '../../packages/core/src/codec';

function canonicalBuild(code: string): string {
  const decoded = decodeVsCode(code);
  if (!decoded) return `raw:${code}`;
  const { build } = decoded;
  const kit = Object.entries(build.loadout)
    .filter(([, part]) => !!part)
    .map(([slot, part]) => `${part}:${build.stars[slot as keyof typeof build.stars] ?? 1}`)
    .sort()
    .join(',');
  return `${build.chassis}/${build.overclock.toFixed(2)}/${kit}`;
}

export function canonicalLog(log: readonly ClashLogEntry[]): string {
  return log.map((e) => `${e.round}|${e.seed >>> 0}|${e.target}|${canonicalBuild(e.player)}`).join(';');
}

/** 128-bit hex prefix of SHA-256 over `canonicalLog`. */
export async function logFingerprint(log: readonly ClashLogEntry[]): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalLog(log)));
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}
