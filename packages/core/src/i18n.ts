/**
 * RIG-0 v2 dictionary: every player-facing string in Chinese and English.
 *
 * Rules of this file:
 *
 * - Pure data. No host calls, no lookups at runtime state.
 * - Static string literals only. Nothing is built with template
 *   interpolation; a string that needs a number carries a `{name}` token and
 *   the caller fills it with `formatMessage`.
 * - Chinese is the default. English mirrors it key for key; a test walks both
 *   trees and fails on the first key that exists in one language only.
 */

import type { AchievementId } from './achievements';
import type {
  AiIntentKey,
  ChassisId,
  GhostSource,
  PartFamily,
  PartId,
  Rarity,
  RoundStatus,
  SlotId,
  SynergyId,
  TrackMod,
  WeaknessTag,
  WinReason,
} from './clashTypes';
import type { PrototypeSourceId } from './campaign';
import type { DefeatAxis, DefeatCause, ThreatClass } from './guidance';
import type { OverloadRule } from './overload';
import type { UnlockCondition } from './postgame';
import type { ReleaseId } from './version';
import type { LabAtom, LabClientId, LabWin } from './lab';

/** Fallback for unknown `?lang=` codes and the default for first-time visitors. */
export const DEFAULT_LOCALE_CODE = 'zh';
/** Storage key the UI layer reads and writes (`?lang=` wins over it). */
export const LOCALE_STORAGE_KEY = 'rig0.lang';

export interface PartText {
  readonly name: string;
  readonly effect: string;
  /** The Lv.3 perk line. */
  readonly perk: string;
}

export interface SynergyText {
  readonly name: string;
  /** The 2-piece bonus line. */
  readonly bonus: string;
  /** The 3-piece perk line. */
  readonly perk: string;
}

export interface ChassisText {
  readonly name: string;
  readonly desc: string;
}

/** What a player notices in one release: two to four lines, no engineering detail (that is CHANGELOG.md). */
export interface ReleaseNotes {
  readonly changes: readonly [string, string, ...string[]];
}

/** One screen of the first-run tour: a headline and up to 3 short bullets. */
export interface OnboardingScreen {
  readonly title: string;
  readonly lines: readonly [string, string, string];
}

export interface ClashMessages {
  readonly meta: {
    readonly title: string;
    readonly subtitle: string;
  };
  readonly lang: {
    /** Accessible name of the language button / list. */
    readonly toggleTitle: string;
  };
  readonly units: {
    readonly joules: string;
    readonly kg: string;
    readonly hp: string;
    readonly seconds: string;
    readonly minutes: string;
    readonly newtons: string;
  };
  readonly hud: {
    readonly round: string;
    readonly roundOf: string;
    readonly integrity: string;
    readonly overclock: string;
    readonly zoneBlue: string;
    readonly zoneYellow: string;
    readonly zoneRed: string;
    readonly predicted: string;
    readonly idle: string;
    readonly mute: string;
    readonly unmute: string;
    readonly restart: string;
    readonly codex: string;
    readonly vsBadge: string;
    readonly pull: string;
    readonly locked: string;
    readonly noFreeSlot: string;
    readonly install: string;
    readonly starUp: string;
  };
  /** Part info card, opponent preview and the two-page (prep / battle) controls. */
  readonly info: {
    readonly mass: string;
    readonly hp: string;
    readonly thrust: string;
    readonly power: string;
    readonly slot: string;
    readonly perk: string;
    readonly close: string;
    readonly inspect: string;
    readonly inspectOn: string;
    readonly inspectHint: string;
    readonly opponent: string;
    readonly opponentTitle: string;
    readonly opponentOc: string;
    readonly wall: string;
    readonly startBattle: string;
    readonly startLocked: string;
    readonly pickFirst: string;
    readonly backToPrep: string;
    readonly menu: string;
    /** Prep page on a phone held sideways: the game is played upright. */
    readonly holdUpright: string;
    readonly installed: string;
    readonly offered: string;
    readonly battle: string;
    readonly prep: string;
    readonly resultWin: string;
    readonly resultLoss: string;
    readonly seeCertificate: string;
    readonly tapToRead: string;
    readonly details: string;
    readonly installAndGo: string;
    readonly impact: string;
    readonly you: string;
    readonly evShake: string;
    readonly evYank: string;
    readonly evFirst: string;
    readonly totalImpact: string;
    readonly prepNextRound: string;
    readonly roundDone: string;
  };
  /** First-tap preview card, drag snap tags and the round-1 / round-2 coaching. */
  readonly preview: {
    readonly target: string;
    readonly stat: string;
    readonly replace: string;
    readonly star: string;
    readonly delta: string;
    readonly install: string;
    readonly snapNew: string;
    readonly snapReplace: string;
    readonly snapStar: string;
    readonly predicted: string;
    readonly recommended: string;
    readonly tapAgain: string;
    /** Confirm buttons that name the socket: install / star up / replace. */
    readonly goNew: string;
    readonly goStar: string;
    readonly goReplace: string;
    /** Prep bar while a card is previewed: install there, then fight. */
    readonly goAndFight: string;
    /** Short labels on the sockets while a card is dragged or previewed. */
    readonly chipNew: string;
    readonly chipStar: string;
    readonly chipReplace: string;
    /** Under the preview: the lit sockets are tappable. */
    readonly tapSlot: string;
    /** Info strip of this round's pick, and the note for an earlier part. */
    readonly uninstall: string;
    readonly uninstalled: string;
    readonly onlyReplace: string;
    /** The same take-off on the repair bench: it also leaves the bench. */
    readonly uninstallRepick: string;
    readonly leavesBench: string;
    /** ... and the bench's reshuffle swap is still unused, so it is lost. */
    readonly leavesBenchSwap: string;
  };
  readonly guide: {
    readonly card: string;
    readonly slot: string;
    readonly lever: string;
  };
  readonly brief: {
    readonly threat: Readonly<Record<'lift' | 'blast' | 'speed' | 'punch' | 'plain', string>>;
    readonly recommend: string;
    readonly reason: Readonly<Record<'light' | 'hp' | 'power', string>>;
  };
  /** The four trick classes: one name, and the one line of what that trick fears (diagnosis + codex). */
  readonly threat: {
    readonly name: Readonly<Record<ThreatClass, string>>;
    readonly counter: Readonly<Record<ThreatClass, string>>;
  };
  readonly hint: {
    readonly build: string;
    readonly repair: string;
    readonly refit: string;
    readonly bounty: string;
    readonly finalRound: string;
    readonly spaceLocked: string;
  };
  /** One-shot explanations of a mechanic the first time it shows up (weighed wording, never orders). */
  readonly tips: {
    /** Round 2, the knob's first appearance: what it buys, and what the red zone can cost. */
    readonly overclock: string;
    /** The first repair bench: the whole rule, read once (`{left}` / `{cells}`). */
    readonly repairFull: string;
    /** Later repairs: one compact line; the whole rule stays one tap away. */
    readonly repairShort: string;
    /** Round 3, the first bounty choice: the risk and the reward. */
    readonly bounty: string;
    /** Dismiss a tip. */
    readonly dismiss: string;
  };
  /**
   * Learning by playing: the one line after the first wall, and the opponent sheet's "how it wins /
   * how to beat it" headline (built from `threat` and `brief`, so the codex and the diagnosis agree).
   */
  readonly learn: {
    /** Result panel after round 1's wall: why it worked, and what round 2 will ask of you. */
    readonly firstClear: string;
    /** Opponent sheet, line 1: `{name}` = the trick class, `{what}` = the one-line threat. */
    readonly foeTrick: string;
    /** Opponent sheet, line 1 for a build with no trick: `{what}` = the plain line. */
    readonly foePlain: string;
    /** Opponent sheet, line 2: `{counter}` = what that trick fears. */
    readonly foeBeat: string;
    /** Opponent sheet, line 2 for a plain build. */
    readonly foePlainBeat: string;
    /** Opponent sheet, line 3: `{list}` = the weakness badges, spelled out. */
    readonly foeWeak: string;
    /** Opponent sheet, last line: both machines' weight (`{me}`, `{foe}`), so "do not outweigh it" can be checked. */
    readonly foeWeight: string;
  };
  /** The field notes: a sheet in the menu that says how a round is won, not which button to press. */
  readonly strategy: {
    readonly menu: string;
    readonly title: string;
    readonly subtitle: string;
    readonly close: string;
    readonly winTitle: string;
    readonly winLines: readonly string[];
    readonly trickTitle: string;
    /** One row per trick class: `{name}` — `{what}`; then what it fears: `{counter}`. */
    readonly trickRow: string;
    readonly cycleTitle: string;
    /** How synergies switch on (2 / 3 distinct parts) and where to read them. */
    readonly cycleLines: readonly string[];
    readonly knobTitle: string;
    /** `{blue}` / `{yellow}` / `{red}` are filled from the knob constants. */
    readonly knobLines: readonly string[];
    readonly bountyTitle: string;
    /** `{from}`-`{to}` = the bounty rounds, `{reward}` = the reward line. */
    readonly bountyLines: readonly string[];
    readonly loseTitle: string;
    /** `{cells}` = the integrity cells. */
    readonly loseLines: readonly string[];
    /** Joins a list of names ("、" / ", "). */
    readonly listSep: string;
  };
  /** The first-run explainer: 3 screens, the menu entry that reopens it, and its own controls. */
  readonly onboarding: {
    /** Menu entry: the tour stays one tap away for anyone who missed it. */
    readonly menu: string;
    readonly title: string;
    readonly subtitle: string;
    /** Under the screens: `{n}` of `{total}`. */
    readonly step: string;
    readonly next: string;
    readonly back: string;
    readonly skip: string;
    readonly done: string;
    readonly screens: readonly [OnboardingScreen, OnboardingScreen, OnboardingScreen];
  };
  readonly banner: {
    readonly clear: string;
    readonly scrap: string;
    readonly repair: string;
    readonly factory: string;
    readonly finalClear: string;
    /** Endless lap win, `{n}` = round, `{lap}` = the lap of six. */
    readonly endlessClear: string;
    /** The ladder was ridden to its very top. */
    readonly endlessTop: string;
    /** Scrapped mid-ladder, `{n}` = round. */
    readonly endlessScrap: string;
  };
  /** Six entries, index = round - 1. */
  readonly rounds: readonly [string, string, string, string, string, string];
  readonly roundStatus: Readonly<Record<RoundStatus, string>>;
  readonly rarity: Readonly<Record<Rarity, string>>;
  /** Lv.1, Lv.2, Lv.3. */
  readonly star: readonly [string, string, string];
  readonly slot: Readonly<Record<SlotId, string>>;
  readonly family: Readonly<Record<PartFamily, string>>;
  readonly chassis: Readonly<Record<ChassisId, ChassisText>>;
  readonly parts: Readonly<Record<PartId, PartText>>;
  readonly synergy: Readonly<Record<SynergyId, SynergyText>>;
  /** Badge text for a 2-piece bonus and a 3-piece perk. */
  readonly synergyTier: {
    readonly bonus: string;
    readonly perk: string;
  };
  readonly bounty: {
    readonly regular: string;
    readonly bounty: string;
    readonly badge: string;
    readonly reward: string;
    readonly choose: string;
    readonly weaknessTitle: string;
    readonly weakness: Readonly<Record<WeaknessTag, string>>;
    readonly bring: Readonly<Record<SynergyId, string>>;
  };
  readonly popup: {
    readonly quack: string;
    readonly partOff: string;
    readonly partLost: string;
    readonly shakeOff: string;
    readonly enemyShakeOff: string;
    readonly secondSlam: string;
    readonly boom: string;
    readonly magnetYank: string;
    readonly magnetLost: string;
    readonly steal: string;
    readonly stolen: string;
    readonly reflect: string;
    readonly lift: string;
    readonly saw: string;
    readonly scream: string;
    readonly burn: string;
    readonly slip: string;
    readonly stall: string;
    readonly toastBlock: string;
    readonly chronoSave: string;
    readonly oilSpray: string;
    readonly grapple: string;
    readonly missile: string;
    readonly cracker: string;
    readonly shrapnel: string;
    readonly weldPlate: string;
    readonly joules: string;
  };
  readonly repair: {
    readonly title: string;
    readonly why: string;
    readonly reshuffle: string;
    readonly swapOnly: string;
    readonly retry: string;
    readonly reshufflesUsed: string;
    /** Heading of the diagnosis block ("what actually went wrong"). */
    readonly fixTitle: string;
    /** `{title}` / `{cause}`: the heading plus the verdict event in one line. */
    readonly causeLine: string;
    /** The verdict event that ended the round, as a cause. */
    readonly cause: Readonly<Record<DefeatCause, string>>;
    /** One trade-off per adjustment axis: what to try, and what it costs. */
    readonly axis: Readonly<Record<DefeatAxis, { readonly tip: string; readonly cost: string }>>;
    /** `{tip}` / `{cost}`: the balanced "you can try ... but you give up ..." sentence. */
    readonly tradeoff: string;
    /** The opponent's trick, said plainly as background - never as the cause. */
    readonly background: string;
    /** Collapsed state after the first repair: one quiet line, expandable on tap. */
    readonly again: string;
    readonly detailOpen: string;
    readonly detailClose: string;
    /** The knob already rides the yellow zone: parts may shake off on launch. */
    readonly hotNote: string;
  };
  readonly codex: {
    readonly title: string;
    readonly subtitle: string;
    readonly tripoTag: string;
    readonly proceduralTag: string;
    readonly prompt: string;
    readonly modelVersion: string;
    readonly tris: string;
    readonly genSeconds: string;
    readonly sizeBytes: string;
    readonly originNote: string;
    readonly notReady: string;
    readonly close: string;
    readonly rarityTitle: string;
    readonly synergyTitle: string;
    readonly chassisTitle: string;
    readonly progressUsed: string;
    readonly progressGold: string;
    readonly unlogged: string;
    readonly goldTag: string;
    /** First line of every part entry: what it does, and the prefix of the counter direction. */
    readonly usePrefix: string;
    readonly counterPrefix: string;
    /** The one short "what it is for" of each part (the main role). */
    readonly partUse: Readonly<Record<PartId, string>>;
    /**
     * One counter direction per part. Parts of the four trick classes carry none: their entry
     * quotes the shared class line (`threat.counter`) instead, so diagnosis and codex stay one text.
     */
    readonly partCounter: Readonly<Partial<Record<PartId, string>>>;
  };
  readonly garage: {
    readonly button: string;
    readonly title: string;
    readonly subtitle: string;
    readonly tabGarage: string;
    readonly tabBadges: string;
    readonly empty: string;
    readonly wallNote: string;
    readonly slots: string;
    readonly model: string;
    readonly chassis: string;
    readonly synergy: string;
    readonly noSynergy: string;
    readonly shield: string;
    readonly savedAt: string;
    readonly serial: string;
    readonly photoLoading: string;
    readonly photoFailed: string;
    readonly viewCertificate: string;
    readonly copyCode: string;
    readonly copied: string;
    readonly copyFailed: string;
    readonly setTarget: string;
    readonly setTargetNote: string;
    readonly back: string;
    readonly close: string;
    readonly badgeProgress: string;
    readonly badgeLocked: string;
    readonly badgeUnlocked: string;
    readonly badgePreview: string;
    readonly toastTitle: string;
  };
  readonly achievements: Readonly<Record<AchievementId, { readonly name: string; readonly desc: string }>>;
  readonly certificate: {
    readonly factoryTitle: string;
    readonly scrapTitle: string;
    /** Endless leg endings: scrapped mid-ladder / rode the ladder to its top. */
    readonly endlessScrapTitle: string;
    readonly endlessTopTitle: string;
    readonly serial: string;
    readonly chassis: string;
    readonly overclock: string;
    readonly maxJoules: string;
    readonly totalJoules: string;
    readonly rounds: string;
    readonly integrity: string;
    readonly model: string;
    readonly challengeCode: string;
    readonly copyLink: string;
    readonly copied: string;
    readonly copyFailed: string;
    readonly restart: string;
    readonly scrappedBy: string;
    readonly defeatReason: string;
    readonly photoAlt: string;
    readonly crownNote: string;
    readonly reasons: Readonly<Record<WinReason, string>>;
  };
  readonly ghost: {
    readonly wall: string;
    readonly challenger: string;
    readonly feed: Readonly<Record<GhostSource, string>>;
  };
  /** After-the-run loop (v0.3): overload ladder, unlocked parts, the daily challenge and its board. */
  readonly postgame: {
    /** The round badge of an overloaded run / a daily: `{round}` is the usual "2/6". */
    readonly roundOverload: string;
    readonly roundDaily: string;
    /** The round badge of an endless run: `{round}` = "第 7 / 999 轮". */
    readonly roundEndless: string;
    readonly levelLabel: string;
    readonly levelPlain: string;
    readonly again: string;
    readonly againLevel: string;
    /** The primary button after a story clear: keep the machine and ride the endless ladder. */
    readonly endlessGo: string;
    /** Quiet notice when the endless leg starts, `{lap}` = the lap of six. */
    readonly endlessLap: string;
    /** Endless leg is over: `{n}` = the round it ended on. */
    readonly endlessReached: string;
    /** Deepest endless round ever reached, `{n}` = round. */
    readonly endlessBest: string;
    /** New local best line. */
    readonly endlessNewBest: string;
    /** The ladder's very top was reached. */
    readonly endlessTopped: string;
    readonly ruleLine: string;
    readonly rulesUpTo: string;
    readonly rules: Readonly<Record<OverloadRule, string>>;
    readonly newOverload: string;
    readonly newPart: string;
    readonly newPartNote: string;
    readonly unlockHow: Readonly<Record<UnlockCondition['kind'], string>>;
    readonly daily: string;
    readonly dailyTitle: string;
    readonly dailyNote: string;
    readonly dailyStage: string;
    readonly dailyCleared: string;
    readonly sending: string;
    readonly offline: string;
    readonly unverified: string;
    readonly first: string;
    readonly beat: string;
    readonly keepGoing: string;
    readonly share: string;
    readonly shareCopied: string;
    readonly shareFailed: string;
    readonly shareDone: string;
    readonly shareText: string;
    readonly board: string;
    readonly boardLoading: string;
    readonly boardOffline: string;
    readonly boardEmpty: string;
    readonly boardYou: string;
    readonly boardMine: string;
    readonly boardMineRank: string;
    readonly lockedTag: string;
    readonly boardTotal: string;
    readonly stageCleared: string;
    readonly stageReached: string;
    readonly backFree: string;
    readonly dailyAgain: string;
    readonly close: string;
  };
  /**
   * Release notes: the version line at the bottom of the menu and the sheet behind its entry. Each
   * release lists only what a player can see or feel in it; engineering detail stays in CHANGELOG.md.
   */
  readonly changelog: {
    /** Menu entry that opens the sheet. */
    readonly menu: string;
    readonly title: string;
    readonly subtitle: string;
    /** Quiet line at the bottom of the menu panel. */
    readonly versionLine: string;
    /** One line under the sheet's title. */
    readonly note: string;
    /** Tag on the entry of the version being played. */
    readonly current: string;
    readonly close: string;
    /** Version as printed on an entry of the sheet. */
    readonly versionTag: string;
    /** Keyed by version (`RELEASES`); the typecheck fails on an entry that is missing or left over. */
    readonly releases: Readonly<Record<ReleaseId, ReleaseNotes>>;
  };
  /** Jev AI opponent badge and the 5 tactical intent labels (Batch 4A). */
  readonly ai: {
    readonly badgeMatch: string;
    readonly badgeNemesis: string;
  } & Readonly<Record<AiIntentKey, string>>;
  /** Opponent difficulty of free play (v0.4): normal = the usual pick, targeted = counters your build. */
  readonly difficulty: {
    readonly label: string;
    readonly normal: string;
    readonly targeted: string;
    readonly normalNote: string;
    readonly targetedNote: string;
    /** Menu toggle, `{mode}` = normal / targeted. */
    readonly menuItem: string;
    /** Notice after switching mid-run. */
    readonly fromNextRound: string;
    /** Notice when a targeted opponent arrives, `{intent}` = one `intent` line. */
    readonly arrived: string;
    readonly byJev: string;
    readonly bySim: string;
    readonly intent: Readonly<Record<AiIntentKey, string>>;
  };
  /** Crash lab (`?lab=1`): work-order frame, briefs, result panel and the eight chapter 1 clients. */
  readonly lab: {
    readonly title: string;
    /** One line of setting under the title. */
    readonly tagline: string;
    readonly chapter: string;
    /** Card tag of an order with no extra requests. */
    readonly teachOrder: string;
    /** Stamp on a cleared order. */
    readonly stamp: string;
    /** `{n}` stars earned of `{max}`. */
    readonly starCount: string;
    readonly client: string;
    readonly opponent: string;
    /** `{goal}` = one `goal` line. */
    readonly goalLine: string;
    readonly goal: Readonly<Record<LabWin, string>>;
    /** Short goal caption over the goal animation (the animation shows the rest). */
    readonly goalShort: Readonly<Record<LabWin, string>>;
    readonly extrasLabel: string;
    /** ★2/★3 as the client's extra requests; `{sec}` `{kg}` `{n}` `{part}` filled in. */
    readonly extra: {
      readonly maxTick: string;
      readonly maxMass: string;
      readonly maxParts: string;
      readonly noPart: string;
      readonly noFamily: string;
    };
    /** `{n}` = slot cap of a teaching order. */
    readonly slotCap: string;
    readonly capReached: string;
    readonly lockedPart: string;
    readonly binPage: string;
    readonly binEmpty: string;
    /** Launch refused: nothing mounted yet. */
    readonly emptyLaunch: string;
    readonly launch: string;
    readonly running: string;
    readonly again: string;
    readonly next: string;
    readonly backToOrders: string;
    readonly export: string;
    readonly copy: string;
    readonly copied: string;
    readonly copyFailed: string;
    readonly toEdge: string;
    readonly coreBar: string;
    readonly cleared: string;
    readonly notCleared: string;
    /** Why a shot did not clear. */
    readonly fail: {
      readonly timeout: string;
      readonly selfOut: string;
      readonly mutual: string;
      readonly lost: string;
      readonly wrongGoal: string;
    };
    readonly thisShot: string;
    readonly total: string;
    readonly timeline: string;
    readonly timelineEmpty: string;
    /** `{t}` seconds + one beat. */
    readonly beatAt: string;
    readonly beats: Readonly<Record<Exclude<LabAtom, 'push'>, string>>;
    readonly endOut: string;
    readonly endCore: string;
    readonly compare: string;
    readonly compareFirst: string;
    readonly time: string;
    readonly mass: string;
    readonly parts: string;
    readonly closest: string;
    /** Distance unit of the result panel. */
    readonly meters: string;
    /** Identity labels: the player's car / the client's car (tags, track legend). */
    readonly you: string;
    readonly rival: string;
    /** Banner at the start of a clash: nothing to do but watch. */
    readonly watching: string;
    /** Short watch-only hint that stays beside the legend after the banner fades. */
    readonly watchingShort: string;
    /** Locked bonus box on a lost run: bonus stars need a clear first. */
    readonly bonusLocked: string;
    /** Slot pips next to the launch button: order capacity used. */
    readonly slotPips: string;
    /** Bubble when the canvas is tapped during a clash. */
    readonly noControl: string;
    /** Star-row prefixes: ★ main goal / ☆ bonus star. */
    readonly mainGoal: string;
    readonly bonus: string;
    /** Overclock row of the lab (the shared `hud` keys are left to the main mode). */
    readonly ocHint: string;
    readonly overclock: string;
    readonly zoneBlue: string;
    readonly zoneYellow: string;
    readonly zoneRed: string;
    /** v3 order board / star badge. `{n}` earned of `{max}`. */
    readonly bestOf: string;
    readonly teachOf: string;
    readonly thisOf: string;
    /** First unmet request of a cleared order, on its card. */
    readonly nextReq: string;
    readonly resume: string;
    readonly starsTitle: string;
    readonly teachOnlyStar: string;
    /** Live check of one request on the build page. */
    readonly checkOk: string;
    readonly checkOver: string;
    readonly checkPending: string;
    /** v3 power panel: warning, default tip, suggestions (`{n}` detents, `{v}` value). */
    readonly ocWarn: string;
    readonly ocTip: string;
    readonly ocNudgeUp: string;
    readonly ocNudgeDown: string;
    readonly ocNudgeHere: string;
    readonly ocRedTip: string;
    /** v3 result panel: readouts, one suggestion, buttons. */
    readonly readEdge: string;
    readonly readOc: string;
    readonly atEdge: string;
    readonly sugRed: string;
    readonly sugCore: string;
    readonly sugAlmost: string;
    readonly sugParts: string;
    readonly tune: string;
    readonly retry: string;
    /** Measured value next to a request on the result panel. */
    readonly actualParts: string;
    readonly actualMass: string;
    readonly actualTime: string;
    /** Clash rail: the overclock this run uses. */
    readonly ocUsed: string;
    readonly clients: Readonly<Record<LabClientId, { readonly name: string; readonly car: string; readonly line: string }>>;
  };
  /** Breakout Campaign (`/` hub, salvage 3-pick-1, garage upgrades, Zone 1-6, GATE-0). */
  readonly campaign: {
    readonly hubTitle: string;
    readonly gateTitle: string;
    readonly gateLamps: string;
    readonly gateSub: string;
    /** Banner + top-bar copy once all six lamps are dark (GATE-0 open). */
    readonly gateOpenSub: string;
    readonly gateOpenCta: string;
    readonly gateLockedSub: string;
    readonly gateResultTitle: string;
    readonly gateResultDesc: string;
    readonly gatePhaseLocked: string;
    /** Short chip for the build page (`gatekeeper › door`), kept short so the chip row never clips it. */
    readonly gateFlowChip: string;
    readonly gatePhaseNames: Readonly<Record<'gatekeeper' | 'door', string>>;
    readonly gateCrackTitle: string;
    readonly gateCrackDesc: string;
    readonly gateBrokenBanner: string;
    readonly gateBrokenCta: string;
    readonly overloadUnlockedBadge: string;
    readonly overloadPickLabel: string;
    readonly overloadPlain: string;
    readonly overloadBtn: string;
    readonly overloadHint: string;
    readonly collectionOwned: string;
    readonly collectionMaxed: string;
    readonly collectionStages: string;
    readonly collectionStars: string;
    readonly masteryTitle: string;
    readonly achFullCodex: string;
    readonly achFullMaxStars: string;
    readonly achAllStagesStars: string;
    readonly protoSlotEmpty: string;
    readonly protoNames: Readonly<Record<PrototypeSourceId, string>>;
    readonly firstHint: string;
    readonly firstCta: string;
    readonly continueCta: string;
    /** Banner headline once every stage is cleared, and its sub line. */
    readonly allClearBanner: string;
    readonly allClearSub: string;
    /** The bay's endless best chip, `{n}` = round. */
    readonly endlessChip: string;
    readonly garageBtn: string;
    readonly garageTitle: string;
    readonly garageClose: string;
    readonly scrapLabel: string;
    readonly scrapUnit: string;
    readonly ownedTitle: string;
    readonly blueprintsTitle: string;
    readonly blueprintsEmpty: string;
    readonly weldBtn: string;
    readonly weldCost: string;
    readonly upgradeBtn: string;
    readonly upgradeCostCopy: string;
    readonly upgradeCostScrap: string;
    readonly upgradeCostMix: string;
    readonly maxedTag: string;
    readonly copiesTag: string;
    readonly starLabel: string;
    readonly chassisOwnedTitle: string;
    readonly chassisSwitch: string;
    readonly chassisLocked: string;
    readonly starOverrideHint: string;
    readonly slotStarBtn: string;
    readonly filterAll: string;
    readonly filterLabels: Readonly<Record<PartFamily, string>>;
    readonly salvageTitle: string;
    readonly salvageSub: string;
    readonly salvagePickNew: string;
    readonly salvagePickCopy: string;
    readonly salvageScrapNote: string;
    readonly salvageBtn: string;
    readonly newPartBadge: string;
    readonly enemyNewHint: string;
    readonly enemyChassisTag: string;
    readonly conveyorBadge: string;
    readonly conveyorPickStep: string;
    readonly conveyorPrompt: string;
    readonly conveyorReady: string;
    readonly modeDockTitle: string;
    readonly rogueBtn: string;
    readonly rogueSub: string;
    readonly dailyBtn: string;
    readonly dailySub: string;
    readonly rogueLocked: string;
    readonly returnToHub: string;
    readonly phase1CertBadge: string;
    readonly phase1CertTitle: string;
    readonly phase1CertDesc: string;
    readonly phase2CertBadge: string;
    readonly phase2CertTitle: string;
    readonly phase2CertDesc: string;
    readonly unlockableRewardBanner: string;
    readonly rogueCertTitle: string;
    readonly breakoutCertTitle: string;
    readonly protoRewardBanner: string;
    readonly chassisRewardBanner: string;
    readonly scrapRewardChip: string;
    readonly backToHub: string;
    readonly lockedStage: string;
    readonly trackMods: Readonly<Record<TrackMod, { readonly name: string; readonly desc: string }>>;
    readonly zones: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6, { readonly name: string; readonly sub: string }>>;
    readonly stages: Readonly<Record<string, { readonly name: string; readonly line: string }>>;
  };
  /** Dual-mode Free Test Bench (Sandbox) strings. */
  readonly sandbox: {
    readonly menuItem: string;
    readonly pill: string;
    readonly rogueBtn: string;
    readonly title: string;
    readonly rivalLabel: string;
    readonly wallName: string;
    readonly selfRival: string;
    readonly setSelfRival: string;
    readonly randomRig: string;
    readonly clearRig: string;
    readonly undoBtn: string;
    readonly chassisShort: Readonly<Record<ChassisId, string>>;
    readonly needPart: string;
    readonly winTag: string;
    readonly loseTag: string;
    readonly firstLost: string;
    readonly rivalFirstLost: string;
    readonly shakeoffTag: string;
    readonly deltaFaster: string;
    readonly deltaSlower: string;
    readonly hint: string;
    readonly selfSaved: string;
  };
}

