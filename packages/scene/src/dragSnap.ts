import * as THREE from 'three';
import { getValidAnchorsForModule } from '@core/modifiers';
import type { AnchorId, ModuleId, PlacementMap } from '@core/types';
import type { DraggableModuleVisual, MachineRig } from './machineGreybox';

export interface DragSnapCallbacks {
  getPlacement(): PlacementMap;
  getMaxPerSide(): number | undefined;
  isBusy(): boolean;
  onPlacementChanged(next: PlacementMap, eventKind: 'snap' | 'detach'): void;
  onLeverPull(): void;
  onUserGesture(): void;
}

export interface DragSnapController {
  getActiveDragState(): { validAnchors: readonly AnchorId[]; hoveredAnchor: AnchorId | null };
  syncVisualsToPlacement(placement: PlacementMap): void;
  dispose(): void;
}

/**
 * Pointer Events raycast drag-and-snap controller (supports mouse + touch with setPointerCapture).
 * Fixed camera — zero OrbitControls conflict.
 */
export function createDragSnapController(
  canvas: HTMLCanvasElement,
  camera: THREE.Camera,
  rig: MachineRig,
  callbacks: DragSnapCallbacks,
): DragSnapController {
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.95);
  const hitPoint = new THREE.Vector3();

  let activeModule: DraggableModuleVisual | null = null;
  let activePointerId: number | null = null;
  let validAnchors: AnchorId[] = [];
  let hoveredAnchor: AnchorId | null = null;

  const updatePointer = (ev: PointerEvent): void => {
    const rect = canvas.getBoundingClientRect();
    pointerNdc.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    pointerNdc.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
  };

  const findNearestValidAnchor = (worldPos: THREE.Vector3): AnchorId | null => {
    let bestId: AnchorId | null = null;
    let bestDist = 1.35; // generous magnetic snap radius
    for (const id of validAnchors) {
      const a = rig.anchors[id];
      const d = worldPos.distanceTo(a.position);
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    return bestId;
  };

  const syncVisualsToPlacement = (placement: PlacementMap): void => {
    for (const mod of Object.values(rig.modules)) {
      let found: AnchorId | null = null;
      for (const [aid, mid] of Object.entries(placement) as [AnchorId, ModuleId | undefined][]) {
        if (mid === mod.id) {
          found = aid;
          break;
        }
      }
      mod.attachedAnchor = found;
      if (found) {
        const a = rig.anchors[found];
        mod.group.position.copy(a.position);
        mod.group.rotation.copy(a.rotation);
      } else {
        mod.group.position.copy(mod.trayPosition);
        mod.group.rotation.copy(mod.trayRotation);
      }
    }
  };

  const onPointerDown = (ev: PointerEvent): void => {
    callbacks.onUserGesture();
    if (callbacks.isBusy()) return;
    updatePointer(ev);

    // 1. Check lever pull first
    const leverHits = raycaster.intersectObject(rig.leverHitMesh, false);
    if (leverHits.length > 0) {
      callbacks.onLeverPull();
      return;
    }

    // 2. Check draggable modules
    const modList = Object.values(rig.modules);
    const hitTargets = modList.map((m) => m.group);
    const hits = raycaster.intersectObjects(hitTargets, true);
    if (hits.length === 0) return;

    const hitObj = hits[0].object;
    const picked = modList.find((m) => {
      let cur: THREE.Object3D | null = hitObj;
      while (cur) {
        if (cur === m.group) return true;
        cur = cur.parent;
      }
      return false;
    });
    if (!picked) return;

    activeModule = picked;
    activePointerId = ev.pointerId;
    canvas.setPointerCapture(ev.pointerId);

    // Temporarily detach from current anchor while dragging
    const nextPlacement: PlacementMap = { ...callbacks.getPlacement() };
    if (picked.attachedAnchor) {
      delete nextPlacement[picked.attachedAnchor];
      picked.attachedAnchor = null;
      callbacks.onPlacementChanged(nextPlacement, 'detach');
    }

    validAnchors = getValidAnchorsForModule(picked.id, nextPlacement, callbacks.getMaxPerSide()).filter(
      (aid) => !nextPlacement[aid],
    );
    hoveredAnchor = null;
    canvas.style.cursor = 'grabbing';
  };

  const onPointerMove = (ev: PointerEvent): void => {
    updatePointer(ev);
    if (!activeModule || ev.pointerId !== activePointerId) {
      if (!callbacks.isBusy()) {
        const hoverObjs = [rig.leverHitMesh, ...Object.values(rig.modules).map((m) => m.group)];
        const hits = raycaster.intersectObjects(hoverObjs, true);
        canvas.style.cursor = hits.length > 0 ? 'grab' : 'default';
      }
      return;
    }

    if (raycaster.ray.intersectPlane(dragPlane, hitPoint)) {
      hoveredAnchor = findNearestValidAnchor(hitPoint);
      if (hoveredAnchor) {
        const a = rig.anchors[hoveredAnchor];
        activeModule.group.position.lerp(a.position, 0.65);
        activeModule.group.rotation.copy(a.rotation);
      } else {
        activeModule.group.position.set(
          THREE.MathUtils.clamp(hitPoint.x, -4.6, 4.8),
          THREE.MathUtils.clamp(hitPoint.y - 0.3, 0.15, 3.6),
          1.25,
        );
        activeModule.group.rotation.set(0, 0, 0);
      }
    }
  };

  const finishDrag = (ev: PointerEvent): void => {
    if (!activeModule || ev.pointerId !== activePointerId) return;
    const mod = activeModule;
    const targetAnchor = hoveredAnchor;

    activeModule = null;
    activePointerId = null;
    validAnchors = [];
    hoveredAnchor = null;
    canvas.style.cursor = 'default';
    if (canvas.hasPointerCapture(ev.pointerId)) {
      canvas.releasePointerCapture(ev.pointerId);
    }

    const nextPlacement: PlacementMap = { ...callbacks.getPlacement() };
    if (targetAnchor) {
      nextPlacement[targetAnchor] = mod.id;
      syncVisualsToPlacement(nextPlacement);
      callbacks.onPlacementChanged(nextPlacement, 'snap');
    } else {
      syncVisualsToPlacement(nextPlacement);
      callbacks.onPlacementChanged(nextPlacement, 'detach');
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', finishDrag);
  canvas.addEventListener('pointercancel', finishDrag);

  return {
    getActiveDragState() {
      return { validAnchors, hoveredAnchor };
    },
    syncVisualsToPlacement,
    dispose() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', finishDrag);
      canvas.removeEventListener('pointercancel', finishDrag);
    },
  };
}
