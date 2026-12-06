import { ANCHOR_MAP, type AnchorId, type ModuleId, type ModuleSpec, type PlacementMap } from './types';

export const MODULE_SPECS: readonly ModuleSpec[] = [
  { id: 'wedge_yellow', tag: 'wedge', archetype: 'lock', contraband: false, starter: true, colorHex: '#FFD000', label: 'WEDGE-Y' },
  { id: 'pin_dual', tag: 'pin', archetype: 'lock', contraband: false, starter: false, colorHex: '#E8B800', label: 'PIN-2X' },
  { id: 'clamp_overdrive', tag: 'clamp', archetype: 'lock', contraband: true, starter: false, colorHex: '#FF5A1F', label: 'CLAMP-X' },
  { id: 'magnet_orange', tag: 'magnet', archetype: 'magnet', contraband: false, starter: true, colorHex: '#FF5A1F', label: 'MAG-01' },
  { id: 'coil_bipolar', tag: 'coil', archetype: 'magnet', contraband: false, starter: false, colorHex: '#FF7A33', label: 'COIL-BI' },
  { id: 'repulsor_block', tag: 'repulsor', archetype: 'magnet', contraband: false, starter: false, colorHex: '#22E568', label: 'REP-02' },
  { id: 'weight_matte', tag: 'weight', archetype: 'gear', contraband: false, starter: false, colorHex: '#1E1F22', label: 'WGT-M' },
  { id: 'gear_2to1', tag: 'gear', archetype: 'gear', contraband: false, starter: false, colorHex: '#FF5A1F', label: 'GEAR-2:1' },
  { id: 'cam_eccentric', tag: 'cam', archetype: 'gear', contraband: false, starter: false, colorHex: '#3A3D42', label: 'CAM-E' },
  { id: 'switch_overload', tag: 'switch', archetype: 'gear', contraband: true, starter: false, colorHex: '#FF2E2E', label: 'OVR-SW' },
] as const;

export const MODULE_MAP: Readonly<Record<ModuleId, ModuleSpec>> = Object.fromEntries(
  MODULE_SPECS.map((m) => [m.id, m]),
) as Record<ModuleId, ModuleSpec>;

export function canPlaceModule(
  moduleId: ModuleId,
  anchorId: AnchorId,
  current: PlacementMap,
  maxPerSide?: number,
): boolean {
  const mod = MODULE_MAP[moduleId];
  const anchor = ANCHOR_MAP[anchorId];
  if (!mod || !anchor) return false;
  if (!anchor.allowedTags.includes(mod.tag)) return false;

  if (maxPerSide !== undefined && anchor.sideGroup) {
    let countOnSide = 0;
    for (const [existingAnchor, existingMod] of Object.entries(current) as [AnchorId, ModuleId | undefined][]) {
      if (!existingMod || existingAnchor === anchorId) continue;
      if (ANCHOR_MAP[existingAnchor].sideGroup === anchor.sideGroup) {
        countOnSide++;
      }
    }
    if (countOnSide >= maxPerSide) return false;
  }

  return true;
}

export function getValidAnchorsForModule(
  moduleId: ModuleId,
  current: PlacementMap,
  maxPerSide?: number,
): AnchorId[] {
  const out: AnchorId[] = [];
  for (const anchorId of Object.keys(ANCHOR_MAP) as AnchorId[]) {
    if (canPlaceModule(moduleId, anchorId, current, maxPerSide)) {
      out.push(anchorId);
    }
  }
  return out;
}
