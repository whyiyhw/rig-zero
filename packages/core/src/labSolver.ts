/**
 * Crash lab solver and gates. Enumerates every part subset × every knob detent of a work order
 * with the same layout/run/judge the playable lab uses, then checks the gates of plan §3.2.
 * Pure: used by `__tests__/lab.balance.test.ts` (ship gate) and nothing at runtime.
 */
import type { PartId } from './clashTypes';
import { PART_SPECS } from './parts';
import {
  LAB_BLUE_MAX,
  LAB_OVERCLOCKS,
  judgeLab,
  labAtoms,
  labBuild,
  labCapacity,
  labFill,
  labShelf,
  runLab,
  type LabAtom,
  type LabJudgement,
  type LabLevel,
  type StarRule,
} from './lab';

export interface LabShot {
  readonly parts: readonly PartId[];
  readonly key: string;
  readonly overclock: number;
  readonly judgement: LabJudgement;
  readonly atoms: readonly LabAtom[];
}

export interface LabSolve {
  readonly level: LabLevel;
  /** Every subset that fits the order (bin order), including losing ones. */
  readonly subsets: readonly (readonly PartId[])[];
  /** Every clearing (subset, detent) pair. */
  readonly shots: readonly LabShot[];
  /** key → clearing shots of that subset, low detent first. */
  readonly sets: ReadonlyMap<string, readonly LabShot[]>;
  /** key → the detents the subset clears at. */
  readonly clearsAt: ReadonlyMap<string, readonly number[]>;
  readonly runs: number;
}

export const labKey = (parts: readonly PartId[]): string => parts.join('+');

export function labSubsets(level: LabLevel): PartId[][] {
  const cap = labCapacity(level);
  const out: PartId[][] = [];
  const go = (start: number, cur: PartId[]): void => {
    if (cur.length) out.push([...cur]);
    if (cur.length === cap) return;
    for (let i = start; i < level.bin.length; i++) {
      cur.push(level.bin[i]);
      go(i + 1, cur);
      cur.pop();
    }
  };
  go(0, []);
  return out;
}

export function playShot(level: LabLevel, parts: readonly PartId[], overclock: number, seed = level.seed): LabShot | null {
  const build = labBuild(level, parts, overclock);
  if (!build) return null;
  const run = runLab(level, build, seed);
  const judgement = judgeLab(level, parts, build, run);
  return { parts, key: labKey(parts), overclock, judgement, atoms: judgement.cleared ? labAtoms(run, judgement.tick!) : [] };
}

export function solveLab(level: LabLevel, overclocks: readonly number[] = LAB_OVERCLOCKS): LabSolve {
  const subsets = labSubsets(level);
  const shots: LabShot[] = [];
  const sets = new Map<string, LabShot[]>();
  const clearsAt = new Map<string, number[]>();
  let runs = 0;
  for (const parts of subsets) {
    for (const oc of overclocks) {
      runs++;
      const shot = playShot(level, parts, oc);
      if (!shot?.judgement.cleared) continue;
      shots.push(shot);
      const list = sets.get(shot.key) ?? [];
      list.push(shot);
      sets.set(shot.key, list);
      const at = clearsAt.get(shot.key) ?? [];
      at.push(oc);
      clearsAt.set(shot.key, at);
    }
  }
  return { level, subsets, shots, sets, clearsAt, runs };
}

/** How many of `seeds` other seeds the subset still clears on at this detent. */
export function labRobust(level: LabLevel, parts: readonly PartId[], overclock: number, seeds = 5): number {
  let ok = 0;
  for (let i = 1; i <= seeds; i++) if (playShot(level, parts, overclock, level.seed + 1000 * i)?.judgement.cleared) ok++;
  return ok;
}

/**
 * G5: the first of `detents` (clearing detents, low first) where the subset clears on at least
 * `seeds - 1` of `seeds` other seeds, or null. Fixed seeds must not hide a lucky crit.
 */
export function labSteadyAt(level: LabLevel, parts: readonly PartId[], detents: readonly number[], seeds = 5): number | null {
  for (const oc of detents) if (labRobust(level, parts, oc, seeds) >= seeds - 1) return oc;
  return null;
}

