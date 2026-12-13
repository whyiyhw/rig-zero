/**
 * Test fixture: plays a real run with the draft rules (random picks) and records the
 * clash log exactly as the client would report it. Used by core and functions tests.
 */

import { runClashLean } from '../clash';
import { createClashRng } from '../clash';
import { encodeVsCode } from '../codec';
import { WALL_TARGET, dailyClashSeed, dailySeed, dailyTarget } from '../daily';
import {
  chooseBounty,
  chooseChassis,
  createDraft,
  installOffer,
  repairReshuffle,
  resolveClash,
  retryRound,
  setOverclock,
  undoableSlots,
  uninstallThisRound,
  type DraftOptions,
  type DraftState,
} from '../draft';
import type { ClashLogEntry, RunMode } from '../runReplay';

export interface FixtureRun {
  readonly log: ClashLogEntry[];
  /** J of every clash, as the in-game ticker sums it. */
  readonly totalJ: number;
  /** J of the won clashes only: the board's J. */
  readonly wonJ: number;
  readonly final: DraftState;
}

export interface FixtureOptions {
  /** Take the bounty whenever it is offered (daily: the preset bounty opponent). */
  readonly bounty?: boolean;
  /** Overclock set from round 2 on. */
  readonly overclock?: number;
  /** Use the repair re-roll and swap with its first offer after a loss. */
  readonly repairSwap?: boolean;
  /** After a loss (and the optional swap), take this round's picks off and pick from their belts again. */
  readonly repick?: boolean;
  /** With `repick`: take only the round's first pick off (a bounty round then re-picks its belts in the other order). */
  readonly repickFirstOnly?: boolean;
  /** After a loss: re-roll and swap the round's first pick out (dragged onto its socket); `repick` then re-picks the rest. */
  readonly swapOutPick?: boolean;
  /** Round-3 hull. */
  readonly chassis?: 'standard' | 'feather' | 'crawler';
  /** Draft options of the run (overload level, unlocked parts), for either mode: a daily test passes what the entry would. */
  readonly draft?: DraftOptions;
}

/**
 * Daily runs start from `createDraft(dailySeed(day))` and face `dailyTarget`, exactly as the
 * client must; `runSeed` then only drives the bot's random picks.
 */
export function playLoggedRun(runSeed: number, mode: RunMode, day: string, options: FixtureOptions = {}, maxClashes = 12): FixtureRun {
  const rng = createClashRng((runSeed * 2654435761) | 0);
  let st = createDraft(mode === 'daily' ? dailySeed(day) : runSeed, options.draft ?? {});
  const log: ClashLogEntry[] = [];
  let totalJ = 0;
  let wonJ = 0;
  let guard = 0;
  while (st.phase !== 'done' && guard++ < 80 && log.length < maxClashes) {
    if (st.phase === 'repair') {
      if (options.repairSwap) {
        const rerolled = repairReshuffle(st);
        if (rerolled && rerolled.conveyors[0]?.[0]) st = installOffer(rerolled, rerolled.conveyors[0][0].uid, null) ?? rerolled;
      }
      if (options.swapOutPick) {
        const slot = st.roundPicks?.[0]?.slot;
        const rerolled = repairReshuffle(st);
        const offer = rerolled?.conveyors[0]?.find((o) => slot && o.part !== rerolled.build.loadout[slot]);
        if (rerolled && slot && offer) st = installOffer(rerolled, offer.uid, slot) ?? rerolled;
      }
      if (options.repick) {
        if (options.repickFirstOnly) {
          const first = st.roundPicks?.find((p) => undoableSlots(st).includes(p.slot));
          if (first) st = uninstallThisRound(st, first.slot) ?? st;
        } else for (let slot = undoableSlots(st)[0]; slot !== undefined; slot = undoableSlots(st)[0]) st = uninstallThisRound(st, slot) ?? st;
        if (st.phase === 'build') continue;
      }
      st = retryRound(st) ?? st;
      continue;
    }
    if (st.conveyors.length > 0) {
      const belt = st.conveyors[0];
      const pick = belt[Math.floor(rng.next() * belt.length) % belt.length];
      // A tap first; when it has nowhere to go, drag onto a slot like a player would. Belts are never skipped.
      let next = installOffer(st, pick.uid, null);
      for (const slot of st.unlockedSlots) next ??= installOffer(st, pick.uid, slot);
      if (!next) throw new Error('fixture: an offer could not be installed anywhere');
      st = next;
      continue;
    }
    if (options.chassis && st.round === 3) st = chooseChassis(st, options.chassis) ?? st;
    if (options.bounty && st.bounty === 'regular') st = chooseBounty(st, 'bounty') ?? st;
    if (options.overclock && st.round >= 2) st = setOverclock(st, options.overclock) ?? st;
    const seed = mode === 'daily' ? dailyClashSeed(day, st.round, st.attempts) : (runSeed * 31 + st.round * 7 + st.attempts) >>> 0;
    const target = mode === 'daily' ? dailyTarget(day, st.round, st.bounty === 'bounty') : st.target;
    const { result } = runClashLean({ player: st.build, target, seed });
    totalJ += result.totalEnergy;
    if (result.winner === 'player') wonJ += result.totalEnergy;
    log.push({
      round: st.round,
      seed,
      player: encodeVsCode(st.build),
      target: target.kind === 'wall' ? WALL_TARGET : encodeVsCode(target.build),
      won: result.winner === 'player',
    });
    st = resolveClash(st, result, result.endTick / 120, seed);
  }
  return { log, totalJ: Math.round(totalJ), wonJ: Math.round(wonJ), final: st };
}
