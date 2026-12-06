import {
  ANCHOR_MAP,
  REEL_COUNT,
  REEL_SLOTS,
  SLOT_ANGLE,
  SLOT_COUNT,
  TWO_PI,
  type AnchorId,
  type LevelSpec,
  type ModuleId,
  type PlacementMap,
} from './types';

export const DT = 1 / 120;
export const MAX_TICKS = 600;
export const LUT_SIZE = 256;
export const STOP_OMEGA_EPS = 0.14;
export const STOP_TORQUE_EPS = 1.4;
export const STOP_STABLE_TICKS = 10;

/** Base physical constants tuned so bare machine is uniform 12.5% and single tools cap <= 55% */
const BASE_DAMPING = 2.05;
const LOW_SPEED_PAWL_DAMPING = 6.5;
const LOW_SPEED_THRESHOLD = 2.6;
const DETENT_AMP = 14.0;
const WEDGE_DAMP_BOOST = 8.0;
const WEDGE_FUNNEL_TORQUE = 25.0;
const WEDGE_SIGMA = 0.95;
const MAGNET_WELL_TORQUE = 28.0;
const MAGNET_SIGMA = 0.92;

/** Strictly increasing initial velocities ensure left -> mid -> right sequential stop by default */
export const BASE_OMEGA: readonly [number, number, number] = [20.5, 24.0, 27.5];
export const OMEGA_SPREAD = 4.6;

