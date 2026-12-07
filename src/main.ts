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
} from '@core/index';
import { createAssetLoader } from '@assets/loader';
import { BrawlerSynth } from '@audio/brawlerSynth';
import { createClashScene } from '@scene/clashScene';
import { createBrawlerHud, type HudViewExtras } from '@ui/brawlerHud';
import { fetchGhostFeed, submitGhost } from '@ui/ghostClient';
import { createGarageStore } from '@ui/garageStorage';
import { createLocaleStore } from '@ui/locale';
import { watchFrame } from '@ui/orientation';
import { readMuted, writeMuted } from '@ui/soundPref';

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
}

declare global {
  interface Window {
    __RIG0_TEST__?: Rig0TestBridge;
  }
}

interface Query {
  readonly search: string;
  readonly testMode: boolean;
  readonly seed: number;
  readonly vsCode: string | null;
  readonly vs: MachineBuild | null;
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
  return { search, testMode, seed, vsCode: valid && raw ? raw.trim().toUpperCase() : null, vs: valid ? valid.build : null };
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

function bootstrap(): void {
  const canvas = document.getElementById('rig-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root');
  if (!canvas || !hudRoot) throw new Error('Missing #rig-canvas or #hud-root');

  const q = parseQuery();
  const baseSeed = (): number => (q.testMode ? q.seed : randomSeed());

  const localeStore = createLocaleStore();
  const synth = new BrawlerSynth();
  const loader = createAssetLoader();
  void loader.preloadReady();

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

  let draft: DraftState = createDraft(baseSeed(), { vs: vsMachine });
  let uiPhase: Phase = 'build';
  let banner: HudState['banner'] = null;
  let muted = readMuted();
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
  const showNotice = (text: string): void => {
    notice = text;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      notice = null;
      noticeTimer = null;
      render();
    }, 2200);
    render();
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

