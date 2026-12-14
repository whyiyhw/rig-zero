import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrawlerSynth } from '../brawlerSynth';
import { BUS_GAIN, MusicPlayer } from '../music';
import { LAB_STEP_SECONDS, LOOP_STEPS, STEPS_PER_BAR, STEP_SECONDS, labNotesAt, levelForCue, maxVoicesPerStep, notesAt } from '../musicPattern';

describe('musicPattern', () => {
  it('prep is sparser and quieter than the clash level', () => {
    const count = (level: 0 | 1): number => Array.from({ length: LOOP_STEPS }, (_, s) => notesAt(s, level).length).reduce((a, b) => a + b, 0);
    const vol = (level: 0 | 1): number => Array.from({ length: LOOP_STEPS }, (_, s) => notesAt(s, level).reduce((a, n) => a + n.vol, 0)).reduce((a, b) => a + b, 0);
    expect(count(0)).toBeLessThan(count(1) / 2);
    expect(vol(0)).toBeLessThan(vol(1) / 3);
    expect(maxVoicesPerStep()).toBeLessThanOrEqual(6);
  });
  it('every note is valid and the loop wraps', () => {
    for (const level of [0, 1] as const) {
      for (let s = 0; s < LOOP_STEPS; s++) {
        for (const n of notesAt(s, level)) {
          expect(n.dur).toBeGreaterThan(0);
          expect(n.vol).toBeGreaterThan(0);
          expect(n.vol).toBeLessThanOrEqual(1);
          if (n.voice === 'bass' || n.voice === 'lead' || n.voice === 'tick') expect(n.freq).toBeGreaterThan(20);
        }
      }
      expect(notesAt(LOOP_STEPS, level)).toEqual(notesAt(0, level));
    }
    expect(STEPS_PER_BAR * 4).toBe(LOOP_STEPS);
  });
  it('lab theme: 120 BPM, the 6 s clash is three bars, level 1 is busier, every pitch is in A minor pentatonic', () => {
    expect(LAB_STEP_SECONDS * STEPS_PER_BAR * 3).toBeCloseTo(6);
    const count = (level: 0 | 1): number => Array.from({ length: LOOP_STEPS }, (_, s) => labNotesAt(s, level).length).reduce((a, b) => a + b, 0);
    expect(count(0)).toBeLessThan(count(1) / 2);
    const pc = (f: number): number => ((Math.round(12 * Math.log2(f / 440)) % 12) + 12) % 12; // 0 = A
    for (const level of [0, 1] as const) {
      for (let s = 0; s < LOOP_STEPS; s++) {
        for (const n of labNotesAt(s, level)) {
          expect(n.vol).toBeGreaterThan(0);
          expect(n.vol).toBeLessThanOrEqual(1);
          if (n.voice === 'bass' || n.voice === 'lead') expect([0, 3, 5, 7, 10]).toContain(pc(n.freq));
        }
      }
    }
  });
  it('maps the cues the synth already receives', () => {
    expect(levelForCue('lever')).toBe(1);
    expect(levelForCue('ignition')).toBe(1);
    expect(levelForCue('win')).toBe(0);
    expect(levelForCue('lose')).toBe(0);
    expect(levelForCue('hit')).toBeNull();
    expect(levelForCue('locked')).toBeNull();
  });
});

describe('BrawlerSynth without an AudioContext (node / vitest)', () => {
  it('stays silent and never throws', () => {
    const s = new BrawlerSynth();
    expect(() => {
      s.unlock();
      s.play('lever');
      s.play('win');
      s.setMuted(true);
      s.setMuted(false);
      s.roar(0.5, 0.5);
      s.setDrive(Number.NaN);
      s.ocStep(Number.NaN);
      s.starChime(Number.NaN);
      expect(s.ocZone(true)).toBe(false);
      s.resetOcZone();
      s.dispose();
      s.dispose();
    }).not.toThrow();
  });
});

// ---- a minimal fake Web Audio graph --------------------------------------

