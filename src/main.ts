/**
 * RIG-0 v2 unified entry. A thin assembly layer: every rule lives in `@core`,
 * every pixel in `@scene` / `@ui`, every sound in `@audio`. This file only wires
 * them together and exposes the read-only `?test=1` bridge.
 */
import {
  CHASSIS_ROUND,
  KNOB_UNLOCK_ROUND,
  ROUND_CLEAR_MS,
  chooseBounty,
  chooseChassis,
  createClash,
  createDraft,
  currentIntel,
  decodeVsCode,
  encodeVsCode,
  installOffer,
  uninstallThisRound,
  undoableSlots,
  slotOptions,
  SLOT_IDS,
  isLegalBuildForRound,
  isRedZone,
  movePart,
  leverLocked,
  predictImpactEnergy,
  repairReshuffle,
  resolveClash,
  retryRound,
  setOverclock,
  synergyOf,
  activeSynergies,
  challengeLink,
  MESSAGES,
  bannerText,
  formatMessage,
  previewInstall,
  describeDrop,
  adviseOffer,
  ROUND_COUNT,
  INTEGRITY_CELLS,
  roundPlan,
  type AiTag,
  type AchievementId,
  type ClashRecord,
  type CodexProgress,
  type GarageEntry,
  type RoundStatus,
  type RunSummary,
  addToGarage,
  isJevNemesisTag,
  makeGarageEntry,
  massOfBuild,
  recordBuildInCodex,
  settleAchievements,
  type BuildView,
  type CertificateParams,
  type ChassisId,
  type Clash,
  type ClashResult,
  type ClashSceneHandle,
  type ClashScreenPoints,
  type ScreenPoint,
  type ClashTarget,
  type DraftState,
  type GhostRecord,
  type HudState,
  type Locale,
  type MachineBuild,
  type Phase,
  type SlotId,
  lossesBefore,
  pickFromPool,
  // v0.3 after-the-run loop
  MAX_LOG_CLASHES,
  STAGE_CLEARED,
  WALL_TARGET,
  clampOverload,
  dailyClashSeed,
  dailySeed,
  dailyTarget,
  dateKeyUtc8,
  defaultBoardName,
  draftOptionsFor,
  isDateKey,
  nextRunLevel,
  overloadRuleOf,
  overloadTarget,
  parseMeta,
  roundsCleared,
  settleMeta,
  shareGrid,
  OVERLOAD_MAX,
  type ClashLogEntry,
  type MetaProgress,
  type PlayMode,
  type PostgameView,
  COUNTER_K,
  counterCandidates,
  counterIntent,
  counterIntentOptions,
  isCounterRound,
  scoreCounter,
  sortCounterScores,
  type CounterScore,
  type Difficulty,
  settleRogueReward,
  syncUnlockablesToMeta,
  // v0.6 endless ladder
  continueEndless,
  createEndlessDraftForTest,
  ENDLESS_MAX_ROUND,
  endlessLap,
  settleEndlessBest,
} from '@core/index';
import type { SceneCallbacks } from '@core/contracts';
import { createAssetLoader } from '@assets/loader';
import { BrawlerSynth } from '@audio/brawlerSynth';
import { createClashScene } from '@scene/clashScene';
import { createBrawlerHud, type HudViewExtras, type MountedInfo } from '@ui/brawlerHud';
import {
  CAMPAIGN_STAGES,
  CHASSIS_IDS,
  createInitialCampaignSave,
  PART_IDS,
  PROTOTYPE_SLOTS_TOTAL,
  PROTOTYPE_SOURCES,
  stageMaxStars,
  type CampaignSave,
  type OwnedPart,
  type PartId,
  type StageProgress,
} from '@core/index';
import { createCampaignStore } from '@ui/campaignStorage';
import { fetchGhostFeed, seedGhostsForRound, submitGhost } from '@ui/ghostClient';
import { requestCounter, settledLaunches } from '@ui/counterClient';
import { readDifficulty, writeDifficulty } from '@ui/difficultyPref';
import { createGarageStore } from '@ui/garageStorage';
import { createLocaleStore } from '@ui/locale';
import { watchFrame } from '@ui/orientation';
import { readMuted, writeMuted } from '@ui/soundPref';
import { createMetaStore } from '@ui/metaStorage';
import { fetchLeaderboard, getClientId, newUuid, nextRunIndex, reportRun } from '@ui/statsClient';
import { dailyStatusOf } from '@ui/postgamePanel';
import { mountCampaign } from './campaign';
import { bootLab } from './lab';
import { mountSandbox } from './sandbox';
import type { AppShell, ModeHandle } from './testBridge';

/** Link printed on every shared daily result. */
const SHARE_URL = 'https://rig-zero.pages.dev';
/** Rows of the daily board shown under the result. */
const BOARD_ROWS = 10;

/** Strictly read-only bridge mounted only under `?test=1` (AGENTS.md hard line 3): no method may mutate state. */
export interface Rig0TestBridge {
  getStatus(): Rig0TestState;
  getState(): Rig0TestState;
  getScreenPoints(): ClashScreenPoints;
  getConsoleHeight(): number;
  isPortrait(): boolean;
  isModalOpen(): boolean;
  /** Which page is showing: the prep page (build / repair) or the battle page. */
  getView(): 'prep' | 'battle';
  getReadyAssets(): ClashSceneHandle['readyAssets'];
  /** Read-only snapshots of the cross-run collections (copies; nothing here can write). */
  getGarage(): readonly GarageEntry[];
  getAchievements(): readonly AchievementId[];
  getCodex(): CodexProgress;
  /** Verdict framing read-out (canvas px), null before the verdict. */
  getSettleFocus(): ReturnType<NonNullable<ClashSceneHandle['getSettleFocus']>>;
}

export interface Rig0TestState {
  readonly phase: Phase;
  readonly draftPhase: DraftState['phase'];
  readonly round: number;
  /** The run has ridden past the story finale into the endless ladder. */
  readonly endless: boolean;
  readonly integrity: number;
  readonly roundStatus: DraftState['roundStatus'];
  readonly build: MachineBuild;
  readonly unlockedSlots: readonly SlotId[];
  readonly conveyor: readonly { uid: string; part: string }[];
  readonly leverLocked: boolean;
  readonly bounty: DraftState['bounty'];
  readonly target: ClashTarget;
  readonly outcome: DraftState['outcome'];
  readonly locale: Locale;
  readonly seed: number;
  readonly vs: string | null;
  readonly certificate: boolean;
  readonly assets: ClashSceneHandle['readyAssets'];
  /** v0.3: free play or today's challenge, the run's overload level, the day of a daily. */
  readonly mode: PlayMode;
  readonly overload: number;
  readonly day: string | null;
  /** v0.4: opponent difficulty of this run (null on a daily) and the tag of a targeted opponent, if any. */
  readonly difficulty: Difficulty | null;
  readonly counter: AiTag | null;
  /** Out-of-run progress (copy). */
  readonly meta: MetaProgress;
  /** The certificate's after-the-run block (copy), null before the run ends. */
  readonly postgame: PostgameView | null;
}

// `window.__RIG0_TEST__` is declared in `./testBridge` (run bridge | crash lab bridge).

interface Query {
  readonly search: string;
  readonly testMode: boolean;
  readonly seed: number;
  readonly vsCode: string | null;
  readonly vs: MachineBuild | null;
  /** `?test=1&day=YYYY-MM-DD`: the daily challenge's day (test mode only; real play uses today, UTC+8). */
  readonly testDay: string | null;
  /** `?test=1&meta=<n>`: start with overload 1..n unlocked and the first part (test mode only, memory). */
  readonly testMeta: MetaProgress | null;
  /** `?lab=1`: the crash lab (puzzle work orders) instead of the run. */
  readonly lab: boolean;
  /** `?mode=rogue`: jump directly into 6-round rogue mode. */
  readonly rogue: boolean;
  /** `?mode=sandbox`: jump directly into the Free Test Bench (Sandbox). */
  readonly sandbox: boolean;
  /** `?mode=campaign`: open the legacy 30-stage Breakout Campaign hub. */
  readonly campaign: boolean;
  /**
   * `?test=1&lamps=<0..6>`: seed the in-memory campaign save with that many Prototype Zero lamps so a
   * test can open the GATE-0 finale without replaying the whole campaign. Never touches real storage.
   */
  readonly testLamps: number | null;
  /** `?test=1&broken=1`: seed an in-memory post-GATE-0 save (`gateBroken: true`, 6 lamps) for e2e. */
  readonly testBroken: boolean;
  /** `?test=1&mastered=1`: seed an in-memory 27/27 ★3 + 30/30 full-star + `gateBroken` save for e2e. */
  readonly testMastered: boolean;
  /** `?test=1&round=<7..999>`: jump into an endless run standing at that round (test mode only, memory). */
  readonly testEndlessRound: number | null;
  /** `?test=1&weak=1`: the endless jump fields a bare rocket — a deterministic loss for the scrap path. */
  readonly testWeak: boolean;
}

