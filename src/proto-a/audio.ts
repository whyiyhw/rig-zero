/**
 * Pure Web Audio industrial synthesizer for PROTO-A. Zero audio files. The AudioContext is
 * created and resumed only after a user gesture; every call is a no-op until then.
 */
const BASE_NOTE = 220;
/** Minor pentatonic — fusion pitch climbs the scale with the chain index. */
const SCALE: readonly number[] = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24];

export class ReactorAudio {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  /** Must be called from a pointer / key handler. Safe to call repeatedly. */
  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    try {
      if (!this.ctx) {
        const ctx = new AudioContext();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.ratio.value = 6;
        const bus = ctx.createGain();
        bus.gain.value = this.muted ? 0 : 0.9;
        bus.connect(compressor);
        compressor.connect(ctx.destination);
        this.ctx = ctx;
        this.bus = bus;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      // The host refused: audio simply stays off.
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.bus) this.bus.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.02);
  }

  // ---------------------------------------------------------------------------
  // Primitives
  // ---------------------------------------------------------------------------

  private tone(freqStart: number, freqEnd: number, duration: number, type: OscillatorType, peak: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.bus || ctx.state !== 'running') return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    if (freqEnd !== freqStart) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.bus);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  private noise(duration: number, peak: number, frequency: number, q: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.bus || ctx.state !== 'running') return;
    if (!this.noiseBuffer) {
      const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buffer;
    }
    const now = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.bus);
    source.start(now);
    source.stop(now + duration + 0.03);
  }

  // ---------------------------------------------------------------------------
  // Cue sheet
  // ---------------------------------------------------------------------------

  /** Lever starts travelling (press or charge). */
  playLeverPress(): void {
    this.noise(0.03, 0.12, 3200, 2);
    this.tone(420, 300, 0.035, 'square', 0.05);
  }

  /** Held past the overclock threshold. */
  playChargeReady(): void {
    this.tone(880, 1320, 0.09, 'triangle', 0.12);
    this.tone(1320, 1760, 0.12, 'sine', 0.08, 0.06);
  }

  playDrop(overclock: boolean): void {
    this.noise(0.04, 0.09, 1800, 3, 0.01);
    this.tone(overclock ? 190 : 150, 60, overclock ? 0.22 : 0.16, 'sine', overclock ? 0.4 : 0.26);
  }

  /** Pull ignored (cooling down or paused). */
  playDeny(): void {
    this.tone(180, 150, 0.07, 'square', 0.05);
  }

  /** Fusion: sub bass + metallic clank + a pitched note that climbs with the chain. */
  playMerge(tier: number, chain: number, isNew: boolean): void {
    this.tone(130, 42, 0.3, 'sine', 0.5);
    this.tone(90, 38, 0.22, 'triangle', 0.3);
    this.noise(0.07, 0.16, 2200 + tier * 300, 9);

    const step = Math.min(SCALE.length - 1, Math.max(0, chain - 1 + tier - 1));
    const note = BASE_NOTE * 2 ** (SCALE[step] / 12);
    this.tone(note, note, 0.2, 'triangle', 0.2);
    this.tone(note * 2, note * 2, 0.1, 'square', 0.05, 0.01);
    for (let k = 1; k < chain && k <= 6; k++) {
      const echo = note * 2 ** ((k * 2) / 12);
      this.tone(echo, echo, 0.07, 'triangle', 0.08, 0.06 * k);
    }
    if (isNew) {
      for (const [i, semi] of [0, 4, 7, 12].entries()) {
        const f = note * 2 ** (semi / 12);
        this.tone(f, f, 0.14, 'triangle', 0.1, 0.1 + i * 0.06);
      }
    }
  }

  /** Telegraph of an incoming scrap block. */
  playScrapWarning(): void {
    for (const delay of [0, 0.26]) {
      this.tone(660, 660, 0.1, 'square', 0.06, delay);
      this.tone(520, 520, 0.12, 'square', 0.06, delay + 0.13);
    }
  }

  playScrapLand(): void {
    this.noise(0.12, 0.2, 900, 4);
    this.tone(110, 70, 0.12, 'sawtooth', 0.12);
  }

  playShatter(): void {
    this.noise(0.16, 0.22, 3600, 3);
    this.noise(0.1, 0.14, 1400, 5, 0.02);
    this.tone(1200, 300, 0.12, 'square', 0.05);
  }

  playUnlock(): void {
    for (const [i, semi] of [0, 7, 12].entries()) {
      this.tone(330 * 2 ** (semi / 12), 330 * 2 ** (semi / 12), 0.12, 'triangle', 0.12, i * 0.07);
    }
  }

  playBlueprintOffer(): void {
    for (const [i, f] of [261.63, 311.13, 392].entries()) {
      this.tone(f, f, 0.42, 'triangle', 0.09, i * 0.04);
    }
  }

  /** The chosen part magnetically snaps onto the chassis. */
  playBlueprintPick(): void {
    this.tone(320, 520, 0.06, 'triangle', 0.16);
    this.noise(0.05, 0.14, 2600, 6, 0.02);
    this.tone(780, 780, 0.12, 'sine', 0.08, 0.05);
  }

  playMeltdown(): void {
    this.tone(520, 110, 0.9, 'sawtooth', 0.16);
    this.tone(260, 55, 1.1, 'square', 0.09, 0.05);
    this.noise(1.0, 0.25, 140, 1.2);
  }

  /** One unit bursting during the slow-motion MELTDOWN sweep; pitch rises through the run. */
  playBurst(index: number, tier: number): void {
    this.noise(0.06, 0.12, 2800, 4);
    this.tone(200 + tier * 60, 60, 0.12, 'sine', 0.22);
    const blip = 440 * 2 ** (Math.min(14, index) / 12);
    this.tone(blip, blip * 1.5, 0.07, 'triangle', 0.08, 0.01);
  }

  playReport(): void {
    this.tone(140, 60, 0.12, 'sine', 0.3);
    this.noise(0.05, 0.16, 1200, 3);
  }

  /** HEAT entered the red zone. */
  playHeatAlarm(): void {
    for (const delay of [0, 0.14, 0.28]) this.tone(980, 980, 0.08, 'square', 0.05, delay);
  }
}
