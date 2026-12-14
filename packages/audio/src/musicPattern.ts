/**
 * The loop itself, as pure data: a 4-bar, 16-step-per-bar pattern in A minor with two intensities.
 * Level 0 (prep) is sparse and quiet; level 1 (clash) adds the full drum kit, a walking bass and
 * a toy-synth riff. No audio objects here, so the arrangement can be tested without Web Audio.
 */

export type MusicVoice = 'kick' | 'snare' | 'hat' | 'bass' | 'lead' | 'tick';
export type MusicLevel = 0 | 1;
/** Which arrangement plays: the main game's loop or the crash lab's workbench beat. */
export type MusicTheme = 'main' | 'lab';

export interface MusicNote {
  readonly voice: MusicVoice;
  /** Hz for pitched voices, 0 for drums. */
  readonly freq: number;
  /** Seconds. */
  readonly dur: number;
  /** 0..1 relative loudness before the music bus. */
  readonly vol: number;
}

export const MUSIC_BPM = 116;
export const STEPS_PER_BAR = 16;
export const BARS = 4;
export const LOOP_STEPS = STEPS_PER_BAR * BARS;
/** Seconds per 16th note. */
export const STEP_SECONDS = 60 / MUSIC_BPM / 4;

const A1 = 55;
const F1 = 43.654;
const G1 = 48.999;
const BASS_ROOT = [A1, A1, F1, G1] as const;

const A3 = 220;
const C4 = 261.626;
const D4 = 293.665;
const E4 = 329.628;
const F4 = 349.228;
const G4 = 391.995;
const A4 = 440;
const B4 = 493.883;
const C5 = 523.251;
const E5 = 659.255;

/** One entry per 16th: a frequency or 0 for a rest. */
const RIFF: readonly (readonly number[])[] = [
  [A4, 0, 0, C5, 0, E5, 0, C5, A4, 0, 0, C5, 0, E5, 0, G4],
  [A4, 0, 0, C5, 0, E5, 0, C5, B4, 0, A4, 0, G4, 0, E4, 0],
  [F4, 0, 0, A4, 0, C5, 0, A4, F4, 0, 0, A4, 0, C5, 0, E5],
  [G4, 0, 0, B4, 0, D4 * 2, 0, B4, G4, 0, D4, 0, G4, 0, B4, 0],
];

const ARP_PREP: readonly (readonly number[])[] = [
  [A3, 0, 0, 0, 0, 0, 0, 0, E4, 0, 0, 0, 0, 0, 0, 0],
  [A3, 0, 0, 0, 0, 0, 0, 0, C4, 0, 0, 0, 0, 0, 0, 0],
  [F4 / 2, 0, 0, 0, 0, 0, 0, 0, C4, 0, 0, 0, 0, 0, 0, 0],
  [G4 / 2, 0, 0, 0, 0, 0, 0, 0, D4, 0, 0, 0, 0, 0, 0, 0],
];

/** What plays on 16th note `step` (0..LOOP_STEPS-1) at `level`. */
export function notesAt(step: number, level: MusicLevel): MusicNote[] {
  const s = ((step % LOOP_STEPS) + LOOP_STEPS) % LOOP_STEPS;
  const bar = Math.floor(s / STEPS_PER_BAR);
  const i = s % STEPS_PER_BAR;
  const out: MusicNote[] = [];
  const root = BASS_ROOT[bar];

  if (level === 0) {
    if (i === 0) out.push({ voice: 'kick', freq: 0, dur: 0.14, vol: 0.34 });
    if (i % 4 === 2) out.push({ voice: 'hat', freq: 0, dur: 0.04, vol: 0.14 });
    if (i === 0) out.push({ voice: 'bass', freq: root * 2, dur: STEP_SECONDS * 12, vol: 0.34 });
    const f = ARP_PREP[bar][i];
    if (f) out.push({ voice: 'lead', freq: f, dur: STEP_SECONDS * 5, vol: 0.2 });
    return out;
  }

  if (i % 4 === 0) out.push({ voice: 'kick', freq: 0, dur: 0.16, vol: 0.95 });
  if (i === 4 || i === 12) out.push({ voice: 'snare', freq: 0, dur: 0.14, vol: 0.7 });
  if (i % 2 === 0) out.push({ voice: 'hat', freq: 0, dur: 0.035, vol: i % 4 === 2 ? 0.34 : 0.16 });
  else if (bar === 3 && i >= 13) out.push({ voice: 'hat', freq: 0, dur: 0.03, vol: 0.2 });
  if (i === 3 || i === 11) out.push({ voice: 'tick', freq: 1180, dur: 0.05, vol: 0.4 });
  if (i % 2 === 0) {
    const octave = i === 6 || i === 14 ? 2 : 1;
    out.push({ voice: 'bass', freq: root * octave, dur: STEP_SECONDS * 1.7, vol: 0.62 });
  }
  const f = RIFF[bar][i];
  if (f) out.push({ voice: 'lead', freq: f, dur: STEP_SECONDS * 1.8, vol: 0.34 });
  return out;
}