class FakeNode {
  connected = new Set<FakeNode>();
  onended: (() => void) | null = null;
  gain = new FakeParam();
  frequency = new FakeParam();
  Q = new FakeParam();
  detune = new FakeParam();
  type = '';
  buffer: unknown = null;
  loop = false;
  started = false;
  stopped = false;
  constructor(readonly graph: FakeGraph) {
    graph.nodes.push(this);
  }
  connect(to: FakeNode): FakeNode {
    this.connected.add(to);
    return to;
  }
  disconnect(): void {
    this.connected.clear();
    this.disconnected = true;
  }
  disconnected = false;
  start(): void {
    this.started = true;
  }
  stop(): void {
    this.stopped = true;
  }
}
class FakeParam {
  value = 0;
  setValueAtTime(): void {}
  linearRampToValueAtTime(): void {}
  exponentialRampToValueAtTime(): void {}
  setTargetAtTime(): void {}
  cancelScheduledValues(): void {}
}
class FakeGraph {
  nodes: FakeNode[] = [];
}
class FakeCtx {
  currentTime = 0;
  state = 'running';
  sampleRate = 8000;
  graph = new FakeGraph();
  destination = new FakeNode(this.graph);
  create = (): FakeNode => new FakeNode(this.graph);
  createGain = this.create;
  createOscillator = this.create;
  createBiquadFilter = this.create;
  createBufferSource = this.create;
  createBuffer(_c: number, len: number): { getChannelData(): Float32Array } {
    const d = new Float32Array(len);
    return { getChannelData: () => d };
  }
}

describe('MusicPlayer', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const setup = (): { ctx: FakeCtx; out: FakeNode; music: MusicPlayer } => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} });
    const ctx = new FakeCtx();
    const out = new FakeNode(ctx.graph);
    const music = new MusicPlayer(ctx as unknown as AudioContext, out as unknown as AudioNode);
    return { ctx, out, music };
  };
  const run = (ctx: FakeCtx, seconds: number): void => {
    for (let t = 0; t < seconds; t += 0.03) {
      ctx.currentTime += 0.03;
      vi.advanceTimersByTime(30);
      // every voice that was told to stop has "ended" by now: fire its cleanup
      for (const n of ctx.graph.nodes) if (n.stopped && n.onended) {
        const f = n.onended;
        n.onended = null;
        f();
      }
    }
  };
  const live = (ctx: FakeCtx): number => ctx.graph.nodes.filter((n) => n.started && !n.disconnected).length;

  it('queues notes ahead of the clock and keeps live nodes bounded over many loops', () => {
    const { ctx, music } = setup();
    music.start();
    run(ctx, STEP_SECONDS * LOOP_STEPS * 3);
    const created = ctx.graph.nodes.length;
    expect(created).toBeGreaterThan(100);
    expect(live(ctx)).toBeLessThan(40);
    music.dispose();
  });

  it('the clash level plays more than the prep level', () => {
    const a = setup();
    a.music.start();
    run(a.ctx, STEP_SECONDS * LOOP_STEPS);
    const prep = a.ctx.graph.nodes.length;
    a.music.dispose();
    const b = setup();
    b.music.setLevel(1);
    b.music.start();
    run(b.ctx, STEP_SECONDS * LOOP_STEPS);
    expect(b.ctx.graph.nodes.length).toBeGreaterThan(prep * 2);
    b.music.dispose();
  });

  it('pauses while muted (no new nodes) and resumes on unmute', () => {
    const { ctx, music } = setup();
    music.start();
    run(ctx, 1);
    music.setEnabled(false);
    expect(music.running).toBe(false);
    const n = ctx.graph.nodes.length;
    run(ctx, 2);
    expect(ctx.graph.nodes.length).toBe(n);
    music.setEnabled(true);
    run(ctx, 1);
    expect(ctx.graph.nodes.length).toBeGreaterThan(n);
    music.dispose();
  });

  it('page phases: stop queues nothing, restart picks up at step 0 with the lab theme', () => {
    const { ctx, music } = setup();
    music.setTheme('lab');
    music.restart(0);
    run(ctx, 1);
    expect(music.running).toBe(true);
    music.stop();
    expect(music.running).toBe(false);
    const n = ctx.graph.nodes.length;
    run(ctx, 1);
    expect(ctx.graph.nodes.length).toBeLessThanOrEqual(n + 1); // only the fresh (silent) section gain
    music.restart(1);
    run(ctx, 1);
    expect(music.currentLevel).toBe(1);
    expect(music.currentTheme).toBe('lab');
    expect(ctx.graph.nodes.length).toBeGreaterThan(n + 10);
    music.duck();
    music.setBusLevel(0.13);
    music.dispose();
    expect(vi.getTimerCount()).toBe(0);
    music.restart(0);
    expect(music.running).toBe(false);
  });

  it('dispose stops the timer, silences the bus and ignores later calls', () => {
    const { ctx, music } = setup();
    music.start();
    run(ctx, 1);
    music.dispose();
    expect(vi.getTimerCount()).toBe(0);
    const n = ctx.graph.nodes.length;
    music.start();
    music.setEnabled(true);
    run(ctx, 1);
    expect(ctx.graph.nodes.length).toBe(n);
    expect(music.running).toBe(false);
  });
});

