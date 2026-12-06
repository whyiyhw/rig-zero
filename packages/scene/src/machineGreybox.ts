import * as THREE from 'three';
import {
  SLOT_ANGLE,
  TWO_PI,
  type AnchorId,
  type ModuleId,
} from '@core/types';
import { createModulePlaceholder } from '@assets/placeholders';
import { createDrumStripTexture, createLedProbScreen, type LedProbScreen } from './ledCanvas';
import { createMatteToonMaterial, createOutlinedMesh, PALETTE } from './toonOutline';

export interface AnchorVisual {
  readonly id: AnchorId;
  readonly position: THREE.Vector3;
  readonly rotation: THREE.Euler;
  readonly ringMesh: THREE.Mesh;
  readonly ringMat: THREE.MeshBasicMaterial;
}

export interface DraggableModuleVisual {
  readonly id: ModuleId;
  readonly group: THREE.Group;
  readonly trayPosition: THREE.Vector3;
  readonly trayRotation: THREE.Euler;
  attachedAnchor: AnchorId | null;
}

export interface MachineRig {
  readonly root: THREE.Group;
  readonly drums: readonly [THREE.Group, THREE.Group, THREE.Group];
  readonly probScreens: readonly [LedProbScreen, LedProbScreen, LedProbScreen];
  readonly gears: readonly THREE.Mesh[];
  readonly leverPivot: THREE.Group;
  readonly leverHitMesh: THREE.Mesh;
  readonly anchors: Readonly<Record<AnchorId, AnchorVisual>>;
  readonly modules: Readonly<Record<'wedge_yellow' | 'magnet_orange', DraggableModuleVisual>>;
  readonly trayGroup: THREE.Group;
  setAnchorHighlight(validIds: readonly AnchorId[], hoveredId: AnchorId | null, guidedId: AnchorId | null, timeSec: number): void;
  setWinFlash(intensity: number): void;
}

/**
 * Custom X-axis drum geometry whose UVs guarantee phi=0 (+Z front window) maps
 * cleanly to the center of slot 0, and rotating drum.rotation.x = -theta aligns
 * slot k (theta = k * SLOT_ANGLE) dead center toward +Z.
 */
function createReelDrumGeometry(radius: number, width: number, radialSegs = 48): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= radialSegs; i++) {
    const t = i / radialSegs;
    const phi = t * TWO_PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const y = radius * sinP;
    const z = radius * cosP;
    // Canvas y=0 (top, v=1) is top of slot 0; center of slot 0 is at v = 1 - 0.5/8
    const v = 1 - (phi + SLOT_ANGLE * 0.5) / TWO_PI;

    // Left edge (x = -width/2)
    positions.push(-width * 0.5, y, z);
    normals.push(0, sinP, cosP);
    uvs.push(0, v);

    // Right edge (x = +width/2)
    positions.push(width * 0.5, y, z);
    normals.push(0, sinP, cosP);
    uvs.push(1, v);
  }

  for (let i = 0; i < radialSegs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, d, a, d, c);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

function createGearGeometry(outerR: number, innerR: number, teeth: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const step = TWO_PI / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.45;
    const a3 = a0 + step * 0.68;
    const p0x = Math.cos(a0) * innerR;
    const p0y = Math.sin(a0) * innerR;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);
    shape.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
    shape.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
    shape.lineTo(Math.cos(a3) * innerR, Math.sin(a3) * innerR);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR * 0.34, 0, TWO_PI, true);
  shape.holes.push(hole);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
  });
  geom.translate(0, 0, -thickness * 0.5);
  return geom;
}