function parseQuery(): Query {
  const search = window.location.search;
  const params = new URLSearchParams(search);
  const testMode = params.get('test') === '1';
  const rawSeed = Number(params.get('seed'));
  const seed = Number.isFinite(rawSeed) && rawSeed !== 0 ? Math.floor(rawSeed) : 42;
  const raw = params.get('vs');
  const decoded = raw ? decodeVsCode(raw) : null;
  // Poison guard: only a machine a real player could field by round 6 may wait there.
  const valid = decoded && isLegalBuildForRound(decoded, ROUND_COUNT) ? decoded : null;
  const day = params.get('day');
  const metaLevel = Number(params.get('meta'));
  const metaSeen = Number.isInteger(metaLevel) && metaLevel > 0;
  const rawBest = Number(params.get('best'));
  // `?test=1&meta=<n>` seeds overload+parts; `?test=1&best=<n>` seeds the endless best chip. Both
  // land in the same memory-only progress so the hub and the rogue entry read the same numbers.
  const testMeta =
    testMode && (metaSeen || (Number.isInteger(rawBest) && rawBest > 0))
      ? parseMeta({
          v: 1,
          overload: metaSeen ? Math.min(OVERLOAD_MAX, metaLevel) : 0,
          parts: metaSeen ? ['bumper_pad'] : [],
          clears: metaSeen ? 1 : 0,
          dailyRuns: 0,
          endlessBest: Number.isInteger(rawBest) && rawBest > 0 ? Math.min(ENDLESS_MAX_ROUND, rawBest) : 0,
        })
      : null;
  return {
    search,
    testMode,
    seed,
    vsCode: valid && raw ? raw.trim().toUpperCase() : null,
    vs: valid ? valid.build : null,
    testDay: testMode && day && isDateKey(day) ? day : null,
    testMeta,
    lab: params.get('lab') === '1',
    rogue: params.get('mode') === 'rogue',
    sandbox: params.get('mode') === 'sandbox',
    campaign: params.get('mode') === 'campaign',
    testLamps: (() => {
      if (!testMode) return null;
      const rawStr = params.get('lamps');
      if (rawStr === null || rawStr === '') return null;
      const rawLamps = Number(rawStr);
      if (!Number.isInteger(rawLamps) || rawLamps < 0) return null;
      return Math.min(PROTOTYPE_SLOTS_TOTAL, rawLamps);
    })(),
    testBroken: testMode && params.get('broken') === '1',
    testMastered: testMode && params.get('mastered') === '1',
    testEndlessRound: (() => {
      if (!testMode) return null;
      const rawRound = Number(params.get('round'));
      if (!Number.isInteger(rawRound) || rawRound < ROUND_COUNT + 1) return null;
      return Math.min(ENDLESS_MAX_ROUND, rawRound);
    })(),
    testWeak: testMode && params.get('weak') === '1',
  };
}

/** The anonymous run record sent to `/api/runs` (`@ui/statsClient`). */
interface RunTrack {
  readonly id: string;
  readonly mode: PlayMode;
  readonly day: string | undefined;
  readonly index: number;
  readonly clashes: ClashLogEntry[];
  /** J of the won clashes (the board's J, before the server replays it). */
  wonJ: number;
  started: boolean;
  leaveSent: boolean;
  ended: boolean;
}

function randomSeed(): number {
  try {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] || 1;
  } catch {
    return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0 || 1;
  }
}

const timeout = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/** Jev answers in ~1s in the background; one follow-up read picks it up before the player launches. */
const JEV_REFETCH_MS = 2500;

