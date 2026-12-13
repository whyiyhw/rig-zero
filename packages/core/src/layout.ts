/**
 * Prep-page vertical budget, shared by the 3D scene (which leaves the room) and the DOM HUD
 * (which fills it). Bottom-up: start bar, candidate deck, info strip, overclock row, chip row.
 * Everything above that belongs to the 3D stage, so the machine stays the main subject.
 */

/** Thumb-zone bar holding the single primary button. */
export const PREP_BAR_PX = 76;
/** Candidate deck: a single row of 3 cards. */
export const PREP_DECK_PX = 112;
/** Compact info strip above the deck (max 3 lines). */
export const PREP_STRIP_PX = 104;
/** Overclock slider row (round 2 onwards). */
export const PREP_OC_PX = 48;
/** Chassis / bounty / synergy chips (round 3 onwards). */
export const PREP_CHIPS_PX = 40;
/** Top bar: one row, never taller than this. */
export const TOPBAR_PX = 48;

/**
 * Identity marker over each car (`BuildView.sideMarkers`): the triangle is this wide on screen at any
 * zoom, its tip this far above the car during the clash. DOM name tags sit just above it.
 */
export const SIDE_MARKER_PX = 22;
export const SIDE_MARKER_GAP_PX = 6;

export const KNOB_ROUND = 2;
export const CHIPS_ROUND = 3;

/** DOM height stacked between the deck and the 3D stage on the prep page. */
export function prepReserveAbove(round: number, knobVisible: boolean): number {
  return PREP_STRIP_PX + (knobVisible ? PREP_OC_PX : 0) + (round >= CHIPS_ROUND ? PREP_CHIPS_PX : 0);
}
