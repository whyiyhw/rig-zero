/**
 * RIG-0 v2 procedural industrial synthesizer.
 *
 * Pure Web Audio: zero audio files. The AudioContext is created (and resumed)
 * only from a user gesture via `unlock()`. All 31 `ClashCue` values are voiced
 * here; `intensity` (0..1) scales loudness / weight and `step` (combo, detent
 * index, ...) raises pitch where a cue climbs.
 */
import type { ClashCue } from '@core/contracts';
import { BUS_GAIN, MusicPlayer } from './music';
import { levelForCue } from './musicPattern';

type Wave = OscillatorType;

/** Page phases a screen can drive the music with (crash lab); once used, cues stop moving the level. */
export type MusicPhase = 'off' | 'build' | 'clash';
/** Lab music bus: build and clash sit at different depths under the effects. */
const LAB_BUS = { build: 0.16, clash: 0.13 } as const;
/** Same cue inside this window plays once (several hits in one physics step). */
const CUE_DEDUPE_S = 0.055;
/** Red-zone warning: needs this long out of red, and this long since the last one, to sound again. */
const RED_REARM_S = 0.25;
const RED_COOLDOWN_S = 0.6;

export class BrawlerSynth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;
  /** Background loop; exists only after `unlock()`, follows the mute switch and `dispose()`. */
  private music: MusicPlayer | null = null;
  private roarNodes: { osc: OscillatorNode; osc2: OscillatorNode; noise: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  /** Set by a screen that drives the music by page phase (`musicPhase`); null = cues drive it. */
  private phase: MusicPhase | null = null;
  /** Overclock drive 0..1 of the current run: ignition and thrust get higher and brighter, not louder. */
  private drive = 0;
  private lastCueAt = new Map<string, number>();
  private redOutSince = -Infinity;
  private lastRedAt = -Infinity;
  private wasRed = false;

  /** Creates the context on first use; call from a pointer / key gesture. */
  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    if (!this.ctx) {
      const ctx = new AudioContext();
      const master = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      master.gain.value = this.muted ? 0 : 0.8;
      master.connect(comp);
      comp.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      this.music = new MusicPlayer(ctx, master);
      this.music.setEnabled(!this.muted);
      if (this.phase) this.applyPhase(this.phase);
      else this.music.start();
    }
    if (!this.muted && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.music?.setEnabled(!muted);
    const ctx = this.ctx;
    if (!ctx || !this.master) {
      return;
    }
    this.master.gain.cancelScheduledValues(ctx.currentTime);
    this.master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.02);
    if (muted) {
      this.roar(0, 0);
    } else if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Stops every voice and closes the context. */
  dispose(): void {
    this.roar(0, 0);
    this.music?.dispose();
    this.music = null;
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    if (ctx && ctx.state !== 'closed') void ctx.close();
  }

  // ---- page-driven music (crash lab) -------------------------------------

  /**
   * Hands the music to the page: `off` = silent (work-order list, result panel), `build` = the
   * lab's sparse workbench beat, `clash` = the full beat from bar 1. From the first call on, cues
   * no longer move the music level. Works before `unlock()`: the phase is applied on unlock.
   */
  musicPhase(phase: MusicPhase): void {
    const prev = this.phase;
    this.phase = phase;
    if (prev === phase) return;
    this.applyPhase(phase);
  }

  private applyPhase(phase: MusicPhase): void {
    const m = this.music;
    if (!m) return;
    m.setTheme('lab');
    if (phase === 'off') {
      this.resetOcZone();
      m.stop();
      return;
    }
    m.setBusLevel(LAB_BUS[phase]);
    // clash: the old section is cut, the first 250 ms is left to the ignition (fade-in)
    m.restart(phase === 'clash' ? 1 : 0, 0.25);
  }

  /** Overclock of the coming run, 0..1 over the knob range. */
  setDrive(u: number): void {
    this.drive = Number.isFinite(u) ? Math.min(1, Math.max(0, u)) : 0;
  }

  /** Clears red-zone hysteresis when switching work orders or resetting the slider. */
  resetOcZone(): void {
    this.wasRed = false;
    this.redOutSince = -Infinity;
  }

  /** Restores default main-mode cue-driven music after leaving lab/campaign phase music. */
  resetToCueMusic(): void {
    this.phase = null;
    this.drive = 0;
    this.lastCueAt.clear();
    this.resetOcZone();
    this.roar(0, 0);
    const m = this.music;
    if (!m) return;
    m.setTheme('main');
    m.setLevel(0);
    m.setBusLevel(BUS_GAIN);
    m.restart(0);
  }

  // ---- power slider -------------------------------------------------------

  /** One detent click: pitch climbs with the detent (`i` = 0..31). */
  ocStep(i: number): void {
    const idx = Number.isFinite(i) ? Math.max(0, i) : 0;
    const f = 420 + idx * 22;
    this.tone(f, f * 0.8, 0.02, 'square', 0.052);
  }

  /** The suggested detent was reached. */
  ocTarget(): void {
    this.tone(660, 740, 0.085, 'triangle', 0.065);
  }

  /**
   * Call on every slider change with whether the value is in the red band: the warning plays on
   * the way in, then needs 250 ms out of red and 600 ms since the last one before it re-arms.
   * Returns true when the warning played (the caller skips its detent click then).
   */
  ocZone(red: boolean): boolean {
    const ctx = this.ctx;
    if (!ctx) return false;
    const now = ctx.currentTime;
    if (!red) {
      if (this.wasRed) this.redOutSince = now;
      this.wasRed = false;
      return false;
    }
    const entering = !this.wasRed;
    this.wasRed = true;
    if (!entering || now - this.redOutSince < RED_REARM_S || now - this.lastRedAt < RED_COOLDOWN_S) return false;
    this.lastRedAt = now;
    this.tone(740, 520, 0.075, 'triangle', 0.1);
    this.tone(740, 520, 0.075, 'triangle', 0.1, 0.11);
    this.noise(0.045, 'bandpass', 1800, 900, 0.04);
    this.music?.duck();
    return true;
  }

  // ---- lab result -----------------------------------------------------------

  /** Short phrase when the result panel appears (replaces the generic win / lose in the lab). */
  stinger(cleared: boolean): void {
    if (cleared) {
      [440, 523.25, 659.25].forEach((f, i) => this.tone(f, f, i === 2 ? 0.155 : 0.105, 'triangle', 0.11, 0.04 + i * 0.09));
      this.tone(1318.5, 1318.5, 0.08, 'sine', 0.025, 0.22);
    } else {
      this.tone(329.63, 293.66, 0.125, 'triangle', 0.085, 0.06);
      this.tone(220, 207.65, 0.185, 'triangle', 0.085, 0.205);
    }
  }

  /** One star lighting up on the result panel (`i` = 0, 1, 2 climbs). */
  starChime(i: number): void {
    const idx = Math.min(2, Math.max(0, Math.trunc(Number.isFinite(i) ? i : 0)));
    const f = [880, 1046.5, 1318.5][idx]!;
    this.tone(f, f, 0.125, 'sine', 0.09);
    this.tone(f * 2, f * 2, 0.045, 'triangle', 0.022);
  }

  // ---- primitives ------------------------------------------------------

  private live(): AudioContext | null {
    const ctx = this.ctx;
    if (this.muted || !ctx || !this.master) return null;
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx.state === 'running' || ctx.state === 'suspended' ? ctx : null;
  }

  private tone(f0: number, f1: number, dur: number, type: Wave, peak: number, delay = 0, detune = 0): void {
    const ctx = this.live();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(0.01, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  private noise(dur: number, filter: BiquadFilterType, f0: number, f1: number, peak: number, delay = 0, q = 1): void {
    const ctx = this.live();
    if (!ctx || !this.master) return;
    if (!this.noiseBuf) {
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.Q.value = q;
    f.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.03);
  }

  // ---- sustained rocket roar ------------------------------------------

  /** `level` 0 = silence; `pitch` 0..1 follows speed. */
  roar(level: number, pitch: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const lv = this.muted ? 0 : Math.min(1, Math.max(0, level));
    if (lv <= 0.001) {
      const n = this.roarNodes;
      if (n) {
        n.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
        const stopAt = ctx.currentTime + 0.4;
        n.osc.stop(stopAt);
        n.osc2.stop(stopAt);
        n.noise.stop(stopAt);
        this.roarNodes = null;
      }
      return;
    }
    if (!this.roarNodes) {
      if (!this.live()) return;
      if (!this.noiseBuf) this.noise(0.01, 'lowpass', 400, 400, 0.0001);
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc2.type = 'square';
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuf;
      noise.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 2;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter);
      osc2.connect(filter);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      osc.start();
      osc2.start();
      noise.start();
      this.roarNodes = { osc, osc2, noise, gain, filter };
    }
    const n = this.roarNodes;
    const t = ctx.currentTime;
    const p = Math.min(1, Math.max(0, pitch));
    const u = this.drive;
    n.osc.frequency.setTargetAtTime((48 + p * 70) * (1 + 0.18 * u), t, 0.06);
    n.osc2.frequency.setTargetAtTime((24 + p * 35) * (1 + 0.18 * u), t, 0.06);
    n.filter.frequency.setTargetAtTime(380 + p * 1500 + lv * 500 + 400 * u, t, 0.06);
    n.gain.gain.setTargetAtTime(0.05 + lv * 0.13, t, 0.05);
  }

  // ---- the 31 cues -----------------------------------------------------

  play(cue: ClashCue, intensity = 0.6, step = 0): void {
    // Never creates the context: audio stays silent until a user gesture called unlock().
    if (!this.ctx) return;
    const level = levelForCue(cue);
    if (level !== null && !this.phase) this.music?.setLevel(level);
    const k = Math.min(1, Math.max(0, intensity));
    const s = Math.max(0, step);
    if (this.phase && (cue === 'hit' || cue === 'wall')) {
      const now = this.ctx.currentTime;
      if (now - (this.lastCueAt.get(cue) ?? -Infinity) < CUE_DEDUPE_S) return;
      this.lastCueAt.set(cue, now);
    }
    // De-dupe and ducking are part of the lab mix only (phase is set only by the lab); main mode is untouched.
    if (this.phase && (cue === 'hit' || cue === 'break' || cue === 'destroyed')) this.music?.duck();
    switch (cue) {
      case 'unlock':
        this.tone(520, 780, 0.09, 'triangle', 0.14);
        this.tone(780, 1170, 0.12, 'triangle', 0.12, 0.08);
        break;
      case 'snap': {
        // lab only: a light snap (k 0.35) lands at about half the weight of a full one
        const w = this.phase ? 0.3 + 0.7 * k : 1;
        this.tone(240, 640, 0.055, 'triangle', 0.16 * w);
        this.tone(980, 480, 0.04, 'square', 0.05 * w, 0.015);
        this.noise(0.03, 'highpass', 3000, 3000, 0.06 * w);
        break;
      }
      case 'lever':
        this.tone(170, 80, 0.14, 'sawtooth', 0.14);
        this.tone(340, 560, 0.08, 'triangle', 0.09, 0.08);
        this.noise(0.05, 'lowpass', 900, 300, 0.1);
        break;
      case 'locked':
        this.tone(190, 120, 0.1, 'square', 0.1);
        this.tone(150, 95, 0.12, 'square', 0.09, 0.09);
        break;
      case 'knob': {
        const f = 420 + Math.min(40, s) * 22;
        this.tone(f, f * 0.8, 0.02, 'square', 0.04 + k * 0.03);
        break;
      }
      case 'offer':
        this.tone(660, 990, 0.1, 'triangle', 0.07);
        break;
      case 'ignition': {
        const u = this.drive;
        this.noise(0.45, 'bandpass', 300, 2200 + 700 * u, 0.1 + k * 0.1, 0, 1.4);
        this.tone(70, 120 + 45 * u, 0.4, 'sawtooth', 0.07 + k * 0.05);
        break;
      }
      case 'hit': {
        const base = 115 + Math.min(12, s) * 14;
        this.tone(base * 1.9, base * 0.5, 0.14, 'sine', 0.22 + k * 0.2);
        this.tone(95, 28, 0.16 + k * 0.08, 'sine', 0.16 + k * 0.18);
        this.noise(0.11 + k * 0.12, 'bandpass', 1700, 420, 0.14 + k * 0.16, 0, 0.8);
        this.tone(base * 4.2, base * 1.8, 0.06, 'square', 0.05 + k * 0.05);
        if (k > 0.45) {
          this.noise(0.06, 'highpass', 3600, 1800, 0.08 + k * 0.06, 0.03, 1.2);
        }
        break;
      }
      case 'wall':
        this.noise(0.22, 'highpass', 1800, 650, 0.16 + k * 0.1);
        this.tone(90, 32, 0.2, 'sine', 0.2 + k * 0.1);
        this.tone(260, 85, 0.16, 'square', 0.11);
        this.tone(160 + Math.min(10, s) * 12, 70, 0.14, 'triangle', 0.12, 0.03);
        break;
      case 'break':
        this.noise(0.28, 'bandpass', 2500, 550, 0.18 + k * 0.1, 0, 0.7);
        this.tone(380, 75, 0.24, 'sawtooth', 0.12 + k * 0.07);
        this.tone(110, 34, 0.18, 'sine', 0.18);
        for (let i = 0; i < 3; i++) {
          this.noise(0.04, 'highpass', 3200 + i * 700, 1400, 0.08, 0.06 + i * 0.055, 1.4);
        }
        break;
      case 'magnet':
        this.tone(190, 360, 0.36, 'sine', 0.15, 0, -10);
        this.tone(196, 372, 0.36, 'sine', 0.13, 0, 10);
        this.tone(95, 180, 0.4, 'triangle', 0.12);
        this.noise(0.14, 'bandpass', 2400, 4200, 0.06, 0.08, 2);
        break;
      case 'spring':
        this.tone(210, 880, 0.11, 'triangle', 0.18 + k * 0.06);
        this.tone(880, 290, 0.12, 'triangle', 0.14, 0.09);
        this.tone(290, 640, 0.11, 'sawtooth', 0.08, 0.19);
        this.tone(140, 46, 0.12, 'sine', 0.14);
        break;
      case 'slam':
        this.tone(96, 30, 0.34, 'sine', 0.34 + k * 0.16);
        this.noise(0.22, 'lowpass', 1400, 180, 0.24 + k * 0.12);
        this.tone(240, 55, 0.15, 'sawtooth', 0.09, 0.02);
        break;
      case 'bomb':
        this.noise(0.88, 'lowpass', 2800, 80, 0.34 + k * 0.15);
        this.tone(82, 24, 0.78, 'sine', 0.38 + k * 0.12);
        this.tone(320, 52, 0.34, 'sawtooth', 0.11);
        this.noise(0.18, 'highpass', 2800, 900, 0.12, 0.08);
        break;
      case 'quack':
        for (let i = 0; i < 2; i++) {
          this.tone(520 - i * 70, 300 - i * 40, 0.13, 'sawtooth', 0.12, i * 0.15);
          this.noise(0.12, 'bandpass', 900, 700, 0.06, i * 0.15, 3);
        }
        break;
      case 'out':
        this.tone(980, 180, 0.7, 'sine', 0.14);
        this.tone(1010, 190, 0.7, 'sine', 0.08, 0.02);
        break;
      case 'destroyed':
        this.noise(1.1, 'lowpass', 3400, 65, 0.38);
        this.tone(240, 36, 0.95, 'sawtooth', 0.16);
        this.tone(86, 24, 0.95, 'sine', 0.38);
        for (let i = 0; i < 4; i++) {
          this.noise(0.08, 'highpass', 2600 + i * 400, 900, 0.1, 0.12 + i * 0.09);
        }
        break;
      case 'win':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          this.tone(f, f, 0.4, 'triangle', 0.13, i * 0.07);
          this.tone(f * 2, f * 2, 0.2, 'sine', 0.04, i * 0.07);
        });
        break;
      case 'lose':
        [392, 349.23, 311.13, 233.08].forEach((f, i) => this.tone(f, f * 0.97, 0.34, 'sawtooth', 0.08, i * 0.14));
        break;
      case 'saw':
        this.tone(680, 820, 0.3, 'sawtooth', 0.12 + k * 0.05, 0, -14);
        this.tone(695, 840, 0.3, 'sawtooth', 0.1 + k * 0.04, 0, 14);
        this.tone(1360, 1620, 0.28, 'square', 0.05);
        this.noise(0.3, 'highpass', 3600, 5800, 0.12 + k * 0.06);
        break;
      case 'oil':
        for (let i = 0; i < 4; i++) {
          const f = 300 + Math.random() * 500;
          this.tone(f, f * 1.8, 0.08, 'sine', 0.07 + k * 0.03, i * 0.07);
        }
        this.noise(0.3, 'lowpass', 700, 300, 0.05);
        break;
      case 'thief':
        [392, 466.16, 554.37, 739.99].forEach((f, i) => this.tone(f, f * 1.01, 0.07, 'square', 0.07, i * 0.055));
        this.tone(1180, 540, 0.15, 'triangle', 0.1, 0.22);
        this.tone(140, 50, 0.12, 'sine', 0.12, 0.22);
        break;
      case 'mirror':
        this.tone(2093, 2093, 0.5, 'sine', 0.12);
        this.tone(3136, 3136, 0.4, 'sine', 0.08, 0.02);
        this.tone(4186, 4186, 0.25, 'sine', 0.04, 0.04);
        this.noise(0.09, 'highpass', 5000, 3500, 0.08);
        break;
      case 'watch':
        this.tone(1200, 1200, 0.04, 'square', 0.09);
        this.tone(900, 900, 0.05, 'square', 0.09, 0.11);
        this.tone(1760, 1760, 0.42, 'sine', 0.11, 0.2);
        this.tone(440, 220, 0.35, 'triangle', 0.07, 0.2);
        break;
      case 'toast':
        this.tone(200, 800, 0.1, 'triangle', 0.14);
        this.tone(1568, 1568, 0.35, 'sine', 0.1, 0.1);
        break;
      case 'weld':
        this.noise(0.32, 'bandpass', 3200, 3600, 0.12 + k * 0.05, 0, 1.2);
        for (let i = 0; i < 5; i++) this.noise(0.012, 'highpass', 6000, 6000, 0.1, 0.03 + i * 0.05 + Math.random() * 0.02);
        this.tone(110, 100, 0.3, 'sawtooth', 0.04);
        break;
      case 'hammer':
        this.tone(760, 240, 0.13, 'square', 0.12);
        this.tone(120, 36, 0.22, 'sine', 0.26, 0.03);
        this.tone(960, 420, 0.1, 'triangle', 0.08, 0.11);
        break;
      case 'chicken':
        for (let i = 0; i < 6; i++) {
          const f = 740 + (i % 2) * 260 + (i % 3) * 60;
          this.tone(f, f * 1.32, 0.075, 'sawtooth', 0.08 + k * 0.03, i * 0.06);
        }
        this.tone(320, 980, 0.38, 'sine', 0.07);
        break;
      case 'shrapnel':
        for (let i = 0; i < 6; i++) this.noise(0.055, 'bandpass', 2500 + Math.random() * 3000, 1200, 0.09 + k * 0.04, i * 0.035 + Math.random() * 0.02, 2);
        this.tone(160, 55, 0.16, 'square', 0.08);
        break;
      case 'missile':
        this.noise(0.55, 'bandpass', 400, 2800, 0.16 + k * 0.05, 0, 1.2);
        this.tone(150, 560, 0.5, 'sawtooth', 0.09);
        break;
      case 'grapple':
        this.noise(0.12, 'bandpass', 800, 3200, 0.1, 0, 1.5);
        this.tone(300, 920, 0.12, 'triangle', 0.1);
        this.tone(110, 70, 0.14, 'square', 0.1, 0.16);
        break;
    }
  }
}