describe('BrawlerSynth resetToCueMusic', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('clears phase/drive state cleanly without an AudioContext', () => {
    const s = new BrawlerSynth();
    s.setDrive(0.8);
    s.musicPhase('clash');
    expect(() => s.resetToCueMusic()).not.toThrow();
  });

  it('restores main theme, level 0, and BUS_GAIN after lab/campaign phase music', () => {
    const param = () => ({
      value: 0,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    });
    const node = () => ({
      gain: param(),
      frequency: param(),
      Q: param(),
      detune: param(),
      threshold: param(),
      knee: param(),
      ratio: param(),
      attack: param(),
      release: param(),
      pan: param(),
      type: 'sine',
      buffer: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    });
    class FakeAudioCtx {
      currentTime = 1;
      state = 'running';
      sampleRate = 48000;
      destination = {};
      resume = vi.fn(() => Promise.resolve());
      createGain = vi.fn(node);
      createOscillator = vi.fn(node);
      createBiquadFilter = vi.fn(node);
      createDynamicsCompressor = vi.fn(node);
      createStereoPanner = vi.fn(node);
      createBufferSource = vi.fn(node);
      createBuffer = vi.fn((_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) }));
    }
    vi.stubGlobal('AudioContext', FakeAudioCtx);
    vi.stubGlobal('window', { AudioContext: FakeAudioCtx, setTimeout, clearTimeout });

    const setTheme = vi.spyOn(MusicPlayer.prototype, 'setTheme');
    const setLevel = vi.spyOn(MusicPlayer.prototype, 'setLevel');
    const setBusLevel = vi.spyOn(MusicPlayer.prototype, 'setBusLevel');
    const restart = vi.spyOn(MusicPlayer.prototype, 'restart');

    const s = new BrawlerSynth();
    s.unlock();
    s.setDrive(0.9);
    s.musicPhase('clash');
    expect(setTheme).toHaveBeenCalledWith('lab');

    setTheme.mockClear();
    setLevel.mockClear();
    setBusLevel.mockClear();
    restart.mockClear();

    s.resetToCueMusic();
    expect(setTheme).toHaveBeenCalledWith('main');
    expect(setLevel).toHaveBeenCalledWith(0);
    expect(setBusLevel).toHaveBeenCalledWith(BUS_GAIN);
    expect(restart).toHaveBeenCalledWith(0);

    // Also verifies lab phase cleared so main cue routing resumes cleanly
    setTheme.mockClear();
    s.play('ignition', 0.8);
    expect(setTheme).not.toHaveBeenCalledWith('lab');
  });
});
