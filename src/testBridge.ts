/**
 * Shared AppShell types and read-only `window.__RIG0_TEST__` bridges mounted under `?test=1`
 * (AGENTS.md hard line 3). Rogue (`src/main.ts`), Crash Lab (`src/lab.ts`), and Campaign
 * (`src/campaign.ts`) each publish their own typed read-only shape on mode mount/switch.
 */
import type { BrawlerSynth, MusicPhase } from '@audio/brawlerSynth';
import type { AssetLoader } from '@assets/loader';
import type { CampaignCollectionSummary, CampaignSave } from '@core/campaign';
import type { ClashSceneHandle, ClashScreenPoints, SceneCallbacks } from '@core/contracts';
import type { ChassisId, Loadout, PartId, SlotId, StarLevel, StarMap } from '@core/clashTypes';
import type { Locale } from '@core/i18n';
import type { LabFail } from '@core/lab';
import type { SandboxShotSummary } from '@core/sandbox';
import type { CampaignStore } from '@ui/campaignStorage';
import type { LabStars } from '@ui/labStorage';
import type { LocaleStore } from '@ui/locale';
import type { MetaStore } from '@ui/metaStorage';
import type { Rig0TestBridge } from './main';

export interface ModeHandle {
  unmount(): void;
}

export interface AppShell {
  readonly canvas: HTMLCanvasElement;
  readonly hudRoot: HTMLElement;
  readonly scene: ClashSceneHandle;
  setSceneCallbacks(callbacks: SceneCallbacks): void;
  readonly loader: AssetLoader;
  readonly synth: BrawlerSynth;
  readonly localeStore: LocaleStore;
  readonly campaignStore: CampaignStore;
  readonly metaStore: MetaStore;
  readonly testMode: boolean;
  readonly seed: number;
  readonly search: string;
  readonly testDay: string | null;
  readMuted(): boolean;
  writeMuted(muted: boolean): void;
}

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

export type CampaignView = 'hub' | 'build' | 'clash' | 'salvage' | 'result';

export interface CampaignTestStatus {
  readonly mode: 'campaign';
  readonly locale: Locale;
  readonly view: CampaignView;
  readonly stageId: string | null;
  readonly save: CampaignSave;
  readonly filter: string;
  readonly chassisId: ChassisId;
  readonly loadout: Loadout;
  readonly stars: StarMap;
  readonly unlockedSlots: readonly SlotId[];
  readonly conveyor: readonly { readonly uid: string; readonly part: PartId; readonly star: StarLevel }[];
  readonly page: number;
  readonly pages: number;
  readonly overclock: number;
  readonly conveyorStep: number;
  readonly salvageOptions: readonly PartId[];
  readonly lastResult: {
    readonly stageId: string;
    readonly cleared: boolean;
    readonly stars: readonly [boolean, boolean, boolean];
    readonly fail: LabFail | null;
    readonly replayMatches: boolean | null;
  } | null;
  readonly audioPhase: MusicPhase | null;
  readonly overloadUnlocked: number;
  readonly overloadPick: number;
  readonly collection: CampaignCollectionSummary;
}

export interface CampaignTestBridge {
  getStatus(): CampaignTestStatus;
  getScreenPoints(): ClashScreenPoints;
  getConsoleHeight(): number;
  isModalOpen(): boolean;
  getView(): CampaignView;
}

export type SandboxView = 'build' | 'clash';

export interface SandboxTestStatus {
  readonly mode: 'sandbox';
  readonly locale: Locale;
  readonly view: SandboxView;
  readonly rivalId: string;
  readonly chassisId: ChassisId;
  readonly loadout: Loadout;
  readonly unlockedSlots: readonly SlotId[];
  readonly conveyor: readonly { readonly uid: string; readonly part: PartId }[];
  readonly page: number;
  readonly pages: number;
  readonly overclock: number;
  readonly canUndo: boolean;
  readonly lastShot: SandboxShotSummary | null;
}

export interface SandboxTestBridge {
  getStatus(): SandboxTestStatus;
  getScreenPoints(): ClashScreenPoints;
  getConsoleHeight(): number;
  isModalOpen(): boolean;
  getView(): SandboxView;
}

declare global {
  interface Window {
    __RIG0_TEST__?: Rig0TestBridge | LabTestBridge | CampaignTestBridge | SandboxTestBridge;
  }
}
