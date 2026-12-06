import type { LevelSpec } from './types';

export const GREYBOX_LEVELS: readonly LevelSpec[] = [
  {
    id: 1,
    code: 'UNIT-01',
    goal: 'dual_zero',
    maxSpins: 5,
    guidedAnchors: [
      { moduleId: 'wedge_yellow', anchorId: 'bottom_1' },
      { moduleId: 'magnet_orange', anchorId: 'side_left_0' },
    ],
  },
  {
    id: 2,
    code: 'UNIT-02',
    goal: 'dual_zero_x2_or_triple',
    maxSpins: 4,
  },
] as const;

export function isLevelComplete(
  level: LevelSpec,
  dualHitsSoFar: number,
  tripleHitsSoFar: number,
): boolean {
  switch (level.goal) {
    case 'dual_zero':
      return dualHitsSoFar >= 1 || tripleHitsSoFar >= 1;
    case 'dual_zero_x2_or_triple':
      return dualHitsSoFar >= 2 || tripleHitsSoFar >= 1;
    case 'triple_zero':
      return tripleHitsSoFar >= 1;
  }
}