const ZH_MESSAGES: ClashMessages = {
    meta: {
      title: 'RIG-0 // 怪机器工坊',
      subtitle: '造出第 0 号原型机',
    },
    lang: {
      toggleTitle: '语言 / Language',
    },
    units: {
      joules: 'J',
      kg: 'kg',
      hp: 'HP',
      seconds: '秒',
      minutes: '分',
      newtons: 'N',
    },
    hud: {
      round: '轮次',
      roundOf: '第 {n} / {total} 轮',
      integrity: '完整性',
      overclock: '超频',
      zoneBlue: '蓝区',
      zoneYellow: '黄区',
      zoneRed: '超临界',
      predicted: '预测冲击',
      idle: '待发车',
      mute: '静音',
      unmute: '取消静音',
      restart: '重开',
      codex: '零件图鉴',
      vsBadge: '挑战',
      pull: '开始对战',
      locked: '先装上零件',
      noFreeSlot: '没有空槽，拖到槽位可替换',
      install: '装入',
      starUp: '叠星',
    },
    info: {
      mass: '重量',
      hp: '耐久',
      thrust: '推力',
      power: '冲击',
      slot: '槽位',
      perk: 'Lv.3',
      close: '关闭',
      inspect: '看属性',
      inspectOn: '点零件看属性中',
      inspectHint: '点任意零件看属性（暂不装入）',
      opponent: '对手',
      opponentTitle: '对手预览',
      opponentOc: '超频',
      wall: '杂物墙：没有零件，撞开就行',
      startBattle: '开始对战',
      startLocked: '先装上零件',
      pickFirst: '先选 1 个零件',
      installed: '已装',
      offered: '传送带',
      battle: '对战',
      prep: '备战',
      menu: '菜单',
      holdUpright: '竖起手机继续备战',
      backToPrep: '回到备战',
      resultWin: '本轮通过',
      resultLoss: '本轮失利',
      seeCertificate: '查看证书',
      tapToRead: '点一个零件看属性',
      details: '详情',
      installAndGo: '安装并开战',
      impact: '冲击',
      you: '我方',
      evShake: '{who}的{part}震脱了',
      evYank: '{part}被磁铁吸走',
      evFirst: '首次碰撞',
      totalImpact: '累计',
      prepNextRound: '准备第 {n} 轮',
      roundDone: '已完成 {n}/{total}',
    },
    preview: {
      target: '目标槽 {slot}',
      stat: '重 {mass}kg · 耐久 {hp}',
      replace: '替换 {name}',
      star: '叠星 Lv.{from} → Lv.{to}',
      delta: '重量 {mass}kg · 耐久 {hp}',
      install: '安装',
      snapNew: '装入 ⟶ {slot}',
      snapReplace: '替换 ⟶ {slot} {name}',
      snapStar: '升星 ⟶ {slot} ★{to}',
      predicted: '预测 {from} → {to} J',
      recommended: '推荐',
      tapAgain: '再点一次或按「安装」确认',
      goNew: '装到{slot}',
      goStar: '升星{slot} ★{to}',
      goReplace: '替换{slot}',
      goAndFight: '装到{slot}并开战',
      chipNew: '装入·{slot}',
      chipStar: '升星·{slot}',
      chipReplace: '替换·{slot}',
      tapSlot: '点车上亮起的槽，可改装到那里',
      uninstall: '卸下',
      uninstalled: '已卸下，可重新选',
      onlyReplace: '之前回合的零件只能被替换',
      uninstallRepick: '卸下重选',
      leavesBench: '卸下后离开返修台，回传送带重选',
      leavesBenchSwap: '卸下后离开返修台，未用的重洗作废；想重洗请先重洗',
    },
    guide: {
      card: '① 点亮着的火箭，先看它的属性',
      slot: '② 装到发亮的尾槽（也可以直接拖过去）',
      lever: '③ 按下方「开始对战」发车',
    },
    brief: {
      threat: {
        lift: '对手带弹簧或铲刀，会把你挑飞',
        blast: '对手带爆裂核心，近身会炸',
        speed: '对手超频偏高，冲得更猛',
        punch: '对手前置重件，撞击很重',
        plain: '对手配置朴素，比拼推力和耐久',
      },
      recommend: '推荐「{name}」：{reason}',
      reason: {
        light: '更轻，它的铲子铲不起比自己轻的车',
        hp: '更耐撞，扛得住冲击',
        power: '撞击加成更高，先手压制',
      },
    },
    threat: {
      name: {
        lift: '挑飞流',
        blast: '爆破流',
        speed: '速攻流',
        punch: '重拳流',
      },
      counter: {
        lift: '对铲子别比它重（它只铲得起更重的车）；对弹簧就把耐久堆厚，扛住落地那一下',
        blast: '皮厚、扛得住那一下的车',
        speed: '吃得住首撞、再慢慢耗它的车',
        punch: '耐久堆厚、推力够猛的车——正面对撞也不吃亏',
      },
    },
    hint: {
      build: '传送带 3 选 1 · 轻点同名零件优先叠星 · 拖到槽位可指定位置或替换，已装零件也可拖到别的槽 · 拧旋钮超频，黄区起发射可能震脱零件 · 按「开始对战」发车',
      repair: '返修台 · 可重洗传送带换掉 1 个旧件，或拖动已装零件换槽（目标有件则互换）、改超频档位 · 本轮刚装的零件（含升星）可卸下重选 · 不会白送净零件 · 调好立刻复仇重战',
      refit: '这一轮可以点「底盘」换底盘（三选一）· 常规班次稳，越级悬赏险但奖励紫金零件与扩展槽',
      bounty: '常规班次还是越级悬赏 · 点开悬赏看敌方图标与弱点',
      finalRound: '终局 · 调好配装与超频，开始对战',
      spaceLocked: '弹窗打开时无法用空格发车',
    },
    tips: {
      overclock: '超频拧得越高撞得越狠；但从黄区起，发车时零件可能被震脱，拧进红色超临界区更容易掉',
      repairFull: '返修台：先点「重洗传送带」换 1 个零件；本轮刚装的零件（含升星）点开可卸下重选（会离开返修台，所以要重洗请先重洗）；或直接点「复仇重战」即可再打一次；完整性还剩 {left} / {cells} 格，掉光才报废',
      repairShort: '维修台：重洗传送带、换槽或卸下本轮零件重选后，点「复仇重战」',
      bounty: '可以试试越级悬赏：对手更重，但赢了会掉紫金零件和一个扩展槽',
      dismiss: '知道了',
    },
    learn: {
      firstClear: '撞穿了！从下一轮起是真对手：把它顶出轨道或打穿底盘就赢。先点顶栏 ⚔ 看它怎么赢你，再挑克制它的零件',
      foeTrick: '它的套路：{name}——{what}',
      foePlain: '它的套路：{what}',
      foeBeat: '怎么破：{counter}',
      foePlainBeat: '怎么破：推力和耐久堆得比它高就行',
      foeWeak: '它的弱点（带这类零件打它）：{list}',
      foeWeight: '重量：你 {me} kg · 它 {foe} kg',
    },
    strategy: {
      menu: '攻略',
      title: '攻略',
      subtitle: 'FIELD NOTES',
      close: '关闭',
      winTitle: '怎么赢一局',
      winLines: [
        '把对手顶出轨道，或打穿它的底盘，就赢；时限到了按双方剩余耐久的比例判，打平算你赢（撞墙那轮时限内没撞穿就算没过）',
        '重量：越重越难被普通撞击顶出轨道，但冲得慢，还会被比你轻的铲子铲起来',
        '推力：冲得越猛撞得越狠，也能抢在时限前收工',
        '耐久：越厚越扛打，能硬吃对手那一下',
      ],
      trickTitle: '四种套路，怎么破',
      trickRow: '{name}：{what}。怕{counter}',
      cycleTitle: '羁绊',
      cycleLines: [
        '同一羁绊装 2 种不同零件起效，3 种解锁额外效果；同一零件叠星不算两种',
        '对手预览和悬赏卡上的图标，就是它押的羁绊',
        '各羁绊的效果在 ☰ 菜单「图鉴」里',
      ],
      knobTitle: '超频怎么拧',
      knobLines: [
        '蓝区（×{blue} 以内）：放心拧，撞得更狠，没有风险',
        '黄区（×{yellow} 起）：更狠，但发车时零件可能被震脱',
        '红区（×{red} 起）：震脱更频繁，还能破甲——要拼命时才用',
      ],
      bountyTitle: '悬赏接不接',
      bountyLines: [
        '第 {from}–{to} 轮可以选越级悬赏：对手比本轮该有的更重',
        '{reward}',
        '完整性只剩 1 格时，稳一点打常规班次',
      ],
      loseTitle: '输了怎么办',
      loseLines: [
        '完整性 {cells} 格：输一次掉 1 格，进返修台；格子掉光才报废',
        '返修台会写这次输在哪、往哪调：重洗传送带换件、拖动零件换槽、改超频，本轮刚装的零件（含升星）也能卸下重选',
        '调好点「复仇重战」，同一个对手再打一次',
      ],
      listSep: '、',
    },
    onboarding: {
      menu: '玩法说明',
      title: 'RIG-0 玩法说明',
      subtitle: 'HOW TO PLAY',
      step: '第 {n} / {total} 屏',
      next: '下一屏',
      back: '上一屏',
      skip: '跳过',
      done: '开始装机',
      screens: [
        {
          title: '三选一 · 装上车 · 开战对撞',
          lines: ['① 传送带三选一，拖进槽位装上车', '② 装好后按「开始对战」，两车在单轨上迎面撞', '③ 重量、推力、耐久决定谁被撞出轨道'],
        },
        {
          title: '输了不是结束',
          lines: ['{rounds} 轮打满就是出厂，每赢一轮推进一步', '输了不结束：完整性 {cells} 格，每输一次掉 1 格进维修台', '把零件装回去就能复仇重战；格子掉光才会报废'],
        },
        {
          title: '看对手，再调整',
          lines: ['第 2 轮起：先看对手的主要威胁，再挑零件', '第 3 轮起：常规班次，或越级悬赏换个更重的对手', '随时点 ☰ →「玩法说明」回看整套说明'],
        },
      ],
    },
    banner: {
      clear: '第 {n} 轮 通过',
      scrap: 'UNIT-0 报废',
      repair: '损失 1 格完整性 · 返修后可重战',
      factory: '全六轮通过 · 出厂',
      finalClear: '终局通过',
      endlessClear: '第 {n} 轮 通过 · 无尽第 {lap} 圈',
      endlessTop: '第 {n} 轮 通过 · 无尽毕业',
      endlessScrap: '第 {n} 轮 报废 · 无尽结束',
    },
    rounds: ['杂物墙', '新手班次', '底盘改装', '高阶班次', '满配班次', '终局'],
    roundStatus: {
      pending: '未开始',
      active: '进行中',
      won: '通过',
      avenged: '返修后通过',
      failed: '失败',
    },
    rarity: { C: '白阶', R: '蓝阶', E: '紫阶', L: '金阶' },
    star: ['Lv.1', 'Lv.2', 'Lv.3'],
    slot: {
      ext_front: '前扩展架',
      front: '前械',
      top: '顶舱',
      core: '核心',
      back: '尾舱',
      ext_rear: '后扩展架',
    },
    family: {
      propulsion: '推进',
      front: '前械',
      core: '核心',
      toy: '玩具',
    },
    chassis: {
      standard: {
        name: '标准试验底盘',
        desc: '24kg / 95HP · 自带后扩展架（共 5 槽）· 均衡无惩罚',
      },
      feather: {
        name: '碳纤轻跃底盘',
        desc: '14kg / 70HP · 推力利用率 +25% · 地形减速减半 · 己方端磁吸缓冲：负向冲量与硬直减半',
      },
      crawler: {
        name: '履带重压底盘',
        desc: '38kg / 135HP · 解锁全部 6 槽 · 受击击退 -25% · 打滑与挑飞只减半，并不免疫',
      },
    },
    parts: {
      rocket: {
        name: '工业火箭',
        effect: '稳定直推，不挑对手 · 新手首选',
        perk: '首撞热浪灼伤敌方前件',
      },
      firework: {
        name: '土制烟花簇',
        effect: '多段脉冲加速 · 被毁或震脱时朝敌方齐射 3 发小爆竹',
        perk: '齐射 6 发，并击穿焊枪护盾',
      },
      twin_turbo: {
        name: '双联涡扇',
        effect: '推力每秒攀升 18%',
        perk: '攀升速率翻倍',
      },
      nitro_brake: {
        name: '液氮急刹口',
        effect: '接触前 0.15 秒急刹再爆冲 · 高速敌车陷入 0.5 秒过伸易伤',
        perk: '额外冻结敌方推进 0.5 秒',
      },
      gas_canister: {
        name: '失控煤气罐',
        effect: '推力强劲 · 被毁或震脱后化作 26 HP 爆裂飞弹',
        perk: '飞弹附带击退',
      },
      warp_thruster: {
        name: '瞬冲脉冲喷口',
        effect: '发车 0.35 秒触发一次瞬冲前冲',
        perk: '首撞自身反冲减半',
      },
      anvil: {
        name: '铸铁重砧',
        effect: '纯粹的重击：没有花招，靠分量砸穿',
        perk: '耐久提至 190，每次碰撞眩晕减半',
      },
      spring: {
        name: '超级弹簧锤',
        effect: '把敌方弹向空中，落地再砸一次',
        perk: '己方更轻时二次砸击伤害 +55%',
      },
      wedge: {
        name: '楔形铲刀',
        effect: '挑飞比自己重的对手，并顺势推进压迫其后方',
        perk: '挑飞击退距离 +45%',
      },
      oil_sprayer: {
        name: '机油喷洒器',
        effect: '在敌方半场铺设 2.6 秒油区 · 超过 34kg 的重车踩上打滑',
        perk: '油区被热系撞击后点燃灼烧',
      },
      buzzsaw: {
        name: '圆盘电锯',
        effect: '每次贴身最多 3 段削锯 · 专克厚甲',
        perk: '锯毁敌件回复自身 18 HP',
      },
      suction_grapple: {
        name: '吸盘钩爪',
        effect: '距离 2.6 米发射 · 拽停对手，撞后持续牵引不让其脱身',
        perk: '顺带扯坏敌方 1 件前排配件',
      },
      bomb: {
        name: '爆裂核心',
        effect: '首次碰撞即引爆，造成 1.45 倍冲击',
        perk: '底盘归零同帧引爆，按剩余完整性裁决',
      },
      magnet: {
        name: '工业大磁铁',
        effect: '近身吸走 12kg 以内的前件，为自己增重',
        perk: '上限提至 17kg',
      },
      reflect_mirror: {
        name: '动量反射镜',
        effect: '反弹 50% 受击伤害（随重量比放大，封顶 1.4 倍自身最高件耐久）· 自身减伤 30%',
        perk: '反伤比例升至 75%',
      },
      mag_thief: {
        name: '磁暴偷件线圈',
        effect: '首撞同帧从对手抢走 1 件 10kg 以内的配件（不含核心）· 满槽时转为 +90N 临时推力',
        perk: '抢来的零件直接多 1 层星级',
      },
      microwave_core: {
        name: '微波炉过载芯',
        effect: '超过 1.40 倍后每 +0.1 倍附加 10% 护甲穿透',
        perk: '红区首撞电磁震荡，减敌推 0.5 秒',
      },
      chrono_watch: {
        name: '老怀表滞缓核',
        effect: '敌方撞击硬直 +50% · 己方硬直减半',
        perk: '底盘归零前保命 1 次，保留 18 HP',
      },
      duck_head: {
        name: '橡皮鸭头',
        effect: '40% 概率造成 ×1.5 暴击',
        perk: '暴击率升至 65%',
      },
      scream_chicken: {
        name: '尖叫橡皮鸡',
        effect: '每次受击使全队暴击倍率 +0.2 倍（0.25 秒冷却，上限 +0.8 倍）',
        perk: '尖叫声波把对方击退 0.35 米',
      },
      toaster_eject: {
        name: '烤面包机弹射座',
        effect: '撞前抬升车体，伤害跳过前排行直击上/后槽 · 无配件时漏到底盘只吃 65%',
        perk: '喷出两片焦吐司挡掉 1 次前排伤害',
      },
      inflatable_hammer: {
        name: '充气大头锤',
        effect: '超轻高击退 · 自身反冲减小 · 令对方高抬头失衡',
        perk: '第 2 次命中使敌方熄火 0.45 秒',
      },
      mini_welder: {
        name: '迷你焊枪臂',
        effect: '每秒修复底盘与前件耐久，附带少量减伤护盾',
        perk: '开局焊 1 层铁皮抵消首撞 35% 伤害',
      },
      crown_beacon: {
        name: '零号王冠灯塔',
        effect: '全车触发概率 +18%',
        perk: '全槽配件耐久与推力 +20%',
      },
      bumper_pad: {
        name: '碰碰车保险杠',
        effect: '比铁砧轻、更耐撞，冲击稍弱',
        perk: '耐久与冲击升至 1.55 倍',
      },
      jet_skates: {
        name: '喷气旱冰鞋',
        effect: '只有 2kg 的推进器，推力略低于火箭',
        perk: '耐久与推力升至 1.55 倍',
      },
      party_horn: {
        name: '派对喇叭',
        effect: '很轻的顶舱件，冲击 +8%',
        perk: '耐久与冲击升至 1.55 倍',
      },
    },
    synergy: {
      trickster: {
        name: '轻盈鬼手',
        bonus: '挑飞与反弹门槛降低，偷件与铺油效果 +25%',
        perk: '己方更轻时，每少 1kg 获 +1% 减伤（封顶 30%）与 +1.2% 挑飞动能（封顶 +35%）',
      },
      juggernaut: {
        name: '重装压路机',
        bonus: '底盘与前件护甲 +22%',
        perk: '普通击退与地形减速减半（依旧怕铲、怕油）',
      },
      thermo: {
        name: '热力学灾难',
        bonus: '爆破与灼烧伤害 +30%',
        perk: '己方零件被震脱或击碎时，向敌方射出 18 HP 灼热碎片',
      },
      toybox: {
        name: '荒诞玩具箱',
        bonus: '暴击概率 +15%',
        perk: '每次暴击令敌方失衡打滑 0.3 秒，并叠一层 +10% 冲击易伤',
      },
    },
    synergyTier: {
      bonus: '2 件',
      perk: '3 件',
    },
    bounty: {
      regular: '常规班次',
      bounty: '越级悬赏',
      badge: '悬赏',
      reward: '击败必掉紫/金 3 选 1，并解锁 1 个扩展槽',
      choose: '本轮打谁',
      weaknessTitle: '弱点',
      weakness: {
        oil: '怕油',
        wedge: '怕铲',
        steal: '怕偷',
        saw: '怕锯',
        blast: '怕爆',
      },
      bring: {
        trickster: '带轻盈鬼手：铲飞、铺油、偷件',
        juggernaut: '带重装压路机：正面碾碎',
        thermo: '带热力学灾难：范围爆裂破片',
        toybox: '带荒诞玩具箱：高位直穿与暴击',
      },
    },
    popup: {
      quack: '嘎! ×1.5',
      partOff: '零件掉了!',
      partLost: '零件飞脱!',
      shakeOff: '超频震脱!',
      enemyShakeOff: '对面震脱!',
      secondSlam: '二次砸击!',
      boom: '轰!',
      magnetYank: '磁铁扯件!',
      magnetLost: '前件被扯飞!',
      steal: '偷件得手!',
      stolen: '配件被偷!',
      reflect: '反射!',
      lift: '挑飞!',
      saw: '锯!',
      scream: '尖叫 +{n}x',
      burn: '灼烧!',
      slip: '打滑!',
      stall: '熄火!',
      toastBlock: '吐司挡下!',
      chronoSave: '怀表保命!',
      oilSpray: '铺油!',
      grapple: '钩爪!',
      missile: '爆裂飞弹!',
      cracker: '爆竹齐射!',
      shrapnel: '灼热碎片!',
      weldPlate: '铁皮挡下!',
      joules: '{n} J',
    },
    repair: {
      title: '返修台',
      why: '败因：{reason}',
      reshuffle: '重洗传送带',
      swapOnly: '重洗的零件只能替换已装零件',
      retry: '复仇重战',
      reshufflesUsed: '本次重洗已用',
      fixTitle: '这次输在哪',
      causeLine: '{title}：{cause}',
      cause: {
        rail: '整车被顶出轨道',
        durability: '底盘被打穿',
        trade: '同归于尽，裁决吃亏',
        clock: '时限到，剩余耐久比例输给了对手',
        wall: '时限内没撞穿墙',
      },
      axis: {
        ballast: { tip: '再加一点配重，把被顶开的那一下吃掉', cost: '推力和机动，先手可能没了' },
        lighter: { tip: '减点重量，别比它重——它的铲子只铲得起更重的车', cost: '被普通撞击推开时更吃亏' },
        hp: { tip: '把耐久再堆厚一点，硬吃这一撞', cost: '同样的选件预算，冲击和速度就少一分' },
        thrust: { tip: '把推力再往上顶一点，抢在时限前收工', cost: '车身稳定，超频调高还更容易震脱零件' },
      },
      tradeoff: '可以尝试{tip}，但会牺牲{cost}。',
      background: '对手偏「{name}」——这类套路怕{counter}。',
      again: '上次输在{cause}',
      detailOpen: '看诊断',
      detailClose: '收起',
      hotNote: '旋钮已过蓝区：发射时零件可能被震脱。',
    },
    codex: {
      title: '零件图鉴',
      subtitle: 'UNIT CODEX',
      tripoTag: 'Tripo GLB',
      proceduralTag: '程序化潮玩几何',
      prompt: '生成提示词',
      modelVersion: '模型版本',
      tris: '三角面',
      genSeconds: '生成耗时',
      sizeBytes: '文件大小',
      originNote: '只为真实存在的 Tripo 模型展示生成信息；程序化部件如实标注。',
      notReady: '模型尚未就绪',
      close: '关闭',
      rarityTitle: '稀有度',
      synergyTitle: '羁绊',
      chassisTitle: '底盘',
      progressUsed: '已入库 {n} / {total}',
      progressGold: '镀金 Lv.3 {n} / {total}',
      unlogged: '未入库',
      goldTag: 'Lv.3 镀金',
      usePrefix: '作用：',
      counterPrefix: '反制：',
      partUse: {
        rocket: '稳定直推的主力发动机',
        firework: '多段脉冲提速，被毁时反打一轮',
        twin_turbo: '越拖越强的推背',
        nitro_brake: '临撞急刹再爆冲，打乱高速对手',
        gas_canister: '猛推，被毁后变爆裂飞弹',
        warp_thruster: '发车瞬冲，抢一次先手',
        anvil: '纯靠分量砸穿正面的重锤',
        spring: '把人弹飞、落地再补一刀',
        wedge: '铲飞更重的对手并顺势压上',
        oil_sprayer: '在敌半场铺油，专治重车',
        buzzsaw: '贴身连锯，专啃厚甲',
        suction_grapple: '拽停对手，不让它拉开距离',
        bomb: '首撞引爆，换一次高额冲击',
        magnet: '近身夺件，把别人的重量变成自己的',
        reflect_mirror: '把受击的一部分原样还回去',
        mag_thief: '首撞抢人一件，顺手涨推力',
        microwave_core: '高倍超频下削甲',
        chrono_watch: '拖慢对手节奏，底盘归零前保一次命',
        duck_head: '概率暴击的小玩具',
        scream_chicken: '越挨打越凶，逼对手速战',
        toaster_eject: '撞前抬车，伤害绕开前排',
        inflatable_hammer: '轻敲高击退，顶乱对手姿态',
        mini_welder: '边打边修，拖长对耗',
        crown_beacon: '给全车加成，越早装越值',
        bumper_pad: '偏重、很耐撞的前排护件',
        jet_skates: '极轻的推进器，省重量换速度',
        party_horn: '很轻的顶舱件，补一点冲击',
      },
      partCounter: {
        rocket: '靠耐久扛过直推，或用更高推力先撞到它',
        firework: '先手贴脸，别让它拖到第二段脉冲',
        twin_turbo: '速战速决，拖得越久它推得越狠',
        nitro_brake: '被刹停时别硬顶，留足推力再冲一次',
        gas_canister: '先拆它的尾部，避免在它旁边收尾',
        warp_thruster: '堆厚耐久和重量，吃住一次瞬冲的位移',
        oil_sprayer: '压住车重，或避开它铺油的那半场',
        magnet: '前排换成抢不动的大件，让它吸空',
        reflect_mirror: '少打正面，反弹回来的正是你自己的力',
        mag_thief: '把值钱的小件往后放，让它顺手拿不到',
        chrono_watch: '速战速决，拖久了它的节奏优势更明显',
        duck_head: '用稳定输出压过概率，别等它自己哑火',
        scream_chicken: '先手速攻，别给它越挨越凶的时间',
        toaster_eject: '打它的后排，抬车不等于全身都免疫',
        mini_welder: '一波爆发打穿，别和它比慢速对耗',
        crown_beacon: '开局就压它，别让它把加成装满',
        bumper_pad: '绕开正面，从顶部和尾部找突破',
        jet_skates: '用一次重击换它一次轻推，别被数量拖死',
        party_horn: '先手压制，别让它稳定补伤',
      },
    },
    garage: {
      button: '车库',
      title: '冠军车库',
      subtitle: 'GARAGE · 质检勋章',
      tabGarage: '车库',
      tabBadges: '勋章',
      empty: '车库还是空的。打通 6 轮拿到出厂证，整机会自动入库。',
      wallNote: '最多保留最近 {n} 台，只存挑战码，不存截图。',
      slots: '{n} / {total} 台',
      model: '型号',
      chassis: '底盘',
      synergy: '主羁绊',
      noSynergy: '无',
      shield: '剩余完整性',
      savedAt: '入库时间',
      serial: '编号',
      photoLoading: '定妆照拍摄中…',
      photoFailed: '定妆照暂不可用',
      viewCertificate: '重看出厂证',
      copyCode: '复制挑战链接',
      copied: '已复制',
      copyFailed: '复制失败，请手动选择',
      setTarget: '设为靶车自测',
      setTargetNote: '会立刻重开一局，第 6 轮由这台车守关。',
      back: '返回车库',
      close: '关闭',
      badgeProgress: '已解锁 {n} / {total}',
      badgeLocked: '未解锁',
      badgeUnlocked: '已解锁',
      badgePreview: 'v0.2 预告',
      toastTitle: '质检勋章解锁',
    },
    achievements: {
      david_stone: { name: '大卫之石', desc: '己方总质量比对手轻 15 kg 以上，仍然反杀获胜。' },
      supercritical_miracle: { name: '超临界奇迹', desc: '在超临界红区（2.05x 以上）发车获胜，且没有零件被震脱。' },
      flawless_factory: { name: '零损出厂', desc: '2 格完整性一格没丢，一局通关 6 轮。' },
      star_craftsman: { name: '金星工匠', desc: '单局合出任意一件 Lv.3 质变零件。' },
      bounty_hunter: { name: '悬赏猎人', desc: '单局击败 2 个以上越级悬赏目标。' },
      master_trickster: { name: '鬼手制霸', desc: '以「轻盈鬼手」羁绊激活 3 件零件，通关 6 轮。' },
      master_juggernaut: { name: '压路机制霸', desc: '以「重装压路机」羁绊激活 3 件零件，通关 6 轮。' },
      master_thermo: { name: '灾难制霸', desc: '以「热力学灾难」羁绊激活 3 件零件，通关 6 轮。' },
      master_toybox: { name: '玩具箱制霸', desc: '以「荒诞玩具箱」羁绊激活 3 件零件，通关 6 轮。' },
      anti_predict_master: { name: '反预判大师', desc: '击败 ⚡ JEV 宿敌。v0.2 上线后开放，不计入 9/9。' },
    },
    certificate: {
      factoryTitle: '出厂证',
      scrapTitle: '报废证',
      endlessScrapTitle: '无尽报废证',
      endlessTopTitle: '无尽毕业证',
      serial: '编号',
      chassis: '底盘',
      overclock: '超频',
      maxJoules: '最大冲击',
      totalJoules: '累计冲击',
      rounds: '轮次',
      integrity: '完整性',
      model: '型号',
      challengeCode: '挑战码',
      copyLink: '复制挑战链接',
      copied: '已复制',
      copyFailed: '复制失败，请手动选择',
      restart: '再造一台',
      scrappedBy: '终结者',
      defeatReason: '败因',
      photoAlt: '机型定妆照',
      crownNote: '零号王冠',
      reasons: {
        wall_cleared: '杂物墙击穿',
        out_of_bounds: '被撞出轨道',
        core_destroyed: '底盘击毁',
        mutual_destruction: '同归于尽，按剩余完整性裁决',
        timeout: '时限到',
      },
    },
    ghost: {
      wall: '杂物墙',
      challenger: '挑战对手',
      feed: {
        kv: '云端幽灵池',
        empty: '暂无记录，已换用本地种子',
        unbound: '服务未绑定，已换用本地种子',
        disabled: '服务已关闭，已换用本地种子',
        jev: '⚡ JEV AI 选定对手',
      },
    },
    postgame: {
      roundOverload: '{round}·过{n}',
      roundDaily: '{round}·今日',
      roundEndless: '{round}·无尽',
      levelLabel: '过载等级',
      levelPlain: '普通',
      again: '再来一局',
      againLevel: '再来一局·过载 {n}',
      endlessGo: '继续 · 无尽试车',
      endlessLap: '无尽试车 · 第 {lap} 圈（每过一圈 Boss 回满完整性）',
      endlessReached: '这次坚持到第 {n} 轮',
      endlessBest: '本地最佳 · 第 {n} 轮',
      endlessNewBest: '新的本地最佳！',
      endlessTopped: '冲上 999 轮顶 · 无尽毕业',
      ruleLine: '过载 {n}：{rule}',
      rulesUpTo: '还叠加了下面每一级的规则',
      rules: {
        foeOc: '对手超频 +0.15',
        lockSlot: '顶舱锁住，少一个槽位',
        finalOc: '第 6 轮对手再超频 +0.35',
        noR5Pick: '第 5 轮不发零件',
        foeOc2: '对手再超频 +0.15',
      },
      newOverload: '解锁过载 {n}！',
      newPart: '新零件解锁：{part}',
      newPartNote: '下一局起会出现在传送带上（今日挑战除外）',
      unlockHow: {
        firstClear: '首次通关解锁',
        overloadClear: '过载 {n} 通关解锁',
        daily: '完成一次今日挑战解锁',
      },
      daily: '今日挑战',
      dailyTitle: '今日挑战 · {day}',
      dailyNote: '今天所有人用同一套传送带和对手',
      dailyStage: '过关 {n}/6',
      dailyCleared: '6/6 全部通关',
      sending: '正在上传成绩…',
      offline: '暂时连不上排行榜，这局成绩没有上传',
      unverified: '这局没有计入排行榜',
      first: '今天第一位挑战者！',
      beat: '超过了今天 {p}% 的挑战者',
      keepGoing: '成绩已记下，再挑战一次往前冲！',
      share: '分享战报',
      shareCopied: '战报已复制',
      shareFailed: '复制失败，请手动复制',
      shareDone: '已分享',
      shareText: 'RIG-0 今日挑战 {day}\n{grid}\n{stage} · {j} J\n{url}',
      board: '今日排行榜',
      boardLoading: '读取中…',
      boardOffline: '排行榜暂时打不开',
      boardEmpty: '今天还没有人上榜',
      boardYou: '我',
      boardMine: '我的位置：超过 {p}% 的挑战者',
      boardMineRank: '我的位置：第 {n} 名',
      lockedTag: '未解锁',
      boardTotal: '今天 {n} 人上榜',
      stageCleared: '通关',
      stageReached: '第 {n} 轮',
      backFree: '回到自由模式',
      dailyAgain: '再挑战一次',
      close: '收起',
    },
    changelog: {
      menu: '版本记录',
      title: '版本记录',
      subtitle: 'SERVICE LOG',
      versionLine: '版本 {v}',
      note: '从新到旧，只记玩家看得到、感觉得到的变化。',
      current: '当前版本',
      close: '关闭',
      versionTag: 'v{v}',
      releases: {
        '0.6.0': {
          changes: [
            '通关后可以继续骑：第 6 轮出厂后一键「继续 · 无尽试车」，同一台车一路冲到 999 轮顶，每过一圈 Boss 回满完整性',
            '无尽越往后越狠：对手逐圈加星、上重件、换履带底盘，超频一路爬到红区；本地记下你骑到的最深一轮',
            '结算证书换新装：无尽报废证 / 无尽毕业证，工位也常驻「无尽最佳」读数',
            '零号工位收拾利索：同屏只讲一件事的横幅、全通关表彰、原型件灯点直接标在槽位上、按钮更好按了',
          ],
        },
        '0.5.0': {
          changes: [
            '三十关推图 + 六盏红灯的完整战役：先撞飞闸前守门车，再拉满红区一头撞穿 GATE-0 铁门，领《0 号出厂证》',
            '撞穿闸门后开放无尽过载 1–5 阶：工位可以直选阶位开局，每一阶都写明它加什么规矩；每日质检仍是全服同种',
            '车库随时能看到收尾进度：已入库几件、几件练到三星、三十关里几关拿满星，三项终局徽章点亮即收口',
            '四条赛道词条都会真的改变手感：油污打滑、高压电弧、断桥短轨、限时压榨',
          ],
        },
        '0.4.3': {
          changes: [
            '不再一上来弹说明：第 1 轮手把手装件开战，撞穿墙后告诉你下一轮怎么赢、先看什么',
            '对手预览先说它靠什么赢、怎么破、它的弱点，还能对比双方车重',
            '☰ 菜单新增「攻略」：怎么赢一局、四种套路怎么破、超频三个区、悬赏接不接、输了怎么办',
            '输了会说清真实败因和往哪调；对付铲子和弹簧的推荐改对了',
          ],
        },
        '0.4.2': {
          changes: [
            '第一次玩会先看 3 屏玩法说明，之后随时能从 ☰ 菜单「玩法说明」回看',
            '第一次超频、第一次维修和第一个悬赏轮各给一句提示，讲清能做什么、代价是什么',
            '菜单底部显示当前版本，点「版本记录」能看最近几次更新了什么',
            '车库收藏墙换上 10 枚工业质检勋章贴纸；分享链接附带游戏封面图',
          ],
        },
        '0.4.1': {
          changes: [
            '撞击更带劲：击爆时碎片、火星与飞胎四溅，重击伴随闪帧与速度线',
            '车间会震动：重击震倒背景的木箱与油桶，红区超频和决胜时警报灯闪烁',
            '手机对战镜头拉近、轨道下移；零件触发标签收窄，不再遮挡撞击点',
            '对战血条带掉血拖尾，左上角新增累计冲击；出厂证改按「印章 → 定妆照 → 结算」排列',
          ],
        },
        '0.3.1': {
          changes: [
            '决胜慢镜：出界或击毁的瞬间镜头慢放并推近，看清最后一击',
            '零件触发标注：关键零件生效时在原位弹出名字，一眼看出是谁触发的',
            '车间布景上新：背景墙、地面标尺与分道线，车底有柔和阴影',
            '底盘表情灯随冲刺、受击与胜负变化；新增随战况起伏的配乐',
          ],
        },
      },
    },
    ai: {
      badgeMatch: '⚡ JEV AI',
      badgeNemesis: '⚡ JEV 宿敌',
      anti_heavy: '针对重甲',
      anti_trickster: '针对奇袭',
      anti_thermo: '针对火力',
      anti_overclock: '针对超频',
      anti_toybox: '针对玩具',
      balanced_rival: '势均力敌',
    },
    difficulty: {
      label: '对手',
      normal: '普通',
      targeted: '🎯 针对',
      normalNote: '对手从对手池里随机挑选',
      targetedNote: '对手会研究你上一轮的配装，挑克制你的那台',
      menuItem: '对手：{mode}',
      fromNextRound: '从下一轮起生效',
      arrived: '🎯 对手研究了你的配装：{intent}',
      byJev: 'JEV 选定',
      bySim: '推演选定',
      intent: {
        anti_heavy: '针对你的重装',
        anti_trickster: '针对你的鬼手奇袭',
        anti_thermo: '针对你的火箭爆破',
        anti_overclock: '针对你的高超频',
        anti_toybox: '针对你的玩具',
        balanced_rival: '和你的配装势均力敌',
      },
    },
    lab: {
      title: '撞车实验室',
      tagline: '零号调机台专收难缠车。看工单，挑零件，拼一台车把它推下轨道。',
      chapter: '第一章 · 重量',
      teachOrder: '新手教学单',
      stamp: '搞定',
      starCount: '{n}/{max}',
      client: '客户',
      opponent: '对手车',
      goalLine: '过关目标：{goal}',
      goal: { out: '把对手车推下轨道', core: '打爆对手车核心（推下轨道不算）', wall: '全速撞穿铁门 18 块闸砖' },
      goalShort: { out: '把对手车推下轨道 →', core: '打爆对手车核心', wall: '撞穿铁门 →' },
      extrasLabel: '加星挑战',
      extra: {
        maxTick: '{sec} 秒内搞定',
        maxMass: '车重 ≤ {kg} kg',
        maxParts: '最多装 {n} 件',
        noPart: '不装「{part}」',
        noFamily: '不装推进件',
      },
      slotCap: '车位上限 {n} 件',
      capReached: '车位满了（最多 {n} 件），先拆一件',
      lockedPart: '自带零件，拆不掉',
      binPage: '零件箱 {page}/{pages}',
      binEmpty: '零件箱空了',
      emptyLaunch: '先从零件箱拖一件装上车',
      launch: '发车',
      running: '自动对撞中…',
      again: '回去改车',
      next: '接下一单',
      backToOrders: '工单列表',
      export: '导出试玩记录',
      copy: '复制到剪贴板',
      copied: '已复制',
      copyFailed: '复制失败，请手动选中复制',
      toEdge: '对手车离轨道边 {m} 米',
      coreBar: '对手车核心',
      cleared: '这单搞定！',
      notCleared: '差一点，再来',
      fail: {
        timeout: '时间到，对手车还在轨道上',
        selfOut: '你的车先掉下轨道了',
        mutual: '两车一起出局，这次不算',
        lost: '你的车先散架了',
        wrongGoal: '推下轨道不算，这单要打爆对手车核心',
      },
      thisShot: '这次',
      total: '本关最佳',
      timeline: '撞车过程',
      timelineEmpty: '全程正面硬推，没出别的招',
      beatAt: '{t}秒 {beat}',
      beats: {
        lift: '挑飞对手车',
        slam: '对手车重摔砸地',
        steal: '顺走对手车的{part}',
        yank: '吸走对手车的{part}',
        slip: '对手车打滑',
        projectile: '弹射物命中',
        reflect: '冲击反射回去',
        stun: '对手车被定住',
        bomb: '爆炸',
        saw: '锯中对手车',
        grapple: '钩住对手车',
        knock: '顶退 ×{mult}',
      },
      endOut: '对手车掉下轨道',
      endCore: '对手车核心被打爆',
      compare: '比上一次',
      compareFirst: '第一次',
      time: '用时',
      mass: '车重',
      parts: '件数',
      closest: '对手车离轨道边最近',
      meters: '米',
      you: '你的车',
      rival: '对手车',
      watching: '自动对撞中，看结果就行',
      watchingShort: '观看中',
      bonusLocked: '过关后才评加星',
      slotPips: '车位 {n}/{cap}',
      noControl: '撞车时不能操作，等结果',
      mainGoal: '过关',
      bonus: '加星',
      ocHint: '越右越猛，红区容易失稳',
      overclock: '动力超频',
      zoneBlue: '平稳',
      zoneYellow: '增压微晃',
      zoneRed: '过载失稳',
      bestOf: '最佳 {n}/{max}',
      teachOf: '教学 {n}/{max}',
      thisOf: '本次 {n}/{max}',
      nextReq: '还差：{req}',
      resume: '继续',
      starsTitle: '星级要求',
      teachOnlyStar: '教学单只有 1 颗过关星',
      checkOk: '✓ 现在满足',
      checkOver: '✗ 现在超了（不影响过关）',
      checkPending: '发车后才知道',
      ocWarn: '红区易失稳',
      ocTip: '往右推力更猛，红区容易甩件',
      ocNudgeUp: '右调 {n} 格，试试 ×{v}',
      ocNudgeDown: '往左调 {n} 格，回到 ×{v}',
      ocNudgeHere: '已调到 ×{v}，发车试试',
      ocRedTip: '过载容易甩件，往左调',
      readEdge: '最近距边 {d} 米',
      readOc: '本次超频 ×{v}',
      atEdge: '已到边缘，还没掉下去',
      sugRed: '先退出红区，再检查装配',
      sugCore: '换个能打爆核心的零件组合',
      sugAlmost: '差一点！右调一格再试',
      sugParts: '换个零件组合再试',
      tune: '调整超频',
      retry: '再试本单',
      actualParts: '实装 {n} 件',
      actualMass: '实重 {kg} kg',
      actualTime: '用时 {sec} 秒',
      ocUsed: '本次 ×{v}',
      clients: {
        duck: { name: '小黄鸭玩具厂', car: '@DUCK_LORD', line: '我们的鸭子车天天霸着测试轨，请它下去。' },
        quarry: { name: '矿山运输队', car: '@ORE_HAULER', line: '这台矿车又重又稳，正面谁也推不动。' },
        pressure: { name: '高压配送站', car: '@HIGH_PSI', line: '这车劲大得离谱，顶它的都被推走了。' },
        tank: { name: '履带重工', car: '@IRON_TANK', line: '这台重甲坦克，谁都推不动。' },
        charge: { name: '冲撞俱乐部', car: '@DUCK_LORD', line: '它只会一个劲往前冲，这一箱零件里偏偏没有能推的。' },
        rush: { name: '极速试车场', car: '@REDLINE', line: '它超频到 1.9 倍，第一下就没人接得住。' },
        baron: { name: '磁力男爵', car: '@MAG_BARON', line: '男爵的车会把靠近的零件吸走，还压着履带。' },
        scrap: { name: '报废回收站', car: '@SCRAP_ME', line: '这车要拆了回收，整车推下去我们不收。' },
      },
    },
    campaign: {
      hubTitle: 'RIG-0 · 零号调机台工位',
      gateTitle: 'GATE-0 出厂封锁闸门',
      gateLamps: '原型灯 {n}/6',
      gateSub: '找回 6 块丢失的 0 号原型件灭掉全部红灯，拉满红区撞穿闸门！',
      gateOpenSub: '6 盏红灯全灭！闸前守门车与铁门都在等你，拉满红区撞穿 GATE-0！',
      gateOpenCta: '终极冲闸 · GATE-0',
      gateLockedSub: '还差 {n} 盏原型灯，GATE-0 仍封锁着',
      gateResultTitle: '《0 号出厂证》已颁发',
      gateResultDesc: '0 号原型车焊回完整，撞飞守门车并碎开 GATE-0 铁门——正式出厂。',
      gatePhaseLocked: '本段需超频 ≥ ×{oc}（红区）才能破门',
      gateFlowChip: '守门车 › 铁门',
      gatePhaseNames: { gatekeeper: 'GATE-0 守门车', door: 'GATE-0 铁门' },
      gateCrackTitle: 'GATE-0 封锁解除',
      gateCrackDesc: '铁门已碎，0 号原型车正式出厂；无尽过载 1–5 阶已全部开放。',
      gateBrokenBanner: 'GATE-0 已冲穿！无尽过载 1–5 阶已全部开放，可直开高阶耐力赛或冲刺全图鉴满星。',
      gateBrokenCta: '进入无尽过载',
      overloadUnlockedBadge: '破闸解锁 · 过载 1–5 阶',
      overloadPickLabel: '过载阶位',
      overloadPlain: '常规',
      overloadBtn: '废品场耐力赛 · 过载 {n} 阶',
      overloadHint: '冲穿 GATE-0 后开放无尽过载 1–5 阶（日赛恒定常规同种）',
      collectionOwned: '已入库 {n}/{total}',
      collectionMaxed: '★3 满星 {n}/{total}',
      collectionStages: '30 关满星 {n}/{total}',
      collectionStars: '总星 {n}/{total}',
      masteryTitle: '全图鉴与满星收口',
      achFullCodex: '全图鉴 27/27',
      achFullMaxStars: '全件 ★3 满星',
      achAllStagesStars: '30 关全满星',
      protoSlotEmpty: '空槽 · 待焊回',
      protoNames: {
        stage_1_1: '① 0 号主车架',
        zone_1_boss: '② 0 号助推总成',
        zone_2_boss: '③ 0 号强抓地轮组',
        zone_3_boss: '④ 0 号高压电容核',
        zone_4_boss: '⑤ 0 号矢量防推盾',
        zone_5_boss: '⑥ 0 号红区超频阀',
        rogue_clear: '备用原型模组·突围',
        rogue_peak: '备用原型模组·极限',
      },
      firstHint: '0 号原型车被拆散在废品场。先去 1-1 撞下挡路车，拿回第 1 块车架灭掉第 1 盏红灯！',
      firstCta: '立即出发 · 1-1',
      continueCta: '继续推进 · {id}',
      allClearBanner: '30 关全部通关 · 零号工位完工',
      allClearSub: '红灯已全灭。去外场把无尽试车骑到 999 轮顶，或挑战全图鉴满星。',
      endlessChip: '无尽最佳 · 第 {n} 轮',
      garageBtn: '车库与熔焊',
      garageTitle: '车库零件库与熔焊升星',
      garageClose: '收起',
      scrapLabel: '精密废件',
      scrapUnit: '{n} 废件',
      ownedTitle: '已收集零件',
      blueprintsTitle: '已见残骸蓝图（可用废件确定性焊出 ★1）',
      blueprintsEmpty: '拆解敌车残骸后，未选中的零件会自动登记为可熔焊蓝图。',
      weldBtn: '熔焊出厂 ★1',
      weldCost: '耗 {scrap} 废件',
      upgradeBtn: '熔焊升至 ★{star}',
      upgradeCostCopy: '耗同件复刻 ×{copies}',
      upgradeCostScrap: '耗 {scrap} 废件',
      upgradeCostMix: '耗复刻 ×{copies} + {scrap} 废件',
      maxedTag: '已满 ★3',
      copiesTag: '复刻 ×{n}',
      starLabel: '★{n}',
      chassisOwnedTitle: '切换底盘',
      chassisSwitch: '底盘',
      chassisLocked: '通关指定区域解锁',
      starOverrideHint: '点击已装槽位星标可切 ★1–★{max}，升星绝不卡重量/打核关',
      slotStarBtn: '{slot} ★{star}',
      filterAll: '全部',
      filterLabels: {
        propulsion: '推进',
        front: '车头',
        core: '核心',
        toy: '顶舱',
      },
      salvageTitle: '残骸拆解台 · 3 选 1',
      salvageSub: '从刚撞毁的对手残骸里挑 1 件带回车库，其余 2 件压成精密废件并录入蓝图：',
      salvagePickNew: 'NEW · 新零件',
      salvagePickCopy: '已有 ★{star} · 复刻 +1',
      salvageScrapNote: '本次固定压出 +{n} 精密废件',
      salvageBtn: '拆走这件',
      newPartBadge: '未拆解',
      enemyNewHint: '可拆新件：{parts}',
      enemyChassisTag: '底盘：{name}',
      conveyorBadge: '试玩传送带',
      conveyorPickStep: '试玩选件 {step}/2（先挑后装）',
      conveyorPrompt: '本关使用传送带随机试玩车！选 1 件装上：{parts}',
      conveyorReady: '试玩车已装好！可调超频并拉杆发车',
      modeDockTitle: '外场耐力试车',
      rogueBtn: '废品场耐力赛（6 轮肉鸽）',
      rogueSub: '完整 6 轮三选一与过载 1–5 阶 · 按胜场奖废件（每日上限 4）',
      dailyBtn: '每日质检（全服同种）',
      dailySub: '全服同种子冲榜 · 今日首次完赛 +2 废件',
      rogueLocked: '打通区 2（2-5）解锁 6 轮耐力赛与每日质检',
      returnToHub: '返回零号工位',
      phase1CertBadge: '先期试车通行证已颁发',
      phase1CertTitle: '先期试车通行证',
      phase1CertDesc: '已打通区 1–2 夺回前 3 块 0 号原型件并解锁履带底盘与耐力赛场！更多废品区（3–6 区）与 GATE-0 终极冲闸战施工中。',
      phase2CertBadge: '终局试车通行证已颁发',
      phase2CertTitle: '终局试车通行证',
      phase2CertDesc: '已打通区 3–6 夺回 0 号全部原型件并集齐 27 件蓝图！GATE-0 封锁闸门终极冲闸战待开放。',
      unlockableRewardBanner: '入库新件：{name}',
      rogueCertTitle: '轨道突围合格证',
      breakoutCertTitle: '0 号出厂证',
      protoRewardBanner: '灭灯进度：夺回 {name}！',
      chassisRewardBanner: '解锁新底盘：{name}',
      scrapRewardChip: '+{n} 精密废件',
      backToHub: '返回工位',
      lockedStage: '先打通上一关解锁',
      trackMods: {
        oilFloor: { name: '油污轨', desc: '路面打滑：非履带底盘抓地下降，履带底盘稳抓地面' },
        redHeat: { name: '高压快热', desc: '黄/红区震脱风险提高' },
        shortTrack: { name: '断桥短轨', desc: '轨道缩短，更易推下深渊' },
        fastClock: { name: '限时压榨', desc: '对撞时限缩短，速战速决' },
      },
      zones: {
        1: { name: '区 1 · 生锈试车坪', sub: '夺回 ① 0 号主车架与 ② 助推总成 · 学习推落与首次升星' },
        2: { name: '区 2 · 油污斜坡道', sub: '油污轨登场 · 夺回 ③ 强抓地轮组，解锁履带底盘与 6 轮耐力赛' },
        3: { name: '区 3 · 高压电弧区', sub: '夺回 ④ 高压电容核 · 解锁轻型高速底盘' },
        4: { name: '区 4 · 磁轨断桥段', sub: '夺回 ⑤ 矢量防推盾 · 传说件登场' },
        5: { name: '区 5 · 报废压榨机', sub: '夺回 ⑥ 红区超频阀 · 24 基础件齐' },
        6: { name: '区 6 · 闸前封锁线', sub: '精英车队验收 · 为冲碎 GATE-0 做最后升星' },
      },
      stages: {
        '1-1': { name: '霸轨小黄鸭', line: '先把霸着零号单轨的试验鸭撞下去，拆走第一块新零件！' },
        '1-2': { name: '铁铲推土机', line: '对手装着斜铲挑高，选好车头和推力把这台重矿车送下轨。' },
        '1-3': { name: '燃气重压手', line: '高爆发燃气罐迎面撞来，用你收集的新件组合反制它。' },
        '1-4': { name: '废料传送带试车', line: '临时传送带试玩关：两轮挑件即装即撞，提前体验高阶火力！' },
        '1-5': { name: '区 1 守关 · 暴走工头', line: '打倒区 1 守关工头，焊回 ② 0 号助推总成并灭掉第 2 盏红灯！' },
        '2-1': { name: '油污滑轨先锋', line: '进入油污斜坡道！普通轮胎打滑严重，想办法撞赢它拿下履带底盘。' },
        '2-2': { name: '履带喷油手', line: '对手踩着履带还朝你喷油！换上刚拿到的履带底盘稳住抓地。' },
        '2-3': { name: '双涡轮电锯车', line: '电锯削护甲 + 双涡轮后程加速，正面硬刚或巧用机关送它出界。' },
        '2-4': { name: '锯片传送带试车', line: '临时传送带试玩关：上手电锯与喷油器，测试油污轨极限抓地。' },
        '2-5': { name: '区 2 守关 · 铁甲矿王', line: '油污轨上的重装履带头目！换上履带底盘配合锯片与高推力把它掀下轨，解锁 6 轮耐力赛！' },
        '3-1': { name: '电弧操作手', line: '进入高压电弧区！黄红区震脱风险大增，用磁铁与鸡叫链稳住正面。' },
        '3-2': { name: '电压滑行者', line: '反光镜把冲击打回来，别用单一大力硬撞，靠多段与侧推耗掉它。' },
        '3-3': { name: '电花装配车', line: '满装履带硬壳，正面锯片开路、磁铁吸件，稳住黄区不要冲红。' },
        '3-4': { name: '电弧传送带试车', line: '临时传送带试玩关：提前上手反射镜与液氮，熟悉电弧轨。' },
        '3-5': { name: '区 3 守关 · 电弧典狱长', line: '打倒电弧区守关，夺回 ④ 0 号高压电容核并灭掉第 4 盏红灯！' },
        '4-1': { name: '轨道拼接工', line: '磁轨断桥段：轨道缩短，任何一次失位都可能直接落桥，先稳住中心。' },
        '4-2': { name: '钩爪装配师', line: '对手带吸盘钩爪会把你的车头拉进深渊，保持推力别被拖走。' },
        '4-3': { name: '烤面包守望者', line: '弹跳面包与磁贼偷件双重骚扰，护住车头核心，短轨上速战速决。' },
        '4-4': { name: '断桥跑者', line: '临时传送带试玩关：短轨上的钩爪与微波核心一次试足。' },
        '4-5': { name: '区 4 守关 · 断桥暴君', line: '打倒断桥守关，夺回 ⑤ 0 号矢量防推盾并灭掉第 5 盏红灯！' },
        '5-1': { name: '压榨进料工', line: '报废压榨机：对撞时限缩短到 4.5 秒，速攻与爆发件才是正解。' },
        '5-2': { name: '计时夹钳手', line: '对手带怀表滞缓，你要抢在时限内把决定性一击打出来。' },
        '5-3': { name: '王冠锤击者', line: '王冠信标强化耐久，先用锯片削甲再一口气掀下轨。' },
        '5-4': { name: '压榨侦察车', line: '临时传送带试玩关：短时限里试玩瞬冲与王冠信标。' },
        '5-5': { name: '区 5 守关 · 压榨霸主', line: '打倒压榨区守关，夺回 ⑥ 0 号红区超频阀并灭掉第 6 盏红灯！' },
        '6-1': { name: '封锁哨兵', line: '闸前封锁线：首个解锁件保险杠入队，油污轨上先站稳。' },
        '6-2': { name: '高压哨兵', line: '喷气滑板提速但更轻，电弧轨上要靠走位而不是硬顶。' },
        '6-3': { name: '断桥哨兵', line: '派对喇叭与磁贼组合，短轨上别给对方贴身偷件的机会。' },
        '6-4': { name: '时钟哨兵', line: '临时传送带试玩关：4.5 秒短时限里把三个解锁件试个够。' },
        '6-5': { name: '闸门队长', line: '闸前最后一战！打赢即颁发《终局试车通行证》，GATE-0 冲闸战解锁。' },
        'gate-0': { name: '终局 · GATE-0 终极冲闸', line: '6 盏红灯全灭：先把守门车撞下轨，再拉满红区一头撞穿 18 块铁门！' },
      },
    },
    sandbox: {
      menuItem: '自由试车台',
      pill: '试车台',
      rogueBtn: '6 轮肉鸽',
      title: '自由试车台',
      rivalLabel: '靶标',
      wallName: '试车靶墙',
      selfRival: '上一台自己',
      setSelfRival: '设为靶子',
      randomRig: '随机配车',
      clearRig: '清空',
      undoBtn: '撤销',
      chassisShort: {
        standard: '标准',
        feather: '轻跃',
        crawler: '履带',
      },
      needPart: '先装 1 个零件再发车',
      winTag: '胜',
      loseTag: '负',
      firstLost: '先失 {part}',
      rivalFirstLost: '对手先失 {part}',
      shakeoffTag: '震脱',
      deltaFaster: '快了 {s}s',
      deltaSlower: '慢了 {s}s',
      hint: '全零件直装 · 撞完原位保留配装再改',
      selfSaved: '已把当前车设为靶子！现在改车来挑战它',
    },
};

