/**
 * Part info card + opponent preview markup. Pure string builders: the numbers come
 * from `partInfoOf` (core), every word from `MESSAGES[locale]`.
 */
import type { PartId, StarLevel, MachineBuild } from '@core/clashTypes';
import { MESSAGES, type Locale } from '@core/i18n';
import { installedParts, partInfoOf } from '@core/parts';
import { esc } from './uiKit';

const RARITY_CLASS = { C: 'c', R: 'r', E: 'e', L: 'l' } as const;

function stat(label: string, value: string): string {
  return `<div class="pb-stat"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
}

/** The body shared by the floating card and the opponent rows. */
export function renderPartBody(id: PartId, star: StarLevel, locale: Locale): string {
  const M = MESSAGES[locale];
  const info = partInfoOf(id, star);
  const t = M.parts[id];
  const stats =
    stat(M.info.mass, `${info.mass}${M.units.kg}`) +
    stat(M.info.hp, `${info.hp}`) +
    stat(M.info.thrust, info.thrust > 0 ? `${info.thrust}${M.units.newtons}` : '-') +
    stat(M.info.power, `×${info.power}`);
  const syn = M.synergy[info.synergy];
  return (
    `<dl class="pb-stats">${stats}</dl>` +
    `<p class="pb-info__effect">${esc(t.effect)}</p>` +
    `<p class="pb-info__perk${star >= 3 ? ' pb-info__perk--on' : ''}">${esc(M.info.perk)} · ${esc(t.perk)}</p>` +
    `<p class="pb-info__syn">${esc(syn.name)} · ${esc(M.family[info.family])} · ${esc(M.info.slot)} ${esc(M.slot[info.slot])}</p>`
  );
}

export function renderPartCard(id: PartId, star: StarLevel, locale: Locale): string {
  const M = MESSAGES[locale];
  const info = partInfoOf(id, star);
  return (
    `<div class="pb-info__card" role="dialog" aria-label="${esc(M.parts[id].name)}" data-part="${id}" data-star="${star}">` +
    `<div class="pb-info__head"><span class="pb-rarity pb-rarity--${RARITY_CLASS[info.rarity]}">${esc(M.rarity[info.rarity])}</span>` +
    `<strong class="pb-info__name">${esc(M.parts[id].name)} ${esc(M.star[star - 1])}</strong>` +
    `<button class="pb-btn pb-btn--icon" type="button" data-act="closeInfo" aria-label="${esc(M.info.close)}">✕</button></div>` +
    renderPartBody(id, star, locale) +
    `</div>`
  );
}

export function renderOpponentCard(name: string, build: MachineBuild, locale: Locale): string {
  const M = MESSAGES[locale];
  const rows = installedParts(build)
    .map((p) => {
      const info = partInfoOf(p.id, p.star);
      return (
        `<div class="pb-entry pb-foe-part" data-part="${p.id}"><div class="pb-info__head"><span class="pb-rarity pb-rarity--${RARITY_CLASS[info.rarity]}">${esc(M.rarity[info.rarity])}</span>` +
        `<strong class="pb-entry__name">${esc(M.parts[p.id].name)} ${esc(M.star[p.star - 1])}</strong></div>` +
        renderPartBody(p.id, p.star, locale) +
        `</div>`
      );
    })
    .join('');
  return (
    `<div class="pb-modal__card" role="dialog" aria-modal="true">` +
    `<div class="pb-modal__head"><div class="pb-modal__title">${esc(M.info.opponentTitle)} · ${esc(name)}</div>` +
    `<button class="pb-btn" type="button" data-act="closeOverlay">${esc(M.codex.close)}</button></div>` +
    `<div class="pb-note">${esc(M.chassis[build.chassis].name)} · ${esc(M.chassis[build.chassis].desc)} · ${esc(M.info.opponentOc)} ×${build.overclock.toFixed(2)}</div>` +
    `<div class="pb-grid">${rows}</div></div>`
  );
}