function mountRogue(
  shell: AppShell,
  q: Query,
  opts: {
    readonly initialMode: PlayMode;
    readonly initialLevel?: number;
    readonly onReturnToHub?: () => void;
    readonly onOpenSandbox?: () => void;
  },
): ModeHandle {
  const { canvas, hudRoot, scene, loader, synth, localeStore, metaStore, campaignStore } = shell;
  const baseSeed = (): number => (q.testMode ? q.seed : randomSeed());
  let unmounted = false;
  synth.resetToCueMusic();

  // ---- cross-run collections (v0.1.5): in-memory under ?test=1, never real storage there ----
  const store = createGarageStore({ memoryOnly: q.testMode });
  let garage: readonly GarageEntry[] = store.loadGarage();
  let codexProgress: CodexProgress = store.loadCodex();
  let owned: readonly AchievementId[] = store.loadAchievements();
  /** The machine waiting in round 6; `?vs=` at boot, or a garage machine set as target. */
  let vsMachine: MachineBuild | null = q.vs;
  let vsCodeLabel: string | null = q.vsCode;
  let archivedCert: CertificateParams | null = null;
  let runClashes: ClashRecord[] = [];
  let reachedLv3 = false;
  let defeatedJev = false;
  let playerShakeoffs = 0;
  let settled = false;

  // ---- after-the-run loop (v0.3): overload ladder, unlocks, daily challenge, run reports ----------
  const rawMeta = metaStore.load();
  let meta: MetaProgress = syncUnlockablesToMeta(campaignStore.get(), rawMeta);
  if (meta !== rawMeta) metaStore.save(meta);
  let mode: PlayMode = opts.initialMode;
  /** Overload level of the current (or next) free run (daily always ignores overload). */
  let level = mode === 'free' ? Math.min(clampOverload(opts.initialLevel ?? 0), meta.overload) : 0;
  /** Opponent difficulty of free play (v0.4); the daily ignores it. Survives a reload. */
  let difficulty: Difficulty = readDifficulty();
  /** Day of the current daily challenge (UTC+8 date key). */
  let dailyDay = mode === 'daily' ? (q.testDay ?? dateKeyUtc8(Date.now())) : '';
  let postgame: PostgameView | null = null;
  const clientId = getClientId({ search: q.search });
  // `?test=1` keeps the stats client silent; `?test=1&stats=1` lets a local e2e see (and stub) the
  // requests, on localhost only: the fixed test client id must never write to the real board.
  // Client id and run index still come from the test-mode path, so real storage is never touched.
  const localHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const statsOn = !q.testMode || (localHost && new URLSearchParams(q.search).get('stats') === '1');
  const statsOpts = { search: statsOn ? '' : q.search };
  // Targeted picks ask /api/counter; under ?test=1 only a localhost e2e with `counter=1` (stubbed) does.
  const counterLive = !q.testMode || (localHost && new URLSearchParams(q.search).get('counter') === '1');

  /** A daily is the plain run of the day for everyone; free play takes the level and the unlocked parts. */
  const draftFor = (): DraftState =>
    mode === 'daily' ? createDraft(dailySeed(dailyDay), draftOptionsFor('daily', meta, 0)) : createDraft(baseSeed(), { vs: vsMachine, ...draftOptionsFor('free', meta, level) });

  const newRun = (): RunTrack => ({
    id: newUuid(),
    mode,
    day: mode === 'daily' ? dailyDay : undefined,
    index: nextRunIndex({ search: q.search }),
    clashes: [],
    wonJ: 0,
    started: false,
    leaveSent: false,
    ended: false,
  });
  const reportOf = (t: RunTrack, status: 'start' | 'leave' | 'end' | 'share') => ({
    runId: t.id,
    clientId,
    mode: t.mode,
    day: t.day,
    runIndex: t.index,
    status,
    clashes: status === 'start' || status === 'share' ? undefined : t.clashes.slice(),
  });
  /** `start` once per run: a free run at its first launch (a page load alone is not a run), a daily on entry. */
  const ensureStarted = (t: RunTrack): void => {
    if (t.started) return;
    t.started = true;
    void reportRun(reportOf(t, 'start'), statsOpts);
  };
  /** `leave` at most once per run, and only for a run that started and has not ended. */
  const reportLeave = (t: RunTrack, beacon: boolean): void => {
    if (!t.started || t.ended || t.leaveSent) return;
    t.leaveSent = true;
    void reportRun(reportOf(t, 'leave'), { ...statsOpts, beacon });
  };
  let run: RunTrack = newRun();
  if (mode === 'daily') ensureStarted(run);
  // Leaving mid-run (tab hidden, page closed or frozen into the back/forward cache): one beacon so the
  // funnel knows how far it got. Coming back from the cache does not send it again.
  const onPageHide = (): void => reportLeave(run, true);
  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') reportLeave(run, true);
  };
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('visibilitychange', onVisibilityChange);

  let draft: DraftState = draftFor();
  // `?test=1&round=<n>`: stand on the endless ladder right away (deterministic mid-grade machine).
  if (q.testEndlessRound) draft = createEndlessDraftForTest(baseSeed(), q.testEndlessRound, draft.integrity, q.testWeak);
  let uiPhase: Phase = 'build';
  /** The assembly page is up: a normal build or the repair bench. */
  const prepPhase = (): boolean => uiPhase === 'build' || uiPhase === 'repair';
  let banner: HudState['banner'] = null;
  let muted = shell.readMuted();
  synth.setMuted(muted);
  /** Conveyor card in its first-tap preview (a second tap, or the card's Install button, confirms). */
  let previewUid: string | null = null;
  /** Where the previewed card goes: the suggested socket, or the one the player tapped. */
  let previewSlot: SlotId | null = null;
  /** A card or installed part is being dragged (the HUD labels the sockets). */
  let dragging: { uid: string | null; from: SlotId | null } | null = null;
  /** One short prep-page notice (strip), cleared after a moment. */
  let notice: string | null = null;
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let clearTimer: ReturnType<typeof setTimeout> | null = null;
  const showNotice = (text: string): void => {
    notice = text;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      notice = null;
      noticeTimer = null;
      if (!unmounted) render();
    }, 2200);
    if (!unmounted) render();
  };
  let slotTag: HudViewExtras['slotTag'] = null;
  /** Who the verdict camera shows (null = the player's machine, '' = the wall) and why. */
  let verdict: HudViewExtras['verdict'] = null;
  let sawFirstHit = false;
  let launchedThisRound = false;
  /** Verdict waiting for the player to leave the battle page. */
  let pendingReturn: { token: number; next: DraftState } | null = null;
  let clash: Clash | null = null;
  let clashToken = 0;
  let clashSeed = 0;
  let certificate: CertificateParams | null = null;
  let maxJoules = 0;
  let totalJoules = 0;
  let scrappedBy: string | null = null;
  let certToken = 0;
  /** Token of the clash currently animating; 0 = none. Stale scene callbacks are dropped. */
  let liveToken = 0;
  /** Bumped by restart so in-flight ghost answers from the old run are ignored. */
  let runId = 0;

  // ---- ghost feed (async, never blocks; local seeds on every failure) --------
  const ghostByRound = new Map<number, { record: GhostRecord }>();
  const pendingGhost = new Map<number, Promise<void>>();

  const historySummary = (): { round: number; won: boolean }[] =>
    draft.history.map((h) => ({ round: h.round, won: h.won }));

  /** Lighter half of the pool after an earlier lost round (`@core/matchmaker`, same rule as the endpoint). */
  const pickGhost = (pool: readonly GhostRecord[], round: number): GhostRecord | null =>
    pickFromPool(pool, draft.seed, round, lossesBefore(draft.history, round));

  /** Targeted opponents are a regular-shift thing: a round the player takes on the bounty keeps its preset. */
  const targetedRound = (round: number): boolean =>
    mode === 'free' && difficulty === 'targeted' && isCounterRound(round) && draft.bounty === 'regular';

  /**
   * Targeted pick (v0.4): rank the round's pool against the player's last launched build (yielding
   * between clashes so a phone never drops a frame), field the best counter at once (the sim pick),
   * then let Jev choose among the top `COUNTER_K` and swap only while the round is untouched.
   * True when this flow owns the round (whatever was picked here stands, or the player moved on
   * meanwhile) and the caller must not place the normal pick; false when there is nothing to counter
   * yet (no launch, no fair candidate) or the round turned into something this pick cannot serve
   * (the difficulty was flipped, the player took the bounty): the normal pick stands.
   */
  const pickTargeted = async (round: number, pool: readonly GhostRecord[], here: () => boolean, untouched: () => boolean): Promise<boolean> => {
    // One entry per settled round (a retried round once, its deciding launch); defeats = cells spent.
    const defeats = lossesBefore(draft.history, round);
    const history = settledLaunches(
      run.clashes.map((c) => ({ round: c.round, won: c.won, vsCode: c.player })),
      round,
    );
    const last = history.length > 0 ? decodeVsCode(history[history.length - 1].vsCode) : null;
    if (!last) return false;
    const candidates = counterCandidates([...pool, ...seedGhostsForRound(round).filter((g) => g.round === round)], round, lossesBefore(draft.history, round));
    if (candidates.length === 0) return false;
    const scores: CounterScore[] = [];
    for (const g of candidates) {
      scores.push(scoreCounter(g, last.build, round, draft.overload ?? 0));
      await timeout(0);
      if (!here()) return true;
      if (!untouched()) return false;
    }
    const ranked = sortCounterScores(scores);
    // The same closed set the endpoint offers Jev: a label that does not describe this build is not shown.
    const allowed = counterIntentOptions(last.build);
    const field = (g: GhostRecord, aiTag: AiTag): void => {
      ghostByRound.set(round, { record: { ...g, aiTag } });
      if (uiPhase === 'build' || uiPhase === 'repair') refresh();
      else render();
      const M = MESSAGES[localeStore.get()].difficulty;
      const key = aiTag.intentKey as keyof typeof M.intent;
      const line = M.intent[key] ? formatMessage(M.arrived, { intent: M.intent[key] }) : null;
      // Jev's pick replaces the simulation pick a moment later: the line only speaks up again when the reason changed.
      if (line && line !== notice) showNotice(line);
    };
    field(ranked[0].ghost, { provider: 'sim', mode: 'counter', intentKey: counterIntent(last.build) });
    const top = ranked.slice(0, COUNTER_K);
    const answer = await requestCounter(
      { round, history, defeats, candidates: top.map((c) => ({ name: c.ghost.name, vsCode: c.ghost.vsCode, winRate: c.winRate, hullLeft: c.hullLeft })) },
      { live: counterLive },
    );
    if (!answer || !allowed.includes(answer.intent) || !untouched()) return true;
    const chosen = top[answer.index];
    if (!chosen || chosen.ghost.vsCode !== answer.vsCode) return true;
    field(chosen.ghost, { provider: 'jev', mode: 'counter', intentKey: answer.intent });
    return true;
  };

  const ensureGhost = (round: number): Promise<void> => {
    // The daily never asks the ghost feed: its opponents are fixed for the day.
    if (mode === 'daily' || round < 2 || round >= ROUND_COUNT) return Promise.resolve();
    const known = pendingGhost.get(round);
    if (known) return known;
    const myRun = runId;
    const job = (async () => {
      // History goes along in R2-R5 even with ?vs= (R6 never asks the feed).
      const options = q.testMode ? { search: q.search } : { search: q.search, historySummary: historySummary() };
      const feed = await fetchGhostFeed(round, options);
      if (myRun !== runId) return;
      const tokenAtFetch = clashToken;
      const difficultyAtFetch = difficulty;
      // Still on this round's prep page with nothing launched since the feed answered.
      const here = (): boolean => myRun === runId && draft.round === round && !launchedThisRound && clashToken === tokenAtFetch;
      // `here`, the opponent difficulty was not flipped meanwhile and the player did not take the
      // bounty (a bounty round keeps its preset, so nothing picked here goes on show): a flip applies
      // from the next round, so an answer that arrives after it must not touch the opponent on show.
      const untouched = (): boolean => here() && difficulty === difficultyAtFetch && draft.bounty === 'regular';
      // Targeted difficulty: the counter replaces the normal pick (and the background Jev re-read).
      if (targetedRound(round)) {
        let countered = false;
        try {
          countered = await pickTargeted(round, feed.ghosts, here, untouched);
        } catch {
          countered = false; // the ranking broke off: whatever is on show stands, else the normal pick below
        }
        if (countered) return;
        if (!here()) return;
      }
      const record = pickGhost(feed.ghosts, round);
      if (record) ghostByRound.set(round, { record });
      if (uiPhase === 'build' || uiPhase === 'repair') refresh();
      else render();
      // Jev picks in the background on the first request of a bucket; ask once more shortly after,
      // and only swap the opponent if the player has not launched this round yet.
      // Detached, so the launch grace in requestLaunch never waits on it.
      // Only when the server answered (kv/empty); any launch since then (clashToken moved) freezes the opponent.
      if (q.testMode || (feed.source !== 'kv' && feed.source !== 'empty')) return;
      void (async () => {
        await timeout(JEV_REFETCH_MS);
        if (!untouched()) return;
        const again = await fetchGhostFeed(round, options);
        if (again.source !== 'jev' || !untouched()) return;
        const jevRecord = pickGhost(again.ghosts, round);
        if (!jevRecord) return;
        ghostByRound.set(round, { record: jevRecord });
        if (uiPhase === 'build' || uiPhase === 'repair') refresh();
        else render();
      })().catch(() => undefined);
    })().catch(() => undefined);
    pendingGhost.set(round, job);
    return job;
  };

  /**
   * Regular-shift opponent: the picked ghost replaces the preset target (with the run's overload).
   * A daily always faces `dailyTarget` of the day: no ghost feed, no `?vs=`, no adaptive re-pick.
   */
  const withGhost = (d: DraftState): DraftState => {
    if (d.phase === 'done') return d;
    if (mode === 'daily') return { ...d, target: dailyTarget(dailyDay, d.round, d.bounty === 'bounty') };
    if (d.bounty !== 'regular' || d.round < 2 || d.round >= ROUND_COUNT) return d;
    const hit = ghostByRound.get(d.round);
    if (!hit) return d;
    const g = hit.record;
    const target: ClashTarget = {
      kind: 'ghost',
      name: g.name,
      build: { chassis: g.chassis, loadout: g.loadout, stars: g.stars, overclock: g.overclock },
    };
    return { ...d, target: overloadTarget(target, d.round, d.overload ?? 0) };
  };

  const aiTagOf = (d: DraftState): AiTag | null => {
    if (mode === 'daily' || d.bounty !== 'regular') return null;
    return ghostByRound.get(d.round)?.record.aiTag ?? null;
  };

  /** The tag of the targeted opponent on show (v0.4); null for a plain opponent. */
  const counterNow = (): AiTag | null => {
    const ai = aiTagOf(draft);
    return ai?.mode === 'counter' ? ai : null;
  };

  const intelNow = (): HudState['intel'] => {
    const intel = currentIntel(withGhost(draft));
    if (!intel) return null;
    const ai = aiTagOf(draft);
    return ai ? { ...intel, aiTag: ai } : intel;
  };

  // ---- build / hud views ----------------------------------------------------------
  const locked = (): boolean => leverLocked(draft);

  /** Round-1 coaching: exactly one target lit at a time (card -> tail socket -> red lever). */
  const guideStep = (d: DraftState): 'card' | 'slot' | 'lever' | null => {
    if (d.round !== 1 || d.phase !== 'build' || launchedThisRound || uiPhase !== 'build') return null;
    if (d.conveyors.length > 0) return previewUid ? 'slot' : 'card';
    return locked() ? null : 'lever';
  };

  const buildView = (): BuildView => {
    const d = withGhost(draft);
    const belt = d.conveyors[0] ?? [];
    return {
      round: d.round,
      chassis: d.build.chassis,
      loadout: d.build.loadout,
      stars: d.build.stars,
      unlockedSlots: d.unlockedSlots,
      target: d.target,
      conveyor: belt.map((o) => ({ uid: o.uid, part: o.part, rarity: o.rarity, bonus: o.bonus })),
      guidedUid: d.round === 1 && belt.length > 0 ? belt[0].uid : null,
      overclock: d.build.overclock,
      knobVisible: d.round >= KNOB_UNLOCK_ROUND,
      leverLocked: locked(),
      leverWiggle: !locked() && !launchedThisRound,
      // (guide / previewUid below)
      labelsVisible: d.round > 1,
      spotlight: d.round === 1 && belt.length > 0,
      repair: d.phase === 'repair',
      locale: localeStore.get(),
      guide: guideStep(d),
      previewUid,
      recommendUid: briefingOf(d)?.uid ?? null,
      offerSlots: Object.fromEntries(belt.map((o) => [o.uid, slotOptions(d, o.part)])),
      previewSlot: previewUid ? previewSlot : null,
      // The bench takes a pick off only through its card (it closes the bench), never by a drag-off.
      undoSlots: prepPhase() && !launchedThisRound && d.phase !== 'repair' ? undoableSlots(d) : [],
    };
  };

  /** Socket labels while a card is dragged or previewed (what a drop there would do). */
  const slotChipsOf = (d: DraftState): HudViewExtras['slotChips'] => {
    if (uiPhase !== 'build' && uiPhase !== 'repair') return [];
    const uid = dragging?.uid ?? previewUid;
    const offer = uid ? d.conveyors[0]?.find((o) => o.uid === uid) : undefined;
    if (!offer) return [];
    const pts = scene.getScreenPoints();
    const r = pts.slotRadius ?? 24;
    const opts = slotOptions(d, offer.part);
    const guide = guideStep(d);
    return SLOT_IDS.flatMap((slot) => {
      const kind = opts[slot];
      if (!kind || (guide && slot !== 'back')) return [];
      const pt = pts.slots[slot];
      return [{ slot, x: pt.x, y: pt.y, r, kind, target: !dragging && slot === previewSlot, hover: !!dragging && slotTag?.slot === slot }];
    });
  };

  const hintFor = (): string | null => {
    const M = MESSAGES[localeStore.get()];
    if (uiPhase !== 'build' && uiPhase !== 'repair') return null;
    if (draft.phase === 'repair') return null;
    if (draft.round === 1) return null;
    if (draft.round === CHASSIS_ROUND) return M.hint.refit;
    if (draft.round === ROUND_COUNT) return M.hint.finalRound;
    if (roundPlan(draft.round).bountyChoice) return M.hint.bounty;
    return null;
  };

  /** Round 2: name the opponent's one threat and recommend exactly one card, with the reason. */
  const briefingOf = (d: DraftState): HudViewExtras['briefing'] => {
    if (d.round !== 2 || d.phase !== 'build' || d.target.kind !== 'ghost' || d.conveyors.length === 0) return null;
    const advice = adviseOffer(d.target.build, d.conveyors[0]);
    return advice ? { threat: advice.threat, uid: advice.pick, part: advice.part, reason: advice.reason } : null;
  };

  const hudState = (): HudState & HudViewExtras & { loadout: DraftState['build']['loadout']; stars: DraftState['build']['stars']; chassis: ChassisId } => {
    const d = withGhost(draft);
    const locale = localeStore.get();
    const beltPoints = d.conveyors.length > 0 ? scene.getScreenPoints().parts : {};
    const belt = (d.conveyors[0] ?? []).flatMap((o) => {
      const pt = beltPoints[o.uid];
      return pt ? [{ uid: o.uid, part: o.part, x: pt.x, y: pt.y }] : [];
    });
    return {
      phase: uiPhase,
      round: d.round,
      roundStatus: d.roundStatus,
      endless: d.endless,
      integrity: d.integrity,
      integrityMax: INTEGRITY_CELLS,
      muted,
      vsLabel: mode === 'daily' ? null : vsCodeLabel,
      opponent: d.target.kind === 'ghost' ? d.target.name : null,
      intel: intelNow(),
      bountyChosen: d.bounty === 'bounty',
      synergies: activeSynergies(synergyOf(d.build)),
      banner,
      hint: hintFor(),
      consoleHeight: scene.getConsoleHeight(),
      locale,
      loadout: d.build.loadout,
      stars: d.build.stars,
      chassis: d.build.chassis,
      belt,
      preview: previewUid ? previewInstall(d, previewUid, previewSlot) : null,
      slotTag,
      slotChips: slotChipsOf(d),
      notice,
      guide: guideStep(d),
      briefing: briefingOf(d),
      defeatReason: d.phase === 'repair' ? d.defeatReason : null,
      predicted: predictedJoules(),
      danger: isRedZone(d.build.overclock),
      overclock: d.build.overclock,
      knobVisible: d.round >= KNOB_UNLOCK_ROUND,
      leverLocked: locked(),
      canReturn: uiPhase === 'roundEnd' && d.phase !== 'done',
      verdict: uiPhase === 'roundEnd' ? verdict : null,
      mode: mode === 'daily' ? { kind: 'daily' } : { kind: 'overload', level: d.overload ?? 0 },
      // The daily is the same run for everyone: no opponent difficulty there, and no menu toggle.
      difficulty: mode === 'daily' ? null : difficulty,
      runId,
      certificate: certificate ? (postgame ? { ...certificate, postgame } : certificate) : archivedCert,
    };
  };

  const updatePrediction = (): void => {
    const d = withGhost(draft);
    try {
      scene.setPrediction(predictImpactEnergy(d.build, d.target), isRedZone(d.build.overclock));
    } catch {
      /* the LED board is decorative */
    }
  };

  /** Local (app) rect of a visible HUD element, or null. */
  const localRect = (el: Element | null): { l: number; t: number; r: number; b: number } | null => {
    if (!el || getComputedStyle(el).display === 'none') return null;
    const box = el.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return null;
    const c = canvas.getBoundingClientRect();
    return { l: box.left - c.left, t: box.top - c.top, r: box.right - c.left, b: box.bottom - c.top };
  };
  /** Tell the battle camera which part of the canvas the DOM leaves free. */
  const syncBattleInsets = (): void => {
    if (!scene.setBattleInsets) return;
    const o = { width: canvas.clientWidth || window.innerWidth, height: canvas.clientHeight || window.innerHeight };
    const root = hud.element as HTMLElement;
    let top = 0;
    for (const sel of ['.pb-hud-stack', '.pb-vs']) {
      const r = localRect(root.querySelector(sel));
      if (r && r.t < o.height / 3) top = Math.max(top, r.b);
    }
    let right = 0;
    let bottom = 0;
    const res = localRect(root.querySelector('.pb-result'));
    if (res) {
      // docked to the right edge (phone on its side) or to the bottom
      if (res.t <= top + 4 && res.l > o.width / 3) right = Math.max(0, o.width - res.l);
      else bottom = Math.max(0, o.height - res.t);
    }
    scene.setBattleInsets({ top, right, bottom, left: 0 });
  };

  let insetTick = 0;
  function render(): void {
    if (unmounted) return;
    const s = hudState();
    const battle = s.phase === 'clash' || s.phase === 'roundEnd';
    hud.render(s);
    if (battle) syncBattleInsets();
  }

  const refresh = (): void => {
    scene.refreshBuild();
    updatePrediction();
    render();
  };

  /** Applies a draft transition; null = rejected, nothing changes. */
  const apply = (next: DraftState | null): boolean => {
    if (!next) return false;
    const roundChanged = next.round !== draft.round;
    draft = next;
    if (roundChanged) {
      launchedThisRound = false;
      void ensureGhost(draft.round);
    }
    refresh();
    return true;
  };

  // ---- certificate ---------------------------------------------------------------
  const serialOf = (): string => `RIG0-${(draft.seed >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(-6)}`;

  const showCertificate = async (endlessLeg?: { round: number; topped: boolean }): Promise<void> => {
    const token = ++certToken;
    const passed = endlessLeg ? endlessLeg.topped : draft.outcome === 'factory';
    const locale = localeStore.get();
    uiPhase = 'certificate';
    banner = null;
    let photo = '';
    try {
      await Promise.race([loader.preloadReady(), timeout(1500)]);
      photo = scene.capturePortrait({ loadout: draft.build.loadout, chassis: draft.build.chassis, stars: draft.build.stars, locale });
    } catch {
      photo = '';
    }
    if (token !== certToken) return; // restarted while the photo was being taken
    const code = encodeVsCode(draft.build);
    certificate = {
      passed,
      chassis: draft.build.chassis,
      loadout: draft.build.loadout,
      stars: draft.build.stars,
      overclock: draft.build.overclock,
      serial: serialOf(),
      vsCode: code,
      link: challengeLink(window.location.origin, window.location.pathname, code),
      photo,
      maxJoules,
      totalJoules,
      roundStatus: draft.roundStatus,
      endless: endlessLeg,
      integrityLeft: draft.integrity,
      defeatReason: passed ? null : draft.defeatReason,
      scrappedBy: passed ? null : scrappedBy,
      locale: localeStore.get(),
    };
    render();
    if (!endlessLeg && passed && mode === 'free') {
      void submitGhost({ vsCode: code, name: handleName(), round: ROUND_COUNT, final: true }, { search: q.search });
    }
  };

  const handleName = (): string => `UNIT_${(draft.seed % 10000).toString().padStart(4, '0')}`;

  // ---- run settlement: garage, codex lighting and QC badges ------------------------
  const settleRun = (final: DraftState): void => {
    if (settled) return;
    settled = true;
    const factory = final.outcome === 'factory';
    const summary: RunSummary = {
      outcome: factory ? 'factory' : 'scrap',
      integrityLeft: final.integrity,
      finalBuild: final.build,
      bountiesWon: final.bountiesWon,
      reachedLv3,
      clashes: runClashes.slice(),
      defeatedJevNemesis: defeatedJev,
    };
    const settledBadges = settleAchievements(owned, summary);
    owned = settledBadges.owned;
    store.saveAchievements(owned);
    if (factory) {
      const entry = makeGarageEntry({
        build: final.build,
        shield: final.integrity,
        at: Date.now(),
        maxJoules,
        totalJoules,
        serial: serialOf(),
        rounds: final.roundStatus.map((st) => (st === 'avenged' ? 'a' : 'w')).join(''),
      });
      if (entry) {
        garage = addToGarage(garage, entry);
        store.saveGarage(garage);
      }
    }
    hud.garage.refresh();
    if (settledBadges.fresh.length > 0) hud.garage.toast(settledBadges.fresh);

    // After-the-run loop: ladder + unlocks, the daily result, and the run's final report.
    const played = mode === 'daily' ? 0 : clampOverload(final.overload ?? 0);
    const settledMeta = settleMeta(meta, { mode, overload: played, cleared: factory });
    meta = settledMeta.progress;
    const roundsWon = final.roundStatus.filter((st) => st === 'won' || st === 'avenged').length;
    const settledCampaign = settleRogueReward(campaignStore.get(), {
      mode,
      roundsWon,
      cleared: factory,
      overload: played,
      dayKey: mode === 'daily' ? dailyDay : dateKeyUtc8(Date.now()),
    });
    campaignStore.save(settledCampaign.save);
    meta = syncUnlockablesToMeta(settledCampaign.save, meta);
    metaStore.save(meta);
    const outcomes = run.clashes.map((c) => ({ round: c.round, won: c.won }));
    postgame = {
      mode,
      overload: played,
      unlocked: meta.overload,
      pick: mode === 'daily' ? Math.min(level, meta.overload) : nextRunLevel(meta, played, factory),
      newOverload: settledMeta.newOverload,
      newParts: settledMeta.newParts,
      // A fresh story clear keeps the machine on the field: the endless ladder is one tap away.
      endlessReady: factory && mode === 'free',
      daily: mode === 'daily' ? { day: dailyDay, cleared: roundsCleared(outcomes), grid: shareGrid(outcomes), j: Math.round(run.wonJ), status: 'sending' } : undefined,
      share: 'idle',
      board: null,
    };
    void sendEnd(run);
  };

  /**
   * The endless leg ended (scrap or the 999 summit): a local settlement only. The story run was
   * already settled, reported and certified — nothing here re-reports, re-stores or re-lights.
   */
  const settleEndlessLeg = (final: DraftState): void => {
    const topped = final.outcome === 'endless_top';
    const reached = final.round;
    const prevBest = meta.endlessBest;
    meta = settleEndlessBest(meta, reached);
    metaStore.save(meta);
    postgame = {
      mode,
      overload: clampOverload(final.overload ?? 0),
      unlocked: meta.overload,
      pick: nextRunLevel(meta, clampOverload(final.overload ?? 0), true),
      newOverload: null,
      newParts: [],
      endless: { round: reached, best: meta.endlessBest, topped, newBest: reached > prevBest },
      share: 'idle',
      board: null,
    };
    hud.garage.refresh();
  };

  /** Post-clear choice: keep this machine and ride the endless ladder. Purely client-side. */
  const continueEndlessRun = (): void => {
    const next = continueEndless(draft);
    if (!next) return;
    draft = next;
    postgame = null;
    certificate = null;
    archivedCert = null;
    certToken++;
    pendingReturn = null;
    verdict = null;
    banner = null;
    maxJoules = 0;
    totalJoules = 0;
    uiPhase = 'build';
    showNotice(formatMessage(MESSAGES[localeStore.get()].postgame.endlessLap, { lap: endlessLap(draft.round) }));
    refresh();
  };

  const sendEnd = async (track: RunTrack): Promise<void> => {
    track.ended = true;
    const answer = await reportRun(reportOf(track, 'end'), statsOpts);
    if (track !== run || !postgame?.daily) return;
    const r = dailyStatusOf(answer);
    postgame = { ...postgame, daily: { ...postgame.daily, status: r.status, j: r.j ?? postgame.daily.j, percentile: r.percentile } };
    render();
  };

  const shareDaily = async (): Promise<void> => {
    const pg = postgame;
    if (!pg?.daily) return;
    const P = MESSAGES[localeStore.get()].postgame;
    const d = pg.daily;
    const text = formatMessage(P.shareText, {
      day: d.day,
      grid: d.grid,
      stage: d.cleared >= ROUND_COUNT ? P.dailyCleared : formatMessage(P.dailyStage, { n: d.cleared }),
      j: d.j,
      url: SHARE_URL,
    });
    const track = run;
    void reportRun(reportOf(track, 'share'), statsOpts);
    const copy = async (): Promise<'copied' | 'failed'> => {
      try {
        if (!navigator.clipboard?.writeText) return 'failed';
        await navigator.clipboard.writeText(text);
        return 'copied';
      } catch {
        return 'failed';
      }
    };
    let result: 'shared' | 'copied' | 'failed';
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text });
        result = 'shared';
      } catch (e) {
        // The player closed the share sheet: nothing to report back.
        if ((e as { name?: string } | null)?.name === 'AbortError') return;
        result = await copy();
      }
    } else result = await copy();
    if (track !== run || !postgame) return;
    postgame = { ...postgame, share: result };
    render();
  };

  const toggleBoard = async (): Promise<void> => {
    const pg = postgame;
    if (!pg?.daily) return;
    if (pg.board) {
      postgame = { ...pg, board: null };
      render();
      return;
    }
    postgame = { ...pg, board: { status: 'loading', total: 0, rows: [] } };
    render();
    const track = run;
    const d = pg.daily;
    const reached = run.clashes.reduce((m, c) => Math.max(m, c.round), 1);
    const stage = d.cleared >= ROUND_COUNT ? STAGE_CLEARED : reached;
    const board = await fetchLeaderboard(d.day, { stage, j: d.j }, statsOpts);
    if (track !== run || !postgame?.board) return;
    const me = defaultBoardName(clientId);
    postgame = {
      ...postgame,
      board: board
        ? { status: 'ready', total: board.total, rows: board.top.slice(0, BOARD_ROWS).map((e) => ({ ...e, me: e.name === me })), percentile: board.percentile }
        : { status: 'offline', total: 0, rows: [] },
    };
    render();
  };

  // ---- clash lifecycle -----------------------------------------------------------
  const finishClash = (result: ClashResult, seconds: number, token: number): void => {
    if (token === 0 || token !== clashToken || uiPhase !== 'clash') return;
    liveToken = 0;
    clash = null;
    hud.hideTicker(false);
    maxJoules = Math.max(maxJoules, result.maxHitEnergy);
    totalJoules += result.totalEnergy;
    const before = withGhost(draft);
    const fought = before.target;
    const resolved = resolveClash(before, result, seconds, clashSeed);
    const won = result.winner === 'player';
    // The run report carries every clash as launched; the server replays them (MAX_LOG_CLASHES is the most a run can have).
    if (run.clashes.length < MAX_LOG_CLASHES) {
      run.clashes.push({
        round: before.round,
        seed: clashSeed,
        player: encodeVsCode(before.build),
        target: fought.kind === 'wall' ? WALL_TARGET : encodeVsCode(fought.build),
        won,
      });
    }
    if (won) run.wonJ += result.totalEnergy;
    runClashes.push({
      round: before.round,
      won,
      playerMass: massOfBuild(before.build),
      enemyMass: fought.kind === 'ghost' ? massOfBuild(fought.build) : null,
      overclock: before.build.overclock,
      shakeoffs: playerShakeoffs,
    });
    if (won && fought.kind === 'ghost' && isJevNemesisTag(aiTagOf(before))) defeatedJev = true;
    draft = resolved;
    uiPhase = 'roundEnd';
    // the machine the verdict camera shows, named on the result panel
    verdict = { who: won ? (fought.kind === 'ghost' ? fought.name : '') : null, reason: result.reason };
    // An endless-leg ending: the story run already settled (or this is a `?test=1&round=` jump that
    // never played the story six). A plain story run — cleared or scrapped before round 7 — never
    // has `endless` set, so the story settlement keeps its exclusive path.
    const endlessLeg = settled || resolved.endless;
    if (resolved.phase === 'done') {
      scrappedBy = !won && fought.kind === 'ghost' ? fought.name : null;
      if (!endlessLeg) settleRun(resolved);
      else settleEndlessLeg(resolved);
    }
    if (won) {
      const textKind = resolved.phase === 'done' ? 'finalClear' : resolved.endless ? 'endlessClear' : 'clear';
      banner = { kind: 'clear', text: bannerText(localeStore.get(), textKind, before.round, resolved.endless ? endlessLap(before.round) : undefined) };
      if (mode === 'free' && before.round >= 2 && before.round < ROUND_COUNT) {
        void submitGhost({ vsCode: encodeVsCode(before.build), name: handleName(), round: before.round, final: false }, { search: q.search });
      }
    } else {
      const textKind = resolved.phase === 'done' ? (resolved.endless ? 'endlessScrap' : 'scrap') : 'repair';
      banner = { kind: resolved.phase === 'done' ? 'scrap' : 'repair', text: bannerText(localeStore.get(), textKind, before.round) };
    }
    render();
    const next = resolved;
    if (next.phase === 'done') {
      // The final verdict opens the certificate by itself after a short beat; an endless leg gets
      // the endless variant of the card (no ghost submission, nothing re-reported).
      if (clearTimer) clearTimeout(clearTimer);
      clearTimer = setTimeout(() => {
        clearTimer = null;
        if (unmounted || token !== clashToken) return;
        banner = null;
        void showCertificate(endlessLeg ? { round: postgame?.endless?.round ?? next.round, topped: next.outcome === 'endless_top' } : undefined);
      }, q.testMode ? 0 : ROUND_CLEAR_MS);
      return;
    }
    // Otherwise the battle page waits on the result panel until the player taps "back to prep".
    pendingReturn = { token, next };
  };

  /** Result panel -> prep page. Every guard of the old timed hand-off still applies. */
  const returnToPrep = (): boolean => {
    const pending = pendingReturn;
    if (!pending || pending.token !== clashToken || uiPhase !== 'roundEnd') return false;
    pendingReturn = null;
    previewUid = null;
    previewSlot = null;
    slotTag = null;
    hud.hideTicker(true);
    hud.setBattle(null);
    banner = null;
    uiPhase = pending.next.phase === 'repair' ? 'repair' : 'build';
    launchedThisRound = false;
    void ensureGhost(pending.next.round);
    refresh();
    return true;
  };

  const launch = (): boolean => {
    if (uiPhase !== 'build' || locked()) return false;
    const d = withGhost(draft);
    draft = d;
    launchedThisRound = true;
    ensureStarted(run);
    playerShakeoffs = 0;
    codexProgress = recordBuildInCodex(codexProgress, d.build);
    store.saveCodex(codexProgress);
    if (Object.values(d.build.stars).some((lv) => lv === 3)) reachedLv3 = true;
    // A daily clash must use the day's seed for this round and attempt, or the board would not accept it.
    clashSeed =
      mode === 'daily'
        ? dailyClashSeed(dailyDay, draft.round, draft.attempts)
        : q.testMode
          ? (draft.seed + draft.round * 131 + draft.attempts * 17) >>> 0
          : randomSeed();
    liveToken = ++clashToken;
    uiPhase = 'clash';
    previewUid = null;
    previewSlot = null;
    slotTag = null;
    sawFirstHit = false;
    hud.hideTicker(true);
    pendingReturn = null;
    banner = null;
    clash = createClash({ player: d.build, target: d.target, seed: clashSeed });
    render();
    scene.playClash(clash);
    return true;
  };

  // The scene hands over the lever pull; pending ghost answers get one short grace.
  const requestLaunch = (): boolean => {
    if (uiPhase !== 'build' || locked()) return false;
    const pending = pendingGhost.get(draft.round);
    if (q.testMode || !pending) return launch();
    const myRun = runId;
    void Promise.race([pending, timeout(400)]).then(() => {
      // State may have changed during the wait: re-check everything before launching.
      if (myRun !== runId || hud.isModalOpen() || uiPhase !== 'build' || locked()) return;
      launch();
    });
    return true;
  };

  // ---- install with feedback: snap sound, ring tighten, "predicted a -> b J" -------------------
  const predictedJoules = (): number => {
    const d = withGhost(draft);
    try {
      return Math.round(predictImpactEnergy(d.build, d.target));
    } catch {
      return 0;
    }
  };

  /** One install path for drag, preview-confirm and button; `viaTap` adds the click-in sound drags already make. */
  const installWithFeedback = (uid: string, slot: SlotId | null, viaTap: boolean): void => {
    // A confirm of the preview goes exactly where the preview showed; never a hidden auto-pick.
    const at: SlotId | null = slot ?? (previewUid === uid ? previewSlot : null) ?? previewInstall(draft, uid)?.slot ?? null;
    const landed: SlotId | null = at;
    const next = installOffer(draft, uid, at);
    if (!next) {
      scene.flashSlots();
      return;
    }
    previewUid = null;
    previewSlot = null;
    slotTag = null;
    hud.hidePartInfo();
    apply(next);
    if (viaTap) synth.play('snap', 1);
    if (landed) {
      scene.pulseSlot(landed);
    }
    if (draft.conveyors.length === 0 && draft.phase === 'build') scene.kick(0.5);
  };

  /** Chip or card tap: first tap previews, a second tap on the same card confirms. */
  const previewOrConfirm = (uid: string): void => {
    if (!draft.conveyors[0]?.some((o) => o.uid === uid)) return;
    if (previewUid === uid) {
      installWithFeedback(uid, null, true);
      return;
    }
    previewUid = uid;
    previewSlot = previewInstall(draft, uid)?.slot ?? null;
    hud.hidePartInfo();
    refresh();
  };

  const mountedUndoable = (slot: SlotId): boolean => prepPhase() && !launchedThisRound && undoableSlots(draft).includes(slot);
  /** What a mounted part's info card shows: take-off offer, and on the bench what leaving it costs. */
  const mountedInfo = (slot: SlotId): MountedInfo => ({
    undoable: mountedUndoable(slot),
    slot,
    // "An unused reshuffle is lost" only while the reshuffle is in fact unused.
    ...(draft.phase === 'repair' ? { bench: { forfeitsSwap: draft.reshufflesLeft > 0 } } : {}),
  });

  /**
   * This round's pick comes off the machine and its belt is back on the rollers. On the repair
   * bench (a lost round is not over) this also closes the bench: the player re-picks, then rematches.
   */
  const takeOffPick = (slot?: SlotId): void => {
    if (!prepPhase() || launchedThisRound) return;
    const next = uninstallThisRound(draft, slot);
    if (!next) return;
    previewUid = null;
    previewSlot = null;
    hud.hidePartInfo();
    if (next.phase === 'build') uiPhase = 'build';
    apply(next);
    showNotice(MESSAGES[localeStore.get()].preview.uninstalled);
  };

  // ---- audio unlock: never create an AudioContext before a user gesture -----------
  const unlockAudio = (): void => synth.unlock();

  // ---- viewport frame: the game is played upright; a phone on its side only changes the HUD layout ----
  const appEl = (canvas.parentElement as HTMLElement | null) ?? document.body;
  let frameReady = false;
  const disposeFrame = watchFrame(appEl, window, () => {
    if (frameReady && !unmounted) render();
  });

  // ---- scene -------------------------------------------------------------------
  shell.setSceneCallbacks({
      getBuild: buildView,
      onInstall(uid, slot) {
        installWithFeedback(uid, slot, slot === null);
      },
      onMovePart(from, to) {
        // Re-arranging is a build/repair-bench act; never mid-clash or after the run ends.
        if (uiPhase !== 'build' && uiPhase !== 'repair') return;
        if (draft.phase !== 'build' && draft.phase !== 'repair') return;
        if (!apply(movePart(draft, from, to))) scene.flashSlots();
      },
      onHoverPart(target) {
        if (previewUid) return;
        if (!target) {
          hud.hidePartInfo();
          return;
        }
        if (target.kind === 'offer') {
          const offer = draft.conveyors[0]?.find((o) => o.uid === target.uid);
          if (offer) hud.showPartInfo(offer.part, 1);
        } else {
          const id = draft.build.loadout[target.slot];
          if (id) hud.showPartInfo(id, draft.build.stars[target.slot] ?? 1, mountedInfo(target.slot));
        }
      },
      onInspect(target) {
        if (uiPhase !== 'build' && uiPhase !== 'repair') return;
        if (target.kind === 'offer') {
          previewOrConfirm(target.uid);
        } else {
          const id = draft.build.loadout[target.slot];
          if (id) hud.showPartInfo(id, draft.build.stars[target.slot] ?? 1, mountedInfo(target.slot));
        }
      },
      onDragState(d) {
        dragging = d;
        if (d) {
          hud.hidePartInfo();
          // a new drag means the last notice ("taken off") has been read
          notice = null;
          if (noticeTimer) clearTimeout(noticeTimer);
          noticeTimer = null;
        }
        render();
      },
      onUninstall(slot) {
        takeOffPick(slot);
      },
      onRemoveDenied(slot) {
        if (uiPhase !== 'build' && uiPhase !== 'repair') return;
        // On the bench, this round's pick may come off, but that closes the bench: a stray release
        // only opens its card (which says so and carries the take-off button), never takes it off.
        const id = draft.build.loadout[slot];
        if (draft.phase === 'repair' && id && mountedUndoable(slot)) {
          hud.showPartInfo(id, draft.build.stars[slot] ?? 1, mountedInfo(slot));
          return;
        }
        showNotice(MESSAGES[localeStore.get()].preview.onlyReplace);
      },
      onDragHover(h) {
        if (!h) {
          if (slotTag) {
            slotTag = null;
            render();
          }
          return;
        }
        const part = h.uid ? draft.conveyors[0]?.find((o) => o.uid === h.uid)?.part : h.from ? draft.build.loadout[h.from] : undefined;
        if (!part) return;
        const drop = describeDrop(draft.build, part, h.slot);
        slotTag = { kind: drop.kind, slot: h.slot, replaced: drop.replaced, toStar: drop.toStar, x: h.x, y: h.y };
        render();
      },
      onLeverPull() {
        requestLaunch();
      },
      onOverclockChange(value) {
        apply(setOverclock(draft, value));
      },
      onUserGesture: unlockAudio,
      onAudio(cue, intensity, step) {
        synth.play(cue, intensity, step);
      },
      onRoar(level, pitch) {
        synth.roar(level, pitch);
      },
      onClashEvent(ev, _side, screen) {
        if (ev.type === 'shakeoff' && ev.car === 'player') playerShakeoffs++;
        {
          const M = MESSAGES[localeStore.get()];
          if (ev.type === 'hit' && !sawFirstHit) {
            sawFirstHit = true;
            hud.pushEvent(M.info.evFirst);
          } else if (ev.type === 'shakeoff') {
            const foe = draft.target.kind === 'ghost' ? draft.target.name : M.info.opponent;
            hud.pushEvent(formatMessage(M.info.evShake, { who: ev.car === 'player' ? M.info.you : foe, part: M.parts[ev.part].name }));
          } else if (ev.type === 'magnet_yank') {
            hud.pushEvent(formatMessage(M.info.evYank, { part: M.parts[ev.part].name }));
          }
        }
        if (ev.type === 'hit' && ev.joules > 0) {
          const M = MESSAGES[localeStore.get()];
          hud.popup(`${Math.round(ev.joules)} ${M.units.joules}`, screen.x, screen.y, ev.crit ? 'crit' : 'joule');
        }
      },
      onClashFrame(snapshot) {
        if ((++insetTick & 15) === 0) syncBattleInsets();
        // After the verdict the scene keeps reporting the final frame: the combo layer stays hidden.
        if (snapshot.combo > 0 && uiPhase === 'clash') hud.setTicker(snapshot.combo, snapshot.totalEnergy);
        const e = snapshot.enemy;
        hud.setBattle({
          playerName: snapshot.player.name,
          enemyName: e ? e.name : MESSAGES[localeStore.get()].ghost.wall,
          player: snapshot.player.maxHp > 0 ? snapshot.player.hp / snapshot.player.maxHp : 0,
          enemy: e && e.maxHp > 0 ? e.hp / e.maxHp : 1,
        });
      },
      onClashDone(result, snapshot) {
        finishClash(result, snapshot.time, liveToken);
      },
  });

  // ---- hud ---------------------------------------------------------------------
  /** New run: same mode and level unless told otherwise. An unfinished run is reported as left. */
  const restart = (next: { mode?: PlayMode; level?: number } = {}): void => {
    reportLeave(run, false);
    run.ended = true;
    if (clearTimer) {
      clearTimeout(clearTimer);
      clearTimer = null;
    }
    if (next.mode) mode = next.mode;
    if (next.level !== undefined) level = Math.min(clampOverload(next.level), meta.overload);
    if (mode === 'daily') dailyDay = q.testDay ?? dateKeyUtc8(Date.now());
    postgame = null;
    runId++;
    liveToken = 0;
    clashToken++;
    pendingReturn = null;
    previewUid = null;
    previewSlot = null;
    slotTag = null;
    hud.setBattle(null);
    certToken++;
    clash = null;
    synth.roar(0, 0);
    hud.hideTicker(true);
    ghostByRound.clear();
    pendingGhost.clear();
    draft = draftFor();
    run = newRun();
    if (mode === 'daily') ensureStarted(run);
    archivedCert = null;
    runClashes = [];
    reachedLv3 = false;
    defeatedJev = false;
    playerShakeoffs = 0;
    settled = false;
    uiPhase = 'build';
    banner = null;
    certificate = null;
    launchedThisRound = false;
    maxJoules = 0;
    totalJoules = 0;
    scrappedBy = null;
    refresh();
    void ensureGhost(draft.round);
  };

  /** One line on the prep page naming what this run adds (the daily, or the level's own rule). */
  const announceRun = (): void => {
    const P = MESSAGES[localeStore.get()].postgame;
    if (mode === 'daily') return showNotice(P.dailyNote);
    const rule = overloadRuleOf(draft.overload ?? 0);
    if (rule) showNotice(formatMessage(P.ruleLine, { n: draft.overload ?? 0, rule: P.rules[rule] }));
  };

  const hud = createBrawlerHud(hudRoot, {
    locale: localeStore.get(),
    persistLocale: (l) => localeStore.set(l),
    getCodexProgress: () => codexProgress,
    getUnlockedParts: () => meta.parts,
    garage: {
      getEntries: () => garage,
      getOwned: () => owned,
      // One machine, only when the player taps it; never a batch render.
      async capturePortrait(entry, locale) {
        const decoded = decodeVsCode(entry.vsCode);
        if (!decoded) return '';
        await Promise.race([loader.preloadReady(), timeout(1500)]);
        return scene.capturePortrait({ loadout: decoded.build.loadout, chassis: decoded.build.chassis, stars: decoded.build.stars, locale });
      },
      onViewCertificate(entry, photo) {
        const decoded = decodeVsCode(entry.vsCode);
        if (!decoded) return;
        const roundStatus: RoundStatus[] = Array.from({ length: ROUND_COUNT }, (_, i) => (entry.rounds[i] === 'a' ? 'avenged' : 'won'));
        archivedCert = {
          passed: true,
          chassis: decoded.build.chassis,
          loadout: decoded.build.loadout,
          stars: decoded.build.stars,
          overclock: decoded.build.overclock,
          serial: entry.serial || `RIG0-${entry.vsCode.slice(-6)}`,
          vsCode: entry.vsCode,
          link: challengeLink(window.location.origin, window.location.pathname, entry.vsCode),
          photo,
          maxJoules: entry.maxJoules,
          totalJoules: entry.totalJoules,
          roundStatus,
          integrityLeft: entry.shield,
          defeatReason: null,
          scrappedBy: null,
          locale: localeStore.get(),
          archived: true,
        };
        render();
      },
      onSetTarget(entry) {
        const decoded = decodeVsCode(entry.vsCode);
        if (!decoded || !isLegalBuildForRound(decoded, ROUND_COUNT)) return;
        vsMachine = decoded.build;
        vsCodeLabel = entry.vsCode;
        try {
          const url = new URL(window.location.href);
          url.searchParams.set('vs', entry.vsCode);
          window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
        } catch {
          /* the address bar is a nicety; the run restarts either way */
        }
        restart({ mode: 'free' });
      },
    },
    actions: {
      onCloseArchive() {
        archivedCert = null;
        render();
      },
      onStartBattle() {
        // "Install & fight": a previewed card is installed first, then the launch goes through the usual guards.
        if (previewUid) {
          installWithFeedback(previewUid, null, true);
          if (uiPhase === 'build' && !locked()) requestLaunch();
          return;
        }
        if (!requestLaunch()) scene.flashSlots();
      },
      onOverclock(value) {
        apply(setOverclock(draft, value));
      },
      onReturnToPrep() {
        returnToPrep();
      },
      onPreviewOffer(uid) {
        previewOrConfirm(uid);
      },
      onConfirmInstall(uid) {
        installWithFeedback(uid, null, true);
      },
      onClosePreview() {
        previewUid = null;
        previewSlot = null;
        refresh();
      },
      onUninstall(slot) {
        takeOffPick(slot ?? undefined);
      },
      onToggleMute() {
        // The tap itself is the user gesture, so unlocking here never breaks the first-gesture rule.
        muted = !muted;
        synth.setMuted(muted);
        shell.writeMuted(muted);
        if (!muted) {
          synth.unlock();
          synth.play('snap', 0.35);
        }
        render();
      },
      ...(opts.onReturnToHub ? { onReturnToHub: opts.onReturnToHub } : {}),
      ...(opts.onOpenSandbox ? { onOpenSandbox: opts.onOpenSandbox } : {}),
      onRestart: () => restart(),
      onDaily() {
        restart({ mode: 'daily' });
        announceRun();
      },
      onToggleDifficulty() {
        // Free play only (the menu hides the item on a daily). The opponent of the round on show
        // was picked under the old setting and stays; the new one applies from the next round (a
        // round whose opponent is still being worked out at this moment simply takes the new rule).
        if (mode === 'daily') return;
        difficulty = difficulty === 'targeted' ? 'normal' : 'targeted';
        writeDifficulty(difficulty);
        showNotice(MESSAGES[localeStore.get()].difficulty.fromNextRound);
      },
      onPostgame(act, arg) {
        if (act === 'again') {
          restart({ mode: 'free', level: Number(arg) || 0 });
          announceRun();
        } else if (act === 'endless') {
          continueEndlessRun();
        } else if (act === 'daily') {
          restart({ mode: 'daily' });
          announceRun();
        } else if (act === 'olpick') {
          if (!postgame) return;
          postgame = { ...postgame, pick: Math.min(clampOverload(Number(arg)), meta.overload) };
          render();
        } else if (act === 'share') void shareDaily();
        else if (act === 'board') void toggleBoard();
      },
      onPickChassis(chassis) {
        apply(chooseChassis(draft, chassis));
      },
      onChooseBounty(mode) {
        apply(chooseBounty(draft, mode));
      },
      onRepairReshuffle() {
        apply(repairReshuffle(draft));
      },
      onRepairRetry() {
        if (apply(retryRound(draft))) {
          uiPhase = 'build';
          refresh();
        }
      },
    },
  });

  // Live language sync, also while the codex / certificate modals are open.
  const unsubLocale = localeStore.subscribe((l) => {
    if (unmounted) return;
    scene.setLocale(l);
    hud.setLocale(l);
    scene.refreshBuild();
    render();
  });

  // Keyboard: any key counts as a gesture; Space launches only when nothing else owns the keyboard.
  const onKeyDown = (ev: KeyboardEvent): void => {
    unlockAudio();
    if (unmounted || ev.code !== 'Space' || ev.repeat) return;
    if (hud.isModalOpen()) return;
    const el = ev.target as HTMLElement | null;
    const tag = el?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
    if (uiPhase !== 'build' || locked()) return;
    ev.preventDefault();
    requestLaunch();
  };
  window.addEventListener('keydown', onKeyDown);

  const onResize = (): void => {
    if (!unmounted) render();
  };
  window.addEventListener('resize', onResize);

  // ---- test bridge ----------------------------------------------------------------
  const stateOf = (): Rig0TestState => ({
    phase: uiPhase,
    draftPhase: draft.phase,
    round: draft.round,
    integrity: draft.integrity,
    roundStatus: draft.roundStatus,
    endless: draft.endless,
    build: draft.build,
    unlockedSlots: draft.unlockedSlots,
    conveyor: (draft.conveyors[0] ?? []).map((o) => ({ uid: o.uid, part: o.part })),
    leverLocked: locked(),
    bounty: draft.bounty,
    target: withGhost(draft).target,
    outcome: draft.outcome,
    locale: localeStore.get(),
    seed: draft.seed,
    vs: vsCodeLabel,
    certificate: certificate !== null,
    assets: scene.readyAssets,
    mode,
    overload: draft.overload ?? 0,
    day: mode === 'daily' ? dailyDay : null,
    difficulty: mode === 'daily' ? null : difficulty,
    counter: counterNow(),
    meta: { ...meta, parts: meta.parts.slice() },
    postgame: postgame ? JSON.parse(JSON.stringify(postgame)) : null,
  });

  if (q.testMode) {
    window.__RIG0_TEST__ = {
      getStatus: stateOf,
      getState: stateOf,
      getScreenPoints: () => {
        // Canvas px -> client px.
        const p = scene.getScreenPoints();
        const box = canvas.getBoundingClientRect();
        const m = (pt: ScreenPoint): ScreenPoint => ({ x: pt.x + box.left, y: pt.y + box.top });
        const parts: Record<string, ScreenPoint> = {};
        for (const [k, v] of Object.entries(p.parts)) parts[k] = m(v);
        const slots = {} as Record<SlotId, ScreenPoint>;
        for (const [k, v] of Object.entries(p.slots)) slots[k as SlotId] = m(v);
        return { ...p, lever: m(p.lever), knob: p.knob ? m(p.knob) : null, parts, slots };
      },
      getSettleFocus: () => scene.getSettleFocus?.() ?? null,
      getConsoleHeight: () => scene.getConsoleHeight(),
      isPortrait: () => scene.isPortrait(),
      isModalOpen: () => hud.isModalOpen(),
      getView: () => hud.getView(),
      getReadyAssets: () => scene.readyAssets,
      getGarage: () => garage.slice(),
      getAchievements: () => owned.slice(),
      getCodex: () => ({ v: 1, usedPartIds: codexProgress.usedPartIds.slice(), goldStarPartIds: codexProgress.goldStarPartIds.slice() }),
    };
  }

  frameReady = true;
  void ensureGhost(draft.round);
  refresh();
  if (mode === 'free' && level > 0) announceRun();

  return {
    unmount() {
      unmounted = true;
      reportLeave(run, false);
      run.ended = true;
      runId++;
      liveToken = 0;
      clashToken++;
      certToken++;
      if (noticeTimer) clearTimeout(noticeTimer);
      if (clearTimer) clearTimeout(clearTimer);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      unsubLocale();
      disposeFrame();
      hud.dispose();
      synth.roar(0, 0);
    },
  };
}