const EN_MESSAGES: ClashMessages = {
    meta: {
      title: 'RIG-0 // MONSTER MACHINE WORKS',
      subtitle: 'Build Prototype Unit Zero',
    },
    lang: {
      toggleTitle: '语言 / Language',
    },
    units: {
      joules: 'J',
      kg: 'kg',
      hp: 'HP',
      seconds: 's',
      minutes: 'min',
      newtons: 'N',
    },
    hud: {
      round: 'ROUND',
      roundOf: 'Round {n} / {total}',
      integrity: 'Integrity',
      overclock: 'Overclock',
      zoneBlue: 'Blue',
      zoneYellow: 'Yellow',
      zoneRed: 'Supercritical',
      predicted: 'Predicted impact',
      idle: 'Idle',
      mute: 'Mute',
      unmute: 'Unmute',
      restart: 'Restart',
      codex: 'Unit codex',
      vsBadge: 'VS',
      pull: 'Start battle',
      locked: 'Install a part first',
      noFreeSlot: 'No free slot: drag onto one to replace',
      install: 'Install',
      starUp: 'Star up',
    },
    info: {
      mass: 'Mass',
      hp: 'Durability',
      thrust: 'Thrust',
      power: 'Impact',
      slot: 'Slot',
      perk: 'Lv.3',
      close: 'Close',
      inspect: 'Info',
      inspectOn: 'Tap a part for stats',
      inspectHint: 'Tap any part to read its stats (no install)',
      opponent: 'Foe',
      opponentTitle: 'Opponent preview',
      opponentOc: 'Overclock',
      wall: 'Junk wall: no parts, just smash through',
      startBattle: 'Start battle',
      startLocked: 'Install a part first',
      pickFirst: 'Pick a part first',
      installed: 'Installed',
      offered: 'Conveyor',
      battle: 'Battle',
      prep: 'Prep',
      menu: 'Menu',
      holdUpright: 'Hold your phone upright to keep building',
      backToPrep: 'Back to prep',
      resultWin: 'Round cleared',
      resultLoss: 'Round lost',
      seeCertificate: 'View certificate',
      tapToRead: 'Tap a part to read its stats',
      details: 'Details',
      installAndGo: 'Install & fight',
      impact: 'Impact',
      you: 'You',
      evShake: '{who}: {part} shook loose',
      evYank: '{part} yanked by the magnet',
      evFirst: 'First impact',
      totalImpact: 'TOTAL',
      prepNextRound: 'Prep Round {n}',
      roundDone: 'Done {n}/{total}',
    },
    preview: {
      target: 'Target slot {slot}',
      stat: '{mass}kg · durability {hp}',
      replace: 'Replaces {name}',
      star: 'Star up Lv.{from} → Lv.{to}',
      delta: 'Mass {mass}kg · durability {hp}',
      install: 'Install',
      snapNew: 'Install ⟶ {slot}',
      snapReplace: 'Replace ⟶ {slot} {name}',
      snapStar: 'Star up ⟶ {slot} ★{to}',
      predicted: 'Predicted {from} → {to} J',
      recommended: 'Pick',
      tapAgain: 'Tap again or press Install to confirm',
      goNew: 'Install to {slot}',
      goStar: 'Star up {slot} ★{to}',
      goReplace: 'Replace {slot}',
      goAndFight: 'Install to {slot} & fight',
      chipNew: 'Install·{slot}',
      chipStar: 'Star·{slot}',
      chipReplace: 'Replace·{slot}',
      tapSlot: 'Tap a lit socket on the machine to put it there',
      uninstall: 'Take off',
      uninstalled: 'Taken off - pick again',
      onlyReplace: "Earlier rounds' parts can only be replaced",
      uninstallRepick: 'Take off & re-pick',
      leavesBench: 'Leaves the repair bench to pick from the belt again',
      leavesBenchSwap: 'Leaves the repair bench and an unused reshuffle is lost - reshuffle first if you want it',
    },
    guide: {
      card: '1. Tap the glowing rocket to read its stats',
      slot: '2. Fit it into the glowing tail slot (or just drag it over)',
      lever: '3. Press Start battle below',
    },
    brief: {
      threat: {
        lift: 'The foe has a spring or wedge: it will fling you up',
        blast: 'The foe carries a bomb core: it blows up up close',
        speed: 'The foe runs a high overclock: it hits harder',
        punch: 'The foe has a heavy front part: a big hit',
        plain: 'A plain build: it comes down to thrust and durability',
      },
      recommend: 'Try "{name}": {reason}',
      reason: {
        light: 'lighter - its wedge cannot get under a lighter machine',
        hp: 'tougher, takes the hit',
        power: 'more impact, strike first',
      },
    },
    threat: {
      name: {
        lift: 'Lift build',
        blast: 'Blast build',
        speed: 'Rush build',
        punch: 'Heavy hitter',
      },
      counter: {
        lift: 'vs a wedge, not outweighing it (it only gets under a heavier machine); vs a spring, thick durability to take the landing',
        blast: 'a thick-skinned machine that survives the blast',
        speed: 'one that eats the first hit, then grinds it down',
        punch: 'a machine with thick durability and strong thrust - then the head-on trade is even',
      },
    },
    hint: {
      build: 'Pick 1 of 3 on the conveyor - tap a part you own to star it up - drag to a slot to place or swap, or drag an installed part to another slot - turn the knob to overclock; from the yellow zone a launch can shake a part loose - press Start battle',
      repair: 'Repair bench - reshuffle the belt to swap out one old part, or drag an installed part to another slot (it swaps if occupied) and change the detent for free - the part picked this round (a star-up too) can come off to pick again - no free extra parts - fix it and rematch right away',
      refit: 'This round you can tap Chassis to swap your chassis (1 of 3) - the regular shift is safe, the bounty pays purple-gold parts and an extension slot',
      bounty: 'Regular shift or the bounty - open the card for the enemy icons and weakness',
      finalRound: 'Final round - tune the build and the knob, then start the battle',
      spaceLocked: 'Launch key is locked while a panel is open',
    },
    tips: {
      overclock: 'The higher the knob, the harder you hit - but from the yellow zone a launch can shake a part loose, and more often in the red supercritical zone',
      repairFull: 'Tap Reshuffle belt first to swap in 1 part; tap the part picked this round (a star-up too) to take it off and re-pick (this leaves the bench, so reshuffle before it); or just rematch straight away with the Rematch button; integrity left {left} of {cells} - only an empty bar scraps the run',
      repairShort: 'Repair bench: reshuffle the belt, swap a part or take the part picked this round off, then hit Rematch',
      bounty: 'Try the bounty: a heavier opponent, but a win drops purple-gold parts and an extension slot',
      dismiss: 'Got it',
    },
    learn: {
      firstClear: 'Smashed through! Real opponents from the next round: shove it off the rail or break its hull to win. Tap ⚔ in the top bar to see how it beats you, then pick the part that answers it',
      foeTrick: 'Its trick: {name} - {what}',
      foePlain: 'Its trick: {what}',
      foeBeat: 'How to beat it: {counter}',
      foePlainBeat: 'How to beat it: just out-thrust and out-last it',
      foeWeak: 'Weak to (bring these): {list}',
      foeWeight: 'Weight: you {me} kg - it {foe} kg',
    },
    strategy: {
      menu: 'Field notes',
      title: 'Field notes',
      subtitle: 'HOW TO WIN',
      close: 'Close',
      winTitle: 'How a round is won',
      winLines: [
        'Shove the foe off the rail or break its hull and you win; when the clock runs out, the higher share of durability left wins - a tie goes to you (on the wall round, not breaking it in time is a miss)',
        'Weight: the heavier you are, the harder ordinary hits shove you - but you charge slower, and a lighter wedge can get under you',
        'Thrust: the harder you charge, the harder you hit, and you finish before the clock does',
        'Durability: the thicker you are, the more hits you can take head-on',
      ],
      trickTitle: 'Four tricks and their answers',
      trickRow: '{name}: {what}. It fears {counter}',
      cycleTitle: 'Synergies',
      cycleLines: [
        'A synergy wakes up at 2 different parts and adds a perk at 3; stars on one part do not count twice',
        'The icon on the opponent sheet and the bounty card is the synergy it leans on',
        'What each synergy does is in the codex (☰ menu)',
      ],
      knobTitle: 'Turning the knob',
      knobLines: [
        'Blue zone (up to ×{blue}): turn freely - harder hits, no risk',
        'Yellow zone (from ×{yellow}): harder still, but a launch can shake a part loose',
        'Red zone (from ×{red}): parts shake loose more often, and hits pierce armour - only when you must go all out',
      ],
      bountyTitle: 'Take the bounty?',
      bountyLines: [
        'Rounds {from}-{to} offer a bounty: a heavier foe than the round calls for',
        '{reward}',
        'With 1 integrity cell left, the regular shift is the safer call',
      ],
      loseTitle: 'When you lose',
      loseLines: [
        '{cells} integrity cells: each loss costs one and sends you to the repair bench; only an empty bar scraps the machine',
        'The bench says what went wrong and which way to adjust: reshuffle the belt, drag parts between slots, change the overclock, or take the part picked this round (a star-up too) off and pick again',
        'Then hit Rematch to face the same foe again',
      ],
      listSep: '/',
    },
    onboarding: {
      menu: 'How to play',
      title: 'How RIG-0 works',
      subtitle: 'HOW TO PLAY',
      step: 'Screen {n} of {total}',
      next: 'Next',
      back: 'Back',
      skip: 'Skip',
      done: 'Start building',
      screens: [
        {
          title: 'Pick one, fit it, fight',
          lines: ['① Pick 1 of the 3 parts on the belt and fit it to a socket', '② Done fitting? Press Start battle: the two machines meet head-on', '③ Weight, thrust and durability decide who leaves the rail'],
        },
        {
          title: 'Losing is not the end',
          lines: ['{rounds} rounds cleared is how the run ships; a win moves you on', 'A loss is not the end: {cells} integrity cells; each loss costs one and opens the repair bench', 'Put parts back and rematch; the run is scrapped only when every cell is gone'],
        },
        {
          title: 'Read the foe, then tune',
          lines: ['From round 2: look at the foe\'s main threat before you pick', 'From round 3: take the regular shift, or the bounty for a heavier foe', 'Any time: ☰ then How to play to reread every screen'],
        },
      ],
    },
    banner: {
      clear: 'ROUND {n} CLEAR',
      scrap: 'UNIT-0 SCRAPPED',
      repair: '-1 integrity - repair and rematch',
      factory: 'ALL SIX ROUNDS CLEAR',
      finalClear: 'FINAL CLEAR',
      endlessClear: 'ROUND {n} CLEAR · LAP {lap}',
      endlessTop: 'ROUND {n} CLEAR · ENDLESS GRADUATE',
      endlessScrap: 'SCRAPPED AT ROUND {n} · ENDLESS OVER',
    },
    rounds: ['Junk wall', 'First shift', 'Chassis refit', 'High grade', 'Full house', 'Final'],
    roundStatus: {
      pending: 'Upcoming',
      active: 'Live',
      won: 'Cleared',
      avenged: 'Cleared on retry',
      failed: 'Failed',
    },
    rarity: { C: 'Common', R: 'Rare', E: 'Epic', L: 'Legendary' },
    star: ['Lv.1', 'Lv.2', 'Lv.3'],
    slot: {
      ext_front: 'Front rack',
      front: 'Front',
      top: 'Top',
      core: 'Core',
      back: 'Rear',
      ext_rear: 'Rear rack',
    },
    family: {
      propulsion: 'Drive',
      front: 'Front tool',
      core: 'Core',
      toy: 'Toy',
    },
    chassis: {
      standard: {
        name: 'Standard Test Chassis',
        desc: '24 kg / 95 HP - brings the rear rack (5 slots) - balanced, no penalty',
      },
      feather: {
        name: 'Carbon Feather Chassis',
        desc: '14 kg / 70 HP - +25% thrust utilisation - half terrain slowdown - home-end buffer: backward impulses and stun halved',
      },
      crawler: {
        name: 'Crawler Chassis',
        desc: '38 kg / 135 HP - opens all 6 slots - 25% less knockback - slips and lifts are only halved, never cancelled',
      },
    },
    parts: {
      rocket: {
        name: 'Rocket Thruster',
        effect: 'Steady straight push, no tricks - the safe first pick',
        perk: 'First impact scorches the enemy front line',
      },
      firework: {
        name: 'Firework Pack',
        effect: 'Pulse-boosted drive - going down looses 3 crackers at the enemy',
        perk: '6 crackers, and they punch through the welder shield',
      },
      twin_turbo: {
        name: 'Twin Turbo',
        effect: 'Thrust climbs 18% per second',
        perk: 'Climb rate doubled',
      },
      nitro_brake: {
        name: 'Cryo Brake',
        effect: 'Brakes 0.15 s before contact, then bursts - a fast foe overextends for 0.5 s',
        perk: 'Also freezes enemy thrust for 0.5 s',
      },
      gas_canister: {
        name: 'Rogue Tank',
        effect: 'Strong push - goes down as a 26 HP blast missile',
        perk: 'The missile adds knockback',
      },
      warp_thruster: {
        name: 'Pulse Thruster',
        effect: 'One snap burst 0.35 s after launch',
        perk: 'Half recoil on the first impact',
      },
      anvil: {
        name: 'Cast Anvil',
        effect: 'Pure heavy hitter - no tricks, it just lands hard',
        perk: 'Durability raised to 190, stun halved on every collision',
      },
      spring: {
        name: 'Coil Ram',
        effect: 'Fling the enemy airborne; the rail slams it on landing',
        perk: '+55% slam damage when you are the lighter machine',
      },
      wedge: {
        name: 'Wedge Scoop',
        effect: 'Scoop a heavier foe into the air and keep shoving it back',
        perk: '+45% launch distance',
      },
      oil_sprayer: {
        name: 'Oil Sprayer',
        effect: 'Lays a 2.6 s slick in the enemy half - machines over 34 kg slip on it',
        perk: 'A thermo hit sets the slick ablaze',
      },
      buzzsaw: {
        name: 'Buzzsaw',
        effect: 'Up to 3 cutting segments per contact - eats thick armour',
        perk: 'Sawing off a part restores 18 HP',
      },
      suction_grapple: {
        name: 'Suction Claw',
        effect: 'Fires at 2.6 m - interrupts the foe and keeps reeling it back after the hit',
        perk: 'Also rips into one enemy front-line part',
      },
      bomb: {
        name: 'Blast Core',
        effect: 'Detonates on first contact for a 1.45x shock',
        perk: 'Goes off in the frame the chassis gives out; the round is judged on integrity',
      },
      magnet: {
        name: 'Mag Clamp',
        effect: 'Rips away a front part of 12 kg or less and adds its mass',
        perk: 'Limit raised to 17 kg',
      },
      reflect_mirror: {
        name: 'Momentum Mirror',
        effect: 'Returns 50% of damage taken (scaled by weight ratio, capped at 1.4x your sturdiest part) - 30% less damage taken',
        perk: 'Reflection raised to 75%',
      },
      mag_thief: {
        name: 'Mag Thief',
        effect: 'At the first impact, steals a part of 10 kg or less (never the core) - with no free slot it becomes +90 N of temporary thrust',
        perk: 'The stolen part arrives one star higher',
      },
      microwave_core: {
        name: 'Microwave Core',
        effect: 'Above 1.40x, every extra 0.1x adds 10% armour pierce',
        perk: 'In the red zone the first impact cuts enemy thrust for 0.5 s',
      },
      chrono_watch: {
        name: 'Chrono Watch',
        effect: 'Enemy rattle +50% - your own stun halved',
        perk: 'Survives one lethal blow with 18 HP',
      },
      duck_head: {
        name: 'Rubber Duck',
        effect: '40% chance to crit for x1.5',
        perk: 'Crit chance raised to 65%',
      },
      scream_chicken: {
        name: 'Screaming Chicken',
        effect: 'Each hit taken adds +0.2x team crit (0.25 s cooldown, up to +0.8x)',
        perk: 'The shriek knocks the enemy back 0.35 m',
      },
      toaster_eject: {
        name: 'Toaster Pod',
        effect: 'Rides high: damage skips the front line for top and rear slots - with nothing there it leaks to the chassis at 65%',
        perk: 'Two burnt toast slices block one front-line hit',
      },
      inflatable_hammer: {
        name: 'Boing Hammer',
        effect: 'Ultra-light, high knockback, low own recoil - tips the enemy nose-up',
        perk: 'The second hit stalls the enemy for 0.45 s',
      },
      mini_welder: {
        name: 'Mini Welder',
        effect: 'Repairs the chassis and front part every second, with a light shield',
        perk: 'A welded plate absorbs 35% of the first impact',
      },
      crown_beacon: {
        name: 'Crown Beacon',
        effect: 'All trigger chances +18%',
        perk: '+20% durability and thrust for every part',
      },
      bumper_pad: {
        name: 'Bumper Pad',
        effect: 'Lighter than the anvil and tougher, hits a little softer',
        perk: 'Durability and impact scale to 1.55× at Lv.3',
      },
      jet_skates: {
        name: 'Jet Skates',
        effect: 'A 2 kg thruster, a little less push than the rocket',
        perk: 'Durability and thrust scale to 1.55× at Lv.3',
      },
      party_horn: {
        name: 'Party Horn',
        effect: 'A featherweight top part, +8% impact',
        perk: 'Durability and impact scale to 1.55× at Lv.3',
      },
    },
    synergy: {
      trickster: {
        name: 'Trickster',
        bonus: 'Lower lift and reflect thresholds; +25% theft and oil effect',
        perk: 'While lighter: +1% damage reduction and +1.2% launch per missing kg (capped at 30% / +35%)',
      },
      juggernaut: {
        name: 'Juggernaut',
        bonus: '+22% armour on the chassis and front line',
        perk: 'Half knockback and terrain slowdown (still lifted, still slips)',
      },
      thermo: {
        name: 'Thermo',
        bonus: '+30% blast and burn damage',
        perk: 'Losing a part fires an 18 HP hot fragment at the enemy',
      },
      toybox: {
        name: 'Toybox',
        bonus: '+15% crit chance',
        perk: 'Each crit leaves the enemy slipping for 0.3 s and adds +10% impact vulnerability',
      },
    },
    synergyTier: {
      bonus: '2 pcs',
      perk: '3 pcs',
    },
    bounty: {
      regular: 'Regular shift',
      bounty: 'Bounty',
      badge: 'BOUNTY',
      reward: 'Beat it for a purple-gold pick and one extension slot',
      choose: 'Who this round',
      weaknessTitle: 'Weak to',
      weakness: {
        oil: 'Oil',
        wedge: 'Lift',
        steal: 'Steal',
        saw: 'Saw',
        blast: 'Burst',
      },
      bring: {
        trickster: 'Bring Trickster: lift, oil, theft',
        juggernaut: 'Bring Juggernaut: grind it down head-on',
        thermo: 'Bring Thermo: blast fragments',
        toybox: 'Bring Toybox: high-line piercing and crits',
      },
    },
    popup: {
      quack: 'QUACK! x1.5',
      partOff: 'Part off!',
      partLost: 'Part torn away!',
      shakeOff: 'Shaken loose!',
      enemyShakeOff: 'Enemy part loose!',
      secondSlam: 'Second slam!',
      boom: 'BOOM!',
      magnetYank: 'Yank!',
      magnetLost: 'Front part ripped off!',
      steal: 'Stolen!',
      stolen: 'Part stolen!',
      reflect: 'Reflected!',
      lift: 'Lifted!',
      saw: 'Saw!',
      scream: 'Scream +{n}x',
      burn: 'Burning!',
      slip: 'Slipping!',
      stall: 'Stalled!',
      toastBlock: 'Toast block!',
      chronoSave: 'Watch save!',
      oilSpray: 'Oil!',
      grapple: 'Grapple!',
      missile: 'Blast missile!',
      cracker: 'Cracker volley!',
      shrapnel: 'Hot fragment!',
      weldPlate: 'Plate held!',
      joules: '{n} J',
    },
    repair: {
      title: 'Repair bench',
      why: 'Lost to: {reason}',
      reshuffle: 'Reshuffle belt',
      swapOnly: 'A reshuffled part can only swap out an installed one',
      retry: 'Rematch',
      reshufflesUsed: 'Reshuffle used',
      fixTitle: 'What went wrong',
      causeLine: '{title}: {cause}',
      cause: {
        rail: 'shoved off the rail',
        durability: 'chassis punched through',
        trade: 'mutual kill, judged short',
        clock: 'time ran out and its share of durability left was higher',
        wall: 'did not break the wall in time',
      },
      axis: {
        ballast: { tip: 'add a little ballast and eat that shove', cost: 'thrust and mobility, maybe first strike' },
        lighter: { tip: 'shed weight so you are not heavier than it - its wedge only gets under a heavier machine', cost: 'ordinary hits push you around more' },
        hp: { tip: 'stack more durability and take the hit', cost: 'impact and speed within the same pick budget' },
        thrust: { tip: 'push harder and finish before the clock', cost: 'footing, and a hotter knob shakes parts loose' },
      },
      tradeoff: 'You can try to {tip}, but you give up {cost}.',
      background: 'The foe is a {name} - that trick fears {counter}.',
      again: 'Last loss: {cause}',
      detailOpen: 'Diagnosis',
      detailClose: 'Fold away',
      hotNote: 'The knob is already past the blue zone: a launch can shake a part loose.',
    },
    codex: {
      title: 'Unit codex',
      subtitle: 'UNIT CODEX',
      tripoTag: 'Tripo GLB',
      proceduralTag: 'Procedural Toy Geometry',
      prompt: 'Prompt',
      modelVersion: 'Model version',
      tris: 'Triangles',
      genSeconds: 'Generation time',
      sizeBytes: 'File size',
      originNote: 'Generation info is shown only for real Tripo models; procedural parts are labelled as such.',
      notReady: 'Model not ready',
      close: 'Close',
      rarityTitle: 'Rarity',
      synergyTitle: 'Synergy',
      chassisTitle: 'Chassis',
      progressUsed: 'Logged {n} / {total}',
      progressGold: 'Gilded Lv.3 {n} / {total}',
      unlogged: 'Unlogged',
      goldTag: 'Lv.3 gilded',
      usePrefix: 'Role:',
      counterPrefix: 'Answer:',
      partUse: {
        rocket: 'the dependable main engine',
        firework: 'pulses of speed, and fires back when torn off',
        twin_turbo: 'push that grows the longer it runs',
        nitro_brake: 'brakes then bursts, throwing off fast foes',
        gas_canister: 'big push, turns into a blast missile when destroyed',
        warp_thruster: 'one warp burst off the line for early pressure',
        anvil: 'pure weight, hammering straight through',
        spring: 'flings foes up and slams them on landing',
        wedge: 'scoops heavier foes and drives them back',
        oil_sprayer: 'puts oil on the enemy half against heavy machines',
        buzzsaw: 'close-range sawing that eats thick armour',
        suction_grapple: 'holds a foe fast so it cannot get away',
        bomb: 'one opening blast for a big hit',
        magnet: 'steals parts up close and turns their weight into yours',
        reflect_mirror: 'hands part of every hit straight back',
        mag_thief: 'grabs a part on the first hit and gains thrust',
        microwave_core: 'armour pierce at a hot knob',
        chrono_watch: 'slows the foe down and saves you once before zero',
        duck_head: 'a small toy that crits now and then',
        scream_chicken: 'gets fiercer the more it takes, forcing a quick fight',
        toaster_eject: 'lifts the body so hits skip the front row',
        inflatable_hammer: 'light taps with big knockback to rattle a foe',
        mini_welder: 'repairs while it fights, dragging out a grind',
        crown_beacon: 'buff the whole machine, so it pays off early',
        bumper_pad: 'a heavy, very tough front-line guard',
        jet_skates: 'a featherweight thruster that trades mass for speed',
        party_horn: 'a very light top part for a little extra impact',
      },
      partCounter: {
        rocket: 'outlast the straight push with durability, or out-thrust it to land first',
        firework: 'strike first and stay close, before its second pulse',
        twin_turbo: 'finish it fast; the longer it runs, the harder it pushes',
        nitro_brake: 'do not brace against the brake; keep thrust in hand for a second charge',
        gas_canister: 'rip its rear off first and do not finish beside it',
        warp_thruster: 'add durability and weight to absorb one warp step',
        oil_sprayer: 'watch your mass, or keep off the half of the floor it oils',
        magnet: 'put a part it cannot lift up front and let it grab nothing',
        reflect_mirror: 'hit it less head-on: the bounce is your own force',
        mag_thief: 'keep small valuables out of reach at the back',
        chrono_watch: 'finish it fast; a long fight favours its rhythm',
        duck_head: 'beat the odds with steady damage instead of waiting for a dud',
        scream_chicken: 'strike first, before it gets fiercer from your hits',
        toaster_eject: 'hit its back rows: a lifted body is not immune',
        mini_welder: 'one burst to break it: never a slow grind',
        crown_beacon: 'press it from the start, before the buffs add up',
        bumper_pad: 'go around the front and work on the top and rear',
        jet_skates: 'trade one heavy hit for its light shoves',
        party_horn: 'strike first and do not let it chip away',
      },
    },
    garage: {
      button: 'Garage',
      title: 'Champion garage',
      subtitle: 'GARAGE · QC BADGES',
      tabGarage: 'Garage',
      tabBadges: 'Badges',
      empty: 'The garage is empty. Clear all 6 rounds for a Factory Release and the machine is filed here.',
      wallNote: 'Keeps the latest {n} machines. Only the challenge code is stored, never a screenshot.',
      slots: '{n} / {total} units',
      model: 'Model',
      chassis: 'Chassis',
      synergy: 'Lead synergy',
      noSynergy: 'None',
      shield: 'Integrity left',
      savedAt: 'Filed',
      serial: 'Serial',
      photoLoading: 'Taking the studio photo…',
      photoFailed: 'Studio photo unavailable',
      viewCertificate: 'View release certificate',
      copyCode: 'Copy challenge link',
      copied: 'Copied',
      copyFailed: 'Copy failed, select it by hand',
      setTarget: 'Set as target for self-test',
      setTargetNote: 'Restarts the run right away; this machine guards round 6.',
      back: 'Back to garage',
      close: 'Close',
      badgeProgress: 'Unlocked {n} / {total}',
      badgeLocked: 'Locked',
      badgeUnlocked: 'Unlocked',
      badgePreview: 'v0.2 preview',
      toastTitle: 'QC badge unlocked',
    },
    achievements: {
      david_stone: { name: 'David Stone', desc: 'Win while your machine is at least 15 kg lighter than the opponent.' },
      supercritical_miracle: { name: 'Supercritical Miracle', desc: 'Win a launch in the supercritical red zone (2.05x and up) without losing a single part to shake-off.' },
      flawless_factory: { name: 'Flawless Factory', desc: 'Clear all 6 rounds without losing either integrity cell.' },
      star_craftsman: { name: 'Star Craftsman', desc: 'Merge any part up to Lv.3 in a single run.' },
      bounty_hunter: { name: 'Bounty Hunter', desc: 'Beat 2 or more over-level bounty targets in a single run.' },
      master_trickster: { name: 'Trickster Master', desc: 'Clear 6 rounds with 3 Trickster synergy parts active.' },
      master_juggernaut: { name: 'Juggernaut Master', desc: 'Clear 6 rounds with 3 Juggernaut synergy parts active.' },
      master_thermo: { name: 'Thermo Master', desc: 'Clear 6 rounds with 3 Thermo synergy parts active.' },
      master_toybox: { name: 'Toybox Master', desc: 'Clear 6 rounds with 3 Toybox synergy parts active.' },
      anti_predict_master: { name: 'Anti-Predict Master', desc: 'Defeat the ⚡ JEV Nemesis. Opens with v0.2 and does not count toward 9/9.' },
    },
    certificate: {
      factoryTitle: 'FACTORY CERTIFICATE',
      scrapTitle: 'SCRAP CERTIFICATE',
      endlessScrapTitle: 'ENDLESS SCRAP CERTIFICATE',
      endlessTopTitle: 'ENDLESS GRADUATE CERTIFICATE',
      serial: 'Serial',
      chassis: 'Chassis',
      overclock: 'Overclock',
      maxJoules: 'Peak impact',
      totalJoules: 'Total impact',
      rounds: 'Rounds',
      integrity: 'Integrity',
      model: 'Model',
      challengeCode: 'Challenge code',
      copyLink: 'Copy challenge link',
      copied: 'Copied',
      copyFailed: 'Copy failed, select it by hand',
      restart: 'Build another',
      scrappedBy: 'Scrapped by',
      defeatReason: 'Lost to',
      photoAlt: 'Studio photo of the machine',
      crownNote: 'Unit Zero crown',
      reasons: {
        wall_cleared: 'Junk wall cleared',
        out_of_bounds: 'Shoved off the rail',
        core_destroyed: 'Chassis destroyed',
        mutual_destruction: 'Mutual destruction, judged on integrity',
        timeout: 'Time up',
      },
    },
    ghost: {
      wall: 'Junk wall',
      challenger: 'Challenger',
      feed: {
        kv: 'Cloud ghost pool',
        empty: 'No records yet, local seeds used',
        unbound: 'Service unbound, local seeds used',
        disabled: 'Service off, local seeds used',
        jev: '⚡ JEV AI picked opponent',
      },
    },
    postgame: {
      roundOverload: '{round}·OL{n}',
      roundDaily: '{round}·Daily',
      roundEndless: '{round}·Endless',
      levelLabel: 'Overload level',
      levelPlain: 'Plain',
      again: 'Play again',
      againLevel: 'Play again · Overload {n}',
      endlessGo: 'Keep riding · Endless',
      endlessLap: 'Endless run · lap {lap} (a clean lap repairs the hull)',
      endlessReached: 'This ride ended at round {n}',
      endlessBest: 'Local best · round {n}',
      endlessNewBest: 'New local best!',
      endlessTopped: 'The 999-round summit · endless graduate',
      ruleLine: 'Overload {n}: {rule}',
      rulesUpTo: 'Every lower level still applies',
      rules: {
        foeOc: 'Opponents overclock +0.15',
        lockSlot: 'Top socket stays shut (one socket fewer)',
        finalOc: 'Round-6 opponent overclocks another +0.35',
        noR5Pick: 'Round 5 hands out no part',
        foeOc2: 'Opponents overclock another +0.15',
      },
      newOverload: 'Overload {n} unlocked!',
      newPart: 'New part unlocked: {part}',
      newPartNote: 'It joins the belts from your next run (not in the daily challenge)',
      unlockHow: {
        firstClear: 'Unlocked by your first clear',
        overloadClear: 'Unlocked by clearing Overload {n}',
        daily: 'Unlocked by finishing a daily challenge',
      },
      daily: 'Daily challenge',
      dailyTitle: 'Daily challenge · {day}',
      dailyNote: 'Everyone gets the same belts and opponents today',
      dailyStage: 'Rounds {n}/6',
      dailyCleared: 'All 6 rounds cleared',
      sending: 'Sending your result…',
      offline: 'The board is out of reach, this result was not sent',
      unverified: 'This run did not count for the board',
      first: 'First challenger of the day!',
      beat: 'Ahead of {p}% of today\'s challengers',
      keepGoing: 'Result saved, try again and climb!',
      share: 'Share result',
      shareCopied: 'Result copied',
      shareFailed: 'Copy failed, copy it by hand',
      shareDone: 'Shared',
      shareText: 'RIG-0 daily {day}\n{grid}\n{stage} · {j} J\n{url}',
      board: 'Today\'s board',
      boardLoading: 'Loading…',
      boardOffline: 'The board is out of reach',
      boardEmpty: 'Nobody on the board yet today',
      boardYou: 'Me',
      boardMine: 'You: ahead of {p}% of challengers',
      boardMineRank: 'You: #{n}',
      lockedTag: 'Locked',
      boardTotal: '{n} on the board today',
      stageCleared: 'Cleared',
      stageReached: 'Round {n}',
      backFree: 'Back to free play',
      dailyAgain: 'Try again',
      close: 'Hide',
    },
    changelog: {
      menu: 'Release notes',
      title: 'Release notes',
      subtitle: 'SERVICE LOG',
      versionLine: 'Version {v}',
      note: 'Newest first. Only what you can see and feel in the game.',
      current: 'Current version',
      close: 'Close',
      versionTag: 'v{v}',
      releases: {
        '0.6.0': {
          changes: [
            'Keep riding after the clear: one tap on the factory slip puts the same machine back on the ladder, all the way to round 999 — a clean lap of six repairs the hull',
            'The wall climbs with every lap: foes add stars, bolt on heavy parts, swap to the crawler and overclock into the red band; your deepest ride is kept locally',
            'Endings get their own papers: the Endless Scrap and Endless Graduate certificates, and the bay keeps a standing "endless best" read-out',
            'The bay tidied up: one banner that says one thing, a finished-run celebration, lamp dots right on the prototype tags, and buttons with room to tap',
          ],
        },
        '0.5.0': {
          changes: [
            'The full 30-stage campaign with six lights: shove the gatekeeper off, then ride the red zone straight through the GATE-0 door for the factory certificate',
            'Breaking the gate opens Endless Overload Lv 1-5: pick a level straight from the bay, each with its own stated rule; the daily stays the same seed for everyone',
            'The garage always shows how close you are: parts stored, parts maxed out, stages at full stars — light every badge to close the run',
            'All four rail modifiers now really bite: oil slick, high arc, broken-bridge span, and the 4.5 s clock',
          ],
        },
        '0.4.3': {
          changes: [
            'No more wall of text up front: round 1 walks you through fitting and fighting, then the wall tells you how round 2 is won',
            'The opponent sheet now opens on how it wins, how to beat it and its weak spots, with both machines\' weight side by side',
            'New Field notes in the ☰ menu: how a round is won, the four tricks and their answers, the knob\'s 3 zones, bounties, and losing',
            'A loss now says what really went wrong and which way to adjust; the advice against wedges and springs is fixed',
          ],
        },
        '0.4.2': {
          changes: [
            'First run opens a 3-screen how-to-play guide; reopen it any time from How to play in the ☰ menu',
            'Your first overclock, first repair and first bounty round each get a one-line tip on what you can do and what it costs',
            'The menu now shows the current version; open the release notes to see what changed lately',
            'The garage wall shows 10 industrial QC badge stickers, and shared links come with the game cover image',
          ],
        },
        '0.4.1': {
          changes: [
            'Harder-hitting crashes: breaks spray debris, sparks and flying wheels; heavy hits flash the screen with speed lines',
            'The workshop reacts: heavy hits topple the crates and drums, and warning lights flash on red-zone overclocks and the final blow',
            'Closer battle camera on phones, track set lower; part-trigger labels are compact and never cover the point of contact',
            'Battle health bars trail their damage, total impact reads out top-left; the certificate now runs stamp, photo, then results',
          ],
        },
        '0.3.1': {
          changes: [
            'Slow-motion finish: a knock-out or a broken core gets a brief slow-mo and a camera push-in',
            'Part-trigger labels: a key part shows its name right where it fires, so you see what did what',
            'Workshop set dressing: back wall, floor markings and lane lines, with a soft shadow under each machine',
            'LED faces react to sprints, hits and results; new music that follows the fight',
          ],
        },
      },
    },
    ai: {
      badgeMatch: '⚡ JEV AI',
      badgeNemesis: '⚡ JEV NEMESIS',
      anti_heavy: 'Anti-Heavy',
      anti_trickster: 'Anti-Trick',
      anti_thermo: 'Anti-Fire',
      anti_overclock: 'Anti-OC',
      anti_toybox: 'Anti-Toy',
      balanced_rival: 'Even Match',
    },
    difficulty: {
      label: 'Opponents',
      normal: 'Normal',
      targeted: '🎯 Targeted',
      normalNote: 'Opponents are picked at random from the pool',
      targetedNote: 'Opponents study your last build and pick the machine that counters it',
      menuItem: 'Opponents: {mode}',
      fromNextRound: 'Takes effect from the next round',
      arrived: '🎯 Your opponent studied your build: {intent}',
      byJev: 'picked by JEV',
      bySim: 'picked by simulation',
      intent: {
        anti_heavy: 'Counters your heavy build',
        anti_trickster: 'Counters your tricks',
        anti_thermo: 'Counters your rockets and blasts',
        anti_overclock: 'Punishes your high overclock',
        anti_toybox: 'Counters your toys',
        balanced_rival: 'An even match for your build',
      },
    },
    lab: {
      title: 'Crash Lab',
      tagline: 'Workshop RIG-0 takes the awkward cars. Read the order, pick parts, build a car that pushes it off the rail.',
      chapter: 'Chapter 1 · Weight',
      teachOrder: 'Starter order',
      stamp: 'DONE',
      starCount: '{n}/{max}',
      client: 'Client',
      opponent: 'Rival',
      goalLine: 'Goal: {goal}',
      goal: { out: 'Push the rival off the rail', core: "Destroy the rival's core (a ring-out does not count)", wall: 'Smash through all 18 gate blocks' },
      goalShort: { out: 'Push the rival off the rail →', core: "Break the rival's core", wall: 'Smash the gate →' },
      extrasLabel: 'Bonus stars',
      extra: {
        maxTick: 'Done within {sec}s',
        maxMass: 'Car weight ≤ {kg} kg',
        maxParts: 'At most {n} part(s)',
        noPart: 'No "{part}"',
        noFamily: 'No thrust parts',
      },
      slotCap: 'slot limit {n}',
      capReached: 'Slots full (max {n}). Remove a part first',
      lockedPart: "Built-in part, can't be removed",
      binPage: 'Part crate {page}/{pages}',
      binEmpty: 'The crate is empty',
      emptyLaunch: 'Drag a part from the crate onto the car first',
      launch: 'Launch',
      running: 'Auto-clash…',
      again: 'Edit car',
      next: 'Next order',
      backToOrders: 'Work orders',
      export: 'Export playtest log',
      copy: 'Copy to clipboard',
      copied: 'Copied',
      copyFailed: 'Copy failed. Select the text and copy it by hand',
      toEdge: 'Rival {m} m from the edge',
      coreBar: 'Rival core',
      cleared: 'Order cleared!',
      notCleared: 'Not quite, try again',
      fail: {
        timeout: "Time's up and the rival is still on the rail",
        selfOut: 'Your car fell off the rail first',
        mutual: 'Both cars went out. This one does not count',
        lost: 'Your car got wrecked first',
        wrongGoal: "A ring-out does not count. This order needs the rival's core destroyed",
      },
      thisShot: 'This run',
      total: 'Best',
      timeline: 'Play-by-play',
      timelineEmpty: 'Head-on push the whole way, nothing else fired',
      beatAt: '{t}s {beat}',
      beats: {
        lift: 'Flipped the rival',
        slam: 'Rival slammed down',
        steal: "Stole the rival's {part}",
        yank: "Yanked the rival's {part}",
        slip: 'Rival skidded',
        projectile: 'Projectile hit',
        reflect: 'Impact bounced back',
        stun: 'Rival frozen',
        bomb: 'Explosion',
        saw: 'Sawed into the rival',
        grapple: 'Hooked the rival',
        knock: 'Knocked back ×{mult}',
      },
      endOut: 'Rival off the rail',
      endCore: 'Rival core destroyed',
      compare: 'Vs. last run',
      compareFirst: 'First run',
      time: 'Time',
      mass: 'Weight',
      parts: 'Parts',
      closest: 'Rival closest to the edge',
      meters: 'm',
      you: 'Your car',
      rival: 'Rival',
      watching: 'Auto-clash: just watch',
      watchingShort: 'Watching',
      bonusLocked: 'Bonus stars count only after a clear',
      slotPips: 'Slots {n}/{cap}',
      noControl: 'No controls during the clash',
      mainGoal: 'Main goal',
      bonus: 'Bonus',
      ocHint: 'Further right hits harder; red gets unstable',
      overclock: 'Overdrive',
      zoneBlue: 'Steady',
      zoneYellow: 'Boosted, a bit shaky',
      zoneRed: 'Overloaded, unstable',
      bestOf: 'Best {n}/{max}',
      teachOf: 'Tutorial {n}/{max}',
      thisOf: 'This run {n}/{max}',
      nextReq: 'Next: {req}',
      resume: 'Resume',
      starsTitle: 'Star goals',
      teachOnlyStar: 'Tutorials have one star: the clear',
      checkOk: '✓ Met now',
      checkOver: '✗ Over now (you can still clear)',
      checkPending: 'Known after launch',
      ocWarn: 'Unstable in red',
      ocTip: 'Slide right for more thrust; red can shake parts loose',
      ocNudgeUp: 'Slide {n} step(s) right. Try ×{v}',
      ocNudgeDown: 'Slide {n} step(s) left, back to ×{v}',
      ocNudgeHere: 'At ×{v}. Try a launch',
      ocRedTip: 'Overload shakes parts loose. Dial back',
      readEdge: 'Closest to edge {d} m',
      readOc: 'Overdrive ×{v}',
      atEdge: 'At the edge, still on the rail',
      sugRed: 'Dial back out of red, then check the build',
      sugCore: 'Try a build that can break the core',
      sugAlmost: 'Almost! Try one step higher',
      sugParts: 'Try a different set of parts',
      tune: 'Tune overdrive',
      retry: 'Retry order',
      actualParts: '{n} fitted',
      actualMass: '{kg} kg',
      actualTime: '{sec}s',
      ocUsed: 'Run ×{v}',
      clients: {
        duck: { name: 'Rubber Duck Toyworks', car: '@DUCK_LORD', line: 'Our duck car hogs the test rail all day. Get it off.' },
        quarry: { name: 'Quarry Haulage', car: '@ORE_HAULER', line: 'This ore crawler is heavy and steady. Nobody moves it head-on.' },
        pressure: { name: 'High-Pressure Deliveries', car: '@HIGH_PSI', line: 'This car is absurdly strong. Whatever pushes back gets pushed away.' },
        tank: { name: 'Crawler Heavy Industries', car: '@IRON_TANK', line: 'Nobody has ever moved this armoured crawler.' },
        charge: { name: 'Charge Club', car: '@DUCK_LORD', line: 'It only knows how to charge, and this crate has nothing that pushes.' },
        rush: { name: 'Redline Proving Ground', car: '@REDLINE', line: 'It runs at 1.9× and nobody has taken its first hit.' },
        baron: { name: 'Baron Magnus', car: '@MAG_BARON', line: "The baron's crawler pulls parts off anything that gets close." },
        scrap: { name: 'Scrapyard Recovery', car: '@SCRAP_ME', line: 'We need this car taken apart. Pushed off the rail it is no use to us.' },
      },
    },
    campaign: {
      hubTitle: 'RIG-0 // ZERO BAY',
      gateTitle: 'GATE-0 LOCKDOWN',
      gateLamps: 'PROTOTYPE LAMPS {n}/6',
      gateSub: 'Recover all 6 Prototype Zero parts to kill the red lamps, then slam red-zone through GATE-0.',
      gateOpenSub: 'All 6 lamps dark! The gatekeeper and the iron door are waiting — ride the red zone through GATE-0.',
      gateOpenCta: 'Final Breach · GATE-0',
      gateLockedSub: '{n} prototype lamps still lit — GATE-0 holds',
      gateResultTitle: 'UNIT ZERO FACTORY CERTIFICATE ISSUED',
      gateResultDesc: 'Prototype Zero welded whole, gatekeeper knocked off and the GATE-0 door smashed — officially released.',
      gatePhaseLocked: 'This phase needs overclock ≥ ×{oc} (red zone) to break through',
      gateFlowChip: 'GATEKEEPER › DOOR',
      gatePhaseNames: { gatekeeper: 'GATE-0 Gatekeeper', door: 'GATE-0 Iron Door' },
      gateCrackTitle: 'GATE-0 UNSEALED',
      gateCrackDesc: 'The door is down and Unit Zero is factory-released — Endless Overload Lv 1–5 is now open.',
      gateBrokenBanner: 'GATE-0 breached! Endless Overload Lv 1–5 is open — jump straight into Endurance or complete 27/27 mastery.',
      gateBrokenCta: 'Endless Overload',
      overloadUnlockedBadge: 'GATE-0 UNLOCKED · OVERLOAD 1–5',
      overloadPickLabel: 'Overload',
      overloadPlain: 'Std',
      overloadBtn: 'Yard Endurance · Overload {n}',
      overloadHint: 'Breach GATE-0 to unlock Overload 1–5 (Daily stays stock seed)',
      collectionOwned: 'Stored {n}/{total}',
      collectionMaxed: '★3 Max {n}/{total}',
      collectionStages: 'Full-★ Stages {n}/{total}',
      collectionStars: 'Stars {n}/{total}',
      masteryTitle: 'Codex & Full-Star Mastery',
      achFullCodex: 'Full Codex 27/27',
      achFullMaxStars: 'All Parts ★3',
      achAllStagesStars: 'All 30 Stages Full-★',
      protoSlotEmpty: 'EMPTY SLOT',
      protoNames: {
        stage_1_1: '① Zero Main Frame',
        zone_1_boss: '② Zero Thruster Pack',
        zone_2_boss: '③ Zero Grip Treads',
        zone_3_boss: '④ Zero Arc Core',
        zone_4_boss: '⑤ Zero Vector Shield',
        zone_5_boss: '⑥ Zero Redline Valve',
        rogue_clear: 'Reserve Module · Breakout',
        rogue_peak: 'Reserve Module · Peak',
      },
      firstHint: 'Prototype Zero was stripped across the yard. Clear 1-1 to bolt back the first frame and kill Lamp 1!',
      firstCta: 'Launch 1-1',
      continueCta: 'Continue · {id}',
      allClearBanner: 'All 30 stages clear · Zero Bay complete',
      allClearSub: 'Every lamp is dark. Ride the endless ladder to round 999, or chase the full-star codex.',
      endlessChip: 'Endless best · round {n}',
      garageBtn: 'Garage & Weld',
      garageTitle: 'Garage Inventory & Star Weld',
      garageClose: 'Close',
      scrapLabel: 'Precision Scrap',
      scrapUnit: '{n} Scrap',
      ownedTitle: 'Owned Parts',
      blueprintsTitle: 'Seen Blueprints (Weld ★1 with Scrap)',
      blueprintsEmpty: 'Unchosen wreck parts are recorded here automatically as weldable blueprints.',
      weldBtn: 'Weld ★1',
      weldCost: '{scrap} Scrap',
      upgradeBtn: 'Weld to ★{star}',
      upgradeCostCopy: 'Uses {copies} copy',
      upgradeCostScrap: 'Uses {scrap} scrap',
      upgradeCostMix: 'Uses {copies} copy + {scrap} scrap',
      maxedTag: 'MAX ★3',
      copiesTag: 'Copies ×{n}',
      starLabel: '★{n}',
      chassisOwnedTitle: 'Chassis',
      chassisSwitch: 'Chassis',
      chassisLocked: 'Clear target zone to unlock',
      starOverrideHint: 'Tap a mounted slot badge to toggle ★1–★{max} for mass or core goals',
      slotStarBtn: '{slot} ★{star}',
      filterAll: 'All',
      filterLabels: {
        propulsion: 'Drive',
        front: 'Front',
        core: 'Core',
        toy: 'Top',
      },
      salvageTitle: 'Wreck Salvage · Pick 1 of 3',
      salvageSub: 'Pull 1 part from the wrecked rival into your garage. The other 2 convert to scrap & blueprints:',
      salvagePickNew: 'NEW PART',
      salvagePickCopy: 'Owned ★{star} · Copy +1',
      salvageScrapNote: 'Fixed yield +{n} scrap',
      salvageBtn: 'Salvage Part',
      newPartBadge: 'UNOWNED',
      enemyNewHint: 'Salvage NEW: {parts}',
      enemyChassisTag: 'Chassis: {name}',
      conveyorBadge: 'CONVEYOR TRIAL',
      conveyorPickStep: 'Trial pick {step}/2',
      conveyorPrompt: 'Conveyor trial stage! Pick 1 part to bolt on: {parts}',
      conveyorReady: 'Trial rig ready — set overdrive and launch!',
      modeDockTitle: 'Endurance & Daily',
      rogueBtn: 'Yard Endurance (6-Round Rogue)',
      rogueSub: 'Full 6-round draft & Overload 1–5 · Earns scrap (daily cap 4)',
      dailyBtn: 'Daily Inspection',
      dailySub: 'Shared daily seed & board · +2 scrap once per day',
      rogueLocked: 'Clear Zone 2 (2-5) to unlock Endurance & Daily Inspection',
      returnToHub: 'Back to Zero Bay',
      phase1CertBadge: 'Phase 1 Proving Pass Issued',
      phase1CertTitle: 'PHASE 1 PROVING PASS',
      phase1CertDesc: 'Zones 1–2 cleared! First 3 Prototype Zero parts, Crawler treads, and Endurance mode unlocked. Zones 3–6 and GATE-0 await in Phase 2/3.',
      phase2CertBadge: 'Endgame Proving Pass Issued',
      phase2CertTitle: 'ENDGAME PROVING PASS',
      phase2CertDesc: 'Zones 3–6 cleared: every Prototype Zero module recovered and all 27 blueprints logged. The GATE-0 breach awaits.',
      unlockableRewardBanner: 'New part stored: {name}',
      rogueCertTitle: 'TRACK BREAKOUT PASS',
      breakoutCertTitle: 'UNIT ZERO FACTORY CERTIFICATE',
      protoRewardBanner: 'Lamp Off: Recovered {name}!',
      chassisRewardBanner: 'New Chassis Unlocked: {name}',
      scrapRewardChip: '+{n} Scrap',
      backToHub: 'Back to Bay',
      lockedStage: 'Clear previous stage first',
      trackMods: {
        oilFloor: { name: 'Oil Slick', desc: 'Slick rail: non-crawler chassis lose grip; Crawler holds steady' },
        redHeat: { name: 'High Arc', desc: 'Higher yellow/red shake-off pressure' },
        shortTrack: { name: 'Short Span', desc: 'Shorter rail for faster ring-outs' },
        fastClock: { name: 'Pressing Clock', desc: 'Tighter clash timer' },
      },
      zones: {
        1: { name: 'Zone 1 · Rusty Proving Lot', sub: 'Recover ① Main Frame & ② Thruster Pack · Ring-outs & first ★2 weld' },
        2: { name: 'Zone 2 · Oil Slick Ramp', sub: 'Oil Slick modifier · Recover ③ Grip Treads, unlock Crawler & Endurance' },
        3: { name: 'Zone 3 · High-Voltage Arc', sub: 'Recover ④ Arc Core · Unlock Feather chassis' },
        4: { name: 'Zone 4 · Mag-Rail Gap', sub: 'Recover ⑤ Vector Shield · Legendary parts enter play' },
        5: { name: 'Zone 5 · Scrap Crusher', sub: 'Recover ⑥ Redline Valve · All 24 base parts complete' },
        6: { name: 'Zone 6 · Gate Lockdown Line', sub: 'Elite proving line · Final star welds for GATE-0' },
      },
      stages: {
        '1-1': { name: 'Track Hogger', line: 'Knock the duck hogging Zero Rail off the deck and salvage your first new part.' },
        '1-2': { name: 'Scoop Hauler', line: 'A front wedge lifts light rigs — bring steady thrust and weight to shove it off.' },
        '1-3': { name: 'Pressurized Loader', line: 'A burst gas canister rig charges hard. Counter with your salvaged parts.' },
        '1-4': { name: 'Conveyor Trial I', line: 'Two quick 3-pick-1 trial offers — test heavy firepower right off the belt.' },
        '1-5': { name: 'Zone 1 Boss · Foreman Bull', line: 'Beat the Zone 1 boss to weld back ② Zero Thruster Pack and kill Lamp 2!' },
        '2-1': { name: 'Slick Drifter', line: 'Welcome to the Oil Slick! Standard tyres slip hard here — clear this to unlock Crawler treads.' },
        '2-2': { name: 'Crawler Oiler', line: 'An enemy Crawler spraying extra oil! Switch to your new Crawler chassis to hold grip.' },
        '2-3': { name: 'Twin-Turbo Ripper', line: 'Buzzsaw shredder backed by growing Twin-Turbo thrust. Out-muscle or tip it off.' },
        '2-4': { name: 'Conveyor Trial II', line: 'Two 3-pick-1 trial offers featuring Buzzsaw & Oil Sprayer on slick track.' },
        '2-5': { name: 'Zone 2 Boss · Iron Ore King', line: 'Heavy Crawler boss on Oil Slick! Run Crawler + buzzsaw/thrust to shove it off and unlock Endurance!' },
        '3-1': { name: 'Arc Handler', line: 'Enter the High Arc! Yellow/red shake-off pressure spikes — hold the line with magnet & scream chain.' },
        '3-2': { name: 'Volt Skater', line: 'A Reflect Mirror bounces your blows back. Chip it with multi-hits instead of one big shove.' },
        '3-3': { name: 'Spark Rigger', line: 'A fully loaded tread shell: lead with the buzzsaw, yank parts with the magnet, stay out of red.' },
        '3-4': { name: 'Arc Conveyor Trial', line: 'Two quick trial offers — try the Reflect Mirror and cryo brake on the arc rail.' },
        '3-5': { name: 'Zone 3 Boss · Arc Warden', line: 'Beat the arc warden to weld back ④ Zero Arc Core and kill Lamp 4!' },
        '4-1': { name: 'Rail Splicer', line: 'Broken-bridge span: the rail is shorter, so one lost position can drop you off it.' },
        '4-2': { name: 'Claw Fitter', line: 'A suction grapple drags your nose toward the gap — keep thrust on and never get reeled in.' },
        '4-3': { name: 'Toaster Warden', line: 'Toaster ejects and a mag-thief harass you at once. Guard the core and end it fast on the short rail.' },
        '4-4': { name: 'Gap Runner', line: 'Two trial offers: grapple and microwave core on the shortened rail.' },
        '4-5': { name: 'Zone 4 Boss · Bridge Tyrant', line: 'Beat the bridge tyrant to weld back ⑤ Zero Vector Shield and kill Lamp 5!' },
        '5-1': { name: 'Press Feeder', line: 'Scrap Presser: the clash clock shrinks to 4.5 s — burst parts and fast finishers win here.' },
        '5-2': { name: 'Timer Clamp', line: 'A chrono watch staggers you — land the deciding blow before the clock runs out.' },
        '5-3': { name: 'Crown Hammer', line: 'A crown beacon boosts its durability. Saw off the armour, then shove it off in one push.' },
        '5-4': { name: 'Press Scout', line: 'Two trial offers inside a 4.5 s clock: warp thruster and crown beacon.' },
        '5-5': { name: 'Zone 5 Boss · Press Overlord', line: 'Beat the press overlord to weld back ⑥ Zero Redline Valve and kill Lamp 6!' },
        '6-1': { name: 'Lockdown Picket', line: 'Gate Lockdown Line: the first unlockable, Bumper Pad, joins your garage. Hold the oil rail.' },
        '6-2': { name: 'Heat Picket', line: 'Jet Skates are fast but light — on the arc rail, out-position it instead of trading blows.' },
        '6-3': { name: 'Bridge Picket', line: 'Party Horn plus a mag-thief: never let it get nose-to-nose on the short rail.' },
        '6-4': { name: 'Clock Picket', line: 'Two trial offers inside 4.5 s — try every unlockable on the shortened rail.' },
        '6-5': { name: 'Gate Captain', line: 'The last gate picket! Win to earn the Endgame Proving Pass and open the GATE-0 breach.' },
        'gate-0': { name: 'FINALE · GATE-0 BREACH', line: 'All six lamps dark: knock the gatekeeper off the rail, then ride the red zone through 18 iron blocks!' },
      },
    },
    sandbox: {
      menuItem: 'Test Bench',
      pill: 'Bench',
      rogueBtn: '6-Round',
      title: 'Test Bench',
      rivalLabel: 'Rival',
      wallName: 'Test Wall',
      selfRival: 'My Last Rig',
      setSelfRival: 'Spar Self',
      randomRig: 'Random',
      clearRig: 'Clear',
      undoBtn: 'Undo',
      chassisShort: {
        standard: 'Std',
        feather: 'Lite',
        crawler: 'Tank',
      },
      needPart: 'Fit at least 1 part to launch',
      winTag: 'WIN',
      loseTag: 'LOSS',
      firstLost: 'Lost {part} first',
      rivalFirstLost: 'Rival lost {part}',
      shakeoffTag: 'shook off',
      deltaFaster: '{s}s faster',
      deltaSlower: '{s}s slower',
      hint: 'All parts unlocked · Tweak in place after clash',
      selfSaved: 'Current rig locked as rival! Modify yours to beat it',
    },
};

