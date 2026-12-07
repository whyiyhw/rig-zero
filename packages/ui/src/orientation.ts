/**
 * Viewport shape for the HUD. The game is played upright (portrait) on phones; nothing is ever
 * rotated. A phone held on its side simply gets a short-landscape layout (`data-frame`), where the
 * battle result panel docks to the right so the knocked-out machine stays visible.
 */

export type FrameKind = 'portrait' | 'landscape-short' | 'landscape';

/** Short landscape: a phone on its side. */
export const SHORT_LANDSCAPE_MAX_H = 520;

export function frameOf(width: number, height: number): FrameKind {
  if (height >= width) return 'portrait';
  return height <= SHORT_LANDSCAPE_MAX_H ? 'landscape-short' : 'landscape';
}

/** Keeps `app.dataset.frame` in step with the viewport; calls `onChange` when the frame kind changes. */
export function watchFrame(app: HTMLElement, win: Window, onChange: (frame: FrameKind) => void): () => void {
  let current: FrameKind | null = null;
  const apply = (): void => {
    const next = frameOf(win.innerWidth, win.innerHeight);
    app.dataset.frame = next;
    if (next !== current) {
      const first = current === null;
      current = next;
      if (!first) onChange(next);
    }
  };
  win.addEventListener('resize', apply);
  win.addEventListener('orientationchange', apply);
  apply();
  return () => {
    win.removeEventListener('resize', apply);
    win.removeEventListener('orientationchange', apply);
  };
}