  const ensureGhost = (round: number): Promise<void> => {
    if (round < 2 || round >= ROUND_COUNT) return Promise.resolve();
    const known = pendingGhost.get(round);
    if (known) return known;
    const myRun = runId;
    const job = (async () => {
      // History goes along in R2-R5 even with ?vs= (R6 never asks the feed).
      const options = q.testMode ? { search: q.search } : { search: q.search, historySummary: historySummary() };
      const feed = await fetchGhostFeed(round, options);
      if (myRun !== runId) return;
      const record = pickGhost(feed.ghosts, round);
      if (record) ghostByRound.set(round, { record });
      if (uiPhase === 'build' || uiPhase === 'repair') refresh();
      else render();
      // Jev picks in the background on the first request of a bucket; ask once more shortly after,
      // and only swap the opponent if the player has not launched this round yet.
      // Detached, so the launch grace in requestLaunch never waits on it.
      // Only when the server answered (kv/empty); any launch since then (clashToken moved) freezes the opponent.
      if (q.testMode || (feed.source !== 'kv' && feed.source !== 'empty')) return;
      const tokenAtFetch = clashToken;
      const untouched = (): boolean => myRun === runId && draft.round === round && !launchedThisRound && clashToken === tokenAtFetch;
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

  /** Regular-shift opponent: the picked ghost replaces the preset target. */
  const withGhost = (d: DraftState): DraftState => {
    if (d.phase === 'done' || d.bounty !== 'regular' || d.round < 2 || d.round >= ROUND_COUNT) return d;
    const hit = ghostByRound.get(d.round);
    if (!hit) return d;
    const g = hit.record;
    const target: ClashTarget = {
      kind: 'ghost',
      name: g.name,
      build: { chassis: g.chassis, loadout: g.loadout, stars: g.stars, overclock: g.overclock },
    };
    return { ...d, target };
  };

  const aiTagOf = (d: DraftState): AiTag | null => {
    if (d.bounty !== 'regular') return null;
    return ghostByRound.get(d.round)?.record.aiTag ?? null;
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
      undoSlots: uiPhase === 'build' && !launchedThisRound ? undoableSlots(d) : [],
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
      integrity: d.integrity,
      integrityMax: INTEGRITY_CELLS,
      muted,
      vsLabel: vsCodeLabel,
      opponent: d.target.kind === 'ghost' ? d.target.name : null,
      intel: intelNow(),
      bountyChosen: d.bounty === 'bounty',
      synergies: activeSynergies(synergyOf(d.build)),
      banner,
      certificate: certificate ?? archivedCert,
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

  const showCertificate = async (): Promise<void> => {
    const token = ++certToken;
    const passed = draft.outcome === 'factory';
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
      integrityLeft: draft.integrity,
      defeatReason: passed ? null : draft.defeatReason,
      scrappedBy: passed ? null : scrappedBy,
      locale: localeStore.get(),
    };
    render();
    if (passed) {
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
    if (resolved.phase === 'done') {
      scrappedBy = !won && fought.kind === 'ghost' ? fought.name : null;
      settleRun(resolved);
    }
    if (won) {
      banner = { kind: 'clear', text: bannerText(localeStore.get(), resolved.phase === 'done' ? 'finalClear' : 'clear', before.round) };
      if (before.round >= 2 && before.round < ROUND_COUNT) {
        void submitGhost({ vsCode: encodeVsCode(before.build), name: handleName(), round: before.round, final: false }, { search: q.search });
      }
    } else {
      banner = { kind: resolved.phase === 'done' ? 'scrap' : 'repair', text: bannerText(localeStore.get(), resolved.phase === 'done' ? 'scrap' : 'repair', before.round) };
    }
    render();
    const next = resolved;
    if (next.phase === 'done') {
      // The final verdict opens the certificate by itself after a short beat.
      void timeout(q.testMode ? 0 : ROUND_CLEAR_MS).then(() => {
        if (token !== clashToken) return;
        banner = null;
        void showCertificate();
      });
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
    playerShakeoffs = 0;
    codexProgress = recordBuildInCodex(codexProgress, d.build);
    store.saveCodex(codexProgress);
    if (Object.values(d.build.stars).some((lv) => lv === 3)) reachedLv3 = true;
    clashSeed = q.testMode ? (draft.seed + draft.round * 131 + draft.attempts * 17) >>> 0 : randomSeed();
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

  const mountedUndoable = (slot: SlotId): boolean => uiPhase === 'build' && !launchedThisRound && undoableSlots(draft).includes(slot);

  /** This round's pick comes off the machine and its belt is back on the rollers. */
  const takeOffPick = (slot?: SlotId): void => {
    if (uiPhase !== 'build' || launchedThisRound) return;
    const next = uninstallThisRound(draft, slot);
    if (!next) return;
    previewUid = null;
    previewSlot = null;
    hud.hidePartInfo();
    apply(next);
    showNotice(MESSAGES[localeStore.get()].preview.uninstalled);
  };

  // ---- audio unlock: never create an AudioContext before a user gesture -----------
  const unlockAudio = (): void => synth.unlock();

  // ---- viewport frame: the game is played upright; a phone on its side only changes the HUD layout ----
  const appEl = (canvas.parentElement as HTMLElement | null) ?? document.body;
  let frameReady = false;
  watchFrame(appEl, window, () => {
    if (frameReady) render();
  });

  // ---- scene -------------------------------------------------------------------
  const scene: ClashSceneHandle = createClashScene(
    canvas,
    {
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
          if (id) hud.showPartInfo(id, draft.build.stars[target.slot] ?? 1, { undoable: mountedUndoable(target.slot), slot: target.slot });
        }
      },
      onInspect(target) {
        if (uiPhase !== 'build' && uiPhase !== 'repair') return;
        if (target.kind === 'offer') {
          previewOrConfirm(target.uid);
        } else {
          const id = draft.build.loadout[target.slot];
          if (id) hud.showPartInfo(id, draft.build.stars[target.slot] ?? 1, { undoable: mountedUndoable(target.slot), slot: target.slot });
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
      onRemoveDenied() {
        if (uiPhase !== 'build' && uiPhase !== 'repair') return;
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
    },
    { locale: localeStore.get(), loader },
  );

  // ---- hud ---------------------------------------------------------------------
  const restart = (): void => {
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
    draft = createDraft(baseSeed(), { vs: vsMachine });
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
  };

  const hud = createBrawlerHud(hudRoot, {
    locale: localeStore.get(),
    persistLocale: (l) => localeStore.set(l),
    getCodexProgress: () => codexProgress,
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
        restart();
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
        writeMuted(muted);
        if (!muted) {
          synth.unlock();
          synth.play('snap', 0.35);
        }
        render();
      },
      onRestart: restart,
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
  localeStore.subscribe((l) => {
    scene.setLocale(l);
    hud.setLocale(l);
    scene.refreshBuild();
    render();
  });

  // Keyboard: any key counts as a gesture; Space launches only when nothing else owns the keyboard.
  window.addEventListener('keydown', (ev) => {
    unlockAudio();
    if (ev.code !== 'Space' || ev.repeat) return;
    if (hud.isModalOpen()) return;
    const el = ev.target as HTMLElement | null;
    const tag = el?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
    if (uiPhase !== 'build' || locked()) return;
    ev.preventDefault();
    requestLaunch();
  });

  window.addEventListener('resize', () => render());

  // ---- test bridge ----------------------------------------------------------------
  const stateOf = (): Rig0TestState => ({
    phase: uiPhase,
    draftPhase: draft.phase,
    round: draft.round,
    integrity: draft.integrity,
    roundStatus: draft.roundStatus,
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
}

bootstrap();