function bootstrap(): void {
  const canvas = document.getElementById('rig-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root');
  if (!canvas || !hudRoot) throw new Error('Missing #rig-canvas or #hud-root');

  const q = parseQuery();
  if (q.lab) {
    bootLab(canvas, hudRoot, { testMode: q.testMode });
    return;
  }

  const localeStore = createLocaleStore();
  const synth = new BrawlerSynth();
  const loader = createAssetLoader();
  void loader.preloadReady();
  const buildTestCampaignSeed = (): CampaignSave | undefined => {
    if (!q.testMode) return undefined;
    if (!q.testMastered && !q.testBroken && q.testLamps === null) return undefined;
    const base = createInitialCampaignSave();
    if (q.testMastered) {
      const inventory: Partial<Record<PartId, OwnedPart>> = {};
      for (const id of PART_IDS) inventory[id] = { star: 3, copies: 0 };
      const stages: Record<string, StageProgress> = {};
      for (const st of CAMPAIGN_STAGES) {
        const slots = stageMaxStars(st);
        stages[st.id] = { cleared: true, stars: [true, slots >= 2, slots >= 3], salvageClaimed: true };
      }
      return {
        ...base,
        inventory,
        chassis: [...CHASSIS_IDS],
        stages,
        prototypes: PROTOTYPE_SOURCES.slice(0, PROTOTYPE_SLOTS_TOTAL),
        phase1Certified: true,
        phase2Certified: true,
        gateBroken: true,
      };
    }
    if (q.testBroken) {
      return {
        ...base,
        prototypes: PROTOTYPE_SOURCES.slice(0, PROTOTYPE_SLOTS_TOTAL),
        phase1Certified: true,
        phase2Certified: true,
        gateBroken: true,
      };
    }
    return { ...base, prototypes: PROTOTYPE_SOURCES.slice(0, q.testLamps!) };
  };
  const campaignStore = createCampaignStore({
    memoryOnly: q.testMode,
    seed: buildTestCampaignSeed(),
  });
  const metaStore = createMetaStore({ memoryOnly: q.testMode, seed: q.testMeta ?? undefined });
  const bootMeta = syncUnlockablesToMeta(campaignStore.get(), metaStore.load());
  if (bootMeta !== metaStore.load()) metaStore.save(bootMeta);

  const noop = (): void => undefined;
  const IDLE_CALLBACKS: SceneCallbacks = {
    getBuild: () => ({
      round: 1,
      chassis: 'standard',
      loadout: {},
      stars: {},
      unlockedSlots: SLOT_IDS,
      target: { kind: 'wall' },
      conveyor: [],
      guidedUid: null,
      overclock: 1,
      knobVisible: false,
      leverLocked: true,
      leverWiggle: false,
      labelsVisible: false,
      spotlight: false,
      repair: false,
      locale: localeStore.get(),
      hubMode: true,
    }),
    onInstall: noop,
    onMovePart: noop,
    onHoverPart: noop,
    onInspect: noop,
    onDragState: noop,
    onUninstall: noop,
    onRemoveDenied: noop,
    onDragHover: noop,
    onLeverPull: noop,
    onOverclockChange: noop,
    onUserGesture: () => synth.unlock(),
    onAudio: noop,
    onRoar: noop,
    onClashEvent: noop,
    onClashFrame: noop,
    onClashDone: noop,
  };
  let activeCallbacks: SceneCallbacks = IDLE_CALLBACKS;
  const proxyCallbacks: SceneCallbacks = {
    getBuild: () => activeCallbacks.getBuild(),
    onInstall: (uid, slot) => activeCallbacks.onInstall(uid, slot),
    onMovePart: (from, to) => activeCallbacks.onMovePart?.(from, to),
    onHoverPart: (t) => activeCallbacks.onHoverPart?.(t),
    onInspect: (t) => activeCallbacks.onInspect?.(t),
    onDragState: (d) => activeCallbacks.onDragState?.(d),
    onUninstall: (slot) => activeCallbacks.onUninstall?.(slot),
    onRemoveDenied: (slot) => activeCallbacks.onRemoveDenied?.(slot),
    onDragHover: (h) => activeCallbacks.onDragHover?.(h),
    onLeverPull: () => activeCallbacks.onLeverPull(),
    onOverclockChange: (v) => activeCallbacks.onOverclockChange(v),
    onUserGesture: () => activeCallbacks.onUserGesture(),
    onAudio: (c, i, s) => activeCallbacks.onAudio(c, i, s),
    onRoar: (l, p) => activeCallbacks.onRoar(l, p),
    onClashEvent: (e, side, pt) => activeCallbacks.onClashEvent(e, side, pt),
    onClashFrame: (snap) => activeCallbacks.onClashFrame(snap),
    onClashDone: (res, snap) => activeCallbacks.onClashDone(res, snap),
  };

  const scene = createClashScene(canvas, proxyCallbacks, { locale: localeStore.get(), loader });
  const shell: AppShell = {
    canvas,
    hudRoot,
    scene,
    setSceneCallbacks(next) {
      activeCallbacks = next;
    },
    loader,
    synth,
    localeStore,
    campaignStore,
    metaStore,
    testMode: q.testMode,
    seed: q.seed,
    search: q.search,
    testDay: q.testDay,
    readMuted,
    writeMuted,
  };

  let active: ModeHandle | null = null;
  const openCampaign = (): void => {
    active?.unmount();
    activeCallbacks = IDLE_CALLBACKS;
    active = mountCampaign(shell, {
      onEnterRogue: (initialMode, initialLevel) => openRogue(initialMode, true, initialLevel),
    });
  };
  const openSandbox = (): void => {
    active?.unmount();
    activeCallbacks = IDLE_CALLBACKS;
    active = mountSandbox(shell, {
      onBackToRogue: () => openRogue('free', false),
    });
  };
  const openRogue = (initialMode: PlayMode, fromHub: boolean, initialLevel = 0): void => {
    active?.unmount();
    activeCallbacks = IDLE_CALLBACKS;
    active = mountRogue(shell, q, {
      initialMode,
      initialLevel,
      onOpenSandbox: openSandbox,
      ...(fromHub ? { onReturnToHub: openCampaign } : {}),
    });
  };

  if (q.vs || q.rogue) openRogue('free', false);
  else if (q.sandbox) openSandbox();
  else if (q.campaign || q.testLamps !== null || q.testBroken || q.testMastered) openCampaign();
  else openRogue('free', false);
}

bootstrap();
