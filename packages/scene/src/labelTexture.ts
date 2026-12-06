import * as THREE from 'three';

export interface TextLabelStyle {
  readonly font?: string;
  readonly color?: string;
  readonly background?: string | null;
  readonly border?: string | null;
  readonly align?: CanvasTextAlign;
}

export interface TextLabel {
  readonly mesh: THREE.Mesh;
  /** Redraws the canvas only when the text changed. */
  setText(text: string): void;
  dispose(): void;
}

/** A flat plane carrying canvas text; every 3D nameplate and conveyor label is one of these. */
export function createTextLabel(
  worldW: number,
  worldH: number,
  canvasW: number,
  canvasH: number,
  style: TextLabelStyle = {},
): TextLabel {
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false });
  const geometry = new THREE.PlaneGeometry(worldW, worldH);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.raycast = () => {};
  let last = '\u0000';

  const setText = (text: string): void => {
    if (text === last || !ctx) return;
    last = text;
    ctx.clearRect(0, 0, canvasW, canvasH);
    if (style.background) {
      ctx.fillStyle = style.background;
      ctx.beginPath();
      ctx.roundRect(2, 2, canvasW - 4, canvasH - 4, canvasH * 0.22);
      ctx.fill();
    }
    if (style.border) {
      ctx.strokeStyle = style.border;
      ctx.lineWidth = Math.max(2, canvasH * 0.06);
      ctx.beginPath();
      ctx.roundRect(3, 3, canvasW - 6, canvasH - 6, canvasH * 0.22);
      ctx.stroke();
    }
    const px = Math.round(canvasH * 0.52);
    ctx.font = style.font ?? `bold ${px}px ui-sans-serif, system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = style.align ?? 'center';
    ctx.fillStyle = style.color ?? '#141416';
    // Shrink long strings (e.g. English names) instead of clipping them.
    let scale = 1;
    const w = ctx.measureText(text).width;
    const avail = canvasW * 0.9;
    if (w > avail) scale = avail / w;
    ctx.save();
    const cx = style.align === 'left' ? canvasW * 0.05 : style.align === 'right' ? canvasW * 0.95 : canvasW / 2;
    ctx.translate(cx, canvasH / 2 + 1);
    ctx.scale(scale, 1);
    ctx.fillText(text, 0, 0);
    ctx.restore();
    texture.needsUpdate = true;
  };

  return {
    mesh,
    setText,
    dispose() {
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
