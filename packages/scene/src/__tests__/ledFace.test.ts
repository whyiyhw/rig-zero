import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CHASSIS_IDS, SLOT_IDS } from '@core/clashTypes';
import { SLOT_OFFSETS } from '@core/parts';
import { buildProceduralChassis } from '@assets/proceduralParts';
import { LedFace, expressionFor } from '../ledFace';

const calm = { destroyed: false, out: false, launched: false, y: 0, vy: 0, stun: 0, slipping: false, thrustNow: 0, vx: 0 };

describe('expressionFor', () => {
  it('charging is focused, idle at a standstill', () => {
    expect(expressionFor({ ...calm, thrustNow: 800, vx: 6 }, false)).toBe('focus');
    expect(expressionFor(calm, false)).toBe('idle');
  });
  it('launched or airborne is panic', () => {
    expect(expressionFor({ ...calm, launched: true }, false)).toBe('panic');
    expect(expressionFor({ ...calm, y: 1.4, thrustNow: 500, vx: 3 }, false)).toBe('panic');
  });
  it('a cut in thrust (stun) or slipping is dizzy', () => {
    expect(expressionFor({ ...calm, stun: 0.4 }, false)).toBe('dizzy');
    expect(expressionFor({ ...calm, slipping: true, thrustNow: 300, vx: 2 }, false)).toBe('dizzy');
  });
  it('winning is happy; out or destroyed is down and beats everything', () => {
    expect(expressionFor(calm, true)).toBe('happy');
    expect(expressionFor({ ...calm, out: true, launched: true }, true)).toBe('down');
    expect(expressionFor({ ...calm, destroyed: true, stun: 1 }, false)).toBe('down');
  });
});

describe('LedFace mounting', () => {
  const textures = new Proxy({}, { get: () => new THREE.Texture() }) as never;
  const geo = new THREE.PlaneGeometry(0.42, 0.21);

  for (const id of CHASSIS_IDS) {
    for (const sign of [1, -1] as const) {
      it(`${id} (${sign === 1 ? 'player' : 'mirrored enemy'}): on the camera-facing panel, clear of every slot ring`, () => {
        const host = new THREE.Group();
        const chassis = buildProceduralChassis(id);
        host.add(chassis);
        const face = new LedFace(geo, textures);
        face.mount(host, chassis, sign);
        const p = face.mesh.position;
        // outside the body on the camera side, facing out
        expect(Math.sign(p.z)).toBe(sign);
        expect(Math.abs(p.z)).toBeGreaterThan(0.25);
        expect(Math.abs(p.z)).toBeLessThan(1);
        expect(face.mesh.parent).toBe(host);
        expect(face.mesh.rotation.y).toBeCloseTo(sign === 1 ? 0 : Math.PI, 6);
        // the face rectangle never touches a slot ring (largest hover size)
        for (const slot of SLOT_IDS) {
          const [sx, sy] = SLOT_OFFSETS[slot];
          const r = 0.26 * 1.15 + 0.03;
          const cx = Math.min(Math.max(sx, p.x - 0.21), p.x + 0.21);
          const cy = Math.min(Math.max(sy, p.y - 0.105), p.y + 0.105);
          expect(Math.hypot(sx - cx, sy - cy)).toBeGreaterThan(r);
        }
      });
    }
  }

  it('re-mounting after a chassis swap keeps one face on the host', () => {
    const host = new THREE.Group();
    const face = new LedFace(geo, textures);
    for (const id of CHASSIS_IDS) {
      const chassis = buildProceduralChassis(id);
      host.add(chassis);
      face.mount(host, chassis, 1);
      host.remove(chassis);
    }
    expect(host.children.filter((c) => c.name === 'led_face')).toHaveLength(1);
  });
});
