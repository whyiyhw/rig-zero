/**
 * UNIT CODEX counter hint: every part entry leads with its role plus one direction to play against
 * it, and the four trick classes each carry one shared "what this trick fears" line - the same line
 * the repair diagnosis quotes, so the two screens never tell the player two different things.
 */
import { describe, expect, it } from 'vitest';
import { formatMessage, MESSAGES, type Locale } from '@core/i18n';
import { PART_IDS, type PartId } from '@core/clashTypes';
import { THREAT_CLASSES, threatOfPart, threatClassOf } from '@core/guidance';
import { counterLine, renderCodexBody } from '../codexModal';

const codes: Locale[] = ['zh', 'en'];
const parts = PART_IDS as readonly PartId[];

describe('codex counter line', () => {
  it('gives every one of the 27 parts a role and one counter direction, in both languages', () => {
    for (const code of codes) {
      const C = MESSAGES[code].codex;
      for (const id of parts) {
        const line = counterLine(code, id);
        expect(line, `${code}/${id}`).toContain(C.usePrefix);
        expect(line, `${code}/${id}`).toContain(C.partUse[id]);
        expect(line, `${code}/${id}`).toContain(C.counterPrefix);
        expect(line.length, `${code}/${id}`).toBeGreaterThan(C.usePrefix.length + C.partUse[id].length + C.counterPrefix.length);
      }
    }
    expect(parts).toHaveLength(27);
  });

  it('a part of a trick class quotes that class line; every other part has its own', () => {
    for (const code of codes) {
      const C = MESSAGES[code].codex;
      for (const id of parts) {
        const cls = threatOfPart(id);
        const line = counterLine(code, id);
        if (cls === 'plain') {
          expect(C.partCounter[id], `${code}/${id} needs its own counter line`).toBeTruthy();
          expect(line).toContain(C.partCounter[id]!);
        } else {
          expect(line, `${code}/${id}`).toContain(MESSAGES[code].threat.counter[cls]);
        }
      }
    }
  });

  it('the four trick classes each carry a name and one "what it fears" line', () => {
    for (const code of codes) {
      for (const cls of THREAT_CLASSES) {
        expect(MESSAGES[code].threat.name[cls].length).toBeGreaterThan(0);
        expect(MESSAGES[code].threat.counter[cls].length).toBeGreaterThan(0);
        expect(threatClassOf(cls)).toBe(cls);
      }
    }
    // the class lines are all distinct: four tricks, four different answers
    for (const code of codes) {
      const lines = THREAT_CLASSES.map((c) => MESSAGES[code].threat.counter[c]);
      expect(new Set(lines).size).toBe(lines.length);
    }
  });

  it('the diagnosis background quotes the very same class line the codex shows', () => {
    for (const code of codes) {
      const R = MESSAGES[code].repair;
      for (const cls of THREAT_CLASSES) {
        const line = MESSAGES[code].threat.counter[cls];
        // `speed` is the whole machine running hot, so no single part can stand for it: only the
        // diagnosis (which reads a build) can quote that line.
        const sample = parts.find((id) => threatOfPart(id) === cls);
        if (sample) expect(counterLine(code, sample), `${code}/${cls}`).toContain(line);
        expect(formatMessage(R.background, { name: MESSAGES[code].threat.name[cls], counter: line }), `${code}/${cls}`).toContain(line);
      }
    }
  });
});

describe('the codex body carries the counter row', () => {
  it('every part entry shows the counter line it was given, tagged with its class', () => {
    for (const code of codes) {
      const body = renderCodexBody(code);
      for (const id of parts) {
        const cls = threatOfPart(id);
        expect(body, `${code}/${id}`).toContain(`data-counter="${cls}"`);
        expect(body, `${code}/${id}`).toContain(MESSAGES[code].codex.partUse[id]);
      }
    }
  });

  it('the row sits between the entry name and the rarity line (the first line of the entry)', () => {
    const body = renderCodexBody('zh');
    const entry = body.slice(body.indexOf('data-part="rocket"'));
    const name = entry.indexOf('pb-entry__name');
    const counter = entry.indexOf('pb-cx__counter');
    const rarity = entry.indexOf('pb-note');
    expect(name).toBeGreaterThanOrEqual(0);
    expect(counter).toBeGreaterThan(name);
    expect(counter).toBeLessThan(rarity);
  });

  it('is bilingual: the English codex says the English line, never a Chinese one', () => {
    const en = renderCodexBody('en');
    const zh = renderCodexBody('zh');
    expect(en).toContain(MESSAGES.en.codex.partUse.rocket);
    expect(en).not.toContain(MESSAGES.zh.codex.partUse.rocket);
    expect(zh).toContain(MESSAGES.zh.codex.partUse.rocket);
    // no hard-coded label either: both prefixes come from the dictionary
    expect(en).toContain(MESSAGES.en.codex.counterPrefix);
  });

  it('escapes the dictionary into markup rather than trusting it raw', () => {
    for (const code of codes) {
      const C = MESSAGES[code].codex;
      for (const id of parts) {
        expect(counterLine(code, id)).not.toContain('<');
      }
      expect(C.counterPrefix).not.toContain('<');
    }
  });
});
