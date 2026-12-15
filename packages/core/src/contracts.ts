/**
 * RIG-0 v2 cross-package contracts. FROZEN at Batch 1.
 *
 * Batch 2A (assets / scene / audio), Batch 2B (UI), Batch 3 (main entry) and
 * Batch 4 (cloud endpoint) all implement or consume these shapes in parallel,
 * so a change here is a change to four work streams at once: extend, never
 * rename or re-type an existing member.
 *
 * This file declares types only. Values that need behaviour (dictionaries,
 * solver results, manifest data) are produced elsewhere and passed in.
 */

import type {
  AiTag,
  ChassisId,
  Clash,
  ClashEvent,
  ClashResult,
  ClashSnapshot,
  ClashTarget,
  EnemyIntel,
  GhostSource,
  Loadout,
  PartId,
  Rarity,
  RoundStatus,
  Side,
  SlotId,
  StarLevel,
  StarMap,
  SynergyId,
  WinReason,
} from './clashTypes';
import type { Locale } from './i18n';

// ---------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------

export type AssetRole = 'part' | 'chassis' | 'junk';
export type AssetStatus = 'placeholder' | 'ready';
/** `procedural` = built by code, `tripo` = a real generated GLB sits on disk. */
export type AssetOrigin = 'procedural' | 'tripo';
export type AttachOrigin = 'bottom_center' | 'top_mount' | 'back_mount' | 'center';

/**
 * Generation record for a real Tripo model. Written only for entries whose
 * `assetOrigin` is `tripo`; every procedural entry keeps `null` so the UNIT
 * CODEX never shows metadata that was invented.
 */
export interface TripoMeta {
  readonly prompt: string;
  readonly modelVersion: string;
  /** Triangle count after simplification, as measured by the optimize script. */
  readonly tris: number;
  /** Wall-clock generation time in seconds. */
  readonly genSeconds: number;
}

export interface AssetEntry {
  /** A PartId, `chassis_<ChassisId>`, or a junk id. */
  readonly id: string;
  readonly role: AssetRole;
  /** Path under `packages/assets/`. */
  readonly path: string;
  readonly preload: boolean;
  readonly status: AssetStatus;
  readonly assetOrigin: AssetOrigin;
  /** Bounding size in metres after normalisation. */
  readonly targetExtent: readonly [number, number, number];
  readonly attachOrigin: AttachOrigin;
  readonly tripoMeta: TripoMeta | null;
  /** Bytes on disk once optimized. */
  readonly sizeBytes: number | null;
}

export interface ManifestV2 {
  readonly version: 2;
  readonly budgets: {
    readonly preloadMaxBytes: number;
    readonly totalMaxBytes: number;
    readonly maxTrisPerModel: number;
    readonly maxBytesPerModel: number;
  };
  readonly assets: readonly AssetEntry[];
}

/** Live readiness summary behind `__RIG0_TEST__.getStatus().assets`. */
export interface AssetLoadReport {
  /** Entries with `status: 'ready'` that the loader expects to find. */
  readonly readyExpected: number;
  readonly readyLoaded: number;
  readonly failedIds: readonly string[];
}

// ---------------------------------------------------------------------------
// Locale
// ---------------------------------------------------------------------------