const pct = (a: number, b: number): string => (b ? `${Math.round((100 * a) / b)}%` : '-');

export interface LabGate {
  readonly id: string;
  readonly pass: boolean;
  readonly detail: string;
}

export interface LabGateReport {
  readonly level: LabLevel;
  readonly pass: boolean;
  readonly gates: readonly LabGate[];
  readonly summary: string;
}

/** Representative shot of a subset for a predicate: the lowest clearing detent that satisfies it. */
function pick(solve: LabSolve, key: string, ok: (s: LabShot) => boolean = () => true): LabShot | undefined {
  return solve.sets.get(key)?.find(ok);
}

function starShots(solve: LabSolve, index: 1 | 2): Map<string, LabShot> {
  const out = new Map<string, LabShot>();
  for (const key of solve.sets.keys()) {
    const s = pick(solve, key, (x) => x.judgement.stars[index]);
    if (s) out.set(key, s);
  }
  return out;
}

function describeStar(rule: StarRule | undefined): string {
  if (!rule) return '-';
  switch (rule.kind) {
    case 'maxMass':
      return `mass<=${rule.kg}`;
    case 'maxTick':
      return `tick<=${rule.tick}`;
    case 'maxParts':
      return `parts<=${rule.n}`;
    case 'noPart':
      return `no ${rule.part}`;
    case 'noFamily':
      return `no ${rule.family}`;
  }
}

function atomShares(shots: Iterable<LabShot>): Map<LabAtom, number> {
  const m = new Map<LabAtom, number>();
  for (const s of shots) for (const a of s.atoms) m.set(a, (m.get(a) ?? 0) + 1);
  return m;
}

/** G1-G6 and G8 for non-teach orders. `earlier` = orders before this one in the chapter (twist rule). */
export function gateLab(solve: LabSolve, earlier: readonly LabLevel[] = [], robustSeeds = 5): LabGateReport {
  const { level } = solve;
  if (level.kind === 'teach') return gateTeach(solve, robustSeeds);
  const gates: LabGate[] = [];
  const keys = [...solve.sets.keys()];
  const n = keys.length;
  const reps = keys.map((k) => pick(solve, k)!);

  gates.push({ id: 'G1', pass: n >= 10, detail: `${n}/${solve.subsets.length} subsets clear` });

  const atoms = atomShares(reps);
  const broad = [...atoms.entries()].filter(([, c]) => c >= 0.1 * n);
  gates.push({
    id: 'G2',
    pass: broad.length >= 3,
    detail: [...atoms.entries()].sort((a, b) => b[1] - a[1]).map(([a, c]) => `${a}:${pct(c, n)}`).join(' '),
  });

  const share = new Map<PartId, number>();
  for (const r of reps) for (const p of r.parts) share.set(p, (share.get(p) ?? 0) + 1);
  const stars = [starShots(solve, 1), starShots(solve, 2)] as const;
  const g4: LabGate[] = [];
  for (const i of [0, 1] as const) {
    const rule = level.stars[i];
    const sm = stars[i];
    const keysI = [...sm.keys()];
    const common = keysI.length ? level.bin.filter((p) => keysI.every((k) => sm.get(k)!.parts.includes(p))) : [];
    const kinds = atomShares(sm.values()).size;
    const ratio = n ? keysI.length / n : 0;
    const ok = !!rule && keysI.length >= 3 && common.length === 0 && ratio <= 0.4 && kinds >= 2;
    g4.push({
      id: `G4.${i + 2}`,
      pass: ok,
      detail: `★${i + 2} ${describeStar(rule)}: ${keysI.length} sets (${pct(keysI.length, n)}), required [${common.join(',')}], ${kinds} atoms, e.g. ${keysI.slice(0, 3).map((k) => `${k}@${sm.get(k)!.overclock}`).join(' ; ')}`,
    });
  }
  const k2 = new Set(stars[0].keys());
  const k3 = [...stars[1].keys()];
  const overlap = k3.filter((k) => k2.has(k)).length;
  const smaller = Math.min(k2.size, k3.length);
  g4.push({ id: 'G4.overlap', pass: overlap <= smaller / 3, detail: `★2∩★3 ${overlap}/${smaller}` });

  const hogs = [...share.entries()].filter(([, c]) => c > 0.7 * n);
  const g3ok = hogs.every(([p]) =>
    level.stars.some((r, i) => r.kind === 'noPart' && r.part === p && g4[i]!.pass),
  );
  gates.push({
    id: 'G3',
    pass: g3ok,
    detail: [...share.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([p, c]) => `${p}:${pct(c, n)}`).join(' '),
  });
  gates.push(...g4);

  let robust = 0;
  for (const k of keys) if (labSteadyAt(level, pick(solve, k)!.parts, solve.clearsAt.get(k)!, robustSeeds) !== null) robust++;
  gates.push({ id: 'G5', pass: robust >= 0.5 * n, detail: `${robust}/${n} subsets hold on ${robustSeeds} other seeds` });

  if (level.kind === 'combine') {
    const multi = reps.filter((r) => r.atoms.filter((a) => a !== 'push').length >= 2).length;
    gates.push({ id: 'G8', pass: multi >= 0.5 * n, detail: `${multi}/${n} (${pct(multi, n)}) subsets use 2+ atoms` });
  }
  if (level.kind === 'twist') {
    const banned = new Set(earlier.flatMap((l) => l.lesson ?? []));
    const bansLesson = level.stars.some((r) => r.kind === 'noPart' && banned.has(r.part));
    const newGoal = earlier.every((l) => l.win !== level.win);
    gates.push({ id: 'twist', pass: bansLesson || newGoal, detail: bansLesson ? 'bans an earlier lesson' : newGoal ? `new goal ${level.win}` : 'nothing changes' });
  }
  gates.push(...gateMonotone(solve));
  return finish(level, gates, `${n} sets / ${solve.runs} runs`);
}

