/**
 * Server-side replay of a reported run (pure; used by `functions/api/runs.ts`).
 *
 * The clash solver is deterministic: (player build, target, seed) decide the result, with
 * no player input during the clash. A run is reported as its clash log and everything that
 * ranks it is recomputed here; the client's own J and verdicts are never trusted.
 *
 * Every mode:
 * - the replayed winner drives the run: progression, stage and losses follow it;
 * - a shown verdict that the replay disagrees with is a mismatch, and the log is cut right
 *   after that clash (what follows was played on a path the server does not recognise);
 * - at most `INTEGRITY_CELLS` losses, the last one ends the run; so a log has at most
 *   `MAX_LOG_CLASHES` = ROUND_COUNT + INTEGRITY_CELLS - 1 clashes;
 * - only won clashes count towards the score's J (one per round), so losing a round on
 *   purpose never pays;
 * - the player's build is legal for the round (`isLegalBuildForRound`).
 *
 * Daily mode, additionally:
 * - every opponent is exactly `dailyTargetCode(day, round, bounty)`;
 * - every clash seed is `dailyClashSeed(day, round, attempt)`;
 * - every build can be drafted from the day's belts (`checkDailyBuilds` below).
 *
 * Mismatches and float drift: the solver calls `Math.sin` and `Math.hypot`, which ECMA-262
 * leaves implementation-approximated, so V8 and JavaScriptCore may differ in the last bit
 * and a long contact chain can, rarely, flip a verdict. The board therefore tolerates one
 * mismatch; since stage and J come from the replay and the log stops at the mismatch, a
 * false win claim gains nothing.
 */

import { runClashLean } from './clash';
import type { ChassisId, ClashTarget, MachineBuild, PartId, SlotId } from './clashTypes';
import { decodeVsCode, isLegalBuildForRound } from './codec';
import { WALL_TARGET, dailyClashSeed, dailyHasBounty, dailySeed, dailyTargetCode, runScore, runStage } from './daily';
import { CHASSIS_ROUND, INTEGRITY_CELLS, LAST_PICK_ROUND, rollConveyor, unlockedSlotsFor, type ConveyorOffer } from './draft';
import { ROUND_COUNT } from './parts';

export const MAX_LOG_CLASHES = ROUND_COUNT + INTEGRITY_CELLS - 1;

export type RunMode = 'daily' | 'free';

export interface ClashLogEntry {
  readonly round: number;
  readonly seed: number;
  /** `encodeVsCode(build)` of the player's build as launched. */
  readonly player: string;
  /** `WALL_TARGET` in round 1, otherwise `encodeVsCode` of the opponent's build. */
  readonly target: string;
  /** The verdict the player was shown. */
  readonly won: boolean;
}

export type ReplayFailure =
  | 'empty'
  | 'too_long'
  | 'bad_entry'
  | 'bad_progression'
  | 'illegal_player'
  | 'illegal_target'
  | 'bad_seed'
  | 'bad_draft';

export interface ReplaySummary {
  readonly ok: true;
  readonly reached: number;
  readonly cleared: boolean;
  readonly stage: number;
  readonly score: number;
  /** J of the won clashes (replay). */
  readonly totalJ: number;
  readonly maxHitJ: number;
  /** Clashes accepted (the log may have been cut at a mismatch). */
  readonly clashes: number;
  readonly losses: number;
  readonly mismatches: number;
  /** Replayed outcome per accepted clash, e.g. `1W2L2W3W`. */
  readonly rounds: string;
}

export type ReplayResult = ReplaySummary | { readonly ok: false; readonly reason: ReplayFailure };

const isUint32 = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff;

/** Shape check only (no replay): the entry has the right fields and types. */
export function isClashLogEntry(raw: unknown): raw is ClashLogEntry {
  const e = raw as Partial<ClashLogEntry> | null;
  return (
    !!e &&
    typeof e === 'object' &&
    Number.isInteger(e.round) &&
    (e.round as number) >= 1 &&
    (e.round as number) <= ROUND_COUNT &&
    isUint32(e.seed) &&
    typeof e.player === 'string' &&
    e.player.length <= 32 &&
    typeof e.target === 'string' &&
    e.target.length <= 32 &&
    typeof e.won === 'boolean'
  );
}

function freeTarget(round: number, code: string): ClashTarget | null {
  if (round === 1) return code === WALL_TARGET ? { kind: 'wall' } : null;
  if (code === WALL_TARGET) return null;
  const decoded = decodeVsCode(code);
  if (!decoded || !isLegalBuildForRound(decoded, round)) return null;
  return { kind: 'ghost', name: 'REPLAY', build: decoded.build };
}