export interface PortraitParams {
  readonly loadout: Loadout;
  readonly chassis: ChassisId;
  readonly stars: StarMap;
  readonly locale: Locale;
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** An axis-aligned box in canvas CSS pixels (origin top-left): left, top, right, bottom. */
export interface ScreenBox {
  readonly l: number;
  readonly t: number;
  readonly r: number;
  readonly b: number;
}

/** One item on the 3-pick-1 conveyor. */
export interface ConveyorOfferView {
  readonly uid: string;
  readonly part: PartId;
  readonly rarity: Rarity;
  /** Set on the bounty reward conveyor. */
  readonly bonus: boolean;
  /** Star level shown on the card/pad (defaults to Lv.1). */
  readonly star?: StarLevel;
}

/** Everything the stage needs to draw the assembly phase. */
export interface BuildView {
  readonly round: number;
  readonly chassis: ChassisId;
  readonly loadout: Loadout;
  readonly stars: StarMap;
  /** Slots the player may currently install into. */
  readonly unlockedSlots: readonly SlotId[];
  readonly target: ClashTarget;
  readonly conveyor: readonly ConveyorOfferView[];
  /** Round-1 tutorial: this item bounces and glows under the spotlight */
  readonly guidedUid: string | null;
  readonly overclock: number;
  readonly knobVisible: boolean;
  readonly leverLocked: boolean;
  /** Unlocked but not yet pulled: the red lever wiggles to say "pull me" */
  readonly leverWiggle: boolean;
  /** Part name labels under the conveyor items (kept off during the wordless intro) */
  readonly labelsVisible: boolean;
  /** Dim the stage and light only the guided item + the player's sockets */
  readonly spotlight: boolean;
  /** True while the player is re-arranging after a lost round (parts may move, lever dark). */
  readonly repair: boolean;
  readonly locale: Locale;
  /** Round-1 coaching: which single target the spotlight lights right now. */
  readonly guide?: 'card' | 'slot' | 'lever' | null;
  /** Card currently previewed (first tap); its pad glows and the others calm down. */
  readonly previewUid?: string | null;
  /** The one card the round-2 briefing recommends (blue ring on its pad). */
  readonly recommendUid?: string | null;
  /**
   * Per conveyor card: what each socket would do with it (`new` / `star` / `replace`, null = cannot
   * take it). Lights the sockets while that card is dragged or previewed.
   */
  readonly offerSlots?: Readonly<Record<string, Readonly<Record<SlotId, SlotDropKind | null>>>>;
  /** Where the previewed card will go (the socket pulses in its kind colour). */
  readonly previewSlot?: SlotId | null;
  /** Sockets holding this round's picks, which may still be taken off (dragged off the machine). */
  readonly undoSlots?: readonly SlotId[];
  /** Replaces the stage name plate (chassis | round | opponent), e.g. the crash lab's work order. */
  readonly plate?: string;
  /**
   * Identity markers over each car in the build view and through the clash: a blue drop with a
   * person silhouette over the player's car, an orange diamond with a car silhouette over the
   * rival's. Off by default; the crash lab turns it on, the main mode leaves it off.
   */
  readonly sideMarkers?: boolean;
  /**
   * Crash lab only: hide the grey ✗ crosses on sockets the chassis does not have, draw open
   * sockets as a thin pale-yellow ring (grey once the capacity is full) instead of the bright
   * placing yellow, and drop the socket flash — the HUD slot pips flash instead.
   */
  readonly quietSockets?: boolean;
  /**
   * Crash lab only: canvas px the player marker's top edge must stay below on the build page, so
   * the marker cannot run under the goal strip. The scene pushes the marker down (Y only) when
   * needed; the clamp lives in `clampMarkerTipPx`.
   */
  readonly markerTopPx?: number;
  /** Test only (`?test=1&labswap=1`): attach the markers the other way round for the mirrored identity shot. */
  readonly markerSwap?: boolean;
  /**
   * Crash lab only: how many parts the work order allows (`labCapacity`). With `quietSockets`, the
   * open socket rings turn grey once this many slots hold parts.
   */
  readonly capacity?: number;
  /**
   * Crash lab only: canvas px the DOM rows above the deck take on the build page, replacing the
   * main mode's strip + overclock + chips budget (`prepReserveAbove`).
   */
  readonly prepReservePx?: number;
  /**
   * Campaign hub mode: showcases the 6-slot Prototype Zero chassis on the stage without rendering
   * or handling input on the bottom conveyor deck.
   */
  readonly hubMode?: boolean;
}

export type SlotDropKind = 'new' | 'star' | 'replace';

/** What a long-press (or an inspect-mode tap) landed on. */
export type InspectTarget = { readonly kind: 'offer'; readonly uid: string } | { readonly kind: 'mounted'; readonly slot: SlotId };

/** Sound cues the stage can ask the synth for. */
export type ClashCue =
  | 'unlock'
  | 'snap'
  | 'lever'
  | 'locked'
  | 'knob'
  | 'offer'
  | 'ignition'
  | 'hit'
  | 'wall'
  | 'break'
  | 'magnet'
  | 'spring'
  | 'slam'
  | 'bomb'
  | 'quack'
  | 'out'
  | 'destroyed'
  | 'win'
  | 'lose'
  | 'saw'
  | 'oil'
  | 'thief'
  | 'mirror'
  | 'watch'
  | 'toast'
  | 'weld'
  | 'hammer'
  | 'chicken'
  | 'shrapnel'
  | 'missile'
  | 'grapple';

export interface SceneCallbacks {
  getBuild(): BuildView;
  /** `slot` null = tap-to-install (star-up first) into the suggested slot */
  onInstall(uid: string, slot: SlotId | null): void;
  onLeverPull(): void;
  /** Optional: drag an installed part to another slot (build/repair only); the target may swap. */
  onMovePart?(from: SlotId, to: SlotId): void;
  /** Optional: long-press, or a tap while `inspectMode` is on, on a conveyor part or an installed part. */
  onInspect?(target: InspectTarget): void;
  /** Optional: a mouse hovers a conveyor card or an installed part (null = left). Touch never fires this. */
  onHoverPart?(target: InspectTarget | null): void;
  /** Optional: the drag snapped to (or left) a socket; null = nothing to tag. `x`/`y` are canvas px of the socket. */
  onDragHover?(hover: { readonly slot: SlotId; readonly x: number; readonly y: number; readonly uid: string | null; readonly from: SlotId | null } | null): void;
  /** A drag started (card from the belt, or an installed part) or ended (null): the HUD labels the sockets. */
  onDragState?(drag: { readonly uid: string | null; readonly from: SlotId | null } | null): void;
  /** This round's pick on `slot` was dragged off the machine: take it back to its belt. */
  onUninstall?(slot: SlotId): void;
  /** An earlier round's part was dragged off the machine: it can only be replaced. */
  onRemoveDenied?(slot: SlotId): void;
  onOverclockChange(next: number): void;
  onUserGesture(): void;
  onAudio(cue: ClashCue, intensity?: number, step?: number): void;
  /** Sustained rocket roar: level 0..1 (0 = silence), pitch 0..1 */
  onRoar(level: number, pitch: number): void;
  onClashEvent(ev: ClashEvent, side: Side, screen: ScreenPoint): void;
  onClashFrame(snapshot: ClashSnapshot): void;
  onClashDone(result: ClashResult, snapshot: ClashSnapshot): void;
}

export interface ClashScreenPoints {
  readonly lever: ScreenPoint;
  readonly knob: ScreenPoint | null;
  /** Conveyor items by uid */
  readonly parts: Record<string, ScreenPoint>;
  /** Player chassis sockets, all six, keyed by slot id (centre of the drawn ring) */
  readonly slots: Record<SlotId, ScreenPoint>;
  /** Drawn ring radius in canvas px; a drop counts inside it plus `SLOT_HIT_TOLERANCE_PX`. */
  readonly slotRadius?: number;
  /** A dragged card floats this many px above the finger; its centre is what has to enter a ring. */
  readonly dragLift?: number;
  /**
   * Battle page only (null on the prep page): where the battle camera has put the player's machine
   * and its target (the opposing machine, or what is still standing of the wall), and `view`, the
   * part of the canvas it keeps clear of the DOM. Read-only, for the e2e framing checks.
   */
  readonly machines?: { readonly player: ScreenBox; readonly target: ScreenBox | null; readonly view: ScreenBox } | null;
}

export interface ClashSceneHandle {
  refreshBuild(): void;
  /** Target reading for the LED "predicted impact" board */
  setPrediction(joules: number, danger?: boolean): void;
  playClash(clash: Clash): void;
  /** Brief amber blink on every socket: "no free slot, drag onto one to replace" */
  flashSlots(): void;
  /** Tighten one socket ring (snap feedback after an install, drag or tap). */
  pulseSlot(slot: SlotId): void;
  /** Camera kick (0..1) for the magnetic snap-in */
  kick(strength: number): void;
  getScreenPoints(): ClashScreenPoints;
  getConsoleHeight(): number;
  /** Pure viewport geometry for the build console deck + bottom bar, independent of current scene mode. */
  getBuildConsoleHeight?(): number;
  /** Lightweight framing update for build mode when DOM controls wrap or viewport resizes (no drag cancel). */
  syncPrepReserve?(reservePx: number): void;
  isPortrait(): boolean;
  /**
   * CSS px of DOM covering the battle canvas on each side (top bar + HP bars, result panel).
   * The battle and verdict camera centre the action in what is left.
   */
  setBattleInsets?(insets: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }): void;
  /**
   * Read-only: where the verdict camera put the machine that was knocked about (canvas CSS px),
   * `null` before the verdict. `box` is the whole framed target (machine + wall on a wall round),
   * `car` the machine alone, `insets` the DOM-covered margins the camera worked around.
   */
  getSettleFocus?(): {
    readonly width: number;
    readonly height: number;
    readonly insets: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number };
    readonly box: { readonly l: number; readonly t: number; readonly r: number; readonly b: number };
    readonly car: { readonly l: number; readonly t: number; readonly r: number; readonly b: number };
  } | null;
  /** Live switch of every 3D nameplate, conveyor label and floating text prefix. */
  setLocale(locale: Locale): void;
  /**
   * Live readiness summary. Implement as a getter so a handle captured before
   * the assets finish loading still reports the truth.
   */
  readonly readyAssets: AssetLoadReport;
  /** 4:3 studio photo of the given machine, as a data URL. Never a stale white model. */
  capturePortrait(params: PortraitParams): string;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