export function wrapAnglePos(theta: number): number {
  const m = theta % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

export function wrapAngleSigned(theta: number): number {
  let m = (theta + Math.PI) % TWO_PI;
  if (m < 0) m += TWO_PI;
  return m - Math.PI;
}

export function angleToSlot(theta: number): number {
  const pos = wrapAnglePos(theta + SLOT_ANGLE * 0.5);
  return Math.floor(pos / SLOT_ANGLE) % SLOT_COUNT;
}

export interface CompiledReelLUT {
  readonly torque: Float32Array;
  readonly damping: Float32Array;
  readonly omegaSpreadScale: number;
}

export interface CompiledMachineLUT {
  readonly reels: readonly [CompiledReelLUT, CompiledReelLUT, CompiledReelLUT];
  readonly linkedLeftMid: boolean;
}

function gaussianPullTorque(theta: number, center: number, strength: number, sigma: number): number {
  const d = wrapAngleSigned(theta - center);
  const s2 = sigma * sigma;
  // Derivative of -strength * sigma^2 * exp(-d^2 / (2*s2)) pulls smoothly toward center
  return -strength * (d / sigma) * Math.exp(-(d * d) / (2 * s2));
}

function gaussianBump(theta: number, center: number, amp: number, sigma: number): number {
  const d = wrapAngleSigned(theta - center);
  return amp * Math.exp(-(d * d) / (2 * sigma * sigma));
}

/**
 * Precompiles static per-reel torque & damping into 256-entry lookup tables.
 * Zero Math.sin/Math.exp calls inside the hot Symplectic Euler loop.
 */
export function compileMachineLUT(level: LevelSpec, placement: PlacementMap): CompiledMachineLUT {
  const wedgeStrength = [0, 0, 0];
  const magnetStrength = [0, 0, 0];
  let hasCoil = false;

  for (const [anchorKey, modId] of Object.entries(placement) as [AnchorId, ModuleId | undefined][]) {
    if (!modId) continue;
    const anchor = ANCHOR_MAP[anchorKey];
    if (!anchor) continue;
    if (modId === 'coil_bipolar') hasCoil = true;
    for (let r = 0; r < REEL_COUNT; r++) {
      const w = anchor.reelWeights[r];
      if (w <= 0) continue;
      if (modId === 'wedge_yellow') wedgeStrength[r] += w;
      if (modId === 'magnet_orange') magnetStrength[r] += w;
    }
  }

  if (hasCoil) {
    // Future Batch 2 support: coil_bipolar boosts magnets 1.5x and bridges 50% to opposite reel
    const leftMag = magnetStrength[0];
    const rightMag = magnetStrength[2];
    magnetStrength[0] = (magnetStrength[0] + rightMag * 0.5) * 1.5;
    magnetStrength[1] *= 1.5;
    magnetStrength[2] = (magnetStrength[2] + leftMag * 0.5) * 1.5;
  }

  const slotOffset =
    level.telegraph?.kind === 'phase_offset_mid' ? (level.telegraph.slotOffset ?? 0) * SLOT_ANGLE : 0;

  const reels = [0, 1, 2].map((r): CompiledReelLUT => {
    const torque = new Float32Array(LUT_SIZE);
    const damping = new Float32Array(LUT_SIZE);
    const phaseShift = r === 1 ? slotOffset : 0;

    for (let i = 0; i < LUT_SIZE; i++) {
      const theta = (i / LUT_SIZE) * TWO_PI;
      const effTheta = theta - phaseShift;

      // 8-slot mechanical detent: stable equilibrium at k * PI/4
      let tau = -DETENT_AMP * Math.sin(SLOT_COUNT * effTheta);
      let damp = BASE_DAMPING;

      // Yellow calibration wedge: soft deceleration band + gentle funnel toward target 0
      if (wedgeStrength[r] > 0) {
        const ws = wedgeStrength[r];
        tau += gaussianPullTorque(effTheta, 0, WEDGE_FUNNEL_TORQUE * ws, WEDGE_SIGMA);
        damp += gaussianBump(effTheta, 0, WEDGE_DAMP_BOOST * ws, WEDGE_SIGMA);
      }

      // Safety-orange magnet: strong attraction on ZERO target (mu=1.0), weak on iron gears (mu=0.25)
      if (magnetStrength[r] > 0) {
        const ms = magnetStrength[r];
        for (const slot of REEL_SLOTS) {
          if (slot.muMag <= 0) continue;
          const mu = hasCoil && slot.index !== 0 ? slot.muMag * 0.5 : slot.muMag;
          const center = slot.index * SLOT_ANGLE;
          tau += gaussianPullTorque(effTheta, center, MAGNET_WELL_TORQUE * ms * mu, MAGNET_SIGMA);
        }
      }

      torque[i] = tau;
      damping[i] = damp;
    }

    return {
      torque,
      damping,
      omegaSpreadScale: wedgeStrength[r] > 0 ? 0.65 : 1.0,
    };
  }) as [CompiledReelLUT, CompiledReelLUT, CompiledReelLUT];

  return {
    reels,
    linkedLeftMid: Boolean(level.linkedLeftMid),
  };
}

export interface ReelIntegrationResult {
  readonly finalAngle: number;
  readonly slot: number;
  readonly stopTick: number;
  readonly clamped: boolean;
  readonly angles60Hz?: number[];
}

/**
 * Symplectic (semi-implicit) Euler 1D integrator using precompiled 256-entry LUT.
 */
export function integrateReelLUT(
  lut: CompiledReelLUT,
  startAngle: number,
  initialOmega: number,
  record60Hz: boolean,
): ReelIntegrationResult {
  let theta = wrapAnglePos(startAngle);
  let omega = initialOmega;
  let stableCount = 0;
  let stopTick = MAX_TICKS;
  let clamped = true;
  const angles60Hz: number[] | undefined = record60Hz ? [theta] : undefined;

  const invTwoPiScale = LUT_SIZE / TWO_PI;
  const lutMask = LUT_SIZE - 1;
  const torqueArr = lut.torque;
  const dampArr = lut.damping;

  for (let tick = 1; tick <= MAX_TICKS; tick++) {
    let rawIdx = theta * invTwoPiScale;
    let idx0 = Math.floor(rawIdx) & lutMask;
    let frac = rawIdx - Math.floor(rawIdx);
    let idx1 = (idx0 + 1) & lutMask;

    const tauStatic = torqueArr[idx0] + (torqueArr[idx1] - torqueArr[idx0]) * frac;
    let damp = dampArr[idx0] + (dampArr[idx1] - dampArr[idx0]) * frac;
    // Mechanical pawl settles smoothly inside slot at low angular speed (prevents underdamped pendulum ringing)
    const absOmega = Math.abs(omega);
    if (absOmega < LOW_SPEED_THRESHOLD) {
      const k = 1 - absOmega / LOW_SPEED_THRESHOLD;
      damp += LOW_SPEED_PAWL_DAMPING * k * k;
    }
    const tauNet = tauStatic - damp * omega;

    // Symplectic Euler: velocity first, then position
    omega += tauNet * DT;
    theta += omega * DT;
    if (theta >= TWO_PI || theta < 0) {
      theta = wrapAnglePos(theta);
    }

    if (angles60Hz && (tick & 1) === 0) {
      angles60Hz.push(theta);
    }

    if (Math.abs(omega) < STOP_OMEGA_EPS && Math.abs(tauNet) < STOP_TORQUE_EPS) {
      stableCount++;
      if (stableCount >= STOP_STABLE_TICKS) {
        stopTick = tick;
        clamped = false;
        break;
      }
    } else {
      stableCount = 0;
    }
  }

  const slot = angleToSlot(theta);
  const snappedAngle = slot * SLOT_ANGLE;
  if (angles60Hz) {
    angles60Hz.push(snappedAngle);
  }

  return {
    finalAngle: snappedAngle,
    slot,
    stopTick,
    clamped,
    angles60Hz,
  };
}
