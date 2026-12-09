import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrawlerSynth } from '../brawlerSynth';
import { MusicPlayer } from '../music';
import { LOOP_STEPS, STEPS_PER_BAR, STEP_SECONDS, levelForCue, maxVoicesPerStep, notesAt } from '../musicPattern';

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
