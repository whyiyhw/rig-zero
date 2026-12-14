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
 * Identity marker over each car (`BuildView.sideMarkers`), drawn in the scene as a textured
 * sprite: a blue drop with a person silhouette (player) and an orange diamond with a car
 * silhouette (rival), black outline plus a thin white rim. Sizes are screen px at any zoom; the
 * 480px break matches the HUD's narrow layout, and both the scene and the HUD call this so the
 * numbers stay in sync.
 */
export interface SideMarkerSize {
  readonly w: number;
  readonly h: number;
}
export function sideMarkerSize(widthPx: number): { player: SideMarkerSize; rival: SideMarkerSize } {
  return widthPx <= 480
    ? { player: { w: 26, h: 32 }, rival: { w: 28, h: 30 } }
    : { player: { w: 36, h: 44 }, rival: { w: 40, h: 42 } };
}
/** Screen gap between the marker tip and the car roof during the clash. */
export const SIDE_MARKER_GAP_PX = 10;

/**
 * Build-page ceiling for the player marker (`BuildView.markerTopPx`): the marker's screen top
 * edge must not rise above `limitPx`. `tipPx` is where the tip (bottom anchor) would sit without
 * clamping and `markerH` the on-screen height; returns the tip screen y to draw at (Y only —
 * there is no horizontal avoidance).
 */
export function clampMarkerTipPx(tipPx: number, markerH: number, limitPx: number): number {
  return Math.max(tipPx, limitPx + markerH);
}

/** Goal-panel heights (lab goal area v2, animated): CSS and markerTopPx derive from these. */
export const LAB_GOAL_H = 160;
export const LAB_GOAL_H_NARROW = 132;
/** Narrow breakpoint shared by the goal-panel CSS and the marker size. */
export const LAB_GOAL_NARROW_MAX = 480;
/** Order-board head above the goal animation (rival + star badge, client line), lab v3. */
export const LAB_BOARD_H = 52;
export const LAB_BOARD_H_NARROW = 62;
/** Lab power panel (overclock title, slider, tip) that replaces the brief strip + overclock row. */
export const LAB_POWER_PX = 116;
/** Same panel on short screens (below `LAB_SHORT_MAX_H` px tall): tighter rows give the stage room. */
export const LAB_POWER_PX_SHORT = 104;
export const LAB_SHORT_MAX_H = 799;
/** Power-panel height for a viewport height; the HUD and the scene reserve both read this. */
export const labPowerPx = (viewportH: number): number => (viewportH <= LAB_SHORT_MAX_H ? LAB_POWER_PX_SHORT : LAB_POWER_PX);
/** Gap between the power panel and the crate deck; the scene reserves panel + gap. */
export const LAB_POWER_GAP_PX = 8;

export const KNOB_ROUND = 2;
export const CHIPS_ROUND = 3;

/** DOM height stacked between the deck and the 3D stage on the prep page. */
export function prepReserveAbove(round: number, knobVisible: boolean): number {
  return PREP_STRIP_PX + (knobVisible ? PREP_OC_PX : 0) + (round >= CHIPS_ROUND ? PREP_CHIPS_PX : 0);
}
