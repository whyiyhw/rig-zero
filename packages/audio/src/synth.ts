/**
 * Pure Web Audio API Teenage-Engineering-style tactile industrial synthesizer.
 * Zero audio file downloads; AudioContext unlocks strictly on first user gesture.
 */
export class IndustrialSynth {
  private ctx: AudioContext | null = null;
  private muted = false;

  unlock(): void {
    if (this.muted) return;
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      this.ctx = new AudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType,
    gainPeak: number,
    delaySec = 0,
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  playSnap(): void {
    this.unlock();
    this.tone(240, 620, 0.055, 'triangle', 0.14);
    this.tone(920, 460, 0.035, 'square', 0.05, 0.015);
  }

  playDetach(): void {
    this.unlock();
    this.tone(420, 170, 0.06, 'triangle', 0.1);
  }

  playLeverPull(): void {
    this.unlock();
    this.tone(160, 88, 0.11, 'sawtooth', 0.11);
    this.tone(320, 520, 0.07, 'triangle', 0.08, 0.08);
  }

  playReelTick(reelIndex: number): void {
    const base = 520 + reelIndex * 110;
    this.tone(base, base * 0.78, 0.018, 'square', 0.028);
  }

  playReelStop(reelIndex: number, isZero: boolean): void {
    if (isZero) {
      const notes = [523.25, 659.25, 783.99];
      this.tone(notes[reelIndex] ?? 659.25, (notes[reelIndex] ?? 659.25) * 1.02, 0.16, 'triangle', 0.16);
      this.tone((notes[reelIndex] ?? 659.25) * 2, (notes[reelIndex] ?? 659.25) * 2, 0.08, 'sine', 0.06, 0.01);
    } else {
      this.tone(190 + reelIndex * 20, 110, 0.08, 'square', 0.07);
    }
  }

  playWinChord(): void {
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, idx) => {
      this.tone(f, f, 0.34, 'triangle', 0.12, idx * 0.055);
    });
  }

  playFailBuzz(): void {
    this.tone(150, 110, 0.22, 'sawtooth', 0.09);
    this.tone(120, 85, 0.25, 'sawtooth', 0.08, 0.12);
  }
}