export type Phase = 'build' | 'clash' | 'roundEnd' | 'repair' | 'certificate';
export type PopupKind = 'joule' | 'crit' | 'word';
export type BannerKind = 'clear' | 'scrap' | 'repair';

/**
 * Structured certificate input. The modal renders from this on every locale
 * change, so the card can be redrawn bilingually while it stays open.
 */
export interface CertificateParams {
  /** true = factory certificate (all six rounds cleared), false = scrap certificate. */
  readonly passed: boolean;
  readonly chassis: ChassisId;
  readonly loadout: Loadout;
  readonly stars: StarMap;
  readonly overclock: number;
  readonly serial: string;
  /** V2 18-character challenge code of the final machine. */
  readonly vsCode: string;
  readonly link: string;
  /** 4:3 studio photo as a data URL */
  readonly photo: string;
  readonly maxJoules: number;
  readonly totalJoules: number;
  readonly roundStatus: readonly RoundStatus[];
  /** The endless leg ended here: the round it stopped on and whether it topped the ladder out. */
  readonly endless?: { readonly round: number; readonly topped: boolean };
  readonly integrityLeft: number;
  /** Why the last round was lost; null on a full clear. */
  readonly defeatReason: WinReason | null;
  /** Handle of the machine that ended a failed run */
  readonly scrappedBy: string | null;
  readonly locale: Locale;
  /** True for a garage re-view: the card closes instead of restarting the run. */
  readonly archived?: boolean;
  /** After-the-run block (v0.3): level ladder, unlocks, the daily result and board. Absent on a re-view. */
  readonly postgame?: PostgameView;
}

