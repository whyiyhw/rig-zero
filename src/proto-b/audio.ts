/**
 * PROTO-B industrial synthesizer: pure Web Audio API, zero audio files.
 * Ignition roar, metal-on-metal impacts, a rubber duck, springs, magnets and bombs.
 * The AudioContext is created/resumed strictly on the first user gesture.
 */

export type ClashCue =
  | 'unlock'
  | 'snap'
  | 'lever'
  | 'locked'
  | 'knob'
  | 'offer'
  | 'ignition'
  | 'hit'
  | 'wall'
  | 'break'
  | 'magnet'
  | 'spring'
  | 'slam'
  | 'bomb'
  | 'quack'
  | 'out'
  | 'destroyed'
  | 'win'
  | 'lose';

const MASTER_GAIN = 0.6;

export class ClashSynth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private roar: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private muted = false;
  /** No AudioContext exists before the first real user gesture (keeps the console clean) */
  private gestureSeen = false;

  /** Call from every user gesture; safe to call repeatedly. */
  unlock(): void {
    this.gestureSeen = true;
    this.ready();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : MASTER_GAIN, this.ctx.currentTime, 0.02);
    }
    if (muted) this.setRoar(0, 1);
  }

  dispose(): void {
    this.setRoar(0, 1);
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
  }

  /** One-shot cue. `intensity` 0..1.5 scales weight, `step` raises pitch like a combo ladder. */
  play(cue: ClashCue, intensity = 1, step = 0): void {
    const k = Math.min(1.5, Math.max(0.2, intensity));
    const ladder = Math.pow(2, Math.min(step, 14) / 12);
    switch (cue) {
      case 'unlock':
        this.tone(520, 660, 0.05, 'triangle', 0.05);
        break;
      case 'snap':
        // Heavy magnet clunk: sub thud + click + sheared-metal tick
        this.tone(130, 50, 0.17 * k, 'sine', 0.5 * k);
        this.tone(520, 230, 0.05, 'triangle', 0.15);
        this.noise(0.035, 0.2, 'highpass', 3200, 2600, 0.8);
        this.noise(0.09 * k, 0.16, 'bandpass', 1400, 500, 1.4, 0.02);
        break;
      case 'lever':
        this.tone(170, 95, 0.1, 'sawtooth', 0.12);
        this.noise(0.04, 0.18, 'bandpass', 2400, 1500, 2, 0.09);
        break;
      case 'locked':
        this.tone(112, 108, 0.07, 'square', 0.06);
        this.tone(104, 100, 0.07, 'square', 0.06, 0.09);
        break;
      case 'knob':
        this.tone(1900, 1700, 0.022, 'square', 0.035);
        break;
      case 'offer':
        this.tone(660, 880, 0.08, 'triangle', 0.06);
        this.tone(990, 1320, 0.07, 'triangle', 0.04, 0.07);
        break;
      case 'ignition':
        this.noise(0.55, 0.3, 'lowpass', 260, 1900, 0.7);
        this.tone(58, 150, 0.5, 'sawtooth', 0.13);
        break;
      case 'hit': {
        const d = 0.16 + 0.1 * k;
        this.tone(150 * ladder, 46, 0.24, 'sine', 0.34 * k);
        this.noise(d, 0.26 * k, 'bandpass', 2300 * ladder, 320, 1.2);
        this.tone(820 * ladder, 640 * ladder, 0.18, 'triangle', 0.075);
        this.tone(1730 * ladder, 1500 * ladder, 0.14, 'square', 0.03);
        this.tone(2610 * ladder, 2300 * ladder, 0.1, 'sine', 0.05);
        break;
      }
      case 'wall':
        this.noise(0.11, 0.2, 'bandpass', 950 * ladder, 260, 1);
        this.tone(300 * ladder, 180, 0.06, 'square', 0.05);
        break;
      case 'break':
        this.tone(640, 210, 0.16, 'triangle', 0.12);
        this.noise(0.05, 0.13, 'highpass', 2600, 2200, 0.7);
        this.tone(880, 330, 0.12, 'triangle', 0.08, 0.07);
        break;
      case 'magnet':
        this.tone(80, 900, 0.28, 'square', 0.06);
        this.noise(0.13, 0.14, 'bandpass', 3200, 800, 3, 0.25);
        this.tone(1400, 420, 0.1, 'sawtooth', 0.07, 0.25);
        break;
      case 'spring':
        this.boing();
        break;
      case 'slam':
        this.tone(92, 34, 0.26, 'sine', 0.42);
        this.noise(0.2, 0.3, 'lowpass', 520, 110, 0.7);
        break;
      case 'bomb':
        this.noise(0.7, 0.5, 'lowpass', 1300, 60, 0.7);
        this.tone(112, 28, 0.5, 'sine', 0.46);
        this.noise(0.08, 0.26, 'highpass', 1800, 1400, 0.7);
        break;
      case 'quack':
        this.quack();
        break;
      case 'out':
        this.tone(1200, 180, 0.6, 'sine', 0.07);
        this.noise(0.35, 0.3, 'lowpass', 900, 100, 0.7, 0.55);
        this.tone(96, 40, 0.25, 'sine', 0.3, 0.55);
        break;
      case 'destroyed':
        this.noise(0.9, 0.5, 'lowpass', 1600, 50, 0.7);
        this.tone(104, 26, 0.7, 'sine', 0.5);
        this.tone(300, 40, 0.8, 'sawtooth', 0.12);
        break;
      case 'win': {
        const chord = [523.25, 659.25, 783.99, 1046.5];
        chord.forEach((f, idx) => this.tone(f, f, 0.24, 'triangle', 0.12, idx * 0.085));
        this.tone(2093, 2093, 0.14, 'square', 0.035, 0.38);
        break;
      }
      case 'lose': {
        // Sad factory horn: three sinking notes
        const notes: [number, number][] = [[196, 185], [175, 165], [156, 138]];
        notes.forEach(([a, b], idx) => this.tone(a, b, 0.22, 'square', 0.06, idx * 0.18));
        break;
      }
    }
  }

  /**
   * Sustained rocket roar for the charge phase. `level` 0..1 (0 fades it out), `pitch` 0..1
   * opens the filter as the machine speeds up.
   */
  setRoar(level: number, pitch = 0.5): void {
    const ctx = this.ready();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    if (level <= 0.001) {
      if (this.roar) {
        const dying = this.roar;
        dying.gain.gain.setTargetAtTime(0, now, 0.05);
        dying.src.stop(now + 0.4);
        this.roar = null;
      }
      return;
    }
    if (!this.roar && this.noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 1.4;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start();
      this.roar = { src, gain, filter };
    }
    if (this.roar) {
      this.roar.gain.gain.setTargetAtTime(this.muted ? 0 : 0.2 * Math.min(1, level), now, 0.06);
      this.roar.filter.frequency.setTargetAtTime(420 + 1700 * Math.min(1, Math.max(0, pitch)), now, 0.08);
    }
  }

  // ----- internals ---------------------------------------------------------
  private ready(): AudioContext | null {
    if (!this.gestureSeen) return null;
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return null;
      try {
        this.ctx = new AudioContext();
      } catch {
        return null;
      }
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_GAIN;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      // 1 s of white noise generated once: every crunch, blast and roar is filtered from it
      const buf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType,
    gainPeak: number,
    delaySec = 0,
    filter?: { type: BiquadFilterType; from: number; to: number; q: number },
  ): void {
    if (this.muted) return;
    const ctx = this.ready();
    if (!ctx || !this.master || ctx.state !== 'running') return;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    let tail: AudioNode = osc;
    if (filter) {
      const biquad = ctx.createBiquadFilter();
      biquad.type = filter.type;
      biquad.Q.value = filter.q;
      biquad.frequency.setValueAtTime(filter.from, now);
      biquad.frequency.exponentialRampToValueAtTime(Math.max(20, filter.to), now + durationSec);
      tail.connect(biquad);
      tail = biquad;
    }
    tail.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + durationSec + 0.03);
  }

  private noise(
    durationSec: number,
    gainPeak: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q = 1,
    delaySec = 0,
  ): void {
    if (this.muted) return;
    const ctx = this.ready();
    if (!ctx || !this.master || !this.noiseBuf || ctx.state !== 'running') return;
    const now = ctx.currentTime + delaySec;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + durationSec);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(now, Math.random() * 0.4);
    src.stop(now + durationSec + 0.03);
  }

  /** Two nasal syllables through a sweeping formant filter. */
  private quack(): void {
    const syllables: [number, number, number][] = [
      [0, 520, 330],
      [0.13, 470, 300],
    ];
    for (const [delay, f0, f1] of syllables) {
      this.tone(f0, f1, 0.12, 'sawtooth', 0.24, delay, {
        type: 'bandpass',
        from: 1500,
        to: 900,
        q: 6,
      });
      this.tone(f0 * 0.5, f1 * 0.5, 0.1, 'square', 0.05, delay);
    }
  }

  /** Spring bumper: a pitch sweep with a fast decaying vibrato on top. */
  private boing(): void {
    if (this.muted) return;
    const ctx = this.ready();
    if (!ctx || !this.master || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(250, now + 0.5);
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 17;
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(95, now + 0.06);
    lfoGain.gain.exponentialRampToValueAtTime(4, now + 0.5);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.58);
    lfo.stop(now + 0.58);
  }
}
