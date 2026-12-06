import * as THREE from 'three';
import { REEL_SLOTS, SLOT_COUNT, TARGET_SLOT } from '@core/types';

/** 5x7 dot-matrix bitmaps for crisp Teenage Engineering LED drum glyphs */
const GLYPH_BITMAPS: Record<string, readonly string[]> = {
  zero: [
    '.###.',
    '##.##',
    '##.##',
    '##.##',
    '##.##',
    '##.##',
    '.###.',
  ],
  gear: [
    '..#..',
    '#.###',
    '.#.#.',
    '##.##',
    '.#.#.',
    '###.#',
    '..#..',
  ],
  cross: [
    '#...#',
    '.#.#.',
    '..#..',
    '..#..',
    '..#..',
    '.#.#.',
    '#...#',
  ],
  bar: [
    '.....',
    '.....',
    '.....',
    '#####',
    '.....',
    '.....',
    '.....',
  ],
};

/**
 * Generates a high-contrast 256x1024 LED dot-matrix drum strip texture (8 slots wrapped vertically).
 */
export function createDrumStripTexture(): THREE.CanvasTexture {
  const width = 256;
  const slotHeight = 128;
  const height = slotHeight * SLOT_COUNT;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#141518';
  ctx.fillRect(0, 0, width, height);

  for (let s = 0; s < SLOT_COUNT; s++) {
    const slot = REEL_SLOTS[s];
    const y0 = s * slotHeight;

    // Subtle slot divider & dark LED matrix bed
    ctx.fillStyle = '#1b1d21';
    ctx.fillRect(8, y0 + 6, width - 16, slotHeight - 12);
    ctx.strokeStyle = '#2d3036';
    ctx.lineWidth = 2;
    ctx.strokeRect(8, y0 + 6, width - 16, slotHeight - 12);

    const bitmap = GLYPH_BITMAPS[slot.kind] ?? GLYPH_BITMAPS.bar;
    const cols = 5;
    const rows = 7;
    const dotStepX = 24;
    const dotStepY = 14;
    const startX = (width - (cols - 1) * dotStepX) * 0.5;
    const startY = y0 + (slotHeight - (rows - 1) * dotStepY) * 0.5;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lit = bitmap[r][c] === '#';
        const cx = startX + c * dotStepX;
        const cy = startY + r * dotStepY;

        ctx.beginPath();
        ctx.arc(cx, cy, lit ? 6.2 : 4.2, 0, Math.PI * 2);
        if (lit) {
          if (slot.index === TARGET_SLOT) {
            ctx.fillStyle = '#22e568';
            ctx.shadowColor = '#22e568';
            ctx.shadowBlur = 14;
          } else if (slot.kind === 'gear') {
            ctx.fillStyle = '#ff6b2b';
            ctx.shadowColor = '#ff5a1f';
            ctx.shadowBlur = 8;
          } else if (slot.kind === 'cross') {
            ctx.fillStyle = '#ff3838';
            ctx.shadowColor = '#ff2e2e';
            ctx.shadowBlur = 8;
          } else {
            ctx.fillStyle = '#686d78';
            ctx.shadowBlur = 0;
          }
        } else {
          ctx.fillStyle = '#24272c';
          ctx.shadowBlur = 0;
        }
        ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export interface LedProbScreen {
  readonly texture: THREE.CanvasTexture;
  update(dist: readonly number[], highlightWin?: boolean): void;
}

/**
 * 256x128 crisp dot-matrix LED probability bar graph per reel (dirty-flag uploaded on change only).
 */
export function createLedProbScreen(): LedProbScreen {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let lastSignature = '';

  const update = (dist: readonly number[], highlightWin = false): void => {
    const sig = `${highlightWin ? 1 : 0}:${dist.map((v) => Math.round(v * 200)).join(',')}`;
    if (sig === lastSignature) return;
    lastSignature = sig;

    ctx.fillStyle = '#121316';
    ctx.fillRect(0, 0, width, height);

    // Subtle bezel
    ctx.strokeStyle = highlightWin ? '#22e568' : '#2e3138';
    ctx.lineWidth = highlightWin ? 5 : 3;
    ctx.strokeRect(3, 3, width - 6, height - 6);

    // Reorder slots so TARGET_SLOT (0) sits right in the center column (col 3) for visual bell-curve readability
    // Order: [5, 6, 7, 0, 1, 2, 3, 4]
    const order = [5, 6, 7, 0, 1, 2, 3, 4];
    const rows = 6;
    const cols = 8;
    const padX = 22;
    const padTop = 32;
    const padBot = 16;
    const stepX = (width - padX * 2) / (cols - 1);
    const stepY = (height - padTop - padBot) / (rows - 1);

    // Top probability percentage readout for target ZERO
    const targetPct = Math.round((dist[TARGET_SLOT] ?? 0) * 100);
    ctx.font = 'bold 20px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = targetPct >= 45 ? '#22e568' : targetPct >= 25 ? '#ffd000' : '#ff4040';
    ctx.fillText(`${targetPct}%`, width * 0.5, 22);

    for (let c = 0; c < cols; c++) {
      const slotIdx = order[c];
      const p = dist[slotIdx] ?? 0;
      const litRows = Math.min(rows, Math.max(p > 0.04 ? 1 : 0, Math.round((p / 0.85) * rows)));
      const isTarget = slotIdx === TARGET_SLOT;

      for (let r = 0; r < rows; r++) {
        const fromBottom = rows - 1 - r;
        const lit = fromBottom < litRows;
        const cx = padX + c * stepX;
        const cy = padTop + r * stepY;

        ctx.beginPath();
        ctx.arc(cx, cy, lit ? 5.2 : 3.6, 0, Math.PI * 2);
        if (lit) {
          if (isTarget) {
            ctx.fillStyle = '#22e568';
            ctx.shadowColor = '#22e568';
            ctx.shadowBlur = 10;
          } else {
            ctx.fillStyle = '#ff3838';
            ctx.shadowColor = '#ff2e2e';
            ctx.shadowBlur = 6;
          }
        } else {
          ctx.fillStyle = isTarget ? '#1c2b22' : '#25282e';
          ctx.shadowBlur = 0;
        }
        ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
    texture.needsUpdate = true;
  };

  update([0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125], false);
  return { texture, update };
}
