/**
 * The read-only `window.__RIG0_TEST__` bridge, mounted only under `?test=1` (AGENTS.md hard line 3).
 * The run (`src/main.ts`) and the crash lab (`src/lab.ts`, `?lab=1`) each mount their own shape.
 */
import type { ClashScreenPoints } from '@core/contracts';
import type { Loadout, PartId, SlotId } from '@core/clashTypes';
import type { Locale } from '@core/i18n';
import type { LabFail } from '@core/lab';
import type { LabStars } from '@ui/labStorage';
import type { Rig0TestBridge } from './main';

export type LabView = 'orders' | 'build' | 'clash' | 'result';

export interface LabTestStatus {
  readonly mode: 'lab';
  readonly locale: Locale;
  readonly view: LabView;
  readonly lab: {
    readonly levelId: string | null;
    readonly phase: LabView;
    /** Best stars of the open work order, [★1, ★2, ★3]. */
    readonly stars: LabStars;
    readonly lastResult: {
      readonly levelId: string;
      readonly cleared: boolean;
      readonly tick: number | null;
      readonly stars: LabStars;
      readonly fail: LabFail | null;
      readonly parts: readonly PartId[];
      readonly overclock: number;
      /** The clash the player watched ended like the judged run (always true unless the sim drifted). */
      readonly replayMatches: boolean | null;
    } | null;
  };
  readonly selection: readonly PartId[];
  readonly loadout: Loadout;
  readonly lockedSlots: readonly SlotId[];
  readonly conveyor: readonly { readonly uid: string; readonly part: PartId }[];
  readonly page: number;
  readonly pages: number;
  readonly capacity: number;
  readonly overclock: number;
  readonly notice: string | null;
  /** Shots recorded this page load (memory only under `?test=1`). */
  readonly shots: number;
}

export interface LabTestBridge {
  getStatus(): LabTestStatus;
  getScreenPoints(): ClashScreenPoints;
  getConsoleHeight(): number;
  isModalOpen(): boolean;
  getView(): LabView;
  /** The playtest export as it would be copied (read-only). */
  getExport(): string;
}

declare global {
  interface Window {
    __RIG0_TEST__?: Rig0TestBridge | LabTestBridge;
  }
}
