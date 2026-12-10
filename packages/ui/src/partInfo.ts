/**
 * Part info card + opponent preview markup. Pure string builders: the numbers come
 * from `partInfoOf` (core), every word from `MESSAGES[locale]`.
 */
import type { PartId, StarLevel, MachineBuild } from '@core/clashTypes';
import { MESSAGES, formatMessage, type Locale } from '@core/i18n';
import { threatClassOf, threatOf, type InstallPreview } from '@core/guidance';
import { weaknessTagsOf } from '@core/synergy';
import { installedParts, massOfBuild, partInfoOf } from '@core/parts';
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

/**
 * The opponent sheet's headline, before any table: how this machine wins (its one trick, the same
 * line the round-2 briefing uses), what that trick fears (the same line the diagnosis and the field
 * notes use), and its weakness badges spelled out.
 */
export function renderFoeHow(build: MachineBuild, locale: Locale, mine: MachineBuild | null = null): string {
  const M = MESSAGES[locale];
  const L = M.learn;
  const threat = threatOf(build);
  const cls = threatClassOf(threat);
  const how = cls
    ? formatMessage(L.foeTrick, { name: M.threat.name[cls], what: M.brief.threat[threat] })
    : formatMessage(L.foePlain, { what: M.brief.threat.plain });
  const beat = cls ? formatMessage(L.foeBeat, { counter: M.threat.counter[cls] }) : L.foePlainBeat;
  const weak = weaknessTagsOf(build);
  return (
    `<div class="pb-foe-how" data-role="foe-how" data-threat="${threat}">` +
    `<div class="pb-foe-how__trick">${esc(how)}</div>` +
    `<div class="pb-foe-how__beat">${esc(beat)}</div>` +
    (weak.length > 0
      ? `<div class="pb-foe-how__weak">${esc(formatMessage(L.foeWeak, { list: weak.map((w) => M.bounty.weakness[w]).join(M.strategy.listSep) }))}</div>`
      : '') +
    (mine ? `<div class="pb-foe-how__weak" data-role="foe-weight">${esc(formatMessage(L.foeWeight, { me: kg(massOfBuild(mine)), foe: kg(massOfBuild(build)) }))}</div>` : '') +
    `</div>`
  );
}

const kg = (n: number): string => String(Math.round(n * 10) / 10);

/** Targeted opponent line (v0.4): the closed intent label and who picked it, from i18n only. */
export function renderCounterLine(ai: { readonly provider?: string; readonly mode?: string; readonly intentKey?: string } | null | undefined, locale: Locale): string {
  if (!ai || ai.mode !== 'counter') return '';
  const D = MESSAGES[locale].difficulty;
  const key = ai.intentKey as keyof typeof D.intent | undefined;
  if (!key || !(key in D.intent)) return '';
  const by = ai.provider === 'jev' ? D.byJev : D.bySim;
  return `<div class="pb-note pb-foe-intent" data-intent="${esc(key)}" data-by="${esc(ai.provider ?? '')}">🎯 ${esc(D.intent[key])} · ${esc(by)}</div>`;
}

export function renderOpponentCard(
  name: string,
  build: MachineBuild,
  locale: Locale,
  mine: MachineBuild | null = null,
  ai: { readonly provider?: string; readonly mode?: string; readonly intentKey?: string } | null = null,
): string {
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
    renderCounterLine(ai, locale) +
    renderFoeHow(build, locale, mine) +
    `<div class="pb-note">${esc(M.chassis[build.chassis].name)} · ${esc(M.chassis[build.chassis].desc)} · ${esc(M.info.opponentOc)} ×${build.overclock.toFixed(2)}</div>` +
    `<div class="pb-grid">${rows}</div></div>`
  );
}

export type PreviewCardData = InstallPreview;

const signed = (n: number): string => (n > 0 ? `+${n}` : `${n}`);

/** First-tap preview above the candidates: effect, target slot + weight + durability, deltas, Install. */
export function renderOfferPreview(p: PreviewCardData, locale: Locale): string {
  const M = MESSAGES[locale];
  const info = partInfoOf(p.part, p.toStar);
  const line2 =
    formatMessage(M.preview.target, { slot: M.slot[p.slot] }) + ' · ' + formatMessage(M.preview.stat, { mass: info.mass, hp: info.hp });
  let delta = '';
  if (p.kind === 'replace' && p.replaced) {
    delta = formatMessage(M.preview.replace, { name: M.parts[p.replaced].name }) + ' · ' + formatMessage(M.preview.delta, { mass: signed(p.massDelta), hp: signed(p.hpDelta) });
  } else if (p.kind === 'star') {
    delta = formatMessage(M.preview.star, { from: p.fromStar, to: p.toStar }) + ' · ' + formatMessage(M.preview.delta, { mass: signed(p.massDelta), hp: signed(p.hpDelta) });
  }
  return (
    `<div class="pb-info__card pb-info__card--offer" role="dialog" aria-label="${esc(M.parts[p.part].name)}" data-part="${p.part}" data-uid="${esc(p.uid)}" data-kind="${p.kind}">` +
    `<div class="pb-info__head"><span class="pb-rarity pb-rarity--${RARITY_CLASS[info.rarity]}">${esc(M.rarity[info.rarity])}</span>` +
    `<strong class="pb-info__name">${esc(M.parts[p.part].name)}</strong>` +
    `<button class="pb-btn pb-btn--icon" type="button" data-act="closePreview" aria-label="${esc(M.info.close)}">✕</button></div>` +
    `<p class="pb-info__effect">${esc(M.parts[p.part].effect)}</p>` +
    `<p class="pb-info__meta">${esc(line2)}</p>` +
    (delta ? `<p class="pb-info__delta">${esc(delta)}</p>` : '') +
    `<button class="pb-bar__go pb-info__go" type="button" data-act="confirmInstall" data-uid="${esc(p.uid)}">${esc(M.preview.install)}</button>` +
    `</div>`
  );
}
