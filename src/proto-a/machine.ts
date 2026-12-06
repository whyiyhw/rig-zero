import * as THREE from 'three';
import { PALETTE, attachSmoothNormals, createMatteToonMaterial, createOutlineMaterial, createOutlinedMesh } from '@scene/toonOutline';
import { CHAMBER_H, CHAMBER_W, LINE_Y, type BlueprintId } from './core';
import { buildBlueprintPart, type BlueprintModel } from './models';

/**
 * Matte off-white Teenage Engineering chassis hosting the acrylic synthesis chamber.
 * It is the quiet stage: everything loud and saturated lives inside the chamber.
 *
 * Core coordinates map to world as `(x, y + FLOOR_Y, 0)`.
 */

/** World y of the chamber floor. */
export const FLOOR_Y = 1.15;
/** Core y of the preview bay centre (top of the chamber, above the overflow line). */
export const BAY_Y = CHAMBER_H - 0.95;
/** Lever hub world position. */
export const LEVER_X = CHAMBER_W / 2 + 1.18;
export const LEVER_Y = FLOOR_Y + 3.05;
const LEVER_Z = 0.82;
/** Lever knob offset from the hub while upright. */
export const LEVER_ARM = 2.45;
const LEVER_REST = -0.1;
const LEVER_TRAVEL = 0.95;

const POST = 0.55;
const HALF_W = CHAMBER_W / 2;
const TOP_Y = FLOOR_Y + CHAMBER_H;
const BEAM_Y = TOP_Y + POST / 2;
const FOOT_Y = FLOOR_Y - POST / 2;
const ROOF_Y = TOP_Y + POST;
const BODY_BOTTOM = FLOOR_Y - POST - 0.4;
const ROOF_TOP = ROOF_Y + 0.65;
const WING_W = 1.3;
const WING_X = HALF_W + POST + WING_W / 2;
const WING_FRONT_Z = 0.55;
const WING_DEPTH = 1.65;
const FRAME_DEPTH = 1.9;
const FRAME_FRONT_Z = FRAME_DEPTH / 2;
const HALF_DEPTH = 0.85;
const HEAT_SEGMENTS = 12;

const BODY = PALETTE.bodyWhite;
const CHARCOAL = PALETTE.charcoal;

interface MountSpec {
  readonly pos: readonly [number, number, number];
  /** Pad normal: parts on the left wing face the player, parts on the roof face up. */
  readonly face: 'front' | 'up';
}

/** Where each bolt-on blueprint magnetically locks on the shell. */
const MOUNTS: Readonly<Record<BlueprintId, MountSpec>> = {
  mag_coil: { pos: [-WING_X, FLOOR_Y + 6.7, WING_FRONT_Z + 0.14], face: 'front' },
  splitter: { pos: [-WING_X, FLOOR_Y + 4.5, WING_FRONT_Z + 0.14], face: 'front' },
  prism: { pos: [-WING_X, FLOOR_Y + 2.3, WING_FRONT_Z + 0.14], face: 'front' },
  cooling_fan: { pos: [-2.3, ROOF_TOP + 0.72, 0.0], face: 'up' },
  gearbox: { pos: [1.6, ROOF_TOP + 0.45, 0.0], face: 'up' },
};

function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Dark reactor backdrop: vertical gradient, faint service grid, a cold glow at the floor. */
function backWallTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 340, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 340);
    gradient.addColorStop(0, '#30333a');
    gradient.addColorStop(1, '#15161a');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 340);
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let x = 16; x < 256; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 340);
      ctx.stroke();
    }
    for (let y = 16; y < 340; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    const glow = ctx.createRadialGradient(128, 340, 8, 128, 340, 190);
    glow.addColorStop(0, 'rgba(34,229,104,0.34)');
    glow.addColorStop(1, 'rgba(34,229,104,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 256, 340);
  });
}

