/**
 * UNIT CODEX: all 27 parts (3 of them out-of-run unlocks), 3 chassis and 4 synergies.
 *
 * Origin labels are honest: Tripo generation metadata is printed only for an
 * entry that is `tripo`, `ready` and carries a `tripoMeta` record. Everything
 * else is labelled as procedural toy geometry and shows no generation data.
 */

import manifestJson from '../../assets/manifest.json';
import { codexCounts, type CodexProgress } from '@core/achievements';
import { CHASSIS_IDS, PART_IDS, SYNERGY_IDS } from '@core/clashTypes';
import type { AssetEntry, ManifestV2 } from '@core/contracts';
import { formatMessage, MESSAGES, type Locale } from '@core/i18n';
import { threatOfPart } from '@core/guidance';
import { CHASSIS_SPECS, PART_SPECS } from '@core/parts';
import { UNLOCK_RULES, isUnlockablePart } from '@core/postgame';
import type { PartId } from '@core/clashTypes';

/** How a still-locked out-of-run part is unlocked (`unlockHow`), or null when it is available. */
export function lockLine(locale: Locale, id: PartId, unlocked: readonly PartId[] | undefined): string | null {
  if (!unlocked || !isUnlockablePart(id) || unlocked.includes(id)) return null;
  const rule = UNLOCK_RULES[id];
  const how = MESSAGES[locale].postgame.unlockHow[rule.kind];
  return rule.kind === 'overloadClear' ? formatMessage(how, { n: rule.level }) : how;
}
import { actionOf, ensureStyles, esc, type HostElement } from './uiKit';

export const DEFAULT_MANIFEST = manifestJson as unknown as ManifestV2;

/**
 * The first line of a part entry: what it is mainly for, plus one direction to play against it.
 * A part that stands for one of the four trick classes quotes that class's shared counter line,
 * so the codex and the repair diagnosis never tell the player two different things.
 */
export function counterLine(locale: Locale, id: PartId): string {
  const t = MESSAGES[locale].codex;
  const cls = threatOfPart(id);
  const counter = cls === 'plain' ? undefined : MESSAGES[locale].threat.counter[cls];
  return `${t.usePrefix}${t.partUse[id]} · ${t.counterPrefix}${counter ?? t.partCounter[id] ?? ''}`;
}

export function isTripoVerified(entry: AssetEntry | undefined): entry is AssetEntry & { tripoMeta: NonNullable<AssetEntry['tripoMeta']> } {
  return !!entry && entry.assetOrigin === 'tripo' && entry.status === 'ready' && entry.tripoMeta != null;
}

function originMarkup(locale: Locale, entry: AssetEntry | undefined): string {
  const t = MESSAGES[locale].codex;
  if (!isTripoVerified(entry)) {
    return `<span class="pb-origin pb-origin--procedural" data-origin="procedural">${esc(t.proceduralTag)}</span>`;
  }
  const m = entry.tripoMeta;
  const rows: Array<[string, string]> = [
    [t.modelVersion, m.modelVersion],
    [t.prompt, m.prompt],
    [t.tris, String(m.tris)],
    [t.genSeconds, `${m.genSeconds}${MESSAGES[locale].units.seconds}`],
  ];
  if (entry.sizeBytes != null) rows.push([t.sizeBytes, `${(entry.sizeBytes / 1024).toFixed(1)} KB`]);
  return (
    `<span class="pb-origin pb-origin--tripo" data-origin="tripo">${esc(t.tripoTag)}</span>` +
    `<div class="pb-meta">${rows.map(([k, v]) => `<span>${esc(k)}</span><span>${esc(v)}</span>`).join('')}</div>`
  );
}

