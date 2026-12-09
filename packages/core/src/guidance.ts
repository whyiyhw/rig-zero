/**
 * Coaching helpers: what a tap on a conveyor card would do (`previewInstall`) and the single
 * suggestion the second round makes against the opponent's one visible threat (`adviseOffer`).
 * Pure functions over draft state; they never mutate it and never touch the rules.
 */
import { SLOT_IDS, type MachineBuild, type PartId, type SlotId, type StarLevel, type WinReason } from './clashTypes';
import type { DraftState } from './draft';
import { OVERCLOCK_YELLOW_MIN, PART_SPECS, installedParts, partMaxHp, partMass, partPower, partThrust, suggestSlot } from './parts';

export interface InstallPreview {
  readonly uid: string;
  readonly part: PartId;
  /** Where a plain tap would put it. */
  readonly slot: SlotId;
  readonly kind: 'new' | 'star' | 'replace';
  /** The part pushed out (kind `replace`). */
  readonly replaced: PartId | null;
  readonly fromStar: StarLevel;
  readonly toStar: StarLevel;
  /** New minus old, kg (a new part counts from zero). */
  readonly massDelta: number;
  readonly hpDelta: number;
  readonly thrustDelta: number;
  readonly powerDelta: number;
}

const r1 = (n: number): number => Math.round(n * 10) / 10;

export type DropKind = 'new' | 'star' | 'replace';

/**
 * What dropping `part` on each socket would do right now (mirrors `installOffer` with an explicit
 * slot); null = that socket cannot take it (locked, Lv.3 already, or empty during a repair).
 */
export function slotOptions(state: DraftState, part: PartId): Record<SlotId, DropKind | null> {
  const out = {} as Record<SlotId, DropKind | null>;
  const repair = state.phase === 'repair';
  for (const slot of SLOT_IDS) {
    const old = state.build.loadout[slot];
    const star = state.build.stars[slot] ?? 1;
    if (state.phase === 'done' || !state.unlockedSlots.includes(slot)) out[slot] = null;
    else if (repair) out[slot] = old === undefined ? null : old === part ? 'new' : 'replace';
    else if (old === part) out[slot] = star < 3 ? 'star' : null;
    else out[slot] = old ? 'replace' : 'new';
  }
  return out;
}

/**
 * Mirrors `installOffer(state, uid, slot)`: with `slot` null, where a plain tap would put it; with a
 * slot, what installing there does. Null when that call would be rejected.
 */
export function previewInstall(state: DraftState, uid: string, at: SlotId | null = null): InstallPreview | null {
  if (state.phase === 'done' || state.conveyors.length === 0) return null;
  const offer = state.conveyors[0].find((o) => o.uid === uid);
  if (!offer) return null;
  if (at !== null) return previewAt(state, uid, offer.part, at);
  const { loadout, stars } = state.build;
  const starAt = (s: SlotId): StarLevel => stars[s] ?? 1;
  const repair = state.phase === 'repair';
  const part = offer.part;

  const stackable = repair ? undefined : SLOT_IDS.find((s) => loadout[s] === part && starAt(s) < 3);
  if (stackable !== undefined) {
    const from = starAt(stackable);
    const to = (from + 1) as StarLevel;
    return {
      uid,
      part,
      slot: stackable,
      kind: 'star',
      replaced: null,
      fromStar: from,
      toStar: to,
      massDelta: r1(partMass(part, to) - partMass(part, from)),
      hpDelta: Math.round(partMaxHp(part, to) - partMaxHp(part, from)),
      thrustDelta: Math.round(partThrust(part, to) - partThrust(part, from)),
      powerDelta: Math.round((partPower(part, to) - partPower(part, from)) * 100) / 100,
    };
  }

  let slot: SlotId | null | undefined;
  if (repair) {
    const home = PART_SPECS[part].slot;
    const same = SLOT_IDS.find((s) => loadout[s] === part);
    slot = (loadout[home] && loadout[home] !== part ? home : undefined) ?? SLOT_IDS.find((s) => loadout[s] !== undefined && loadout[s] !== part) ?? same;
  } else {
    slot = suggestSlot(loadout, part, state.unlockedSlots);
  }
  if (slot === null || slot === undefined) return null;
  const old = loadout[slot];
  const oldStar = old ? starAt(slot) : 1;
  const keep = old === part;
  const newStar: StarLevel = repair && keep ? oldStar : 1;
  const oldMass = old ? partMass(old, oldStar) : 0;
  const oldHp = old ? partMaxHp(old, oldStar) : 0;
  return {
    uid,
    part,
    slot,
    kind: old && !keep ? 'replace' : 'new',
    replaced: old && !keep ? old : null,
    fromStar: oldStar,
    toStar: newStar,
    massDelta: r1(partMass(part, newStar) - oldMass),
    hpDelta: Math.round(partMaxHp(part, newStar) - oldHp),
    thrustDelta: Math.round(partThrust(part, newStar) - (old ? partThrust(old, oldStar) : 0)),
    powerDelta: Math.round((partPower(part, newStar) - (old ? partPower(old, oldStar) : 0)) * 100) / 100,
  };
}