/**
 * Language registry: the single place a language is declared. Adding one means writing a dictionary
 * (`ClashMessages`) and appending one entry here; the `Locale` type, the language list, `?lang=`
 * parsing and the stored preference all follow from it, and no UI code changes.
 */
export interface LocaleEntry {
  /** Lower-case code used in `?lang=` and localStorage. */
  readonly code: string;
  /** The language's own name, shown in the picker. */
  readonly name: string;
  /** 1-2 character badge on the language button. */
  readonly badge: string;
  readonly messages: ClashMessages;
}

export const LOCALE_REGISTRY = [
  { code: 'zh', name: '中文', badge: '中', messages: ZH_MESSAGES },
  { code: 'en', name: 'English', badge: 'EN', messages: EN_MESSAGES },
] as const satisfies readonly LocaleEntry[];

export type Locale = (typeof LOCALE_REGISTRY)[number]['code'];

export const DEFAULT_LOCALE: Locale = DEFAULT_LOCALE_CODE;
export const LOCALES: readonly Locale[] = LOCALE_REGISTRY.map((e) => e.code);

export const MESSAGES: Readonly<Record<Locale, ClashMessages>> = Object.fromEntries(LOCALE_REGISTRY.map((e) => [e.code, e.messages])) as Record<
  Locale,
  ClashMessages