/** What the server made of a finished daily run (`sending` until it answers). */
export type DailyResultStatus = 'sending' | 'offline' | 'unverified' | 'first' | 'ranked';

export interface PostgameBoardRow {
  readonly rank: number;
  readonly name: string;
  readonly stage: number;
  readonly j: number;
  /** This player's own row. */
  readonly me: boolean;
}

export interface PostgameView {
  readonly mode: 'free' | 'daily';
  /** Level this run was played at (0 for the daily). */
  readonly overload: number;
  /** Highest level the player may pick now. */
  readonly unlocked: number;
  /** Level the play-again button starts. */
  readonly pick: number;
  /** Level this run unlocked, or null. */
  readonly newOverload: number | null;
  /** Parts this run unlocked. */
  readonly newParts: readonly PartId[];
  /** A story clear may keep riding: the endless ladder is one tap away (free mode, just cleared). */
  readonly endlessReady?: boolean;
  /** The endless leg this run rode (client-only, never reported): rounds reached, local best, and whether it topped out. */
  readonly endless?: { readonly round: number; readonly best: number; readonly topped: boolean; readonly newBest: boolean };
  readonly daily?: {
    readonly day: string;
    /** Rounds cleared 0..6 and the share grid (`✅ ❌✅ ⬜ ...`). */
    readonly cleared: number;
    readonly grid: string;
    /** J of the won clashes: the server's once it answered, else the local count. */
    readonly j: number;
    readonly status: DailyResultStatus;
    readonly percentile?: number;
  };
  readonly share?: 'idle' | 'shared' | 'copied' | 'failed';
  readonly board?: {
    readonly status: 'loading' | 'offline' | 'ready';
    readonly total: number;
    readonly rows: readonly PostgameBoardRow[];
    readonly percentile?: number;
  } | null;
}

