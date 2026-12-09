/**
 * Loop-music engine on top of Web Audio: a look-ahead scheduler (a short timer keeps a ~0.15 s
 * window of notes queued on the audio clock, so timer jitter never shows up in the rhythm) that
 * plays `musicPattern`. Every voice is a one-shot oscillator or noise burst that disconnects
 * itself when it ends. No audio files.
 */
import { LOOP_STEPS, STEP_SECONDS, notesAt, type MusicLevel, type MusicNote } from './musicPattern';

const LOOKAHEAD_S = 0.15;
const TICK_MS = 30;
/** Music sits well below the effects (their peaks are 0.1 - 0.45 behind the same master). */
const BUS_GAIN = 0.24;

export class MusicPlayer {
  private readonly bus: GainNode;
  private noiseBuf: AudioBuffer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private level: MusicLevel = 0;
  private step = 0;
  private nextTime = 0;
  private wanted = false;
  private enabled = true;
  private hidden = false;
  private disposed = false;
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

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.wanted = false;
    this.stopTimer();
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
      for (const n of notesAt(this.step, this.level)) this.voice(n, this.nextTime);
      this.step = (this.step + 1) % LOOP_STEPS;
      this.nextTime += STEP_SECONDS;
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
    g.connect(this.bus);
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
    g.connect(this.bus);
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