function gateTeach(solve: LabSolve, robustSeeds: number): LabGateReport {
  const { level } = solve;
  const lesson = level.lesson ?? [];
  const cap = labCapacity(level);
  const gates: LabGate[] = [];
  const blue = (oc: number): boolean => oc <= LAB_BLUE_MAX + 1e-9;
  const hasLesson = (parts: readonly PartId[]): boolean => lesson.every((p) => parts.includes(p));

  const leaks = solve.subsets.filter((s) => !hasLesson(s) && solve.sets.has(labKey(s)));
  gates.push({ id: 'G7a', pass: lesson.length > 0 && leaks.length === 0, detail: `lesson-free wins: ${leaks.map(labKey).join(' ; ') || 'none'}` });

  const withLesson = solve.subsets.filter(hasLesson);
  const good: string[] = [];
  const detail: string[] = [];
  for (const s of withLesson) {
    const at = (solve.clearsAt.get(labKey(s)) ?? []).filter(blue);
    const steady = labSteadyAt(level, s, at, robustSeeds);
    if (steady !== null) good.push(labKey(s));
    detail.push(`${labKey(s)} blue ${at.length}${at.length ? ` from ${at[0]}, steady ${steady ?? 'never'}` : ''}`);
  }
  gates.push({ id: 'G7b', pass: good.length >= 0.5 * withLesson.length && withLesson.length > 0, detail: detail.join(' ; ') });

  const full = solve.subsets.filter((s) => s.length === cap);
  const freebies = full.filter((s) => solve.sets.get(labKey(s))?.some((x) => Math.abs(x.overclock - 1) < 1e-9));
  gates.push({ id: 'G7c', pass: freebies.length <= full.length / 3, detail: `full-cap wins at 1.00: ${freebies.length}/${full.length}` });

  const binOk =
    level.bin.length <= 3 ||
    (level.bin.length === 4 && lesson.length === 3 && !lesson.includes(level.bin[3]!));
  gates.push({ id: 'G7.bin', pass: binOk && level.slotCap !== undefined && level.slotCap < level.bin.length, detail: `bin ${level.bin.length}, cap ${level.slotCap}` });

  level.stars.forEach((rule, i) => {
    const sm = starShots(solve, (i + 1) as 1 | 2);
    const inBlue = [...sm.values()].some((s) => blue(s.overclock));
    gates.push({ id: `G7.★${i + 2}`, pass: inBlue, detail: `${describeStar(rule)}: ${[...sm.keys()].join(' ; ') || 'none'}` });
  });

  gates.push(...gateMonotone(solve));
  return finish(level, gates, `${solve.sets.size} sets / ${solve.runs} runs`);
}