function previewAt(state: DraftState, uid: string, part: PartId, slot: SlotId): InstallPreview | null {
  const kind = slotOptions(state, part)[slot];
  if (!kind) return null;
  const old = state.build.loadout[slot];
  const oldStar = old ? (state.build.stars[slot] ?? 1) : 1;
  const repair = state.phase === 'repair';
  const toStar: StarLevel = kind === 'star' ? ((oldStar + 1) as StarLevel) : repair && old === part ? oldStar : 1;
  const oldMass = old ? partMass(old, oldStar) : 0;
  const oldHp = old ? partMaxHp(old, oldStar) : 0;
  const shownKind: DropKind = kind === 'star' ? 'star' : old && old !== part ? 'replace' : 'new';
  return {
    uid,
    part,
    slot,
    kind: shownKind,
    replaced: shownKind === 'replace' ? (old ?? null) : null,
    fromStar: oldStar,
    toStar,
    massDelta: r1(partMass(part, toStar) - oldMass),
    hpDelta: Math.round(partMaxHp(part, toStar) - oldHp),
    thrustDelta: Math.round(partThrust(part, toStar) - (old ? partThrust(old, oldStar) : 0)),
    powerDelta: Math.round((partPower(part, toStar) - (old ? partPower(old, oldStar) : 0)) * 100) / 100,
  };
}

/** What a drop of `part` onto `slot` does, for the snap tag next to the socket. */
export function describeDrop(
  build: Pick<MachineBuild, 'loadout' | 'stars'>,
  part: PartId,
  slot: SlotId,
): { kind: 'new' | 'star' | 'replace'; replaced: PartId | null; toStar: StarLevel } {
  const old = build.loadout[slot];
  const star = (build.stars[slot] ?? 1) as StarLevel;
  if (old === part && star < 3) return { kind: 'star', replaced: null, toStar: (star + 1) as StarLevel };
  if (old) return { kind: 'replace', replaced: old, toStar: 1 };
  return { kind: 'new', replaced: null, toStar: 1 };
}

export type ThreatKey = 'lift' | 'blast' | 'speed' | 'punch' | 'plain';
export type AdviceReason = 'light' | 'hp' | 'power';

/** The four threat classes that carry a counter line (a `plain` build carries none of them). */
export const THREAT_CLASSES = ['lift', 'blast', 'speed', 'punch'] as const;
export type ThreatClass = (typeof THREAT_CLASSES)[number];

/** The parts that make a machine a threat of one kind (the four classes `threatOf` reads). */
const LIFT_PARTS: readonly PartId[] = ['spring', 'wedge', 'suction_grapple'];
const BLAST_PARTS: readonly PartId[] = ['bomb', 'microwave_core'];
const PUNCH_PARTS: readonly PartId[] = ['anvil', 'buzzsaw', 'inflatable_hammer'];

/** The one threat class a single part stands for; `plain` = it is not a threat on its own. */
export function threatOfPart(part: PartId): ThreatKey {
  if (LIFT_PARTS.includes(part)) return 'lift';
  if (BLAST_PARTS.includes(part)) return 'blast';
  if (PUNCH_PARTS.includes(part)) return 'punch';
  return 'plain';
}

/** `speed` has no single part: it is the whole machine running hot, so it only reads off a build. */
export function threatClassOf(threat: ThreatKey): ThreatClass | null {
  return threat === 'plain' ? null : threat;
}

// ---------------------------------------------------------------------------
// Defeat diagnosis (repair bench / scrap certificate)
// ---------------------------------------------------------------------------

/** Adjustment axes a diagnosis may name: a category of tuning, never a specific part. */
export const DEFEAT_AXES = ['ballast', 'lighter', 'hp', 'thrust'] as const;
export type DefeatAxis = (typeof DEFEAT_AXES)[number];

/** The real event that ended the round, read off the verdict (a win reason, as a cause). */
export const DEFEAT_CAUSES = ['rail', 'durability', 'trade', 'clock', 'wall'] as const;
export type DefeatCause = (typeof DEFEAT_CAUSES)[number];