// ---------------------------------------------------------------------------
// Daily draft check
// ---------------------------------------------------------------------------

/**
 * Parts as a multiset of `part:star`. Moving parts between unlocked slots is free in the
 * draft (`movePart`), so a build is what it holds, not where; slots are checked separately.
 */
type Kit = readonly string[];
const item = (part: PartId, star: number): string => `${part}:${star}`;
const kitKey = (kit: Kit): string => [...kit].sort().join(',');
const partOf = (it: string): string => it.slice(0, it.indexOf(':'));
const starOf = (it: string): number => Number(it.slice(it.indexOf(':') + 1));

function kitOf(build: MachineBuild): Kit {
  const out: string[] = [];
  for (const [slot, part] of Object.entries(build.loadout) as [SlotId, PartId | undefined][]) {
    if (part) out.push(item(part, build.stars[slot] ?? 1));
  }
  return out;
}

/** Every kit one regular pick of `offer` can produce (`installOffer`, tap or drag). */
function pickVariants(kit: Kit, offer: ConveyorOffer, capacity: number): Kit[] {
  const out: Kit[] = [];
  if (kit.length < capacity) out.push([...kit, item(offer.part, 1)]);
  kit.forEach((it, i) => {
    const same = partOf(it) === offer.part;
    if (same && starOf(it) < 3) out.push(kit.map((x, j) => (j === i ? item(offer.part, starOf(it) + 1) : x)));
    else out.push(kit.map((x, j) => (j === i ? item(offer.part, 1) : x)));
  });
  return out;
}

/**
 * Every kit one repair swap can produce: replace an installed part (same part keeps its star).
 * `swappable` limits which parts may go: the swap happens on the bench, so only to parts that sat
 * on the machine there.
 */
function repairVariants(kit: Kit, offer: ConveyorOffer, swappable: (it: string) => boolean = () => true): Kit[] {
  const out: Kit[] = [];
  kit.forEach((it, i) => {
    if (swappable(it)) out.push(kit.map((x, j) => (j === i ? item(offer.part, partOf(it) === offer.part ? starOf(it) : 1) : x)));
  });
  return out;
}

function expand(kits: Map<string, Kit>, belt: readonly ConveyorOffer[], variants: (k: Kit, o: ConveyorOffer) => Kit[], keepSelf: boolean): Map<string, Kit> {
  const next = new Map<string, Kit>();
  for (const kit of kits.values()) {
    if (keepSelf) next.set(kitKey(kit), kit);
    for (const offer of belt) for (const k of variants(kit, offer)) next.set(kitKey(k), k);
  }
  return next;
}

interface DraftTrack {
  kit: Kit;
  /** The kit the current round started from (before its belts were picked from). */
  start: Kit;
  chassis: ChassisId;
  bountiesWon: number;
  /** Belts to consume before the first clash of the current round. */
  belts: ConveyorOffer[][];
}

/**
 * Can `build` be the launch build of this clash? Round start: one pick per belt, in order.
 *
 * Retry after a loss: the previous build, or one swap from the repair re-roll. The round's picks
 * can also be taken back on the repair bench (`uninstallThisRound`, after the optional swap), and
 * their belts picked from again:
 * - all of them: the round's start kit, with at most one swap of a part that was on the bench,
 *   then every belt again;
 * - one of a bounty round's two (the other pick kept or swapped out): the start kit, one belt,
 *   at most one swap of a part that was on the bench, then the other belt; either belt order,
 *   since picks come off one at a time.
 * `INTEGRITY_CELLS` = 2 allows a single retry per run, so this stays a few thousand kits at most.
 */
function draftAllows(track: DraftTrack, build: MachineBuild, round: number, attempt: number, runSeed: number): boolean {
  if (round < CHASSIS_ROUND ? build.chassis !== 'standard' : round > CHASSIS_ROUND && build.chassis !== track.chassis) return false;
  const open = unlockedSlotsFor(round, build.chassis, track.bountiesWon);
  for (const slot of Object.keys(build.loadout) as SlotId[]) {
    if (build.loadout[slot] && !open.includes(slot)) return false;
  }
  let kits = new Map<string, Kit>([[kitKey(track.kit), track.kit]]);
  if (attempt === 0) {
    for (const belt of track.belts) kits = expand(kits, belt, (k, o) => pickVariants(k, o, open.length), false);
  } else {
    const reroll = rollConveyor(round, runSeed + (attempt - 1) * 7919 + 1, 'repair');
    const pick = (k: Kit, o: ConveyorOffer): Kit[] => pickVariants(k, o, open.length);
    const onBench = (it: string): boolean => track.kit.includes(it);
    const swap = (k: Kit, o: ConveyorOffer): Kit[] => repairVariants(k, o, onBench);
    const start = new Map([[kitKey(track.start), track.start]]);
    const add = (from: Map<string, Kit>): void => {
      for (const [key, kit] of from) kits.set(key, kit);
    };
    const repicked: Map<string, Kit>[] = [];
    let all = expand(start, reroll, swap, true);
    for (const belt of track.belts) all = expand(all, belt, pick, false);
    repicked.push(all);
    if (track.belts.length === 2) {
      for (const [first, second] of [track.belts, [...track.belts].reverse()]) {
        repicked.push(expand(expand(expand(start, first, pick, false), reroll, swap, true), second, pick, false));
      }
    }
    kits = expand(kits, reroll, repairVariants, true);
    for (const m of repicked) add(m);
  }
  return kits.has(kitKey(kitOf(build)));
}

