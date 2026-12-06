export const SLOT_COUNT = 8;
export const REEL_COUNT = 3;
export const TWO_PI = Math.PI * 2;
export const SLOT_ANGLE = TWO_PI / SLOT_COUNT;
export const TARGET_SLOT = 0;
export const TARGET_GLYPH = '0';

export type SymbolKind = 'zero' | 'gear' | 'cross' | 'bar';

export interface ReelSlotSpec {
  readonly index: number;
  readonly kind: SymbolKind;
  readonly glyph: string;
  readonly muMag: number; // Magnetic permeability: 1.0 for ZERO target, 0.25 for iron gear, 0 otherwise
  readonly repulseWeight: number; // Repulsor response for interference slots
}

export const REEL_SLOTS: readonly ReelSlotSpec[] = [
  { index: 0, kind: 'zero', glyph: TARGET_GLYPH, muMag: 1.0, repulseWeight: 0.0 },
  { index: 1, kind: 'bar', glyph: '-', muMag: 0.0, repulseWeight: 0.5 },
  { index: 2, kind: 'gear', glyph: 'G', muMag: 0.25, repulseWeight: 0.8 },
  { index: 3, kind: 'bar', glyph: '-', muMag: 0.0, repulseWeight: 0.5 },
  { index: 4, kind: 'cross', glyph: 'X', muMag: 0.0, repulseWeight: 1.0 },
  { index: 5, kind: 'bar', glyph: '-', muMag: 0.0, repulseWeight: 0.5 },
  { index: 6, kind: 'gear', glyph: 'G', muMag: 0.25, repulseWeight: 0.8 },
  { index: 7, kind: 'bar', glyph: '-', muMag: 0.0, repulseWeight: 0.5 },
] as const;

export type AnchorId =
  | 'bottom_0'
  | 'bottom_1'
  | 'bottom_2'
  | 'side_left_0'
  | 'side_left_1'
  | 'side_right_0'
  | 'side_right_1'
  | 'top_bridge_0'
  | 'top_bridge_1'
  | 'window_gear_0'
  | 'window_gear_1'
  | 'panel_switch_0';

export type ModuleTag = 'wedge' | 'clamp' | 'magnet' | 'repulsor' | 'weight' | 'pin' | 'coil' | 'gear' | 'cam' | 'switch';

export type ArchetypeId = 'lock' | 'magnet' | 'gear';

export type ModuleId =
  | 'wedge_yellow'
  | 'pin_dual'
  | 'clamp_overdrive'
  | 'magnet_orange'
  | 'coil_bipolar'
  | 'repulsor_block'
  | 'weight_matte'
  | 'gear_2to1'
  | 'cam_eccentric'
  | 'switch_overload';

export interface AnchorSpec {
  readonly id: AnchorId;
  readonly surface: 'bottom' | 'side_left' | 'side_right' | 'top_bridge' | 'window_gear' | 'panel_switch';
  readonly allowedTags: readonly ModuleTag[];
  readonly reelWeights: readonly [number, number, number];
  readonly sideGroup?: 'left' | 'right';
}

export const ANCHOR_SPECS: readonly AnchorSpec[] = [
  { id: 'bottom_0', surface: 'bottom', allowedTags: ['wedge', 'clamp'], reelWeights: [1, 0, 0] },
  { id: 'bottom_1', surface: 'bottom', allowedTags: ['wedge', 'clamp'], reelWeights: [0, 1, 0] },
  { id: 'bottom_2', surface: 'bottom', allowedTags: ['wedge', 'clamp'], reelWeights: [0, 0, 1] },
  { id: 'side_left_0', surface: 'side_left', allowedTags: ['magnet', 'repulsor', 'weight'], reelWeights: [1, 0.35, 0], sideGroup: 'left' },
  { id: 'side_left_1', surface: 'side_left', allowedTags: ['magnet', 'repulsor', 'weight'], reelWeights: [1, 0.35, 0], sideGroup: 'left' },
  { id: 'side_right_0', surface: 'side_right', allowedTags: ['magnet', 'repulsor', 'weight'], reelWeights: [0, 0.35, 1], sideGroup: 'right' },
  { id: 'side_right_1', surface: 'side_right', allowedTags: ['magnet', 'repulsor', 'weight'], reelWeights: [0, 0.35, 1], sideGroup: 'right' },
  { id: 'top_bridge_0', surface: 'top_bridge', allowedTags: ['pin', 'coil'], reelWeights: [1, 1, 0] },
  { id: 'top_bridge_1', surface: 'top_bridge', allowedTags: ['pin', 'coil'], reelWeights: [0, 1, 1] },
  { id: 'window_gear_0', surface: 'window_gear', allowedTags: ['gear', 'cam'], reelWeights: [1, 1, 0] },
  { id: 'window_gear_1', surface: 'window_gear', allowedTags: ['gear', 'cam'], reelWeights: [1, 1, 1] },
  { id: 'panel_switch_0', surface: 'panel_switch', allowedTags: ['switch'], reelWeights: [1, 1, 1] },
] as const;

export const ANCHOR_MAP: Readonly<Record<AnchorId, AnchorSpec>> = Object.fromEntries(
  ANCHOR_SPECS.map((a) => [a.id, a]),
) as Record<AnchorId, AnchorSpec>;

export interface ModuleSpec {
  readonly id: ModuleId;
  readonly tag: ModuleTag;
  readonly archetype: ArchetypeId;
  readonly contraband: boolean;
  readonly starter: boolean;
  readonly colorHex: string;
  readonly label: string;
}

export type PlacementMap = Partial<Record<AnchorId, ModuleId>>;

export type GoalKind = 'dual_zero' | 'dual_zero_x2_or_triple' | 'triple_zero';

export interface Unit00Telegraph {
  readonly kind: 'none' | 'phase_offset_mid' | 'shockwave_left';
  readonly slotOffset?: number;
}

export interface LevelSpec {
  readonly id: number;
  readonly code: string;
  readonly goal: GoalKind;
  readonly maxSpins: number;
  readonly linkedLeftMid?: boolean;
  readonly maxPerSide?: number;
  readonly guidedAnchors?: readonly { readonly moduleId: ModuleId; readonly anchorId: AnchorId }[];
  readonly telegraph?: Unit00Telegraph;
}

export interface ReelFieldContrib {
  /** Extra torque at angle theta (rad) */
  torqueDelta(theta: number): number;
  /** Extra linear damping coefficient at angle theta (rad) */
  dampingDelta(theta: number): number;
}

export interface SpinKeyframes {
  /** Angle per tick sampled every 2 ticks (60Hz visual playback) */
  readonly angles60Hz: readonly [number[], number[], number[]];
  readonly stopTick: readonly [number, number, number];
}

export interface SpinResult {
  readonly slots: readonly [number, number, number];
  readonly finalAngles: readonly [number, number, number];
  readonly stopTick: readonly [number, number, number];
  readonly clampedTick: boolean;
  readonly zeroCount: number;
  readonly isDualZero: boolean;
  readonly isTripleZero: boolean;
  readonly keyframes?: SpinKeyframes;
}

export interface ProbabilityEstimate {
  /** Per-reel 8-slot landing probability distribution */
  readonly reelDist: readonly [number[], number[], number[]];
  /** Per-reel target slot (0) landing probability */
  readonly reelTargetProb: readonly [number, number, number];
  /** Single-spin probability of hitting the level's immediate match condition */
  readonly goalSingleSpinProb: number;
  /** Samples used */
  readonly samples: number;
}
