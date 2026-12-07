import { describe, expect, it } from 'vitest';
import {
  undoableSlots,
  createDraft,
  installOffer,
  movePart,
  resolveClash,
  undoableSlot,
  uninstallThisRound,
  type DraftState,
} from '../draft';
import { previewInstall, slotOptions } from '../guidance';
import type { ClashResult } from '../clashTypes';

const win: ClashResult = { winner: 'player', reason: 'knockout' } as unknown as ClashResult;

/** Round 2: a full 3-card belt, the round-1 part already on the machine. */
const round2 = (): DraftState => {
  const st = createDraft(42);
  return resolveClash(installOffer(st, st.conveyors[0][0].uid, null)!, win, 3);
};

describe("this round's pick can be taken off before the launch", () => {
  it('a new part comes off, the socket empties and the same belt is back', () => {
    const st = round2();
    expect(st.conveyors[0].length).toBeGreaterThan(1);
    const belt = st.conveyors[0];
    const uid = belt[0].uid;
    const after = installOffer(st, uid, null)!;
    const slot = undoableSlot(after)!;
    expect(slot).not.toBeNull();
    expect(after.build.loadout[slot]).toBe(belt[0].part);
    const back = uninstallThisRound(after)!;
    expect(back.build.loadout[slot]).toBeUndefined();
    expect(back.conveyors[0]).toEqual(belt);
    expect(back.picksTaken).toBe(st.picksTaken);
    expect(undoableSlot(back)).toBeNull();
    // and a different card can be picked
    expect(installOffer(back, belt[1].uid, null)).not.toBeNull();
  });

  it('a replace puts the old part (and its stars) back', () => {
    const st = round2();
    const slot = st.unlockedSlots.find((s) => st.build.loadout[s])!;
    const oldPart = st.build.loadout[slot]!;
    const other = st.conveyors[0].find((o) => o.part !== oldPart)!;
    const next: DraftState = { ...st, build: { ...st.build, stars: { ...st.build.stars, [slot]: 2 } } };
    const replaced = installOffer(next, other.uid, slot)!;
    expect(replaced.roundPicks?.at(-1)?.kind).toBe('replace');
    expect(undoableSlot(st)).toBeNull(); // the round-1 part itself can only be replaced
    const back = uninstallThisRound(replaced)!;
    expect(back.build.loadout[slot]).toBe(oldPart);
    expect(back.build.stars[slot]).toBe(2);
  });

  it('the pick follows its part when moved; earlier parts are never undoable', () => {
    const st = createDraft(42);
    const after = installOffer(st, st.conveyors[0][0].uid, null)!;
    const from = undoableSlot(after)!;
    const to = after.unlockedSlots.find((s) => s !== from && !after.build.loadout[s])!;
    const moved = movePart(after, from, to)!;
    expect(undoableSlot(moved)).toBe(to);
    expect(uninstallThisRound(moved)!.build.loadout[to]).toBeUndefined();
  });

  it('a launch makes the pick final', () => {
    const st = createDraft(42);
    const after = installOffer(st, st.conveyors[0][0].uid, null)!;
    const resolved = resolveClash(after, win, 3);
    expect(resolved.roundPicks ?? []).toEqual([]);
    expect(uninstallThisRound(resolved)).toBeNull();
  });
});

describe('slot options and explicit-slot preview', () => {
  it('empty open sockets take a new part, locked ones nothing', () => {
    const st = createDraft(42);
    const part = st.conveyors[0][0].part;
    const opts = slotOptions(st, part);
    for (const s of st.unlockedSlots) expect(opts[s]).toBe('new');
    const locked = (Object.keys(opts) as (keyof typeof opts)[]).filter((s) => !st.unlockedSlots.includes(s));
    for (const s of locked) expect(opts[s]).toBeNull();
  });

  it('the same part stars up; at Lv.3 it is refused instead of resetting the stars', () => {
    const st = createDraft(42);
    const offer = st.conveyors[0][0];
    const after = installOffer(st, offer.uid, null)!;
    const slot = undoableSlot(after)!;
    const again: DraftState = { ...after, conveyors: [[offer]], roundPicks: [] };
    expect(slotOptions(again, offer.part)[slot]).toBe('star');
    expect(previewInstall(again, offer.uid, slot)?.toStar).toBe(2);
    const lv3: DraftState = { ...again, build: { ...again.build, stars: { ...again.build.stars, [slot]: 3 } } };
    expect(slotOptions(lv3, offer.part)[slot]).toBeNull();
    expect(installOffer(lv3, offer.uid, slot)).toBeNull();
  });

  it('explicit preview names the slot it will land in', () => {
    const st = createDraft(42);
    const offer = st.conveyors[0][0];
    for (const s of st.unlockedSlots) {
      const p = previewInstall(st, offer.uid, s);
      expect(p?.slot).toBe(s);
      expect(p?.kind).toBe('new');
    }
  });
});

describe('a bounty round has two belts: both picks can come off', () => {
  const twoBelts = (): DraftState => {
    const st = round2();
    const belt2 = st.conveyors[0].map((o) => ({ ...o, uid: `${o.uid}-b` }));
    return { ...st, conveyors: [st.conveyors[0], belt2] };
  };
  it('the first pick stays undoable after the second', () => {
    const st = twoBelts();
    const free = st.unlockedSlots.filter((s) => !st.build.loadout[s]);
    const a = installOffer(st, st.conveyors[0][0].uid, free[0])!;
    const b = installOffer(a, a.conveyors[0][1].uid, free[1])!;
    expect(undoableSlots(b).sort()).toEqual([free[0], free[1]].sort());
    const offFirst = uninstallThisRound(b, free[0])!;
    expect(offFirst.build.loadout[free[0]]).toBeUndefined();
    expect(offFirst.build.loadout[free[1]]).toBe(a.conveyors[0][1].part);
    expect(offFirst.conveyors[0]).toEqual(st.conveyors[0]);
    expect(undoableSlots(offFirst)).toEqual([free[1]]);
  });
  it('two picks on one socket come off latest first', () => {
    const st = twoBelts();
    const free = st.unlockedSlots.find((s) => !st.build.loadout[s])!;
    const a = installOffer(st, st.conveyors[0][0].uid, free)!;
    const other = a.conveyors[0].find((o) => o.part !== st.conveyors[0][0].part)!;
    const b = installOffer(a, other.uid, free)!; // replaces the first pick
    expect(undoableSlots(b)).toEqual([free]);
    const back1 = uninstallThisRound(b, free)!;
    expect(back1.build.loadout[free]).toBe(st.conveyors[0][0].part);
    const back2 = uninstallThisRound(back1, free)!;
    expect(back2.build.loadout[free]).toBeUndefined();
    expect(back2.conveyors.length).toBe(2);
  });
});
