/**
 * Canonical fingerprint of a replay-accepted clash log (daily board de-duplication).
 *
 * Per clash: round, seed, and both builds re-encoded with `encodeVsCode(decodeVsCode(code))`,
 * which only unifies the encoding (code version, case, surrounding whitespace). Slots and the
 * overclock knob are kept: both change the physics, so two logs with the same fingerprint
 * always replay to the same score, and a log that scores differently is never a duplicate.
 * The client's `won` claim is left out (the replay decides it).
 */

import type { ClashLogEntry } from '../../packages/core/src/runReplay';
import { decodeVsCode, encodeVsCode } from '../../packages/core/src/codec';
import { WALL_TARGET } from '../../packages/core/src/daily';

function canonicalCode(code: string): string {
  if (code.trim().toUpperCase() === WALL_TARGET) return WALL_TARGET;
  const decoded = decodeVsCode(code);
  return decoded ? encodeVsCode(decoded.build) : `raw:${code.trim().toUpperCase()}`;
}

export function canonicalLog(log: readonly ClashLogEntry[]): string {
  return log.map((e) => `${e.round}|${e.seed >>> 0}|${canonicalCode(e.target)}|${canonicalCode(e.player)}`).join(';');
}

/** 128-bit hex prefix of SHA-256 over `canonicalLog`. */
export async function logFingerprint(log: readonly ClashLogEntry[]): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalLog(log)));
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}
