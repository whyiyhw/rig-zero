import { describe, expect, it } from 'vitest';
import { SLOT_IDS, type SlotId } from '@core/clashTypes';
import { createDraft, installOffer, movePart } from '@core/draft';
import { MESSAGES } from '@core/i18n';
import type { ScreenPoint } from '@core/contracts';
import { MOUNT_PICK_RADIUS_PX, SLOT_HIT_TOLERANCE_PX, SNAP_RADIUS_PX, insideZone, machineZone, pickMountedSlot, resolveMountedDrop, slotUnderPoint } from '../stageLayout';

// Six sockets laid out 100px apart on a row.
const slots = Object.fromEntries(SLOT_IDS.map((id, i) => [id, { x: 50 + i * 100, y: 200 }])) as Record<SlotId, ScreenPoint>;
const at = (id: SlotId, dx = 0, dy = 0): ScreenPoint => ({ x: slots[id].x + dx, y: slots[id].y + dy });

describe('pickMountedSlot', () => {
  const loadout = { front: 'anvil', core: 'bomb' } as const;
  it('grabs an occupied socket within range, never an empty one', () => {
    expect(pickMountedSlot(at('front', 5, 5), slots, loadout)).toBe('front');
    expect(pickMountedSlot(at('top'), slots, loadout)).toBeNull();
    expect(pickMountedSlot(at('front', MOUNT_PICK_RADIUS_PX + 4), slots, loadout)).toBeNull();
  });
  it('returns null on an empty loadout', () => {
    expect(pickMountedSlot(at('front'), slots, {})).toBeNull();
  });
});

describe('resolveMountedDrop', () => {
  const open: SlotId[] = ['front', 'core', 'top'];
  it('snaps to a different unlocked socket', () => {
    expect(resolveMountedDrop('front', at('core', 3, -3), slots, open)).toEqual({ kind: 'move', to: 'core' });
  });
  it('springs back on its own socket, in the dead zone, or on a locked socket', () => {
    expect(resolveMountedDrop('front', at('front'), slots, open)).toEqual({ kind: 'return', locked: false });
    expect(resolveMountedDrop('front', { x: 0, y: 0 }, slots, open)).toEqual({ kind: 'return', locked: false });
    const locked = SLOT_IDS.find((s) => !open.includes(s))!;
    expect(resolveMountedDrop('front', at(locked), slots, open)).toEqual({ kind: 'return', locked: true });
    expect(SNAP_RADIUS_PX).toBeGreaterThan(0);
  });
});

describe('re-arranging on the repair bench (core movePart semantics)', () => {
  const base = (() => {
    let st = createDraft(7);
    st = installOffer(st, st.conveyors[0][0].uid, null)!;
    return st; // seed 7: one rocket at 'back', open slots front/top/core/back
  })();
  const repair = { ...base, phase: 'repair' as const };

  it('moves into an empty slot in repair phase and keeps the part\'s stars', () => {
    const moved = movePart(repair, 'back', 'front')!;
    expect(moved.build.loadout).toEqual({ front: 'rocket' });
    expect(moved.build.stars).toEqual({ front: 1 });
  });
  it('swaps when the target slot is occupied', () => {
    const two = { ...repair, build: { ...repair.build, loadout: { back: 'rocket', front: 'anvil' }, stars: { back: 2, front: 1 } } as typeof repair.build };
    const swapped = movePart(two, 'back', 'front')!;
    expect(swapped.build.loadout).toEqual({ front: 'rocket', back: 'anvil' });
    expect(swapped.build.stars).toEqual({ front: 2, back: 1 });
  });
  it('rejects empty origin, same slot, locked target and finished runs', () => {
    expect(movePart(repair, 'front', 'top')).toBeNull();
    expect(movePart(repair, 'back', 'back')).toBeNull();
    expect(movePart(repair, 'back', 'ext_front')).toBeNull();
    expect(movePart({ ...repair, phase: 'done' }, 'back', 'front')).toBeNull();
  });
});

describe('re-arrange guidance copy', () => {
  it('is bilingual and mentions dragging installed parts in build and repair hints', () => {
    expect(MESSAGES.zh.hint.repair).toContain('拖动已装零件');
    expect(MESSAGES.en.hint.repair).toContain('drag an installed part');
    expect(MESSAGES.zh.hint.build).toContain('已装零件');
    expect(MESSAGES.en.hint.build).toContain('installed part');
  });
});

describe('drop hit = the drawn ring (+12px), nothing else', () => {
  const R = 30;
  it('centre and inside the bottom edge hit; 30px outside the ring does not', () => {
    expect(slotUnderPoint(at('top'), slots, R)).toBe('top');
    expect(slotUnderPoint(at('top', 0, R - 3), slots, R)).toBe('top');
    expect(slotUnderPoint(at('top', 0, R + SLOT_HIT_TOLERANCE_PX - 1), slots, R)).toBe('top');
    expect(slotUnderPoint(at('top', 0, R + 30), slots, R)).toBeNull();
  });
  it('only the sockets that can take the part compete', () => {
    // between top and core, nearer core: with core refused, top still wins if within its ring
    const p = at('top', R - 2, 0);
    expect(slotUnderPoint(p, slots, R, SLOT_HIT_TOLERANCE_PX, ['top'])).toBe('top');
  });
  it('a release outside the padded machine box counts as off the machine', () => {
    const z = machineZone(slots, ['front', 'top'], 40);
    expect(insideZone(at('front'), z)).toBe(true);
    expect(insideZone({ x: slots.front.x, y: 200 - 41 }, z)).toBe(false);
  });
});
