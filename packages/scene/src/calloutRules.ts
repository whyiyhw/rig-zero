/**
 * Which part's name tag a clash event earns, and on which machine. Pure (no Three.js), so it can
 * be tested against real `createClash` runs.
 *
 * A tag always belongs to the machine that CARRIES the part. In the events, `car` is the carrier
 * for most of them, but for `stall` it is the stalled machine (the brake / microwave / hammer is the
 * other one's) and for `second_slam` it is the machine that was flung up (the spring or wedge that
 * did it is the other one's, remembered from the earlier `lift`).
 */
import type { ClashEvent, ClashSnapshot, PartId, Side, SlotId } from '@core/clashTypes';
import { SLOT_IDS } from '@core/clashTypes';

/** The part behind each hit audio tag. */
export const TAG_PART: Readonly<Record<string, PartId>> = {
  quack: 'duck_head',
  anvil: 'anvil',
  spring: 'spring',
  bomb: 'bomb',
  saw: 'buzzsaw',
  oil: 'oil_sprayer',
  thief: 'mag_thief',
  mirror: 'reflect_mirror',
  watch: 'chrono_watch',
  toast: 'toaster_eject',
  weld: 'mini_welder',
  hammer: 'inflatable_hammer',
  chicken: 'scream_chicken',
};

/** A part's own event beats the tag riding on a `hit`; our machine beats theirs. */
export const PRIORITY_DEDICATED = 2;
export const PRIORITY_RIDER = 1;
export const PRIORITY_OWN_BONUS = 0.5;

export interface CalloutPlan {
  readonly side: Side;
  readonly part: PartId;
  readonly priority: number;
}

export const otherSide = (side: Side): Side => (side === 'player' ? 'enemy' : 'player');

export function slotOfPart(snap: ClashSnapshot, side: Side, part: PartId): SlotId | null {
  const car = side === 'player' ? snap.player : snap.enemy;
  if (!car) return null;
  for (const slot of SLOT_IDS) if (car.parts[slot]?.id === part) return slot;
  return null;
}

export class CalloutPlanner {
  private lifted: Record<Side, { owner: Side; part: PartId } | null> = { player: null, enemy: null };

  reset(): void {
    this.lifted = { player: null, enemy: null };
  }

  /** Appends the tags `ev` earns to `out` (not cleared). */
  plan(ev: ClashEvent, snap: ClashSnapshot, out: CalloutPlan[]): void {
    const add = (side: Side, part: PartId, base: number): void => {
      out.push({ side, part, priority: base + (side === 'player' ? PRIORITY_OWN_BONUS : 0) });
    };
    const D = PRIORITY_DEDICATED;
    switch (ev.type) {
      case 'hit':
        for (const t of ev.tags) {
          const part = TAG_PART[t];
          if (!part) continue;
          const p = slotOfPart(snap, 'player', part) !== null;
          const e = slotOfPart(snap, 'enemy', part) !== null;
          const side: Side = p && e ? (ev.playerDealt >= ev.enemyDealt ? 'player' : 'enemy') : e ? 'enemy' : 'player';
          add(side, part, PRIORITY_RIDER);
        }
        break;
      case 'oil_spray':
        add(ev.car, 'oil_sprayer', D);
        break;
      case 'grapple':
        add(ev.car, 'suction_grapple', D);
        break;
      case 'magnet_yank':
        add(ev.car, 'magnet', D);
        break;
      case 'thief_steal':
        add(ev.car, 'mag_thief', D);
        break;
      case 'reflect':
        add(ev.car, 'reflect_mirror', D);
        break;
      case 'lift':
        this.lifted[ev.target] = { owner: ev.car, part: ev.part };
        add(ev.car, ev.part, D);
        break;
      case 'saw':
        add(ev.car, 'buzzsaw', D);
        break;
      case 'scream':
        add(ev.car, 'scream_chicken', D);
        break;
      case 'shrapnel':
        add(ev.car, ev.part, D);
        break;
      case 'cracker':
        add(ev.car, 'firework', D);
        break;
      case 'missile':
        add(ev.car, 'gas_canister', D);
        break;
      case 'stall':
        if (ev.cause === 'nitro' || ev.cause === 'overextend') add(otherSide(ev.car), 'nitro_brake', D);
        else if (ev.cause === 'microwave') add(otherSide(ev.car), 'microwave_core', D);
        else if (ev.cause === 'hammer') add(otherSide(ev.car), 'inflatable_hammer', D);
        break;
      case 'toast_block':
        add(ev.car, 'toaster_eject', D);
        break;
      case 'chrono_save':
        add(ev.car, 'chrono_watch', D);
        break;
      case 'weld_plate':
        add(ev.car, 'mini_welder', D);
        break;
      case 'second_slam': {
        const l = this.lifted[ev.car];
        if (l) add(l.owner, l.part, D);
        break;
      }
      case 'bomb_blast':
        add(ev.car, 'bomb', D);
        break;
      default:
        break;
    }
  }
}
