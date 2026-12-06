/**
 * RIG-0 v2 challenge codec: the `?vs=CODE` link printed on every certificate.
 *
 * V2 code, 18 characters from a 32-symbol alphabet:
 *
 *   V2  C  PP PP PP PP PP PP  O  KK
 *   ^^  ^  ^^^^^^^^^^^^^^^^^  ^  ^^
 *   |   |  6 slots, part+star |  checksum (2)
 *   |   |  (part 0..24,       |  overclock detent 0..31
 *   |   |   star 0..2)        |
 *   |   chassis 0..2          |
 *   prefix
 *
 * Every field fits one symbol, so no position can ever index past the
 * alphabet. Legacy 6-character codes from the first prototype still decode
 * through an independent table and arrive as a Lv.1 machine on the standard
 * chassis.
 *
 * This module is also bundled into the cloud endpoint, so it imports nothing
 * but relative paths from this folder.
 */

import {
  CHASSIS_IDS,
  PART_IDS,
  SLOT_IDS,
  type MachineBuild,
  type PartId,
  type SlotId,
  type StarLevel,
} from './clashTypes';
import {
  CHASSIS_UNLOCK_ROUND,
  OVERCLOCK_DETENTS,
  OVERCLOCK_MIN,
  PART_SPECS,
  PICK_BUDGET_BY_ROUND,
  RARITY_MIN_ROUND,
  ROUND_COUNT,
  installedParts,
  overclockFromIndex,
  overclockIndexOf,
  pickCost,
  slotsAllowedAt,
} from './parts';

/** 32 unambiguous symbols: no I, O, 0, 1. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const V2_PREFIX = 'V2';
export const V2_CODE_LENGTH = 18;
export const V1_CODE_LENGTH = 6;
/** Symbols the V2 checksum covers: prefix, chassis, 12 slot symbols, detent. */
export const V2_PAYLOAD_LENGTH = 16;

/**
 * Independent lookup for the first prototype's 6-character codes. Kept apart
 * from `PART_IDS` on purpose: the v2 table may be reordered or extended
 * without breaking old links.
 */
export const V1_PART_IDS = ['rocket', 'anvil', 'spring', 'magnet', 'bomb', 'duck_head'] as const;
/** Slot order the first prototype wrote its four slot symbols in. */
export const V1_SLOT_ORDER: readonly SlotId[] = ['front', 'top', 'back', 'core'];
/** 1.00x .. 2.00x in 0.05x steps. */
export const V1_OC_DETENTS = 21;

export interface VsCode {
  readonly build: MachineBuild;
  /** 1 = decoded from a legacy 6-character code. */
  readonly version: 1 | 2;
}

function checksum(payload: string, symbols: number): string {
  let sum = 0;
  for (let i = 0; i < payload.length; i++) sum += CODE_ALPHABET.indexOf(payload[i]) * (i + 1);
  let value = sum % CODE_ALPHABET.length ** symbols;
  let out = '';
  for (let i = 0; i < symbols; i++) {
    out = CODE_ALPHABET[value % CODE_ALPHABET.length] + out;
    value = Math.floor(value / CODE_ALPHABET.length);
  }
  return out;
}

function readSymbols(code: string): number[] | null {
  const out: number[] = [];
  for (const ch of code) {
    const v = CODE_ALPHABET.indexOf(ch);
    if (v < 0) return null;
    out.push(v);
  }
  return out;
}

/** Encode a machine as a V2 18-character challenge code. */
export function encodeVsCode(build: MachineBuild): string {
  let body = V2_PREFIX + CODE_ALPHABET[Math.max(0, CHASSIS_IDS.indexOf(build.chassis))];
  for (const slot of SLOT_IDS) {
    const part = build.loadout[slot];
    const star = build.stars?.[slot] ?? 1;
    body += part ? CODE_ALPHABET[PART_IDS.indexOf(part) + 1] : CODE_ALPHABET[0];
    body += CODE_ALPHABET[Math.min(2, Math.max(0, star - 1))];
  }
  body += CODE_ALPHABET[overclockIndexOf(build.overclock)];
  return body + checksum(body, 2);
}