export interface DefeatDiagnosis {
  readonly reason: WinReason;
  readonly cause: DefeatCause;
  readonly axis: DefeatAxis;
  /**
   * The opponent's one threat class: a single line of background for the diagnosis. It is never
   * the stated cause - the cause is always the verdict event that actually happened.
   */
  readonly threat: ThreatKey;
  /** The knob already rides the yellow zone, so parts shake off sooner than the player may think. */
  readonly hot: boolean;
}


/**
 * What actually went wrong, and the one axis worth adjusting, derived from the verdict event and
 * the build that fought it. Null for `wall_cleared` (that is a win, not a defeat). Pure: it reads
 * the passed state and never mutates it or touches the clash rules.
 */
export function diagnoseDefeat(
  reason: WinReason,
  build: MachineBuild,
  enemy: MachineBuild | null,
  /** The round was the round-1 wall. Defaults to "no foe known"; pages that cannot see the foe pass it explicitly. */
  wall: boolean = enemy === null,
): DefeatDiagnosis | null {
  const hot = build.overclock >= OVERCLOCK_YELLOW_MIN;
  const threat = enemy ? threatOf(enemy) : 'plain';
  switch (reason) {
    case 'out_of_bounds':
      // An ordinary shove is divided by mass, so ballast helps - except against a wedge, spring or
      // mirror: those only get under a heavier machine and fling it by the weight ratio, so the lever
      // there is to stop outweighing it (clash.ts canWedgeLift / fling / knockMultOf).
      return { reason, cause: 'rail', axis: threat === 'lift' && enemy && wedgeOnly(enemy) ? 'lighter' : 'ballast', threat, hot };
    case 'core_destroyed':
      return { reason, cause: 'durability', axis: 'hp', threat, hot };
    case 'mutual_destruction':
      return { reason, cause: 'trade', axis: 'hp', threat, hot };
    case 'timeout':
      // The round-1 wall: a timeout there is a plain loss, not an integrity comparison.
      return { reason, cause: wall ? 'wall' : 'clock', axis: 'thrust', threat, hot };
    default:
      return null;
  }
}

export interface OfferAdvice {
  readonly threat: ThreatKey;
  readonly pick: string;
  readonly part: PartId;
  readonly reason: AdviceReason;
}

/**
 * A lifter whose only lift is the wedge. The wedge only gets under a machine heavier than its holder
 * (clash.ts canWedgeLift), so staying lighter is a real answer; a spring or a grapple lifts / pulls
 * whatever the masses, and a lighter machine only flies farther (fling: SPRING_IMPULSE / mass).
 */
export function wedgeOnly(enemy: MachineBuild): boolean {
  const ids = installedParts(enemy).map((p) => p.id);
  return ids.includes('wedge') && !ids.includes('spring') && !ids.includes('suction_grapple');
}

/** The one threat worth naming about an opponent. */
export function threatOf(enemy: MachineBuild): ThreatKey {
  const ids = installedParts(enemy).map((p) => p.id);
  const has = (...xs: PartId[]): boolean => xs.some((x) => ids.includes(x));
  if (has('spring', 'wedge', 'suction_grapple')) return 'lift';
  if (has('bomb', 'microwave_core')) return 'blast';
  if (enemy.overclock >= 1.2) return 'speed';
  if (has('anvil', 'buzzsaw', 'inflatable_hammer')) return 'punch';
  return 'plain';
}

/** One recommended card with one reason; null when there is nothing to choose from. */
export function adviseOffer(enemy: MachineBuild | null, offers: readonly { uid: string; part: PartId }[]): OfferAdvice | null {
  if (!enemy || offers.length === 0) return null;
  const threat = threatOf(enemy);
  // Against a wedge-only lifter the answer is staying light (it only gets under a heavier machine).
  // A spring flings on every hit whatever the masses, and lighter only flies farther: thick hp there.
  const key: AdviceReason = threat === 'lift' ? (wedgeOnly(enemy) ? 'light' : 'hp') : threat === 'plain' ? 'power' : 'hp';
  const score = (part: PartId): number => {
    const sp = PART_SPECS[part];
    return key === 'light' ? -sp.mass : key === 'power' ? sp.power * 100 + sp.hp / 10 : sp.hp;
  };
  let best = offers[0];
  for (const o of offers) if (score(o.part) > score(best.part)) best = o;
  return { threat, pick: best.uid, part: best.part, reason: key };
}
