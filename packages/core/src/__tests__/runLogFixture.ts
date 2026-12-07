/**
 * Test fixture: plays a real run with the draft rules (random picks) and records the
 * clash log exactly as the client would report it. Used by core and functions tests.
 */

import { runClashLean } from '../clash';
import { createClashRng } from '../clash';
import { encodeVsCode } from '../codec';
import { dailyClashSeed } from '../daily';
import { createDraft, installOffer, resolveClash, retryRound, type DraftState } from '../draft';
import { WALL_TARGET, type ClashLogEntry, type RunMode } from '../runReplay';

export interface FixtureRun {
  readonly log: ClashLogEntry[];
  readonly totalJ: number;
  readonly final: DraftState;
}

export function playLoggedRun(runSeed: number, mode: RunMode, day: string, maxClashes = 12): FixtureRun {
  const rng = createClashRng((runSeed * 2654435761) | 0);
  let st = createDraft(runSeed);
  const log: ClashLogEntry[] = [];
  let totalJ = 0;
  let guard = 0;
  while (st.phase !== 'done' && guard++ < 80 && log.length < maxClashes) {
    if (st.phase === 'repair') {
      st = retryRound(st) ?? st;
      continue;
    }
    if (st.conveyors.length > 0) {
      const belt = st.conveyors[0];
      const pick = belt[Math.floor(rng.next() * belt.length) % belt.length];
      st = installOffer(st, pick.uid, null) ?? { ...st, conveyors: st.conveyors.slice(1) };
      continue;
    }
    const seed = mode === 'daily' ? dailyClashSeed(day, st.round, st.attempts) : (runSeed * 31 + st.round * 7 + st.attempts) >>> 0;
    const target = st.target;
    const { result } = runClashLean({ player: st.build, target, seed });
    totalJ += result.totalEnergy;
    log.push({
      round: st.round,
      seed,
      player: encodeVsCode(st.build),
      target: target.kind === 'wall' ? WALL_TARGET : encodeVsCode(target.build),
      won: result.winner === 'player',
    });
    st = resolveClash(st, result, result.endTick / 120, seed);
  }
  return { log, totalJ: Math.round(totalJ), final: st };
}