function decodeV2(clean: string): VsCode | null {
  const idx = readSymbols(clean);
  if (!idx) return null;
  const body = clean.slice(0, V2_PAYLOAD_LENGTH);
  if (checksum(body, 2) !== clean.slice(V2_PAYLOAD_LENGTH)) return null;
  const chassisIdx = idx[2];
  if (chassisIdx >= CHASSIS_IDS.length) return null;
  const ocIdx = idx[V2_PAYLOAD_LENGTH - 1];
  if (ocIdx >= OVERCLOCK_DETENTS) return null;
  const loadout: MachineBuild['loadout'] = {};
  const stars: Partial<Record<SlotId, StarLevel>> = {};
  for (let i = 0; i < SLOT_IDS.length; i++) {
    const partIdx = idx[3 + i * 2];
    const starIdx = idx[4 + i * 2];
    if (partIdx > PART_IDS.length || starIdx > 2) return null;
    if (partIdx === 0) continue;
    loadout[SLOT_IDS[i]] = PART_IDS[partIdx - 1];
    if (starIdx > 0) stars[SLOT_IDS[i]] = (starIdx + 1) as StarLevel;
  }
  return {
    version: 2,
    build: {
      chassis: CHASSIS_IDS[chassisIdx],
      loadout,
      stars,
      overclock: overclockFromIndex(ocIdx),
    },
  };
}

function decodeV1(clean: string): VsCode | null {
  const idx = readSymbols(clean);
  if (!idx) return null;
  let sum = 0;
  for (let i = 0; i < V1_CODE_LENGTH - 1; i++) sum += idx[i] * (i + 1);
  if (CODE_ALPHABET[sum % CODE_ALPHABET.length] !== clean[V1_CODE_LENGTH - 1]) return null;
  const ocIdx = idx[4];
  if (ocIdx >= V1_OC_DETENTS) return null;
  const loadout: MachineBuild['loadout'] = {};
  for (let i = 0; i < V1_SLOT_ORDER.length; i++) {
    const v = idx[i];
    if (v > V1_PART_IDS.length) return null;
    if (v > 0) loadout[V1_SLOT_ORDER[i]] = V1_PART_IDS[v - 1];
  }
  return {
    version: 1,
    // Legacy links are upgraded to a Lv.1 machine on the standard chassis.
    build: { chassis: 'standard', loadout, stars: {}, overclock: OVERCLOCK_MIN + ocIdx / (V1_OC_DETENTS - 1) },
  };
}

/** Decode a V2 18-character code or a legacy 6-character code. Anything else is null. */
export function decodeVsCode(code: string): VsCode | null {
  const clean = code.trim().toUpperCase();
  if (clean.length === V2_CODE_LENGTH && clean.startsWith(V2_PREFIX)) return decodeV2(clean);
  if (clean.length === V1_CODE_LENGTH) return decodeV1(clean);
  return null;
}

/**
 * Endpoint-side poison filter. A submitted machine must be something a real
 * player could have built by the build phase of `round`:
 *
 * - chassis: only `standard` before the round-3 refit;
 * - slots: no extension slot before it can be unlocked;
 * - budget: one pick per installed part plus one per star level above Lv.1,
 *   within what the rounds so far can have handed out;
 * - rarity: purple needs round 3, gold needs a beaten bounty (so round 4);
 * - round 1 is the scripted starter: one rocket at 1.00x.
 */
export function isLegalBuildForRound(decoded: VsCode | null, round: number): boolean {
  if (!decoded) return false;
  const r = Math.trunc(round);
  if (!Number.isFinite(r) || r < 1 || r > ROUND_COUNT) return false;
  const { build } = decoded;
  const parts = installedParts(build);
  if (parts.length === 0) return false;
  if (r < CHASSIS_UNLOCK_ROUND && build.chassis !== 'standard') return false;

  const allowed = slotsAllowedAt(r, build.chassis);
  for (const slot of SLOT_IDS) {
    if (build.loadout[slot] && !allowed.includes(slot)) return false;
  }
  if (pickCost(build.loadout, build.stars) > (PICK_BUDGET_BY_ROUND[r] ?? 0)) return false;
  for (const p of parts) {
    if (r < RARITY_MIN_ROUND[PART_SPECS[p.id].rarity]) return false;
  }
  if (r === 1) {
    const starter = parts.length === 1 && parts[0].id === 'rocket' && build.loadout.back === 'rocket';
    if (!starter || parts[0].star !== 1 || build.overclock !== OVERCLOCK_MIN) return false;
  }
  return true;
}

/** Absolute challenge link for a certificate. */
export function challengeLink(origin: string, pathname: string, code: string): string {
  return origin + pathname + '?vs=' + code;
}

/** Narrow an arbitrary string to a part id. */
export function isPartId(value: string): value is PartId {
  return (PART_IDS as readonly string[]).includes(value);
}