>;

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && LOCALES.includes(value as Locale);
}

/** Any code the registry knows, else the default (`zh`). Case and whitespace are forgiven. */
export function resolveLocale(code: string | null | undefined): Locale {
  const norm = code?.trim().toLowerCase();
  return isLocale(norm) ? norm : DEFAULT_LOCALE;
}

/** Registry entry of a locale (name and badge for the picker). */
export function localeEntry(locale: Locale): LocaleEntry {
  return LOCALE_REGISTRY.find((e) => e.code === locale) ?? LOCALE_REGISTRY[0];
}

/** `?lang=<code>` beats the stored preference; anything unknown falls back to the default. */
export function resolveInitialLocale(search: string, stored: string | null): Locale {
  const param = new URLSearchParams(search).get('lang')?.trim().toLowerCase();
  if (isLocale(param)) return param;
  const normStored = stored?.trim().toLowerCase();
  if (isLocale(normStored)) return normStored;
  return DEFAULT_LOCALE;
}

/**
 * Fill the `{name}` tokens of a dictionary string. Unknown tokens are left in
 * place so a missing value is visible instead of silently blank.
 */
/** Banner copy with the real round number filled in (zh and en templates both carry `{n}`). */
export type BannerTextKind = 'clear' | 'scrap' | 'repair' | 'factory' | 'finalClear' | 'endlessClear' | 'endlessTop' | 'endlessScrap';

export function bannerText(locale: Locale, kind: BannerTextKind, round: number, lap?: number): string {
  return formatMessage(MESSAGES[locale].banner[kind], lap === undefined ? { n: round } : { n: round, lap });
}

export function formatMessage(template: string, values: Readonly<Record<string, string | number>> = {}): string {
  return template.replace(/\{(\w+)\}/g, (token, key: string) => (Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : token));
}
