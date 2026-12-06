import * as THREE from 'three';
import type { ModuleId } from '@core/types';

export interface PlaceholderMeshFactory {
  createOutlinedMesh(geometry: THREE.BufferGeometry, color: number, thicknessPx?: number): THREE.Mesh;
  readonly palette: {
    readonly calibYellow: number;
    readonly charcoal: number;
    readonly safetyOrange: number;
  };
}

function createWedgeGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-w * 0.5, 0);
  shape.lineTo(w * 0.5, 0);
  shape.lineTo(w * 0.5, h);
  shape.lineTo(-w * 0.5, h * 0.28);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -d * 0.5);
  return geom;
}

/**
 * Procedural Teenage-Engineering-style placeholder meshes for modules before Tripo GLBs arrive.
 * Zero dependency on @scene/* — receives mesh/palette builder via DI.
 */
export function createModulePlaceholder(moduleId: ModuleId, factory: PlaceholderMeshFactory): THREE.Group {
  const { createOutlinedMesh, palette } = factory;
  const group = new THREE.Group();
  group.name = `module_${moduleId}`;

  if (moduleId === 'wedge_yellow') {
    const body = createOutlinedMesh(createWedgeGeometry(0.72, 0.34, 0.66), palette.calibYellow, 2.4);
    group.add(body);
    for (let i = -1; i <= 1; i++) {
      const strip = createOutlinedMesh(new THREE.BoxGeometry(0.12, 0.04, 0.52), palette.charcoal, 1.5);
      strip.position.set(i * 0.18, 0.24 + i * 0.035, 0);
      strip.rotation.z = 0.32;
      group.add(strip);
    }
    return group;
  }

  if (moduleId === 'magnet_orange') {
    const housing = createOutlinedMesh(new THREE.BoxGeometry(0.36, 0.92, 0.72), palette.safetyOrange, 2.4);
    housing.position.y = 0.46;
    group.add(housing);

    const topPad = createOutlinedMesh(new THREE.BoxGeometry(0.12, 0.22, 0.58), palette.charcoal, 1.8);
    topPad.position.set(0.2, 0.72, 0);
    group.add(topPad);

    const botPad = createOutlinedMesh(new THREE.BoxGeometry(0.12, 0.22, 0.58), palette.charcoal, 1.8);
    botPad.position.set(0.2, 0.2, 0);
    group.add(botPad);

    for (const dy of [0.22, 0.7]) {
      const bolt = createOutlinedMesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 12), palette.charcoal, 1.4);
      bolt.rotation.z = Math.PI / 2;
      bolt.position.set(-0.18, dy, 0);
      group.add(bolt);
    }
    return group;
  }

  const fallback = createOutlinedMesh(new THREE.CylinderGeometry(0.26, 0.26, 0.62, 16), palette.charcoal, 2.2);
  fallback.position.y = 0.31;
  group.add(fallback);
  const cap = createOutlinedMesh(new THREE.CylinderGeometry(0.26, 0.26, 0.14, 16), palette.safetyOrange, 2.0);
  cap.position.y = 0.62;
  group.add(cap);
  return group;
}
