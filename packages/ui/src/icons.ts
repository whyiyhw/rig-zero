/**
 * Unified cel-shaded industrial SVG icon kit (`#141416` bold ink outline + flat Toy colors),
 * derived from `gflow_generate_svg_layers` vector shapes so UI buttons match 3D Toon parts cleanly.
 */

export type IndustrialIconName =
  | 'wrench'
  | 'flag'
  | 'crosshair'
  | 'die'
  | 'undo'
  | 'trash'
  | 'hazard'
  | 'win'
  | 'loss';

const SVG_ATTR = 'class="rig-ico" viewBox="-115 -115 230 230" width="18" height="18" aria-hidden="true"';

const SHAPES: Readonly<Record<IndustrialIconName, string>> = {
  // Derived from gflow icon-wrench
  wrench:
    '<g transform="rotate(-45)">' +
    '<rect class="rig-ico__ink" fill="#2f6bff" x="-66" y="-22" width="132" height="44" rx="10"/>' +
    '<circle class="rig-ico__ink" fill="#2f6bff" cx="-74" cy="0" r="34"/>' +
    '<polygon class="rig-ico__ink-thin" fill="#ffffff" points="-74,-14 -62,-7 -62,7 -74,14 -86,7 -86,-7"/>' +
    '<path class="rig-ico__ink" fill="#2f6bff" d="M46,-24 C56,-38 74,-42 90,-34 L106,-24 L78,-12 L78,12 L106,24 L90,34 C74,42 56,38 46,24 Z"/>' +
    '<rect class="rig-ico__ink" fill="#ffd000" x="-32" y="-28" width="64" height="56" rx="10"/>' +
    '<line class="rig-ico__ink-thin" x1="-12" y1="-13" x2="-12" y2="13"/>' +
    '<line class="rig-ico__ink-thin" x1="0" y1="-13" x2="0" y2="13"/>' +
    '<line class="rig-ico__ink-thin" x1="12" y1="-13" x2="12" y2="13"/>' +
    '</g>',

  // Derived from gflow icon-checkered-flag
  flag:
    '<g transform="translate(-10,4)">' +
    '<g transform="translate(-44,-68)">' +
    '<path class="rig-ico__ink" fill="#ffffff" d="M0,8 C26,-4 52,-4 78,8 C104,20 130,20 150,8 L150,96 C130,108 104,108 78,96 C52,84 26,84 0,96 Z"/>' +
    '<path fill="#141416" d="M0,8 C13,2 25,-1 37,-1 L37,29 C25,29 13,32 0,38 Z"/>' +
    '<path fill="#141416" d="M78,8 C91,14 103,17 115,17 L115,47 C103,47 91,44 78,38 Z"/>' +
    '<path fill="#141416" d="M37,29 C51,29 65,32 78,38 L78,68 C65,62 51,59 37,59 Z"/>' +
    '<path fill="#141416" d="M115,47 C128,47 139,44 150,38 L150,68 C139,74 128,77 115,77 Z"/>' +
    '<path fill="#141416" d="M0,68 C13,62 25,59 37,59 L37,89 C25,89 13,92 0,98 Z"/>' +
    '<path fill="#141416" d="M78,68 C91,74 103,77 115,77 L115,107 C103,107 91,104 78,98 Z"/>' +
    '<path class="rig-ico__ink" fill="none" d="M0,8 C26,-4 52,-4 78,8 C104,20 130,20 150,8 L150,96 C130,108 104,108 78,96 C52,84 26,84 0,96 Z"/>' +
    '</g>' +
    '<rect class="rig-ico__ink" fill="#ff5a1f" x="-64" y="-70" width="20" height="154" rx="7"/>' +
    '<circle class="rig-ico__ink" fill="#ffd000" cx="-54" cy="-78" r="15"/>' +
    '<rect class="rig-ico__ink" fill="#2f6bff" x="-76" y="72" width="44" height="18" rx="6"/>' +
    '</g>',

  // Derived from gflow icon-crosshair
  crosshair:
    '<circle class="rig-ico__ink" fill="#2f6bff" cx="0" cy="0" r="76"/>' +
    '<circle class="rig-ico__ink" fill="#ffffff" cx="0" cy="0" r="46"/>' +
    '<rect class="rig-ico__ink" fill="#ffd000" x="-13" y="-96" width="26" height="44" rx="6"/>' +
    '<rect class="rig-ico__ink" fill="#ffd000" x="-13" y="52" width="26" height="44" rx="6"/>' +
    '<rect class="rig-ico__ink" fill="#ffd000" x="-96" y="-13" width="44" height="26" rx="6"/>' +
    '<rect class="rig-ico__ink" fill="#ffd000" x="52" y="-13" width="44" height="26" rx="6"/>' +
    '<circle class="rig-ico__ink" fill="#ff5a1f" cx="0" cy="0" r="22"/>' +
    '<circle fill="#141416" cx="0" cy="0" r="6"/>',

  // Derived from gflow icon-hex-die
  die:
    '<polygon class="rig-ico__ink" fill="#ffd000" points="0,-90 78,-45 0,0 -78,-45"/>' +
    '<polygon class="rig-ico__ink" fill="#ff5a1f" points="-78,-45 0,0 0,90 -78,45"/>' +
    '<polygon class="rig-ico__ink" fill="#2f6bff" points="0,0 78,-45 78,45 0,90"/>' +
    '<ellipse fill="#141416" cx="0" cy="-45" rx="11" ry="7"/>' +
    '<circle fill="#141416" cx="-46" cy="4" r="9"/>' +
    '<circle fill="#141416" cx="-24" cy="44" r="9"/>' +
    '<circle fill="#141416" cx="38" cy="24" r="9"/>',

  // Derived from gflow icon-rewind-arrow
  undo:
    '<path class="rig-ico__ink" fill="#ff5a1f" d="M6,-64 L82,-64 C92,-64 96,-54 90,-46 L40,0 L90,46 C96,54 92,64 82,64 L6,64 L-54,8 C-60,3 -60,-3 -54,-8 Z"/>' +
    '<path class="rig-ico__ink" fill="#2f6bff" d="M-24,-64 L16,-64 C26,-64 30,-54 24,-46 L-26,0 L24,46 C30,54 26,64 16,64 L-24,64 L-84,8 C-90,3 -90,-3 -84,-8 Z"/>' +
    '<rect class="rig-ico__ink" fill="#ffd000" x="-100" y="-60" width="24" height="120" rx="8"/>',

  // Matching cel-shaded bin icon for Clear Rig
  trash:
    '<path class="rig-ico__ink" fill="#ededeb" d="M-54,-46 L54,-46 L44,78 C43,86 37,92 29,92 L-29,92 C-37,92 -43,86 -44,78 Z"/>' +
    '<rect class="rig-ico__ink" fill="#ff5a1f" x="-68" y="-66" width="136" height="24" rx="8"/>' +
    '<rect class="rig-ico__ink" fill="#ffd000" x="-26" y="-88" width="52" height="22" rx="7"/>' +
    '<line class="rig-ico__ink-thin" x1="-22" y1="-20" x2="-18" y2="62"/>' +
    '<line class="rig-ico__ink-thin" x1="0" y1="-20" x2="0" y2="62"/>' +
    '<line class="rig-ico__ink-thin" x1="22" y1="-20" x2="18" y2="62"/>',

  // Derived from gflow icon-hazard-triangle
  hazard:
    '<path class="rig-ico__ink" fill="#ffd000" d="M-12,-76 C-6,-86 6,-86 12,-76 L90,58 C96,68 90,80 78,80 L-78,80 C-90,80 -96,68 -90,58 Z"/>' +
    '<rect class="rig-ico__ink" fill="#ff5a1f" x="-12" y="-32" width="24" height="56" rx="10"/>' +
    '<circle class="rig-ico__ink" fill="#ff5a1f" cx="0" cy="48" r="13"/>',

  win:
    '<circle class="rig-ico__ink" fill="#22e568" cx="0" cy="0" r="82"/>' +
    '<path class="rig-ico__ink" fill="none" d="M-38,4 L-10,34 L44,-30"/>',

  loss:
    '<circle class="rig-ico__ink" fill="#ff5a1f" cx="0" cy="0" r="82"/>' +
    '<path class="rig-ico__ink" fill="none" d="M-34,-34 L34,34 M34,-34 L-34,34"/>',
};

export function renderIcon(name: IndustrialIconName, sizePx = 18): string {
  const attr = sizePx === 18 ? SVG_ATTR : SVG_ATTR.replace(/width="18" height="18"/, `width="${sizePx}" height="${sizePx}"`);
  return `<svg ${attr}>${SHAPES[name]}</svg>`;
}
