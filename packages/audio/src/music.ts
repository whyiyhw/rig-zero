/**
 * Loop-music engine on top of Web Audio: a look-ahead scheduler (a short timer keeps a ~0.15 s
 * window of notes queued on the audio clock, so timer jitter never shows up in the rhythm) that
 * plays `musicPattern`. Every voice is a one-shot oscillator or noise burst that disconnects
 * itself when it ends. No audio files.
 */
import { LOOP_STEPS, themeNotesAt, themeStepSeconds, type MusicLevel, type MusicNote, type MusicTheme } from './musicPattern';

const LOOKAHEAD_S = 0.15;
const TICK_MS = 30;
/** Music sits well below the effects (their peaks are 0.1 - 0.45 behind the same master). */
export const BUS_GAIN = 0.24;

/** Section fades: a phase change fades the old section out fast and the new one in. */
const SECTION_OUT_S = 0.035;
const SECTION_IN_S = 0.25;

export class MusicPlayer {
  private readonly bus: GainNode;
  /** Current section: every note goes through it, so a section change can cut notes already queued. */
  private section: GainNode;
  private theme: MusicTheme = 'main';
  private busLevel = BUS_GAIN;
  private duckUntil = 0;
  private noiseBuf: AudioBuffer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private level: MusicLevel = 0;
  private step = 0;
  private nextTime = 0;
  private wanted = false;
  private enabled = true;
  private hidden = false;
  private disposed = false;
  private readonly disconnectTimers = new Map<ReturnType<typeof setTimeout>, GainNode>();
  private readonly onVisibility = (): void => {
    this.hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    this.sync();
  };

  constructor(
    private readonly ctx: AudioContext,
    out: AudioNode,
  ) {
    this.bus = ctx.createGain();
    this.bus.gain.value = BUS_GAIN;
    this.bus.connect(out);
    this.section = ctx.createGain();
    this.section.gain.value = 1;
    this.section.connect(this.bus);
    if (typeof document !== 'undefined') {
      this.hidden = document.visibilityState === 'hidden';
      document.addEventListener('visibilitychange', this.onVisibility);
    }
  }

  get running(): boolean {
    return this.timer !== null;
  }

  get currentLevel(): MusicLevel {
    return this.level;
  }

  /** Begins the loop (idempotent). */
  start(): void {
    this.wanted = true;
    this.sync();
  }

  /** Mute switch: false pauses the scheduler (nothing is queued while muted). */
  setEnabled(on: boolean): void {
    this.enabled = on;
    this.sync();
  }

  setLevel(level: MusicLevel): void {
    this.level = level;
  }

  get currentTheme(): MusicTheme {
    return this.theme;
  }

  /** Switches the arrangement (takes effect on the next queued step). */
  setTheme(theme: MusicTheme): void {
    this.theme = theme;
  }

  /** Music bus level (the lab mixes build and clash differently); a running duck keeps its dip and returns to the new level. */
  setBusLevel(v: number): void {
    this.busLevel = v;
    const t = this.ctx.currentTime;
    if (t < this.duckUntil) this.duckTo(t);
    else this.ramp(this.bus.gain, v, t, 0.05);
  }

  /** Dips the music under a big effect: 50% in 10 ms, held 100 ms, then back; a repeat restarts the hold. */
  duck(): void {
    const t = this.ctx.currentTime;
    this.duckUntil = t + 0.1;
    this.duckTo(t);
  }

  private duckTo(t: number): void {
    const g = this.bus.gain;
    this.ramp(g, this.busLevel * 0.5, t, 0.01);
    g.setTargetAtTime?.(this.busLevel, this.duckUntil, 0.06);
  }

  /**
   * Starts a fresh section from step 0 at `level`: the old section (and every note it already
   * queued) fades out in 35 ms, the new one fades in over `fadeIn` seconds.
   */
  restart(level: MusicLevel, fadeIn = SECTION_IN_S): void {
    if (this.disposed) return;
    this.level = level;
    this.step = 0;
    this.cutSection();
    const g = this.section.gain;
    const t = this.ctx.currentTime;
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(1, t + Math.max(0.005, fadeIn));
    this.nextTime = t + 0.02;
    this.wanted = true;
    this.sync();
  }

  /** Stops the loop and fades out whatever is already queued (resume with `restart`). */
  stop(): void {
    if (this.disposed) return;
    this.wanted = false;
    this.sync();
    this.cutSection();
  }

