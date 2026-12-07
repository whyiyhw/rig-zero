/**
 * Phone orientation for the two pages: the prep page is laid out for portrait, the battle page for
 * landscape (a portrait phone is width-bound, so the clash could never get big). On a touch device
 * whose viewport has the "wrong" shape for the current page, the whole app (canvas + HUD) is turned
 * a quarter with a CSS rotation; the player turns the phone to match. A viewport that already has
 * the right shape (auto-rotate on) is left alone. Desktop is never rotated.
 *
 * Every position the app hands out (test bridge, pointer input) goes through `toClient` /
 * `toLocal`, so a rotated page still talks in real client coordinates.
 */
import type { ScreenPoint } from '@core/contracts';

/** 0 = upright; 90 = content turned clockwise (portrait phone showing landscape); -90 = anticlockwise. */
export type Turn = 0 | 90 | -90;

export type FrameKind = 'portrait' | 'landscape-short' | 'landscape';

export interface OrientationState {
  readonly turn: Turn;
  /** Layout size of the app (before the rotation), CSS px. */
  readonly width: number;
  readonly height: number;
  readonly frame: FrameKind;
}

/** Short landscape: a phone on its side. The battle HUD docks its panels to the right edge. */
export const SHORT_LANDSCAPE_MAX_H = 520;

export function frameOf(width: number, height: number): FrameKind {
  if (height >= width) return 'portrait';
  return height <= SHORT_LANDSCAPE_MAX_H ? 'landscape-short' : 'landscape';
}

/**
 * Pure decision. `wantLandscape`: the battle page is showing. `angle`: screen.orientation.angle
 * (90 = phone turned anticlockwise, the usual landscape; 270 / -90 = clockwise).
 */
export function decideTurn(touch: boolean, wantLandscape: boolean, viewW: number, viewH: number, angle: number): Turn {
  if (!touch) return 0;
  const landscapeView = viewW > viewH;
  if (wantLandscape === landscapeView) return 0;
  // Portrait viewport, battle page: content turned clockwise, so the phone is turned anticlockwise
  // (the common landscape grip) to read it upright.
  if (wantLandscape) return 90;
  // Landscape viewport, prep page: turn the content so its top points at the phone's physical top.
  const a = ((angle % 360) + 360) % 360;
  return a === 270 ? 90 : -90;
}

export function stateFor(turn: Turn, viewW: number, viewH: number): OrientationState {
  const width = turn === 0 ? viewW : viewH;
  const height = turn === 0 ? viewH : viewW;
  return { turn, width, height, frame: frameOf(width, height) };
}

/** App (layout) px -> client px. */
export function localToClient(p: ScreenPoint, turn: Turn, viewW: number, viewH: number): ScreenPoint {
  if (turn === 90) return { x: viewW - p.y, y: p.x };
  if (turn === -90) return { x: p.y, y: viewH - p.x };
  return { x: p.x, y: p.y };
}

/** Client px -> app (layout) px. */
export function clientToLocal(p: ScreenPoint, turn: Turn, viewW: number, viewH: number): ScreenPoint {
  if (turn === 90) return { x: p.y, y: viewW - p.x };
  if (turn === -90) return { x: viewH - p.y, y: p.x };
  return { x: p.x, y: p.y };
}

export interface OrientationController {
  /** Re-evaluate for the page now showing. Returns true when the rotation changed. */
  update(wantLandscape: boolean): boolean;
  get(): OrientationState;
  toClient(p: ScreenPoint): ScreenPoint;
  toLocal(x: number, y: number): ScreenPoint;
  dispose(): void;
}

export function createOrientation(app: HTMLElement, win: Window, onChange: (s: OrientationState) => void): OrientationController {
  const touch = (): boolean => {
    try {
      if (win.matchMedia?.('(pointer: coarse)').matches) return true;
    } catch {
      // old engines
    }
    return (win.navigator?.maxTouchPoints ?? 0) > 0 && win.matchMedia?.('(hover: none)').matches === true;
  };
  const angle = (): number => {
    const so = win.screen?.orientation;
    if (so && typeof so.angle === 'number') return so.angle;
    const legacy = (win as unknown as { orientation?: number }).orientation;
    return typeof legacy === 'number' ? legacy : 0;
  };
  let want = false;
  let state: OrientationState = stateFor(0, win.innerWidth, win.innerHeight);

  const apply = (): boolean => {
    const vw = win.innerWidth;
    const vh = win.innerHeight;
    const turn = decideTurn(touch(), want, vw, vh, angle());
    const next = stateFor(turn, vw, vh);
    const changed = next.turn !== state.turn || next.width !== state.width || next.height !== state.height;
    state = next;
    const st = app.style;
    if (turn === 0) {
      st.position = '';
      st.top = '';
      st.left = '';
      st.width = '';
      st.height = '';
      st.transform = '';
      st.transformOrigin = '';
    } else {
      st.position = 'fixed';
      st.top = '0';
      st.left = '0';
      st.width = `${next.width}px`;
      st.height = `${next.height}px`;
      st.transformOrigin = '0 0';
      st.transform = turn === 90 ? `translate(${vw}px, 0) rotate(90deg)` : `translate(0, ${vh}px) rotate(-90deg)`;
    }
    app.dataset.turn = String(turn);
    app.dataset.frame = next.frame;
    if (changed) onChange(next);
    return changed;
  };

  const onResize = (): void => {
    apply();
  };
  win.addEventListener('resize', onResize);
  win.addEventListener('orientationchange', onResize);
  apply();

  return {
    update(wantLandscape) {
      want = wantLandscape;
      return apply();
    },
    get: () => state,
    toClient: (p) => localToClient(p, state.turn, win.innerWidth, win.innerHeight),
    toLocal: (x, y) => clientToLocal({ x, y }, state.turn, win.innerWidth, win.innerHeight),
    dispose() {
      win.removeEventListener('resize', onResize);
      win.removeEventListener('orientationchange', onResize);
    },
  };
}
