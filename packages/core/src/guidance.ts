/**
 * Coaching helpers: what a tap on a conveyor card would do (`previewInstall`) and the single
 * suggestion the second round makes against the opponent's one visible threat (`adviseOffer`).
 * Pure functions over draft state; they never mutate it and never touch the rules.
 */
import { SLOT_IDS, type MachineBuild, type PartId, type SlotId, type StarLevel } from './clashTypes';
import type { DraftState } from './draft';
import { PART_SPECS, installedParts, partMaxHp, partMass, partPower, partThrust, suggestSlot } from './parts';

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

/** Mirrors `installOffer(state, uid, null)`; null when that call would be rejected. */
export function previewInstall(state: DraftState, uid: string): InstallPreview | null {
  if (state.phase === 'done' || state.conveyors.length === 0) return null;
  const offer = state.conveyors[0].find((o) => o.uid === uid);
  if (!offer) return null;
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
export type AdviceReason = 'mass' | 'hp' | 'power';

export interface OfferAdvice {
  readonly threat: ThreatKey;
  readonly pick: string;
  readonly part: PartId;
  readonly reason: AdviceReason;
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
  const key: AdviceReason = threat === 'lift' ? 'mass' : threat === 'plain' ? 'power' : 'hp';
  const score = (part: PartId): number => {
    const sp = PART_SPECS[part];
    return key === 'mass' ? sp.mass : key === 'power' ? sp.power * 100 + sp.hp / 10 : sp.hp;
  };
  let best = offers[0];
  for (const o of offers) if (score(o.part) > score(best.part)) best = o;
  return { threat, pick: best.uid, part: best.part, reason: key };
}