export function buildMachineGreybox(): MachineRig {
  const root = new THREE.Group();
  root.name = 'rig_zero_root';

  // Desk plane (sized for portrait mobile pullback without exposing front edge)
  const desk = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 44),
    new THREE.MeshToonMaterial({ color: PALETTE.deskSurface }),
  );
  desk.rotation.x = -Math.PI / 2;
  desk.position.y = 0;
  desk.receiveShadow = true;
  root.add(desk);

  const machine = new THREE.Group();
  machine.name = 'body_shell';
  machine.position.set(-0.55, 0, 0);
  root.add(machine);

  // Feet
  for (const fx of [-2.3, 2.3]) {
    for (const fz of [-0.75, 0.75]) {
      const foot = createOutlinedMesh(new THREE.BoxGeometry(0.45, 0.16, 0.45), PALETTE.charcoal, 2.0);
      foot.position.set(fx, 0.08, fz);
      machine.add(foot);
    }
  }

  // Main matte off-white Teenage Engineering housing (back + top + bottom + right + left frame)
  const backBlock = createOutlinedMesh(new THREE.BoxGeometry(5.5, 2.75, 1.35), PALETTE.bodyWhite, 2.8);
  backBlock.position.set(0, 1.54, -0.36);
  machine.add(backBlock);

  const topBar = createOutlinedMesh(new THREE.BoxGeometry(5.5, 0.32, 0.85), PALETTE.bodyWhite, 2.5);
  topBar.position.set(0, 2.76, 0.62);
  machine.add(topBar);

  const botBar = createOutlinedMesh(new THREE.BoxGeometry(5.5, 0.34, 0.85), PALETTE.bodyWhite, 2.5);
  botBar.position.set(0, 0.33, 0.62);
  machine.add(botBar);

  // Dark inner cavity behind reels & side gear window
  const cavity = new THREE.Mesh(
    new THREE.BoxGeometry(4.95, 2.2, 0.65),
    createMatteToonMaterial(PALETTE.charcoal),
  );
  cavity.position.set(-0.08, 1.55, 0.34);
  machine.add(cavity);

  // Right-side tactile switch bezel
  const rightBezel = createOutlinedMesh(new THREE.BoxGeometry(0.76, 2.2, 0.78), PALETTE.bodyWhite, 2.4);
  rightBezel.position.set(2.38, 1.55, 0.62);
  machine.add(rightBezel);

  // Three tactile Teenage Engineering toggle switches on right bezel
  const switchOffsets: readonly [number, number, number][] = [
    [2.22, 1.48, PALETTE.safetyOrange],
    [2.48, 1.48, PALETTE.safetyOrange],
    [2.35, 1.02, PALETTE.bodyShade],
  ];
  for (const [sx, sy, col] of switchOffsets) {
    const base = createOutlinedMesh(new THREE.CylinderGeometry(0.08, 0.09, 0.08, 12), PALETTE.charcoal, 1.4);
    base.rotation.x = Math.PI / 2;
    base.position.set(sx, sy, 1.02);
    machine.add(base);
    const stem = createOutlinedMesh(new THREE.CylinderGeometry(0.032, 0.032, 0.22, 10), col, 1.4);
    stem.rotation.x = Math.PI / 2 - 0.35;
    stem.position.set(sx, sy + 0.04, 1.11);
    machine.add(stem);
  }

  // Left smoked-acrylic gear window frame & interlocking gears
  const gearWindowX = -1.92;
  const gear1 = createOutlinedMesh(createGearGeometry(0.5, 0.4, 12, 0.14), PALETTE.safetyOrange, 2.0);
  gear1.position.set(gearWindowX - 0.12, 1.82, 0.64);
  machine.add(gear1);

  const gear2 = createOutlinedMesh(createGearGeometry(0.38, 0.3, 10, 0.14), PALETTE.charcoal, 2.0);
  gear2.position.set(gearWindowX + 0.36, 1.38, 0.68);
  machine.add(gear2);

  const gear3 = createOutlinedMesh(createGearGeometry(0.32, 0.24, 9, 0.14), PALETTE.safetyOrange, 2.0);
  gear3.position.set(gearWindowX - 0.16, 0.96, 0.66);
  machine.add(gear3);

  const acrylicPane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.18, 2.05),
    new THREE.MeshBasicMaterial({
      color: PALETTE.smokedAcrylic,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );
  acrylicPane.position.set(gearWindowX + 0.06, 1.54, 1.03);
  machine.add(acrylicPane);

  // Subtle divider pillars between reels
  const reelXs = [-0.55, 0.48, 1.51];
  for (const px of [-1.14, -0.035, 0.995, 2.02]) {
    const pillar = createOutlinedMesh(new THREE.BoxGeometry(0.14, 2.15, 0.72), PALETTE.bodyWhite, 2.0);
    pillar.position.set(px, 1.55, 0.68);
    machine.add(pillar);
  }

  // 3 cylindrical LED symbol drums + 3 LED probability bar-graph screens
  const drumStripTex = createDrumStripTexture();
  const drumGeom = createReelDrumGeometry(0.68, 0.84, 48);
  const drumMat = new THREE.MeshBasicMaterial({ map: drumStripTex });

  const drumsList: THREE.Group[] = [];
  const screensList: LedProbScreen[] = [];

  for (let r = 0; r < 3; r++) {
    const drumGroup = new THREE.Group();
    drumGroup.name = `reel_drum_${r}`;
    drumGroup.position.set(reelXs[r], 1.24, 0.42);

    const drumMesh = new THREE.Mesh(drumGeom, drumMat);
    drumGroup.add(drumMesh);
    // Start drums staggered on non-target symbols (X / - / G) so the first alignment feels earned
    const initSlots = [4, 3, 2];
    drumGroup.rotation.x = -initSlots[r] * SLOT_ANGLE;
    machine.add(drumGroup);
    drumsList.push(drumGroup);

    // Center indicator notches flanking the front alignment line (y = 1.24)
    const tickMat = new THREE.MeshBasicMaterial({ color: PALETTE.safetyOrange });
    const leftNotch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.06), tickMat);
    leftNotch.position.set(reelXs[r] - 0.46, 1.24, 1.09);
    machine.add(leftNotch);
    const rightNotch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.06), tickMat);
    rightNotch.position.set(reelXs[r] + 0.46, 1.24, 1.09);
    machine.add(rightNotch);

    // LED Probability screen mounted above drum
    const ledScreen = createLedProbScreen();
    screensList.push(ledScreen);

    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.86, 0.45),
      new THREE.MeshBasicMaterial({ map: ledScreen.texture }),
    );
    screenMesh.position.set(reelXs[r], 2.28, 1.06);
    machine.add(screenMesh);
  }

  // Right-side tactile pull lever (pivoting cleanly around hub!)
  const leverHub = createOutlinedMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.24, 16), PALETTE.charcoal, 2.0);
  leverHub.rotation.z = Math.PI / 2;
  leverHub.position.set(2.86, 1.56, 0.32);
  machine.add(leverHub);

  const leverPivot = new THREE.Group();
  leverPivot.name = 'lever_handle';
  leverPivot.position.set(2.96, 1.56, 0.32);
  machine.add(leverPivot);

  const shaft = createOutlinedMesh(new THREE.CylinderGeometry(0.075, 0.09, 1.25, 14), PALETTE.bodyShade, 2.2);
  shaft.position.set(0.18, 0.56, 0);
  shaft.rotation.z = -0.26;
  leverPivot.add(shaft);

  const knob = createOutlinedMesh(new THREE.SphereGeometry(0.32, 20, 16), PALETTE.ledRed, 2.6);
  knob.position.set(0.35, 1.22, 0);
  knob.name = 'lever_knob';
  leverPivot.add(knob);

  // Invisible slightly larger hit target for effortless click/touch lever pulls
  const leverHitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.56, 12, 12),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  leverHitMesh.position.copy(knob.position);
  leverHitMesh.name = 'lever_hit';
  leverPivot.add(leverHitMesh);

  // All 12 anchor positions (in root world space)
  const machineOffset = machine.position;
  const anchorConfigs: readonly { id: AnchorId; pos: [number, number, number]; rot: [number, number, number] }[] = [
    { id: 'bottom_0', pos: [machineOffset.x + reelXs[0], 0.02, 1.18], rot: [0, 0, 0] },
    { id: 'bottom_1', pos: [machineOffset.x + reelXs[1], 0.02, 1.18], rot: [0, 0, 0] },
    { id: 'bottom_2', pos: [machineOffset.x + reelXs[2], 0.02, 1.18], rot: [0, 0, 0] },
    { id: 'side_left_0', pos: [machineOffset.x - 2.96, 1.15, 0.45], rot: [0, 0, 0] },
    { id: 'side_left_1', pos: [machineOffset.x - 2.96, 1.95, 0.45], rot: [0, 0, 0] },
    { id: 'side_right_0', pos: [machineOffset.x + 2.96, 0.85, 0.65], rot: [0, Math.PI, 0] },
    { id: 'side_right_1', pos: [machineOffset.x + 2.96, 2.05, 0.65], rot: [0, Math.PI, 0] },
    { id: 'top_bridge_0', pos: [machineOffset.x - 0.04, 2.94, 0.55], rot: [0, 0, 0] },
    { id: 'top_bridge_1', pos: [machineOffset.x + 1.0, 2.94, 0.55], rot: [0, 0, 0] },
    { id: 'window_gear_0', pos: [machineOffset.x + gearWindowX, 1.82, 1.06], rot: [0, 0, 0] },
    { id: 'window_gear_1', pos: [machineOffset.x + gearWindowX, 1.12, 1.06], rot: [0, 0, 0] },
    { id: 'panel_switch_0', pos: [machineOffset.x + 2.38, 1.92, 1.08], rot: [0, 0, 0] },
  ];

  const anchorsRecord = {} as Record<AnchorId, AnchorVisual>;
  for (const cfg of anchorConfigs) {
    const ringMat = new THREE.MeshBasicMaterial({
      color: PALETTE.ledGreen,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.34, 24), ringMat);
    ringMesh.position.set(cfg.pos[0], cfg.pos[1] + (cfg.id.startsWith('bottom_') ? 0.14 : 0.42), cfg.pos[2] + 0.08);
    if (cfg.id.startsWith('side_')) {
      ringMesh.rotation.y = Math.PI / 2;
    } else if (cfg.id.startsWith('bottom_') || cfg.id.startsWith('top_')) {
      ringMesh.rotation.x = -Math.PI / 3;
    }
    ringMesh.renderOrder = 10;
    root.add(ringMesh);

    anchorsRecord[cfg.id] = {
      id: cfg.id,
      position: new THREE.Vector3(...cfg.pos),
      rotation: new THREE.Euler(...cfg.rot),
      ringMesh,
      ringMat,
    };
  }

  // Right-side workbench module tray
  const trayGroup = new THREE.Group();
  trayGroup.position.set(3.55, 0, 0.72);
  root.add(trayGroup);

  const trayBase = createOutlinedMesh(new THREE.BoxGeometry(1.7, 0.12, 2.2), PALETTE.bodyWhite, 2.2);
  trayBase.position.y = 0.06;
  trayGroup.add(trayBase);

  const trayRim = createOutlinedMesh(new THREE.BoxGeometry(1.56, 0.06, 2.04), PALETTE.charcoal, 1.6);
  trayRim.position.y = 0.12;
  trayGroup.add(trayRim);

  // Two starter draggable modules on tray
  const placeholderFactory = { createOutlinedMesh, palette: PALETTE };
  const wedgeGroup = createModulePlaceholder('wedge_yellow', placeholderFactory);
  const wedgeTrayPos = new THREE.Vector3(3.55, 0.15, 1.25);
  wedgeGroup.position.copy(wedgeTrayPos);
  wedgeGroup.rotation.set(0, -0.25, 0);
  root.add(wedgeGroup);

  const magGroup = createModulePlaceholder('magnet_orange', placeholderFactory);
  const magTrayPos = new THREE.Vector3(3.55, 0.15, 0.18);
  magGroup.position.copy(magTrayPos);
  magGroup.rotation.set(0, -0.35, 0);
  root.add(magGroup);

  const modulesRecord: Record<'wedge_yellow' | 'magnet_orange', DraggableModuleVisual> = {
    wedge_yellow: {
      id: 'wedge_yellow',
      group: wedgeGroup,
      trayPosition: wedgeTrayPos.clone(),
      trayRotation: new THREE.Euler(0, -0.25, 0),
      attachedAnchor: null,
    },
    magnet_orange: {
      id: 'magnet_orange',
      group: magGroup,
      trayPosition: magTrayPos.clone(),
      trayRotation: new THREE.Euler(0, -0.35, 0),
      attachedAnchor: null,
    },
  };

  // Win flash light bar on top of chassis
  const statusBarMat = new THREE.MeshBasicMaterial({ color: PALETTE.charcoal });
  const statusBar = createOutlinedMesh(new THREE.BoxGeometry(2.6, 0.09, 0.12), PALETTE.charcoal, 1.6);
  statusBar.material = statusBarMat;
  statusBar.position.set(0.48, 2.77, 1.07);
  machine.add(statusBar);

  return {
    root,
    drums: [drumsList[0], drumsList[1], drumsList[2]],
    probScreens: [screensList[0], screensList[1], screensList[2]],
    gears: [gear1, gear2, gear3],
    leverPivot,
    leverHitMesh,
    anchors: anchorsRecord,
    modules: modulesRecord,
    trayGroup,
    setAnchorHighlight(validIds, hoveredId, guidedId, timeSec) {
      const pulse = 0.6 + 0.4 * Math.sin(timeSec * 6.0);
      for (const anchor of Object.values(anchorsRecord)) {
        const isHovered = anchor.id === hoveredId;
        const isValid = validIds.includes(anchor.id);
        const isGuided = anchor.id === guidedId;

        if (isHovered) {
          anchor.ringMat.color.setHex(PALETTE.ledGreen);
          anchor.ringMat.opacity = 0.95;
          anchor.ringMesh.scale.setScalar(1.22);
        } else if (isValid) {
          anchor.ringMat.color.setHex(PALETTE.calibYellow);
          anchor.ringMat.opacity = 0.55 + 0.3 * pulse;
          anchor.ringMesh.scale.setScalar(1.0 + 0.08 * pulse);
        } else if (isGuided) {
          anchor.ringMat.color.setHex(PALETTE.ledGreen);
          anchor.ringMat.opacity = 0.4 + 0.45 * pulse;
          anchor.ringMesh.scale.setScalar(0.95 + 0.12 * pulse);
        } else {
          anchor.ringMat.opacity = 0;
        }
      }
    },
    setWinFlash(intensity) {
      if (intensity > 0.05) {
        statusBarMat.color.setHex(PALETTE.ledGreen);
      } else {
        statusBarMat.color.setHex(PALETTE.charcoal);
      }
    },
  };
}