export interface HudState {
  readonly phase: Phase;
  readonly round: number;
  /** One entry per round played; endless rounds extend past the story six. */
  readonly roundStatus: readonly RoundStatus[];
  /** The run has ridden past the story finale into the endless ladder (absent = a story run). */
  readonly endless?: boolean;
  readonly integrity: number;
  readonly integrityMax: number;
  readonly muted: boolean;
  /** `?vs=` challenge badge */
  readonly vsLabel: string | null;
  readonly opponent: string | null;
  /** Folded bounty capsule payload; null before round 3. */
  readonly intel: EnemyIntel | null;
  readonly bountyChosen: boolean;
  readonly synergies: readonly SynergyId[];
  readonly banner: { readonly kind: BannerKind; readonly text: string } | null;
  readonly certificate: CertificateParams | null;
  /** Instruction line; null keeps the screen wordless */
  readonly hint: string | null;
  readonly consoleHeight: number;
  readonly locale: Locale;
}

export interface HudController {
  render(state: HudState): void;
  popup(text: string, x: number, y: number, kind?: PopupKind): void;
  setTicker(combo: number, joules: number): void;
  /** `clearPops` false leaves in-flight impact numbers floating at the round end */
  hideTicker(clearPops?: boolean): void;
  /**
   * True while any modal (UNIT CODEX, chassis pick, bounty detail, repair
   * re-pick, factory / scrap certificate) is open or an input field has focus.
   * The entry gates the `Space` launch key on it.
   */
  isModalOpen(): boolean;
  /** Re-renders every label from the dictionary, including an open modal. */
  setLocale(locale: Locale): void;
}

// ---------------------------------------------------------------------------
// Ghost endpoint DTOs (cloud function <-> client)
// ---------------------------------------------------------------------------

/** One published machine. `vsCode` is the V2 18-character code. */
export interface GhostRecord {
  /** Handle, safe characters only, at most 16 characters. */
  readonly name: string;
  readonly vsCode: string;
  /** Round the machine was fielded at, 2..6. */
  readonly round: number;
  readonly chassis: ChassisId;
  readonly loadout: Loadout;
  readonly stars: StarMap;
  readonly overclock: number;
  /** Optional AI-opponent tag (Batch 4A); older records simply omit it. */
  readonly aiTag?: AiTag;
}

/** Optional context the entry passes along when asking for a ghost feed (Batch 4A). */
export interface GhostFeedContext {
  readonly round: number;
  /** Settled prior rounds only; never the current round's build. */
  readonly historySummary?: readonly { readonly round: number; readonly won: boolean; readonly vsCode?: string }[];
}

export interface GhostFeedResponse {
  readonly source: GhostSource;
  readonly round: number;
  readonly ghosts: readonly GhostRecord[];
}

export interface GhostSubmitPayload {
  readonly vsCode: string;
  readonly name: string;
  readonly round: number;
  /** True when this is the run's final record rather than a mid-run one. */
  readonly final: boolean;
}