export function renderCodexBody(locale: Locale, manifest: ManifestV2 = DEFAULT_MANIFEST, progress?: CodexProgress, unlocked?: readonly PartId[]): string {
  const M = MESSAGES[locale];
  const byId = new Map(manifest.assets.map((a) => [a.id, a] as const));
  const parts = PART_IDS.map((id) => {
    const spec = PART_SPECS[id];
    const text = M.parts[id];
    const used = progress ? progress.usedPartIds.includes(id) : true;
    const gold = progress ? progress.goldStarPartIds.includes(id) : false;
    const state = progress ? ` data-logged="${used ? 'yes' : 'no'}"${gold ? ' data-gold="yes"' : ''}` : '';
    const lock = lockLine(locale, id, unlocked);
    const cls = `pb-entry${progress && !used ? ' pb-entry--unlogged' : ''}${gold ? ' pb-entry--gold' : ''}${lock ? ' pb-entry--locked' : ''}`;
    const tag =
      progress && (gold || !used)
        ? `<span class="pb-origin ${gold ? 'pb-origin--gold' : 'pb-origin--unlogged'}">${esc(gold ? M.codex.goldTag : M.codex.unlogged)}</span>`
        : '';
    return (
      `<div class="${cls}" data-part="${id}"${state}${lock ? ' data-locked="yes"' : ''}>` +
      `<span class="pb-entry__name">${esc(text.name)}</span>` +
      (lock ? `<span class="pb-lock">🔒 ${esc(M.postgame.lockedTag)} · ${esc(lock)}</span>` : tag) +
      `<span class="pb-cx__counter" data-counter="${threatOfPart(id)}">${esc(counterLine(locale, id))}</span>` +
      `<span class="pb-note">${esc(M.rarity[spec.rarity])} · ${esc(M.family[spec.family])} · ${esc(M.slot[spec.slot])} · ${esc(M.synergy[spec.synergy].name)}</span>` +
      `<span>${esc(text.effect)}</span>` +
      `<span class="pb-note">${esc(M.star[2])}: ${esc(text.perk)}</span>` +
      `<span class="pb-note">${spec.mass}${esc(M.units.kg)} · ${spec.hp}${esc(M.units.hp)}</span>` +
      originMarkup(locale, byId.get(id)) +
      `</div>`
    );
  }).join('');
  const chassis = CHASSIS_IDS.map((id) => {
    const spec = CHASSIS_SPECS[id];
    const text = M.chassis[id];
    return (
      `<div class="pb-entry" data-chassis="${id}">` +
      `<span class="pb-entry__name">${esc(text.name)}</span>` +
      `<span>${esc(text.desc)}</span>` +
      `<span class="pb-note">${spec.mass}${esc(M.units.kg)} · ${spec.hp}${esc(M.units.hp)}</span>` +
      originMarkup(locale, byId.get(`chassis_${id}`)) +
      `</div>`
    );
  }).join('');
  const synergies = SYNERGY_IDS.map((id) => {
    const text = M.synergy[id];
    return (
      `<div class="pb-entry" data-synergy="${id}">` +
      `<span class="pb-entry__name">${esc(text.name)}</span>` +
      `<span>${esc(M.synergyTier.bonus)}: ${esc(text.bonus)}</span>` +
      `<span class="pb-note">${esc(M.synergyTier.perk)}: ${esc(text.perk)}</span>` +
      `</div>`
    );
  }).join('');
  const counts = progress ? codexCounts(progress) : null;
  const bar = counts
    ? `<div class="pb-note" data-role="codex-progress">${esc(formatMessage(M.codex.progressUsed, { n: counts.used, total: counts.total }))} · ${esc(formatMessage(M.codex.progressGold, { n: counts.gold, total: counts.total }))}</div>`
    : '';
  return (
    `<div class="pb-section">${esc(M.codex.title)} · ${formatMessage('{n}', { n: PART_IDS.length })}</div>${bar}<div class="pb-grid">${parts}</div>` +
    `<div class="pb-section">${esc(M.codex.chassisTitle)}</div><div class="pb-grid">${chassis}</div>` +
    `<div class="pb-section">${esc(M.codex.synergyTitle)}</div><div class="pb-grid">${synergies}</div>`
  );
}

export function renderCodexHtml(locale: Locale, manifest: ManifestV2 = DEFAULT_MANIFEST, progress?: CodexProgress, unlocked?: readonly PartId[]): string {
  const t = MESSAGES[locale].codex;
  return (
    `<div class="pb-modal__card" role="dialog" aria-modal="true" aria-label="${esc(t.title)}">` +
    `<div class="pb-modal__head"><div><div class="pb-modal__title">${esc(t.title)}</div><div class="pb-modal__sub">${esc(t.subtitle)}</div></div>` +
    `<button class="pb-btn" type="button" data-act="close">${esc(t.close)}</button></div>` +
    renderCodexBody(locale, manifest, progress, unlocked) +
    // provenance of the 3D models: a footnote for the curious, not the first thing a player reads
    `<div class="pb-note">${esc(t.originNote)}</div>` +
    `</div>`
  );
}

export interface CodexModal {
  open(): void;
  close(): void;
  isOpen(): boolean;
  setLocale(locale: Locale): void;
  readonly element: HostElement;
}

export interface CodexOptions {
  readonly locale: Locale;
  readonly manifest?: ManifestV2;
  readonly onClose?: () => void;
  /** Lighting progress; without it the codex shows no logged / unlogged state. */
  readonly getProgress?: () => CodexProgress;
  /** Out-of-run parts unlocked so far; the others show how to unlock them. Absent = no lock state. */
  readonly getUnlockedParts?: () => readonly PartId[];
}

export function createCodexModal(parent: HostElement, options: CodexOptions): CodexModal {
  ensureStyles(parent);
  const el = parent.ownerDocument.createElement('div');
  el.setAttribute('data-role', 'codex');
  const manifest = options.manifest ?? DEFAULT_MANIFEST;
  let locale = options.locale;
  let open = false;
  let lastHtml = '';
  const paint = (): void => {
    el.className = `pb-modal pb-modal--codex${open ? ' pb-modal--open' : ''}`;
    if (!open) return;
    const html = renderCodexHtml(locale, manifest, options.getProgress?.(), options.getUnlockedParts?.());
    if (html !== lastHtml) {
      lastHtml = html;
      el.innerHTML = html;
    }
  };
  const close = (): void => {
    if (!open) return;
    open = false;
    paint();
    options.onClose?.();
  };
  el.addEventListener('click', (ev: Event) => {
    const a = actionOf(ev);
    if (a?.act === 'close' || (!a && ev.target === el)) {
      ev.stopPropagation?.();
      close();
    }
  });
  parent.appendChild(el);
  paint();
  return {
    open() {
      open = true;
      paint();
    },
    close,
    isOpen: () => open,
    setLocale(next) {
      locale = next;
      paint();
    },
    element: el,
  };
}