function beltsFor(round: number, runSeed: number, bountyBonus: boolean): ConveyorOffer[][] {
  const belts: ConveyorOffer[][] = [];
  if (bountyBonus) belts.push(rollConveyor(round, runSeed, 'bounty'));
  if (round === 1) belts.push(rollConveyor(round, runSeed, 'starter'));
  else if (round <= LAST_PICK_ROUND) belts.push(rollConveyor(round, runSeed, 'regular'));
  return belts;
}

// ---------------------------------------------------------------------------
// Replay
// ---------------------------------------------------------------------------

export function replayRun(log: readonly unknown[], mode: RunMode, day: string): ReplayResult {
  if (log.length === 0) return { ok: false, reason: 'empty' };
  if (log.length > MAX_LOG_CLASHES) return { ok: false, reason: 'too_long' };
  if (!log.every(isClashLogEntry)) return { ok: false, reason: 'bad_entry' };
  const entries = log as readonly ClashLogEntry[];

  const daily = mode === 'daily';
  const runSeed = dailySeed(day) >>> 0;
  const track: DraftTrack = { kit: [], start: [], chassis: 'standard', bountiesWon: 0, belts: beltsFor(1, runSeed, false) };

  let round = 1;
  let attempt = 0;
  let losses = 0;
  let over = false;
  let reached = 1;
  let cleared = false;
  let wonJ = 0;
  let maxHitJ = 0;
  let mismatches = 0;
  let rounds = '';
  let accepted = 0;

  for (const e of entries) {
    if (over || e.round !== round) return { ok: false, reason: 'bad_progression' };
    const decoded = decodeVsCode(e.player);
    if (!decoded || !isLegalBuildForRound(decoded, round)) return { ok: false, reason: 'illegal_player' };
    const player: MachineBuild = decoded.build;

    let target: ClashTarget | null;
    let bounty = false;
    if (daily) {
      if (e.target === dailyTargetCode(day, round, false)) target = freeTarget(round, e.target);
      else if (dailyHasBounty(round) && e.target === dailyTargetCode(day, round, true)) {
        target = freeTarget(round, e.target);
        bounty = true;
      } else target = null;
      if (!target) return { ok: false, reason: 'illegal_target' };
      if (e.seed !== dailyClashSeed(day, round, attempt)) return { ok: false, reason: 'bad_seed' };
      if (!draftAllows(track, player, round, attempt, runSeed)) return { ok: false, reason: 'bad_draft' };
      track.kit = kitOf(player);
      track.chassis = player.chassis;
    } else {
      target = freeTarget(round, e.target);
      if (!target) return { ok: false, reason: 'illegal_target' };
    }

    const { result } = runClashLean({ player, target, seed: e.seed });
    const won = result.winner === 'player';
    accepted++;
    reached = round;
    maxHitJ = Math.max(maxHitJ, result.maxHitEnergy);
    rounds += `${round}${won ? 'W' : 'L'}`;
    const agrees = won === e.won;
    if (!agrees) mismatches++;

    if (won) {
      wonJ += result.totalEnergy;
      if (bounty) track.bountiesWon++;
      if (round >= ROUND_COUNT) {
        cleared = true;
        over = true;
      } else {
        round++;
        attempt = 0;
        track.belts = beltsFor(round, runSeed, bounty);
        track.start = track.kit;
      }
    } else {
      losses++;
      attempt++;
      if (losses >= INTEGRITY_CELLS) over = true;
    }
    // Past a disagreement the client walked a path the server does not know: stop here.
    if (!agrees) break;
  }

  const stage = runStage(reached, cleared);
  const totalJ = Math.round(wonJ);
  return {
    ok: true,
    reached,
    cleared,
    stage,
    score: runScore(stage, totalJ),
    totalJ,
    maxHitJ: Math.round(maxHitJ),
    clashes: accepted,
    losses,
    mismatches,
    rounds,
  };
}