function hazardTexture(): THREE.CanvasTexture {
  const texture = canvasTexture(64, 8, (ctx) => {
    ctx.fillStyle = '#ff2e2e';
    ctx.fillRect(0, 0, 64, 8);
    ctx.fillStyle = '#f4f3ee';
    ctx.fillRect(0, 0, 32, 8);
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.set(20, 1);
  return texture;
}

function drawLabelCanvas(ctx: CanvasRenderingContext2D, subtitle: string): void {
  ctx.fillStyle = '#1e1f22';
  ctx.fillRect(0, 0, 640, 96);
  ctx.fillStyle = '#ff5a1f';
  ctx.fillRect(0, 0, 18, 96);
  ctx.font = "900 54px ui-monospace, SFMono-Regular, Menlo, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#22e568';
  ctx.fillText('RIG-0', 40, 50);
  ctx.fillStyle = '#ededeb';
  const subSize = subtitle.length <= 8 ? 34 : 27;
  ctx.font = `700 ${subSize}px ui-monospace, SFMono-Regular, Menlo, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif`;
  ctx.fillText(subtitle, 238, 52);
}

function labelTexture(subtitle: string): THREE.CanvasTexture {
  return canvasTexture(640, 96, (ctx) => drawLabelCanvas(ctx, subtitle));
}

export interface MachineRig {
  readonly root: THREE.Group;
  /** Parent for units + FX: its origin is the chamber floor centre in core coordinates. */
  readonly chamber: THREE.Group;
  readonly leverPivot: THREE.Group;
  readonly leverKnobMaterial: THREE.MeshStandardMaterial;
  readonly leverHit: THREE.Mesh;
  /** Additive halo around the knob that fills while the lever is held. */
  readonly chargeRing: THREE.Mesh;
  readonly chargeMaterial: THREE.MeshBasicMaterial;
  /** Slides along the top rail to the aim point. */
  readonly carriage: THREE.Group;
  /** Preview unit sits here (carriage-local). */
  readonly bayAnchor: THREE.Group;
  /** Vertical drop guide under the bay. */
  readonly guide: THREE.Mesh;
  readonly ghostMarker: THREE.Group;
  /** Bottom → top. */
  readonly heatLeds: readonly THREE.MeshBasicMaterial[];
  readonly ledStrip: THREE.MeshBasicMaterial;
  readonly line: THREE.MeshBasicMaterial;
  readonly mountAnchors: Readonly<Record<BlueprintId, THREE.Group>>;
  setHeaderSubtitle(subtitle: string): void;
}

export function buildMachine(): MachineRig {
  const root = new THREE.Group();
  root.name = 'proto_a_machine';

  const box = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, ink = 2.4): THREE.Mesh => {
    const mesh = createOutlinedMesh(new THREE.BoxGeometry(w, h, d), color, ink);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };

  // --- stage --------------------------------------------------------------
  const desk = new THREE.Mesh(new THREE.PlaneGeometry(90, 60), createMatteToonMaterial(PALETTE.deskSurface));
  desk.rotation.x = -Math.PI / 2;
  desk.receiveShadow = true;
  root.add(desk);

  // --- shell (4 wings around the frame, so the chamber is a real window) ---
  const wingH = ROOF_TOP - BODY_BOTTOM;
  box(WING_W, wingH, WING_DEPTH, BODY, -WING_X, BODY_BOTTOM + wingH / 2, WING_FRONT_Z - WING_DEPTH / 2);
  box(WING_W, wingH, WING_DEPTH, BODY, WING_X, BODY_BOTTOM + wingH / 2, WING_FRONT_Z - WING_DEPTH / 2);
  const span = 2 * (HALF_W + POST);
  box(span, ROOF_TOP - ROOF_Y, WING_DEPTH, BODY, 0, (ROOF_TOP + ROOF_Y) / 2, WING_FRONT_Z - WING_DEPTH / 2);
  box(span, FLOOR_Y - POST - BODY_BOTTOM, WING_DEPTH, BODY, 0, (FLOOR_Y - POST + BODY_BOTTOM) / 2, WING_FRONT_Z - WING_DEPTH / 2);
  for (const fx of [-(HALF_W + 0.7), HALF_W + 0.7]) {
    for (const fz of [-0.55, 0.75]) box(0.8, 0.22, 0.8, CHARCOAL, fx, 0.11, fz, 1.8);
  }

  // --- frame around the chamber -------------------------------------------
  const postH = CHAMBER_H + 2 * POST;
  box(POST, postH, FRAME_DEPTH, BODY, -(HALF_W + POST / 2), FLOOR_Y - POST + postH / 2, 0);
  box(POST, postH, FRAME_DEPTH, BODY, HALF_W + POST / 2, FLOOR_Y - POST + postH / 2, 0);
  box(CHAMBER_W + 0.01, POST, FRAME_DEPTH, BODY, 0, BEAM_Y, 0);
  box(CHAMBER_W + 0.01, POST, FRAME_DEPTH, BODY, 0, FOOT_Y, 0);

  // --- cavity -------------------------------------------------------------
  const cavity = new THREE.Mesh(
    new THREE.BoxGeometry(CHAMBER_W + 0.02, CHAMBER_H + 0.02, HALF_DEPTH * 2),
    new THREE.MeshBasicMaterial({ color: 0x1b1d21, side: THREE.BackSide }),
  );
  cavity.position.set(0, FLOOR_Y + CHAMBER_H / 2, 0);
  root.add(cavity);

  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(CHAMBER_W, CHAMBER_H), new THREE.MeshBasicMaterial({ map: backWallTexture() }));
  backWall.position.set(0, FLOOR_Y + CHAMBER_H / 2, -HALF_DEPTH + 0.012);
  root.add(backWall);
  // Units cast soft shadows onto the back wall without re-lighting the backdrop.
  const backShadows = new THREE.Mesh(new THREE.PlaneGeometry(CHAMBER_W, CHAMBER_H), new THREE.ShadowMaterial({ opacity: 0.38 }));
  backShadows.position.set(0, FLOOR_Y + CHAMBER_H / 2, -HALF_DEPTH + 0.02);
  backShadows.receiveShadow = true;
  root.add(backShadows);

  const chamber = new THREE.Group();
  chamber.name = 'chamber';
  chamber.position.set(0, FLOOR_Y, 0);
  root.add(chamber);

  // --- acrylic front window ----------------------------------------------
  const glassZ = HALF_DEPTH + 0.08;
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(CHAMBER_W, CHAMBER_H),
    new THREE.MeshPhysicalMaterial({
      color: 0xcfeeff,
      transparent: true,
      opacity: 0.09,
      roughness: 0.05,
      metalness: 0,
      depthWrite: false,
    }),
  );
  glass.position.set(0, FLOOR_Y + CHAMBER_H / 2, glassZ);
  glass.renderOrder = 6;
  root.add(glass);
  const glareMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.05, depthWrite: false });
  for (const [x, w, tilt] of [
    [-1.5, 0.5, 0.42],
    [-0.7, 0.2, 0.42],
    [1.9, 0.9, 0.42],
  ] as const) {
    const glare = new THREE.Mesh(new THREE.PlaneGeometry(w, CHAMBER_H * 1.3), glareMat);
    glare.position.set(x, FLOOR_Y + CHAMBER_H / 2, glassZ + 0.01);
    glare.rotation.z = tilt;
    glare.renderOrder = 7;
    root.add(glare);
  }
  const edgeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false });
  for (const sx of [-1, 1]) {
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.035, CHAMBER_H, 0.02), edgeMat);
    edge.position.set(sx * (HALF_W - 0.02), FLOOR_Y + CHAMBER_H / 2, glassZ + 0.01);
    edge.renderOrder = 7;
    root.add(edge);
  }

  // --- overflow line ------------------------------------------------------
  const line = new THREE.MeshBasicMaterial({ map: hazardTexture(), transparent: true, opacity: 0.5, depthWrite: false });
  const lineMesh = new THREE.Mesh(new THREE.PlaneGeometry(CHAMBER_W - 0.04, 0.075), line);
  lineMesh.position.set(0, FLOOR_Y + LINE_Y, glassZ + 0.02);
  lineMesh.renderOrder = 8;
  root.add(lineMesh);

  // --- screws + label -----------------------------------------------------
  const screwGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.03, 12);
  const screwMat = createMatteToonMaterial(CHARCOAL);
  for (const sx of [-1, 1]) {
    for (const sy of [FOOT_Y, BEAM_Y]) {
      const screw = new THREE.Mesh(screwGeo, screwMat);
      screw.rotation.x = Math.PI / 2;
      screw.position.set(sx * (HALF_W + POST / 2), sy, FRAME_FRONT_Z + 0.012);
      root.add(screw);
    }
  }
  const labelTex = labelTexture('合成反应堆');
  const label = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.465), new THREE.MeshBasicMaterial({ map: labelTex }));
  label.position.set(2.55, (ROOF_TOP + ROOF_Y) / 2, WING_FRONT_Z + 0.012);
  root.add(label);

  // --- HEAT column on the left post + LED strip on the bottom beam -------
  const heatLeds: THREE.MeshBasicMaterial[] = [];
  const ledGeo = new THREE.BoxGeometry(0.3, 0.42, 0.05);
  for (let i = 0; i < HEAT_SEGMENTS; i++) {
    const material = new THREE.MeshBasicMaterial({ color: 0x2b2d31 });
    const led = new THREE.Mesh(ledGeo, material);
    led.position.set(-(HALF_W + POST / 2), FLOOR_Y + 0.75 + i * 0.6, FRAME_FRONT_Z + 0.02);
    root.add(led);
    heatLeds.push(material);
  }
  const ledStrip = new THREE.MeshBasicMaterial({ color: 0x1f8a4c });
  const strip = new THREE.Mesh(new THREE.BoxGeometry(CHAMBER_W - 0.8, 0.07, 0.04), ledStrip);
  strip.position.set(0, FOOT_Y, FRAME_FRONT_Z + 0.02);
  root.add(strip);

  // --- top rail + preview carriage ---------------------------------------
  box(CHAMBER_W - 0.2, 0.09, 0.07, CHARCOAL, 0, BEAM_Y, FRAME_FRONT_Z + 0.04, 1.2);

  const carriage = new THREE.Group();
  carriage.position.set(0, FLOOR_Y + BAY_Y, 0);
  root.add(carriage);
  const slider = createOutlinedMesh(new THREE.BoxGeometry(0.62, 0.3, 0.16), PALETTE.safetyOrange, 1.8);
  slider.position.set(0, BEAM_Y - (FLOOR_Y + BAY_Y), FRAME_FRONT_Z + 0.12);
  carriage.add(slider);
  // Magnetic coupler in front of the glass linking the slider to the bay behind it.
  const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.56, 0.05), createMatteToonMaterial(CHARCOAL));
  hanger.position.set(0, 0.86, FRAME_FRONT_Z + 0.1);
  carriage.add(hanger);

  const baySize = 1.3;
  const bay = new THREE.Mesh(
    new THREE.BoxGeometry(baySize, baySize, baySize),
    new THREE.MeshBasicMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.1, depthWrite: false }),
  );
  bay.renderOrder = 9;
  carriage.add(bay);
  const bayEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(baySize, baySize, baySize)),
    new THREE.LineBasicMaterial({ color: 0xf4f3ee, transparent: true, opacity: 0.55 }),
  );
  carriage.add(bayEdges);
  const bayAnchor = new THREE.Group();
  carriage.add(bayAnchor);

  const guideLength = BAY_Y - baySize / 2 - 0.12;
  const guide = new THREE.Mesh(
    new THREE.BoxGeometry(0.035, guideLength, 0.012),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.24, depthWrite: false }),
  );
  guide.position.set(0, -baySize / 2 - guideLength / 2, 0.45);
  guide.visible = false;
  guide.renderOrder = 8;
  carriage.add(guide);

  // --- ghost scrap telegraph ---------------------------------------------
  const ghostMarker = new THREE.Group();
  const markerMat = new THREE.MeshBasicMaterial({ color: 0xff2e2e });
  const chevron = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 4), markerMat);
  chevron.rotation.x = Math.PI;
  ghostMarker.add(chevron);
  const markerRing = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 8, 32), markerMat);
  markerRing.position.y = 0.42;
  ghostMarker.add(markerRing);
  ghostMarker.position.set(0, FLOOR_Y + CHAMBER_H - 0.5, 0.4);
  ghostMarker.visible = false;
  root.add(ghostMarker);

  // --- big red ball lever -------------------------------------------------
  box(0.9, 3.6, 0.1, CHARCOAL, LEVER_X, LEVER_Y + 0.3, WING_FRONT_Z + 0.05, 1.6);
  box(0.16, 3.0, 0.05, 0x0f1012, LEVER_X, LEVER_Y + 0.3, WING_FRONT_Z + 0.115, 0);
  const hub = createOutlinedMesh(new THREE.CylinderGeometry(0.3, 0.3, 0.34, 20), CHARCOAL, 1.8);
  hub.rotation.x = Math.PI / 2;
  hub.position.set(LEVER_X, LEVER_Y, WING_FRONT_Z + 0.27);
  root.add(hub);

  const leverPivot = new THREE.Group();
  leverPivot.position.set(LEVER_X, LEVER_Y, LEVER_Z);
  leverPivot.rotation.x = LEVER_REST;
  root.add(leverPivot);
  const arm = createOutlinedMesh(new THREE.CylinderGeometry(0.09, 0.11, LEVER_ARM - 0.4, 16), PALETTE.bodyShade, 2);
  arm.position.y = (LEVER_ARM - 0.4) / 2;
  leverPivot.add(arm);
  const collar = createOutlinedMesh(new THREE.CylinderGeometry(0.15, 0.15, 0.14, 16), CHARCOAL, 1.4);
  collar.position.y = 0.5;
  leverPivot.add(collar);

  const leverKnobMaterial = new THREE.MeshStandardMaterial({
    color: PALETTE.ledRed,
    roughness: 0.2,
    metalness: 0.05,
    emissive: PALETTE.ledRed,
    emissiveIntensity: 0.15,
  });
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 24), leverKnobMaterial);
  knob.position.y = LEVER_ARM;
  knob.castShadow = true;
  leverPivot.add(knob);
  attachSmoothNormals(knob.geometry);
  const knobInk = new THREE.Mesh(knob.geometry, createOutlineMaterial(2.4));
  knobInk.raycast = () => {};
  leverPivot.add(knobInk);

  const leverHit = new THREE.Mesh(new THREE.SphereGeometry(1.05, 12, 10), new THREE.MeshBasicMaterial({ visible: false }));
  leverHit.position.y = LEVER_ARM;
  leverHit.name = 'lever_hit';
  leverPivot.add(leverHit);

  const chargeMaterial = new THREE.MeshBasicMaterial({
    color: PALETTE.calibYellow,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const chargeRing = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.86, 48), chargeMaterial);
  chargeRing.position.set(0, LEVER_ARM, 0.2);
  chargeRing.visible = false;
  chargeRing.raycast = () => {};
  leverPivot.add(chargeRing);

  // --- blueprint mount pads ----------------------------------------------
  const padGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.05, 28);
  const padCoreGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.06, 24);
  const padCoreMaterial = createMatteToonMaterial(0x3a3d43);
  // Mount pads read as empty sockets: dark ring around a lighter recess.
  const placePad = (mesh: THREE.Mesh, face: 'front' | 'up', x: number, y: number, z: number): void => {
    if (face === 'front') {
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(x, y, WING_FRONT_Z + 0.03 + (mesh.geometry === padCoreGeo ? 0.01 : 0));
    } else {
      mesh.position.set(x, ROOF_TOP + 0.03 + (mesh.geometry === padCoreGeo ? 0.005 : 0), z);
    }
    root.add(mesh);
  };
  const padScrewGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.03, 8);
  const mountAnchors = {} as Record<BlueprintId, THREE.Group>;
  const padMaterial = createMatteToonMaterial(CHARCOAL);
  const padScrewMaterial = createMatteToonMaterial(PALETTE.bodyShade);
  for (const id of Object.keys(MOUNTS) as BlueprintId[]) {
    const { pos, face } = MOUNTS[id];
    const screwRing: [number, number, number][] = [];
    placePad(new THREE.Mesh(padGeo, padMaterial), face, pos[0], pos[1], pos[2]);
    placePad(new THREE.Mesh(padCoreGeo, padCoreMaterial), face, pos[0], pos[1], pos[2]);
    if (face === 'front') {
      for (const a of [0.4, 1.97, 3.54, 5.11]) screwRing.push([pos[0] + Math.cos(a) * 0.36, pos[1] + Math.sin(a) * 0.36, WING_FRONT_Z + 0.07]);
    } else {
      for (const a of [0.4, 1.97, 3.54, 5.11]) screwRing.push([pos[0] + Math.cos(a) * 0.36, ROOF_TOP + 0.06, pos[2] + Math.sin(a) * 0.36]);
    }
    for (const [sx, sy, sz] of screwRing) {
      const screw = new THREE.Mesh(padScrewGeo, padScrewMaterial);
      if (face === 'front') screw.rotation.x = Math.PI / 2;
      screw.position.set(sx, sy, sz);
      root.add(screw);
    }
    const anchor = new THREE.Group();
    anchor.position.set(pos[0], pos[1], pos[2]);
    root.add(anchor);
    mountAnchors[id] = anchor;
  }

  return {
    root,
    chamber,
    leverPivot,
    leverKnobMaterial,
    leverHit,
    chargeRing,
    chargeMaterial,
    carriage,
    bayAnchor,
    guide,
    ghostMarker,
    heatLeds,
    ledStrip,
    line,
    mountAnchors,
    setHeaderSubtitle(subtitle: string): void {
      const canvas = labelTex.image as HTMLCanvasElement | undefined;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        drawLabelCanvas(ctx, subtitle);
        labelTex.needsUpdate = true;
      }
    },
  };
}

/** Current lever press amount 0..1 (the scene animates `leverPivot.rotation.x`). */
export function setLeverPress(rig: MachineRig, press: number): void {
  rig.leverPivot.rotation.x = LEVER_REST + press * LEVER_TRAVEL;
}

/** Snaps a blueprint part onto its pad; returns the model for the pop-in animation. */
export function attachBlueprint(rig: MachineRig, id: BlueprintId): BlueprintModel {
  const model = buildBlueprintPart(id);
  rig.mountAnchors[id].add(model.group);
  return model;
}

export function detachBlueprint(rig: MachineRig, id: BlueprintId, model: BlueprintModel): void {
  rig.mountAnchors[id].remove(model.group);
  // Part geometries are built per model, so they are released here; materials come from the
  // shared cache and stay.
  model.group.traverse((node) => {
    (node as THREE.Mesh).geometry?.dispose();
  });
}