/** Every heaviest-first order of `parts`: equal masses in any order (a player has no reason to prefer one). */
function heaviestFirst(parts: readonly PartId[]): PartId[][] {
  const groups = new Map<number, PartId[]>();
  for (const p of parts) groups.set(PART_SPECS[p].mass, [...(groups.get(PART_SPECS[p].mass) ?? []), p]);
  const perms = (xs: readonly PartId[]): PartId[][] =>
    xs.length <= 1 ? [[...xs]] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r]));
  let out: PartId[][] = [[]];
  for (const m of [...groups.keys()].sort((a, b) => b - a)) {
    const ps = perms(groups.get(m)!);
    out = out.flatMap((head) => ps.map((t) => [...head, ...t]));
  }
  return out;
}

/**
 * G10 「不动脑打法」: policies that need no reading of the order must not clear it. Table lookups
 * on `solve.clearsAt` only (every detent is already solved), no extra runs.
 * - G10a (every order): taking the crate in display order up to the cap clears at no detent.
 * - G10b (non-teach): taking the heaviest parts first (equal masses in any order) clears neither at
 *   1.00 nor at the top detent.
 *   Teach orders are exempt: chapter 1 is about weight and lab-05's only answer is its 3
 *   heaviest parts, by design.
 * - G10c (report only): clear rate of a random fit, i.e. clearing (subset, detent) pairs over all.
 */
export function gateMonotone(solve: LabSolve): LabGate[] {
  const { level } = solve;
  const at = (parts: readonly PartId[]): readonly number[] => solve.clearsAt.get(labKey(parts)) ?? [];
  const gates: LabGate[] = [];
  const shelfFill = labFill(level, labShelf(level));
  const shelfAt = at(shelfFill);
  gates.push({ id: 'G10a', pass: shelfAt.length === 0, detail: `crate order ${labKey(shelfFill)}: ${shelfAt.length ? `clears at ${shelfAt.join(',')}` : 'no clear'}` });
  if (level.kind !== 'teach') {
    const lo = LAB_OVERCLOCKS[0]!;
    const hi = LAB_OVERCLOCKS[LAB_OVERCLOCKS.length - 1]!;
    const fills = new Map<string, readonly number[]>();
    for (const order of heaviestFirst(level.bin)) {
      const fill = labFill(level, order);
      fills.set(labKey(fill), at(fill).filter((oc) => Math.abs(oc - lo) < 1e-9 || Math.abs(oc - hi) < 1e-9));
    }
    const hits = [...fills].filter(([, oc]) => oc.length);
    gates.push({
      id: 'G10b',
      pass: hits.length === 0,
      detail: hits.length
        ? hits.map(([k, oc]) => `heaviest ${k} clears at ${oc.join(',')}`).join(' ; ')
        : `heaviest ${[...fills.keys()].join(' | ')}: no clear at ${lo} / ${hi}`,
    });
  }
  gates.push({ id: 'G10c', pass: true, detail: `random fit clears ${pct(solve.shots.length, solve.runs)} (${solve.shots.length}/${solve.runs})` });
  return gates;
}

function finish(level: LabLevel, gates: LabGate[], head: string): LabGateReport {
  const pass = gates.every((g) => g.pass);
  const summary = [`${level.id} ${level.kind} ${pass ? 'PASS' : 'FAIL'} (${head})`, ...gates.map((g) => `  ${g.pass ? 'ok ' : 'NO '} ${g.id}: ${g.detail}`)].join('\n');
  return { level, pass, gates, summary };
}
