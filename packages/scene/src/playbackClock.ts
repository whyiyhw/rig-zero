/**
 * Replay pacing for the clash: hit-stop and the verdict slow-motion only change how fast WALL time
 * is turned into simulation ticks. The solver still steps one whole tick at a time, so the result
 * of a clash is identical tick for tick whatever this clock does.
 */

/** Wall seconds the verdict slow-motion lasts (ramps from SLOWMO_FLOOR back to 1). */
export const SLOWMO_SECONDS = 1.1;
/** Playback speed at the instant of the verdict. */
export const SLOWMO_FLOOR = 0.22;
/** Playback speed during a hit-stop. */
export const HITSTOP_SCALE = 0.22;

export class PlaybackClock {
  /** Fractional ticks waiting to be stepped. */
  acc = 0;
  private hitStopLeft = 0;
  private slowLeft = 0;
  private verdictUsed = false;

  /** Hit-stop: only ever lengthens the current one. */
  hitStop(seconds: number): void {
    this.hitStopLeft = Math.max(this.hitStopLeft, seconds);
  }

  /**
   * The verdict slow-motion. Fires at most once per clash; `reducedMotion` skips it entirely.
   * Returns true when it started.
   */
  verdict(reducedMotion: boolean): boolean {
    if (this.verdictUsed || reducedMotion) return false;
    this.verdictUsed = true;
    this.slowLeft = SLOWMO_SECONDS;
    return true;
  }

  /** 0 when idle, 1 at the start of the slow-motion, falling to 0 as it ends. */
  get slowAmount(): number {
    return this.slowLeft > 0 ? this.slowLeft / SLOWMO_SECONDS : 0;
  }

  get slowActive(): boolean {
    return this.slowLeft > 0;
  }

  /** Current playback speed (1 = real time). */
  get scale(): number {
    let s = 1;
    if (this.slowLeft > 0) {
      const u = 1 - this.slowLeft / SLOWMO_SECONDS; // 0 -> 1
      s = SLOWMO_FLOOR + (1 - SLOWMO_FLOOR) * u * u;
    }
    if (this.hitStopLeft > 0) s = Math.min(s, HITSTOP_SCALE);
    return s;
  }

  /** Advances wall time by `dt` and adds the ticks it buys to `acc`. */
  advance(dt: number, tickHz: number): void {
    const scale = this.scale;
    this.hitStopLeft = Math.max(0, this.hitStopLeft - dt);
    this.slowLeft = Math.max(0, this.slowLeft - dt);
    this.acc += dt * scale * tickHz;
  }

  reset(): void {
    this.acc = 0;
    this.hitStopLeft = 0;
    this.slowLeft = 0;
    this.verdictUsed = false;
  }
}

/** True when the user asked the OS for less motion. Safe without a DOM. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
