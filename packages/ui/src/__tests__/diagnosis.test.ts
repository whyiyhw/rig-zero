/**
 * The repair bench's defeat diagnosis and the codex counter line, tested without a browser:
 * pure markup first (deterministic, bilingual, never naming a part), then the HUD's fold memory
 * driven by hand through the same tiny DOM stand-in the other UI tests use.
 */
import { describe, expect, it } from 'vitest';
import { MESSAGES, type Locale } from '@core/i18n';
import { PART_IDS, type PartId } from '@core/clashTypes';
import type { CertificateParams, HudState } from '@core/contracts';
import { makeBuild, OVERCLOCK_MIN, OVERCLOCK_YELLOW_MIN } from '@core/parts';
import { renderCertificateHtml } from '../certificateModal';
import { createBrawlerHud, renderRepairStrip, type HudBuildExtras, type HudViewExtras } from '../brawlerHud';
import { renderDefeatCause, renderDefeatDiagnosis } from '../postgamePanel';

const codes: Locale[] = ['zh', 'en'];
const light = makeBuild({ back: 'rocket' }, { chassis: 'feather' });
const foeLift = makeBuild({ front: 'spring', back: 'rocket' });
const foeWedge = makeBuild({ front: 'wedge', back: 'rocket' });

// ---------------------------------------------------------------- fake DOM
class FakeEl {
  tagName: string;
  className = '';
  innerHTML = '';
  textContent: string | null = '';
  style: Record<string, string> = {};
  children: FakeEl[] = [];
  attrs: Record<string, string> = {};
  listeners: Record<string, Array<(ev: unknown) => void>> = {};
  id = '';
  parent: FakeEl | null = null;
  constructor(public ownerDocument: FakeDoc, tag: string) {
    this.tagName = tag.toUpperCase();
  }
  appendChild(c: FakeEl): FakeEl {
    c.parent = this;
    this.children.push(c);
    return c;
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  addEventListener(type: string, fn: (ev: unknown) => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  fire(type: string, ev: unknown): void {
    for (const fn of this.listeners[type] ?? []) fn(ev);
  }
  contains(other: FakeEl): boolean {
    for (let n: FakeEl | null = other; n; n = n.parent) if (n === this) return true;
    return false;
  }
}
class FakeDoc {
  head = new FakeEl(this, 'head');
  activeElement: { tagName: string } | null = null;
  createElement(tag: string): FakeEl {
    return new FakeEl(this, tag);
  }
  getElementById(id: string): FakeEl | null {
    return this.head.children.find((c) => c.id === id) ?? null;
  }
  addEventListener(): void {
    /* the HUD's document-level pointerdown is a no-op here */
  }
  removeEventListener(): void {
    /* idempotent */
  }
}
function mount(): { el: HTMLElement } {
  const doc = new FakeDoc();
  return { el: new FakeEl(doc, 'div') as unknown as HTMLElement };
}
function click(from: FakeEl, act: string, arg = ''): void {
  let stopped = false;
  const ev = {
    target: { closest: () => ({ dataset: { act, arg } }), classList: { contains: () => false } },
    stopPropagation: () => {
      stopped = true;
    },
  };
  for (let n: FakeEl | null = from; n && !stopped; n = n.parent) n.fire('click', ev);
}
const flat = (n: FakeEl): FakeEl[] => [n, ...n.children.flatMap(flat)];
const html = (root: FakeEl): string => flat(root).map((c) => c.innerHTML).join('');

const repairState = (over: Partial<HudState & HudViewExtras & HudBuildExtras> = {}): HudState & HudViewExtras & HudBuildExtras => ({
  phase: 'repair',
  round: 2,
  roundStatus: ['won', 'pending', 'pending', 'pending', 'pending', 'pending'],
  integrity: 1,
  integrityMax: 2,
  muted: false,
  vsLabel: null,
  opponent: '@FOE',
  intel: { name: '@FOE', build: foeLift, bounty: false, weakness: ['oil'], family: null },
  bountyChosen: false,
  synergies: [],
  banner: null,
  certificate: null,
  hint: null,
  consoleHeight: 120,
  locale: 'zh',
  defeatReason: 'out_of_bounds',
  loadout: light.loadout,
  stars: light.stars,
  chassis: light.chassis,
  overclock: OVERCLOCK_MIN,
  knobVisible: true,
  runId: 1,
  ...over,
});

const cert = (over: Partial<CertificateParams> = {}): CertificateParams => ({
  passed: false,
  chassis: 'feather',
  loadout: { back: 'rocket' },
  stars: {},
  overclock: 1.2,
  serial: 'RIG0-000001',
  vsCode: 'V2AAAAAAAAAAAAAAAA',
  link: 'https://example.test/?vs=V2',
  photo: '',
  maxJoules: 100,
  totalJoules: 300,
  roundStatus: ['won', 'failed', 'pending', 'pending', 'pending', 'pending'],
  integrityLeft: 0,
  defeatReason: 'core_destroyed',
  scrappedBy: '@FOE',
  locale: 'zh',
  ...over,
});

describe('repair bench: the whole diagnosis first, then one quiet line', () => {
  it('the first visit names the verdict event, one trade-off and one line of background', () => {
    const out = renderRepairStrip(repairState(), 'zh', false);
    const R = MESSAGES.zh.repair;
    expect(out).toContain('data-role="diagnosis-cause"');
    expect(out).toContain('data-role="diagnosis-tip"');
    expect(out).toContain('data-role="diagnosis-bg"');
    expect(out).toContain(R.cause.rail);
    // a spring flings whatever the masses: an ordinary shove-off, ballast is the lever
    expect(out).toContain(R.axis.ballast.tip);
    expect(out).toContain(R.axis.ballast.cost);
    // the threat is a line of background, never the stated cause
    expect(out).toContain(MESSAGES.zh.threat.name.lift);
    expect(out).toContain(R.detailClose);
    expect(out).toContain('data-act="diagCollapse"');
    // the old flat advice table is gone: one text, one place
    expect(out).not.toContain(R.why.replace('{reason}', ''));
  });

  it('a folded visit keeps one weak line and offers the details back', () => {
    const out = renderRepairStrip(repairState(), 'zh', true);
    const R = MESSAGES.zh.repair;
    expect(out).toContain('data-role="diagnosis-hint"');
    expect(out).toContain(MESSAGES.zh.repair.cause.rail);
    expect(out).toContain(R.detailOpen);
    expect(out).toContain('data-act="diagExpand"');
    // the trade-off sentence is folded away, not repeated
    expect(out).not.toContain('data-role="diagnosis-tip"');
  });

  it('names the machine-side lever: shoved off by a wedge, shed weight - never "add kilos"', () => {
    const heavy = repairState({
      loadout: { front: 'anvil', core: 'magnet' },
      chassis: 'crawler',
      intel: { name: '@FOE', build: foeWedge, bounty: false, weakness: [], family: null },
    });
    const out = renderRepairStrip(heavy, 'zh', false);
    expect(out).toContain('data-axis="lighter"');
    expect(out).toContain(MESSAGES.zh.repair.axis.lighter.tip);
    expect(out).not.toContain(MESSAGES.zh.repair.axis.ballast.tip);
  });

  it('carries the knob note only when the knob is already hot', () => {
    expect(renderRepairStrip(repairState(), 'zh', false)).not.toContain(MESSAGES.zh.repair.hotNote);
    const hot = renderRepairStrip(repairState({ overclock: OVERCLOCK_YELLOW_MIN }), 'zh', false);
    expect(hot).toContain(MESSAGES.zh.repair.hotNote);
    // still the same single background line: the strip is budgeted for three
    expect(hot.match(/data-role="diagnosis-bg"/g)).toHaveLength(1);
  });

  it('with no verdict to read there is only the bench header', () => {
    const out = renderRepairStrip(repairState({ defeatReason: null }), 'zh', false);
    expect(out).toContain(MESSAGES.zh.repair.title);
    expect(out).not.toContain('data-role="diagnosis-cause"');
    expect(out).not.toContain('data-act="diag');
  });
});

describe('bilingual, weighed wording, no part names', () => {
  it('says the same thing in both languages', () => {
    for (const code of codes) {
      const out = renderDefeatDiagnosis({ reason: 'core_destroyed', build: light, enemy: foeLift }, code);
      const R = MESSAGES[code].repair;
      expect(out).toContain(R.cause.durability);
      expect(out).toContain(R.axis.hp.tip);
      expect(out, code).toContain(R.axis.hp.cost);
      expect(out).toContain(MESSAGES[code].threat.counter.lift);
    }
  });

  it('never names a specific part, and never promises a win', () => {
    const parts = [...PART_IDS];
    for (const code of codes) {
      for (const reason of ['out_of_bounds', 'core_destroyed', 'mutual_destruction', 'timeout'] as const) {
        const out = renderDefeatCause(
          { reason, cause: 'rail', axis: 'ballast', threat: 'lift', hot: false },
          code,
        );
        for (const id of parts) expect(out, `${code}/${reason}: ${id}`).not.toContain(MESSAGES[code].parts[id as PartId].name);
      }
      // weighed wording: "try ..., but it costs ..." - not an order ("must", "use", "will win")
      const tip = renderDefeatDiagnosis({ reason: 'timeout', build: light, enemy: null }, code);
      expect(tip).not.toMatch(/\bmust\b|必装|必胜|guaranteed/i);
    }
  });

  it('is deterministic for the same input (same seed, same page)', () => {
    const a = renderDefeatDiagnosis({ reason: 'out_of_bounds', build: light, enemy: foeLift }, 'zh');
    const b = renderDefeatDiagnosis({ reason: 'out_of_bounds', build: light, enemy: foeLift }, 'zh');
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(0);
  });
});

describe('settlement page: the scrap certificate repeats the cause and the trade-off', () => {
  it('a scrapped run shows the diagnosis summary under the verdict; a cleared one does not', () => {
    const scrap = renderCertificateHtml(cert());
    expect(scrap).toContain('data-role="defeat-summary"');
    expect(scrap).toContain(MESSAGES.zh.repair.cause.durability);
    expect(scrap).toContain(MESSAGES.zh.repair.axis.hp.tip);
    const clear = renderCertificateHtml(cert({ passed: true, defeatReason: null }));
    expect(clear).not.toContain('data-role="defeat-summary"');
  });
  it('a timeout scrap says "the wall" only when the run ended on round 1, otherwise the durability verdict', () => {
    const late = renderCertificateHtml(cert({ defeatReason: 'timeout' }));
    expect(late).toContain(MESSAGES.zh.repair.cause.clock);
    expect(late).not.toContain(MESSAGES.zh.repair.cause.wall);
    const wall = renderCertificateHtml(cert({ defeatReason: 'timeout', roundStatus: ['failed', 'pending', 'pending', 'pending', 'pending', 'pending'] }));
    expect(wall).toContain(MESSAGES.zh.repair.cause.wall);
  });
  it('follows the certificate locale', () => {
    const en = renderCertificateHtml(cert({ locale: 'en' }));
    expect(en).toContain(MESSAGES.en.repair.cause.durability);
    expect(en).not.toContain(MESSAGES.zh.repair.cause.durability);
  });
});

describe('the HUD remembers the fold per run and per visit', () => {
  const quietStore = { get: () => ({ tour: true, tips: ['overclock', 'repair', 'bounty'] as const }), save: () => undefined, allowed: false };
  it('first bench of a run is whole, the next one folds, expanding sticks until the visit ends', () => {
    const { el } = mount();
    const hud = createBrawlerHud(el, { locale: 'zh', persistLocale: () => undefined, seen: quietStore });
    const root = hud.element as unknown as FakeEl;

    hud.render(repairState({ runId: 7 }));
    expect(html(root)).toContain('data-role="diagnosis-cause"');
    expect(html(root)).toContain('data-act="diagCollapse"');
    click(root, 'diagCollapse');
    expect(html(root)).toContain('data-role="diagnosis-hint"');
    click(root, 'diagExpand');
    expect(html(root)).toContain('data-role="diagnosis-cause"');
    expect(html(root)).not.toContain('data-role="diagnosis-hint"');

    // same run, next bench (a different round): folds by itself
    hud.render(repairState({ runId: 7, round: 3 }));
    expect(html(root)).toContain('data-role="diagnosis-hint"');
    expect(html(root)).not.toContain('data-role="diagnosis-tip"');
    // a repaint of the same visit keeps the player's choice
    click(root, 'diagExpand');
    hud.render(repairState({ runId: 7, round: 3, integrity: 1 }));
    expect(html(root)).toContain('data-role="diagnosis-tip"');

    // a new run starts whole again
    hud.render(repairState({ runId: 8 }));
    expect(html(root)).toContain('data-role="diagnosis-tip"');
    expect(html(root)).toContain('data-act="diagCollapse"');
  });
});