// ---- crash lab: a lighter workbench beat --------------------------------------------------------
// 120 BPM, A minor pentatonic (A C D E G), 4 bars of 16ths: 8 s per loop, and the 6 s clash is
// exactly three bars of level 1. Volumes are chosen so that, after the per-voice factors in
// `MusicPlayer.voice`, the peaks match the lab mix sheet (kick 0.28/0.46, bass 0.14/0.18,
// hat 0.045/0.065, tick 0.075, snare 0.15, lead 0.052/0.068 before the music bus).
export const LAB_BPM = 120;
export const LAB_STEP_SECONDS = 60 / LAB_BPM / 4;

const LAB_ROOT = [110, 130.813, 97.999, 146.832] as const; // A2 C3 G2 D3
const D5 = 587.33;
const LAB_MELODY: readonly (readonly number[])[] = [
  [A4, E5, C5, E5],
  [C5, G4, E5, D5],
  [G4, D5, A4, G4],
  [D5, A4, C5, A4],
];

/** What the lab plays on 16th note `step` at `level`. */
export function labNotesAt(step: number, level: MusicLevel): MusicNote[] {
  const s = ((step % LOOP_STEPS) + LOOP_STEPS) % LOOP_STEPS;
  const bar = Math.floor(s / STEPS_PER_BAR);
  const i = s % STEPS_PER_BAR;
  const out: MusicNote[] = [];
  const root = LAB_ROOT[bar];
  const mel = LAB_MELODY[bar];
  if (level === 0) {
    if (i === 0) out.push({ voice: 'kick', freq: 0, dur: 0.115, vol: 0.28 });
    if (i === 0) out.push({ voice: 'bass', freq: root, dur: 0.36, vol: 0.25 });
    if (i === 6 || i === 14) out.push({ voice: 'hat', freq: 0, dur: 0.032, vol: 0.1 });
    if (i === 3 || i === 11) out.push({ voice: 'tick', freq: 1040, dur: 0.042, vol: 0.19 });
    if (i === 2) out.push({ voice: 'lead', freq: mel[0], dur: 0.175, vol: 0.19 });
    if (i === 10) out.push({ voice: 'lead', freq: mel[1], dur: 0.175, vol: 0.19 });
    return out;
  }
  if (i === 0 || i === 8 || i === 14) out.push({ voice: 'kick', freq: 0, dur: 0.115, vol: 0.46 });
  if (i === 0 || i === 6 || i === 8 || i === 14) out.push({ voice: 'bass', freq: i === 14 ? root * 2 : root, dur: 0.14, vol: 0.33 });
  if (i % 4 === 2) out.push({ voice: 'hat', freq: 0, dur: 0.032, vol: 0.14 });
  if (i === 3 || i === 11) out.push({ voice: 'tick', freq: 1040, dur: 0.042, vol: 0.19 });
  if (i === 4 || i === 12) out.push({ voice: 'snare', freq: 0, dur: 0.085, vol: 0.21 });
  const at = [2, 5, 10, 13].indexOf(i);
  if (at >= 0) out.push({ voice: 'lead', freq: mel[at], dur: 0.095, vol: 0.24 });
  return out;
}

/** Notes of either theme. */
export const themeNotesAt = (theme: MusicTheme, step: number, level: MusicLevel): MusicNote[] =>
  theme === 'lab' ? labNotesAt(step, level) : notesAt(step, level);
export const themeStepSeconds = (theme: MusicTheme): number => (theme === 'lab' ? LAB_STEP_SECONDS : STEP_SECONDS);

/** Highest voice count on any step, for budget checks. */
export function maxVoicesPerStep(): number {
  let m = 0;
  for (const level of [0, 1] as const) for (let s = 0; s < LOOP_STEPS; s++) m = Math.max(m, notesAt(s, level).length, labNotesAt(s, level).length);
  return m;
}

/** Cues that move the music between its two intensities. Anything else leaves it alone. */
export function levelForCue(cue: string): MusicLevel | null {
  switch (cue) {
    case 'lever':
    case 'ignition':
      return 1;
    case 'win':
    case 'lose':
    case 'unlock':
    case 'offer':
    case 'snap':
    case 'knob':
      return 0;
    default:
      return null;
  }
}