  private cutSection(): void {
    const old = this.section;
    const t = this.ctx.currentTime;
    const g = old.gain;
    // prefer cancelAndHoldAtTime so an in-progress fade-in holds its level instead of snapping back
    if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(t);
    else {
      g.cancelScheduledValues?.(t);
      g.setValueAtTime(Number.isFinite(g.value) ? g.value : 1, t);
    }
    g.linearRampToValueAtTime(0.0001, t + SECTION_OUT_S);
    const id = setTimeout(() => {
      this.disconnectTimers.delete(id);
      old.disconnect();
    }, (SECTION_OUT_S + 0.4) * 1000);
    this.disconnectTimers.set(id, old);
    this.section = this.ctx.createGain();
    this.section.gain.value = 1;
    this.section.connect(this.bus);
  }

  private ramp(p: AudioParam, v: number, t: number, dur: number): void {
    if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(t);
    else {
      p.cancelScheduledValues?.(t);
      p.setValueAtTime(Number.isFinite(p.value) ? p.value : v, t);
    }
    p.linearRampToValueAtTime(v, t + dur);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.wanted = false;
    this.stopTimer();
    for (const [id, node] of this.disconnectTimers) {
      clearTimeout(id);
      node.disconnect();
    }
    this.disconnectTimers.clear();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    this.bus.disconnect();
    this.noiseBuf = null;
  }

  private sync(): void {
    const should = this.wanted && this.enabled && !this.hidden && !this.disposed;
    if (should && !this.timer) {
      this.nextTime = this.ctx.currentTime + 0.06;
      this.timer = setInterval(() => this.pump(), TICK_MS);
      this.pump();
    } else if (!should && this.timer) this.stopTimer();
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private pump(): void {
    const ctx = this.ctx;
    if (ctx.state === 'closed') {
      this.stopTimer();
      return;
    }
    // the tab was throttled for a while: restart on the beat rather than burst-play the backlog
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    let guard = 8;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD_S && guard-- > 0) {
      for (const n of themeNotesAt(this.theme, this.step, this.level)) this.voice(n, this.nextTime);
      this.step = (this.step + 1) % LOOP_STEPS;
      this.nextTime += themeStepSeconds(this.theme);
    }
  }

  // ---- voices ------------------------------------------------------------

  private env(t: number, peak: number, dur: number, attack = 0.004): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }

  private osc(type: OscillatorType, f0: number, f1: number, t: number, dur: number, peak: number, filterHz = 0): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = this.env(t, peak, dur);
    let tail: AudioNode = o;
    let f: BiquadFilterNode | null = null;
    if (filterHz > 0) {
      f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(filterHz, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(80, filterHz * 0.25), t + dur);
      o.connect(f);
      tail = f;
    }
    tail.connect(g);
    g.connect(this.section);
    o.onended = () => {
      o.disconnect();
      f?.disconnect();
      g.disconnect();
    };
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private noise(t: number, dur: number, type: BiquadFilterType, hz: number, q: number, peak: number): void {
    const ctx = this.ctx;
    if (!this.noiseBuf) {
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let s = 12345;
      for (let i = 0; i < d.length; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        d[i] = (s / 2147483648) - 1;
      }
      this.noiseBuf = buf;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    const g = this.env(t, peak, dur, 0.002);
    src.connect(f);
    f.connect(g);
    g.connect(this.section);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
    };
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  private voice(n: MusicNote, t: number): void {
    switch (n.voice) {
      case 'kick':
        this.osc('sine', 130, 42, t, n.dur, n.vol);
        break;
      case 'snare':
        this.noise(t, n.dur, 'bandpass', 1900, 0.9, n.vol * 0.7);
        this.osc('triangle', 220, 150, t, 0.08, n.vol * 0.4);
        break;
      case 'hat':
        this.noise(t, n.dur, 'highpass', 7000, 0.7, n.vol * 0.45);
        break;
      case 'bass':
        this.osc('sawtooth', n.freq, n.freq, t, n.dur, n.vol * 0.55, 900);
        break;
      case 'lead':
        this.osc('square', n.freq, n.freq, t, n.dur, n.vol * 0.28, 3200);
        break;
      case 'tick':
        this.osc('sine', n.freq, n.freq * 0.7, t, n.dur, n.vol * 0.4);
        break;
    }
  }
}
