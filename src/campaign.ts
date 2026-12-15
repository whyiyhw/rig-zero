/**
 * RIG-0 Breakout Campaign orchestrator (`hub <-> build <-> clash <-> salvage <-> result`).
 * Reuses the global single AppShell WebGL scene via `shell.setSceneCallbacks(...)` and releases
 * every listener/timer/HUD node cleanly on `unmount()`.
 */
import type { MusicPhase } from '@audio/brawlerSynth';
import { CLASH_TICK_HZ, HAMMER_KNOCK_MULT, createClash, isRedZone, predictImpactEnergy } from '@core/clash';
import {
  PART_IDS,
  SLOT_IDS,
  type ChassisId,
  type Loadout,
  type PartId,
  type SlotId,
  type StarLevel,
  type StarMap,
} from '@core/clashTypes';
import {
  buildCampaignMachine,
  campaignBeatOf,
  campaignChassisSlots,
  campaignCollectionSummary,
  campaignFailOf,
  campaignGatePhases,
  campaignRulePreview,
  campaignTimeline,
  claimSalvage,
  enemyNewParts,
  gatePhaseTarget,
  hubPreviewLoadout,
  isGateReady,
  isStageUnlocked,
  judgeGateFinale,
  nextCampaignStageId,
  playCampaignStage,
  prototypeSlotsView,
  runGateFinale,
  settleStageClear,
  syncUnlockablesToMeta,
  upgradePart,
  weldBlueprint,
  type CampaignSave,
  type CampaignStage,
  type PrototypeSourceId,
} from '@core/campaign';
import { CAMPAIGN_STAGES, campaignStageById, GATE_STAGE_ID } from '@core/campaignLevels';
import type { BuildView, SceneCallbacks, ScreenBox, ScreenPoint, SlotDropKind } from '@core/contracts';
import { MESSAGES, formatMessage } from '@core/i18n';
import type { LabAdvice, LabBeat, LabFail, LabJudgement } from '@core/lab';
import {
  OVERCLOCK_BLUE_MAX,
  OVERCLOCK_MAX,
  OVERCLOCK_MIN,
  PART_SPECS,
  clampOverclock,
  suggestSlot,
} from '@core/parts';
import { clampOverload } from '@core/overload';
import type { PlayMode } from '@core/postgame';
import { createHubHud } from '@ui/hubHud';
import {
  createCampaignStageHud,
  stageBriefFromCampaign,
  type CampaignPartFilter,
  type CampaignStageHudState,
} from '@ui/labHud';
import { watchFrame } from '@ui/orientation';
import { isTextFieldFocused } from '@ui/uiKit';
import type {
  AppShell,
  CampaignTestBridge,
  CampaignTestStatus,
  CampaignView,
  ModeHandle,
} from './testBridge';

const TRAY_SIZE = 3;

export interface MountCampaignOptions {
  readonly onEnterRogue: (initialMode: PlayMode, initialLevel?: number) => void;
}

export function mountCampaign(shell: AppShell, opts: MountCampaignOptions): ModeHandle {
  const { canvas, hudRoot, scene, synth, localeStore, campaignStore, metaStore } = shell;
  let unmounted = false;
  let view: CampaignView = 'hub';
  let muted = shell.readMuted();
  synth.setMuted(muted);

  const firstId = nextCampaignStageId(campaignStore.get(), CAMPAIGN_STAGES) ?? '1-1';
  let stage: CampaignStage = campaignStageById(firstId) ?? CAMPAIGN_STAGES[0]!;
  let filter: CampaignPartFilter = 'all';
  let chassisId: ChassisId = 'standard';
  let loadout: Loadout = {};
  let slotStars: StarMap = {};
  let overclock = OVERCLOCK_MIN;
  let page = 0;
  let garageOpen = false;
  let overloadPick = 0;
  let overloadPickedByUser = false;
  let conveyorStep = 0;
  let focusOc = false;
  let audioPhase: MusicPhase | null = null;
  let clashToken = 0;
  let launched = false;
  let replayMatches: boolean | null = null;
  let hubRaf = 0;
  let layoutRaf = 0;
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;

  let prevShot: { readonly judgement: LabJudgement; readonly closest: number } | null = null;
  let lastShot: {
    readonly stageId: string;
    readonly judgement: LabJudgement;
    readonly closest: number;
    readonly fail: LabFail | null;
    readonly timeline: readonly LabBeat[];
    readonly advice: LabAdvice | null;
    readonly settlement: {
      readonly scrapGained: number;
      readonly prototypeAdded: PrototypeSourceId | null;
      readonly chassisAdded: ChassisId | null;
      readonly phase1CertifiedNow: boolean;
      readonly phase2CertifiedNow: boolean;
      readonly unlockableAdded: PartId | null;
      readonly gateBrokenNow: boolean;
    } | null;
  } | null = null;

  let pendingRun: {
    readonly token: number;
    readonly stage: CampaignStage;
    readonly judgement: LabJudgement;
    readonly closest: number;
    readonly fail: LabFail | null;
    readonly timeline: readonly LabBeat[];
  } | null = null;

  let salvageStage: CampaignStage | null = null;
  let resultFromSalvage = false;
  /** GATE-0 finale phase currently on screen (0 = gatekeeper, 1 = iron door) and its verdicts so far. */
  let gatePhase = 0;
  let gateJudgements: LabJudgement[] = [];
  let clashFrameState = {
    playerX: 0,
    enemyX: null as number | null,
    coreHp: null as number | null,
    time: 0,
    intro: null as { readonly you: ScreenPoint | null; readonly rival: ScreenPoint | null } | null,
    beat: null as string | null,
    railHalf: undefined as number | undefined,
  };

  const driveOf = (oc: number): number => Math.max(0, Math.min(1, (oc - OVERCLOCK_MIN) / Math.max(0.01, OVERCLOCK_MAX - OVERCLOCK_MIN)));

  const setAudio = (phase: MusicPhase): void => {
    if (unmounted) return;
    audioPhase = phase;
    synth.musicPhase(phase);
  };

  const currentSave = (): CampaignSave => campaignStore.get();

  const syncedMeta = syncUnlockablesToMeta(currentSave(), metaStore.load());
  if (syncedMeta !== metaStore.load()) metaStore.save(syncedMeta);

  const overloadUnlockedNow = (save: CampaignSave = currentSave()): number => {
    const meta = syncUnlockablesToMeta(save, metaStore.load());
    return meta.overload;
  };

  const resolvedOverloadPick = (save: CampaignSave = currentSave()): number => {
    const unlocked = overloadUnlockedNow(save);
    if (unlocked <= 0) return 0;
    if (!overloadPickedByUser && save.gateBroken) return 1;
    return Math.min(clampOverload(overloadPick), unlocked);
  };

  const unlockedSlotsOf = (cid: ChassisId): SlotId[] => campaignChassisSlots(cid);

  const resolveSlotStars = (save: CampaignSave): StarMap => {
    const out: StarMap = {};
    for (const slot of SLOT_IDS) {
      const part = loadout[slot];
      if (!part) continue;
      if (stage.mode === 'conveyor') {
        out[slot] = 1;
      } else {
        const maxStar = save.inventory[part]?.star ?? 1;
        out[slot] = Math.min(maxStar, Math.max(1, slotStars[slot] ?? maxStar)) as StarLevel;
      }
    }
    return out;
  };

  const mountedCount = (): number => SLOT_IDS.filter((s) => Boolean(loadout[s])).length;

  const trayPartsForBuild = (save: CampaignSave): readonly PartId[] => {
    if (stage.mode === 'conveyor') {
      return stage.conveyorOffers?.[conveyorStep] ?? [];
    }
    const mounted = new Set(SLOT_IDS.map((s) => loadout[s]).filter((p): p is PartId => Boolean(p)));
    return PART_IDS.filter((p) => {
      if (!save.inventory[p] || mounted.has(p)) return false;
      return filter === 'all' || PART_SPECS[p].family === filter;
    });
  };

  const pagesForBuild = (save: CampaignSave): number => {
    if (stage.mode === 'conveyor') return 1;
    return Math.max(1, Math.ceil(trayPartsForBuild(save).length / TRAY_SIZE));
  };

  const currentConveyor = (save: CampaignSave): readonly { readonly uid: string; readonly part: PartId; readonly star: StarLevel }[] => {
    if (stage.mode === 'conveyor') {
      if (conveyorStep >= 2) return [];
      const row = stage.conveyorOffers?.[conveyorStep] ?? [];
      return row.map((part, idx) => ({
        uid: `conv:${conveyorStep}:${idx}:${part}`,
        part,
        star: 1,
      }));
    }
    const list = trayPartsForBuild(save);
    const totalPages = Math.max(1, Math.ceil(list.length / TRAY_SIZE));
    const safePage = Math.max(0, Math.min(page, totalPages - 1));
    return list.slice(safePage * TRAY_SIZE, safePage * TRAY_SIZE + TRAY_SIZE).map((part) => ({
      uid: `cmp:${part}`,
      part,
      star: save.inventory[part]?.star ?? 1,
    }));
  };

  const canLaunchNow = (): boolean => {
    if (view !== 'build' || launched) return false;
    if (stage.mode === 'conveyor') return conveyorStep >= 2;
    return mountedCount() > 0;
  };

  const sanitizeBuildForSave = (save: CampaignSave): void => {
    if (!save.chassis.includes(chassisId)) chassisId = 'standard';
    if (stage.mode !== 'garage') return;
    const allowed = new Set(unlockedSlotsOf(chassisId));
    const nextLoadout: Loadout = {};
    const nextStars: StarMap = {};
    const seen = new Set<PartId>();
    for (const slot of SLOT_IDS) {
      const p = loadout[slot];
      if (!p || !allowed.has(slot) || !save.inventory[p] || seen.has(p)) continue;
      seen.add(p);
      nextLoadout[slot] = p;
      if (slotStars[slot]) {
        nextStars[slot] = Math.min(save.inventory[p]!.star, Math.max(1, slotStars[slot]!)) as StarLevel;
      }
    }
    loadout = nextLoadout;
    slotStars = nextStars;
  };

  const currentMachine = (save: CampaignSave) =>
    buildCampaignMachine(save, chassisId, loadout, resolveSlotStars(save), overclock, {
      allowUnownedParts: stage.mode === 'conveyor',
    });

  const buildViewForScene = (): BuildView => {
    const save = currentSave();
    const locale = localeStore.get();
    if (view === 'hub' || view === 'salvage') {
      const filledSlots = prototypeSlotsView(save)
        .filter((s) => s.filled)
        .map((s) => s.slotId);
      const dockPx = Math.max(220, hubHud.dockHeight());
      return {
        round: 1,
        chassis: 'standard',
        loadout: hubPreviewLoadout(save),
        stars: {},
        unlockedSlots: filledSlots,
        target: { kind: 'ghost', name: '', build: { chassis: 'standard', loadout: {}, stars: {}, overclock: 1 } },
        conveyor: [],
        guidedUid: null,
        overclock: OVERCLOCK_MIN,
        knobVisible: false,
        leverLocked: true,
        leverWiggle: false,
        labelsVisible: false,
        spotlight: false,
        repair: false,
        locale,
        previewUid: null,
        recommendUid: null,
        guide: null,
        hubMode: true,
        prepReservePx: dockPx,
      };
    }

    if (view === 'result') {
      return {
        round: stage.order,
        chassis: chassisId,
        loadout,
        stars: resolveSlotStars(save),
        unlockedSlots: unlockedSlotsOf(chassisId),
        target: { kind: 'ghost', name: stage.enemyName, build: stage.target },
        conveyor: [],
        guidedUid: null,
        overclock,
        knobVisible: false,
        leverLocked: true,
        leverWiggle: false,
        labelsVisible: false,
        spotlight: false,
        repair: false,
        locale,
        previewUid: null,
        recommendUid: null,
        guide: null,
        hubMode: true,
        prepReservePx: Math.max(120, stageHud.resultHeight()),
        plate: '',
      };
    }

    sanitizeBuildForSave(save);
    const items = currentConveyor(save);
    const unlocked = unlockedSlotsOf(chassisId);
    const unlockedSet = new Set(unlocked);
    const offerSlots = Object.fromEntries(
      items.map((o) => [
        o.uid,
        Object.fromEntries(
          SLOT_IDS.map((s): [SlotId, SlotDropKind | null] => [
            s,
            !unlockedSet.has(s)
              ? null
              : loadout[s]
                ? stage.mode === 'conveyor'
                  ? null
                  : 'replace'
                : 'new',
          ]),
        ) as Readonly<Record<SlotId, SlotDropKind | null>>,
      ]),
    ) as Readonly<Record<string, Readonly<Record<SlotId, SlotDropKind | null>>>>;

    return {
      round: stage.order,
      chassis: chassisId,
      loadout,
      stars: resolveSlotStars(save),
      unlockedSlots: unlocked,
      target: { kind: 'ghost', name: stage.enemyName, build: stage.target },
      conveyor: items.map((o) => ({
        uid: o.uid,
        part: o.part,
        rarity: PART_SPECS[o.part].rarity,
        bonus: false,
        star: o.star,
      })),
      guidedUid: null,
      overclock,
      knobVisible: true,
      leverLocked: !canLaunchNow(),
      leverWiggle: canLaunchNow(),
      labelsVisible: true,
      spotlight: false,
      repair: false,
      locale,
      previewUid: null,
      recommendUid: null,
      guide: null,
      offerSlots,
      undoSlots: stage.mode === 'garage' ? SLOT_IDS.filter((s) => Boolean(loadout[s])) : [],
      prepReservePx: Math.max(110, stageHud.reserveHeight()),
      plate: '',
    };
  };

  const buildConsoleHeight = (): number => scene.getBuildConsoleHeight?.() ?? scene.getConsoleHeight();

  const renderHuds = (consoleHeightOverride?: number): void => {
    if (unmounted) return;
    const save = currentSave();
    const locale = localeStore.get();
    const onHub = view === 'hub' || view === 'salvage';
    hubHud.element.style.display = onHub ? '' : 'none';
    stageHud.element.style.display = onHub ? 'none' : '';

    if (onHub) {
      hubHud.render(
        {
          view: view === 'salvage' ? 'salvage' : 'hub',
          save,
          stages: CAMPAIGN_STAGES,
          nextStageId: nextCampaignStageId(save, CAMPAIGN_STAGES) ?? '',
          garageOpen,
          overloadUnlocked: overloadUnlockedNow(save),
          overloadPick: resolvedOverloadPick(save),
          endlessBest: metaStore.load().endlessBest,
          salvage:
            view === 'salvage' && salvageStage?.salvagePool
              ? { stage: salvageStage, options: salvageStage.salvagePool }
              : null,
        },
        muted,
      );
      return;
    }

    const capacity = unlockedSlotsOf(chassisId).length;
    const brief = stageBriefFromCampaign(locale, stage, capacity);
    const prog = save.stages[stage.id];
    const best = prog?.stars ?? [false, false, false];

    let nextState: CampaignStageHudState;
    if (view === 'build') {
      const machine = currentMachine(save);
      const totalPages = pagesForBuild(save);
      page = Math.max(0, Math.min(page, totalPages - 1));
      nextState = {
        view: 'build',
        stage,
        brief,
        best,
        save,
        chassisId,
        loadout,
        slotStars: resolveSlotStars(save),
        checks: campaignRulePreview(stage, machine),
        filter,
        page,
        pages: totalPages,
        mounted: mountedCount(),
        overclock,
        consoleHeight: consoleHeightOverride ?? buildConsoleHeight(),
        enemyNewParts: enemyNewParts(save, stage),
        canLaunch: canLaunchNow(),
        focus: focusOc,
        conveyorStep,
        conveyorPicks: stage.mode === 'conveyor' ? (stage.conveyorOffers?.[conveyorStep] ?? []) : undefined,
      };
    } else if (view === 'clash') {
      nextState = {
        view: 'clash',
        stage,
        brief,
        playerX: clashFrameState.playerX,
        enemyX: clashFrameState.enemyX,
        coreHp: clashFrameState.coreHp,
        intro: clashFrameState.intro,
        overclock,
        beat: clashFrameState.beat,
        ...(clashFrameState.railHalf !== undefined ? { railHalf: clashFrameState.railHalf } : {}),
      };
    } else {
      const shotData = lastShot!;
      nextState = {
        view: 'result',
        stage,
        brief,
        best,
        shot: { judgement: shotData.judgement, closest: shotData.closest },
        prev: prevShot,
        fail: shotData.fail,
        timeline: shotData.timeline,
        overclock,
        // The GATE-0 finale is the last thing in the game: no "next stage" after it.
        hasNext:
          stage.gatePhases === undefined &&
          Boolean(CAMPAIGN_STAGES[CAMPAIGN_STAGES.findIndex((s) => s.id === stage.id) + 1]),
        advice: shotData.advice,
        settlement: shotData.settlement,
      };
    }
    stageHud.render(nextState, muted);
  };

  const updatePrediction = (): void => {
    if (view !== 'build') {
      scene.setPrediction(0, false);
      return;
    }
    const machine = currentMachine(currentSave());
    try {
      const energy = machine
        ? Math.round(predictImpactEnergy(machine, { kind: 'ghost', name: stage.enemyName, build: stage.target }, stage.trackMod))
        : 0;
      scene.setPrediction(energy, isRedZone(overclock));
    } catch {
      scene.setPrediction(0, false);
    }
  };

  const syncBuildLayout = (): void => {
    if (unmounted || view !== 'build') return;
    // Pass 1: paint HUD using pure viewport build console geometry so ocRow/controls sit above the deck
    // immediately and stageHud.reserveHeight() measures the true (1-row or 2-row) controls height.
    const paintedConsoleH = buildConsoleHeight();
    renderHuds(paintedConsoleH);
    // Pass 2: rebuild scene in build mode with the measured reserve height.
    scene.refreshBuild();
    // Guard against any viewport change during Pass 2.
    const actualConsoleH = buildConsoleHeight();
    if (actualConsoleH !== paintedConsoleH) {
      renderHuds(actualConsoleH);
      scene.syncPrepReserve?.(Math.max(110, stageHud.reserveHeight()));
    }
    updatePrediction();
  };

  const refresh = (): void => {
    if (unmounted) return;
    if (view === 'clash') {
      // Never call scene.refreshBuild() while a clash is running (e.g. mid-clash locale switch):
      // doing so calls stopRun(false) and would hardlock the campaign in `view === 'clash'`.
      renderHuds();
      scene.setBattleInsets?.({ top: stageHud.topHeight(), right: 0, bottom: 0, left: 0 });
      return;
    }
    if (view === 'result' && !resultFromSalvage) {
      renderHuds();
      scene.setBattleInsets?.({ top: stageHud.topHeight(), right: 0, bottom: stageHud.resultHeight(), left: 0 });
      updatePrediction();
      return;
    }
    if (view === 'build') {
      syncBuildLayout();
      return;
    }
    renderHuds();
    scene.refreshBuild();
    updatePrediction();
    if (view === 'hub' || view === 'salvage' || resultFromSalvage) {
      if (hubRaf) cancelAnimationFrame(hubRaf);
      hubRaf = requestAnimationFrame(() => {
        hubRaf = 0;
        if (unmounted || view === 'clash' || view === 'build') return;
        scene.refreshBuild();
      });
    }
  };

  const showNotice = (text: string | null): void => {
    stageHud.notice(text);
    if (noticeTimer) clearTimeout(noticeTimer);
    if (!text) {
      noticeTimer = null;
      return;
    }
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      if (!unmounted) stageHud.notice(null);
    }, 2200);
  };

  const installOffer = (uid: string, targetSlot: SlotId | null): void => {
    if (view !== 'build' || launched) return;
    const save = currentSave();
    const offer = currentConveyor(save).find((o) => o.uid === uid);
    if (!offer) return;

    const allowed = unlockedSlotsOf(chassisId);
    let chosen: SlotId | null = null;
    if (targetSlot && allowed.includes(targetSlot)) {
      if (stage.mode === 'conveyor' && loadout[targetSlot]) {
        chosen = allowed.find((s) => !loadout[s]) ?? null;
      } else {
        chosen = targetSlot;
      }
    } else if (targetSlot === null) {
      chosen = suggestSlot(loadout, offer.part, allowed);
    }

    if (!chosen) {
      scene.flashSlots();
      stageHud.flashPips();
      showNotice(formatMessage(MESSAGES[localeStore.get()].lab.capReached, { n: allowed.length }));
      return;
    }

    const nextLoadout = { ...loadout, [chosen]: offer.part };
    const nextStars = { ...slotStars };
    delete nextStars[chosen];
    loadout = nextLoadout;
    slotStars = nextStars;
    if (stage.mode === 'conveyor') conveyorStep = Math.min(2, conveyorStep + 1);
    synth.play('snap', 0.55);
    scene.pulseSlot(chosen);
    focusOc = false;
    refresh();
  };

  const enterHub = (): void => {
    clashToken++;
    launched = false;
    garageOpen = false;
    salvageStage = null;
    resultFromSalvage = false;
    pendingRun = null;
    view = 'hub';
    setAudio('build');
    refresh();
  };

  const returnToBuild = (opts: {
    readonly clearShots: boolean;
    readonly resetConveyor: boolean;
    readonly focusOc: boolean;
    readonly resetPage: boolean;
  }): void => {
    const save = currentSave();
    clashToken++;
    if (opts.clearShots) {
      prevShot = null;
      lastShot = null;
    }
    pendingRun = null;
    salvageStage = null;
    resultFromSalvage = false;
    garageOpen = false;
    launched = false;
    focusOc = opts.focusOc;
    showNotice(null);
    synth.resetOcZone();
    if (opts.resetConveyor) {
      chassisId = 'standard';
      loadout = {};
      slotStars = {};
      conveyorStep = 0;
      overclock = OVERCLOCK_MIN;
    } else if (stage.mode === 'garage') {
      conveyorStep = 0;
      sanitizeBuildForSave(save);
    }
    synth.setDrive(driveOf(overclock));
    if (opts.resetPage) page = 0;
    else page = Math.max(0, Math.min(page, pagesForBuild(save) - 1));
    view = 'build';
    setAudio('build');
    refresh();
  };

  const enterStage = (stageId: string): void => {
    const save = currentSave();
    const target = campaignStageById(stageId);
    if (!target) return;
    // The GATE-0 finale is not on the map: it opens on six dark lamps instead of a predecessor stage.
    if (target.gatePhases !== undefined) {
      if (!isGateReady(save) || save.gateBroken) return;
    } else if (!isStageUnlocked(save, stageId, CAMPAIGN_STAGES)) {
      return;
    }
    gatePhase = 0;
    gateJudgements = [];
    stage = target;
    returnToBuild({
      clearShots: true,
      resetConveyor: target.mode === 'conveyor',
      focusOc: false,
      resetPage: true,
    });
  };

  /**
   * GATE-0 finale: the same machine plays the gatekeeper and then the iron door.
   * Both phase verdicts are simulated up front (deterministic), the clashes are replayed one after
   * the other, and the run only settles when the last phase has been watched.
   */
  const startGateRun = (machine: NonNullable<ReturnType<typeof currentMachine>>, finale: ReturnType<typeof runGateFinale>): void => {
    const phase = campaignGatePhases(stage)[gatePhase]!;
    const liveClash = createClash({
      player: machine,
      target: gatePhaseTarget(phase),
      seed: phase.seed,
      ...(phase.trackMod ? { trackMod: phase.trackMod } : {}),
    });
    const phaseJudgement = finale.phases[gatePhase]!;
    const timeline = campaignTimeline(finale.runs[gatePhase]!, phaseJudgement.tick ?? 12_000);
    const token = ++clashToken;
    launched = true;
    replayMatches = null;
    focusOc = false;
    resultFromSalvage = false;
    synth.setDrive(driveOf(overclock));
    pendingRun = {
      token,
      stage,
      judgement: phaseJudgement,
      closest: 0,
      fail: null,
      timeline,
    };
    clashFrameState = {
      playerX: 0,
      enemyX: 0,
      coreHp: null,
      time: 0,
      intro: { you: null, rival: null },
      beat: null,
      railHalf: liveClash.getSnapshot().rail.half,
    };
    view = 'clash';
    setAudio('clash');
    renderHuds();
    scene.playClash(liveClash);
  };

  const adviceFor = (judgement: LabJudgement, closest: number): LabAdvice | null => {
    if (judgement.cleared) return null;
    if (isRedZone(overclock)) return { kind: 'red' };
    if (stage.win === 'core') return { kind: 'core' };
    if (closest <= 0.35 && overclock < OVERCLOCK_BLUE_MAX) return { kind: 'almost' };
    return { kind: 'parts' };
  };

  const launch = (): void => {
    if (view !== 'build' || launched) return;
    if (stage.mode === 'conveyor' && conveyorStep < 2) {
      scene.flashSlots();
      stageHud.flashPips();
      return;
    }
    const save = currentSave();
    if (stage.mode === 'garage' && mountedCount() === 0) {
      scene.flashSlots();
      stageHud.flashPips();
      showNotice(MESSAGES[localeStore.get()].lab.emptyLaunch);
      return;
    }
    const machine = currentMachine(save);
    if (!machine) {
      scene.flashSlots();
      return;
    }

    if (lastShot) prevShot = { judgement: lastShot.judgement, closest: lastShot.closest };
    // GATE-0 finale: simulate both phases once, then replay the phase that is on screen.
    if (stage.gatePhases !== undefined) {
      if (gatePhase !== 0) return;
      gateJudgements = [];
      startGateRun(machine, runGateFinale(stage, machine));
      return;
    }
    const outcome = playCampaignStage(stage, machine, true);
    const closest = outcome.run.closest ?? 0;
    const timeline = campaignTimeline(outcome.run, outcome.judgement.tick ?? 12_000);
    const fail = campaignFailOf(stage, outcome.run, outcome.judgement);

    const liveClash = createClash({
      player: machine,
      target: { kind: 'ghost', name: stage.enemyName, build: stage.target },
      seed: stage.seed,
      ...(stage.trackMod ? { trackMod: stage.trackMod } : {}),
    });

    const token = ++clashToken;
    launched = true;
    replayMatches = null;
    focusOc = false;
    resultFromSalvage = false;
    synth.setDrive(driveOf(overclock));
    pendingRun = {
      token,
      stage,
      judgement: outcome.judgement,
      closest,
      fail,
      timeline,
    };
    clashFrameState = {
      playerX: 0,
      enemyX: 0,
      coreHp: stage.win === 'core' ? 1 : null,
      time: 0,
      intro: { you: null, rival: null },
      beat: null,
      railHalf: liveClash.getSnapshot().rail.half,
    };
    view = 'clash';
    setAudio('clash');
    renderHuds();
    scene.playClash(liveClash);
  };

  const hubHud = createHubHud(hudRoot, {
    locale: localeStore.get(),
    persistLocale: (l) => localeStore.set(l),
    actions: {
      onPlayStage(stageId) {
        enterStage(stageId);
      },
      onToggleGarage(open) {
        garageOpen = open;
        refresh();
      },
      onUpgradePart(part) {
        const nextSave = upgradePart(currentSave(), part);
        campaignStore.save(nextSave);
        metaStore.save(syncUnlockablesToMeta(nextSave, metaStore.load()));
        synth.play('snap', 0.6);
        refresh();
      },
      onWeldBlueprint(part) {
        const nextSave = weldBlueprint(currentSave(), part);
        campaignStore.save(nextSave);
        metaStore.save(syncUnlockablesToMeta(nextSave, metaStore.load()));
        synth.play('snap', 0.65);
        refresh();
      },
      onPickSalvage(part) {
        if (view !== 'salvage' || !salvageStage) return;
        const settledSave = claimSalvage(currentSave(), salvageStage, part);
        campaignStore.save(settledSave);
        metaStore.save(syncUnlockablesToMeta(settledSave, metaStore.load()));
        synth.play('win', 0.7);
        salvageStage = null;
        resultFromSalvage = true;
        view = 'result';
        setAudio('build');
        refresh();
      },
      onPickOverload(lv) {
        overloadPickedByUser = true;
        overloadPick = Math.min(clampOverload(lv), overloadUnlockedNow());
        renderHuds();
      },
      onStartRogue(lv) {
        const chosen = lv !== undefined ? Math.min(clampOverload(lv), overloadUnlockedNow()) : resolvedOverloadPick();
        synth.resetToCueMusic();
        opts.onEnterRogue('free', chosen);
      },
      onStartDaily() {
        synth.resetToCueMusic();
        opts.onEnterRogue('daily');
      },
      onToggleMute() {
        muted = !muted;
        synth.setMuted(muted);
        shell.writeMuted(muted);
        if (!muted) {
          synth.unlock();
          synth.play('snap', 0.35);
        }
        renderHuds();
      },
      onLocaleChange(l) {
        localeStore.set(l);
      },
    },
  });

  const stageHud = createCampaignStageHud(hudRoot, {
    locale: localeStore.get(),
    persistLocale: (l) => localeStore.set(l),
    actions: {
      onBackToHub() {
        enterHub();
      },
      onSetFilter(next) {
        filter = next;
        page = 0;
        refresh();
      },
      onSelectChassis(cid) {
        if (!currentSave().chassis.includes(cid)) return;
        chassisId = cid;
        sanitizeBuildForSave(currentSave());
        synth.play('snap', 0.4);
        refresh();
      },
      onStepSlotStar(slot) {
        const part = loadout[slot];
        if (!part || stage.mode !== 'garage') return;
        const maxStar = currentSave().inventory[part]?.star ?? 1;
        if (maxStar <= 1) return;
        const cur = Math.min(maxStar, slotStars[slot] ?? maxStar);
        const nextStar = (cur > 1 ? cur - 1 : maxStar) as StarLevel;
        slotStars = { ...slotStars, [slot]: nextStar };
        synth.play('snap', 0.35);
        refresh();
      },
      onPage(delta) {
        const save = currentSave();
        const total = pagesForBuild(save);
        page = ((page + delta) % total + total) % total;
        refresh();
      },
      onOverclock(value) {
        overclock = clampOverclock(value);
        focusOc = false;
        synth.setDrive(driveOf(overclock));
        renderHuds();
        updatePrediction();
      },
      onLaunch() {
        launch();
      },
      onAgain() {
        if (view !== 'result') return;
        // Changing the machine means replaying the finale from the gatekeeper.
        if (stage.gatePhases !== undefined) {
          gatePhase = 0;
          gateJudgements = [];
        }
        returnToBuild({
          clearShots: false,
          resetConveyor: stage.mode === 'conveyor',
          focusOc: false,
          resetPage: false,
        });
      },
      onTune() {
        if (view !== 'result') return;
        returnToBuild({
          clearShots: false,
          resetConveyor: false,
          focusOc: true,
          resetPage: false,
        });
      },
      onNext() {
        const idx = CAMPAIGN_STAGES.findIndex((s) => s.id === stage.id);
        // After 6-5 the next thing worth doing is the GATE-0 finale, but only once six lamps are dark.
        if (idx === CAMPAIGN_STAGES.length - 1) {
          if (isGateReady(currentSave()) && !currentSave().gateBroken) enterStage(GATE_STAGE_ID);
          else enterHub();
          return;
        }
        const next = idx >= 0 ? CAMPAIGN_STAGES[idx + 1] : undefined;
        if (next && isStageUnlocked(currentSave(), next.id, CAMPAIGN_STAGES)) enterStage(next.id);
        else enterHub();
      },
      onToggleMute() {
        muted = !muted;
        synth.setMuted(muted);
        shell.writeMuted(muted);
        if (!muted) {
          synth.unlock();
          synth.play('snap', 0.35);
        }
        renderHuds();
      },
      onLocaleChange(l) {
        localeStore.set(l);
      },
    },
  });

  const callbacks: SceneCallbacks = {
    getBuild: buildViewForScene,
    onInstall(uid, slot) {
      installOffer(uid, slot);
    },
    onMovePart(from, to) {
      if (view !== 'build' || launched || stage.mode !== 'garage') return;
      const allowed = new Set(unlockedSlotsOf(chassisId));
      if (!allowed.has(from) || !allowed.has(to) || from === to || !loadout[from]) {
        scene.flashSlots();
        return;
      }
      const nextLoadout = { ...loadout };
      const nextStars = { ...slotStars };
      const pFrom = nextLoadout[from];
      const pTo = nextLoadout[to];
      const sFrom = nextStars[from];
      const sTo = nextStars[to];
      if (pTo) nextLoadout[from] = pTo;
      else delete nextLoadout[from];
      if (pFrom) nextLoadout[to] = pFrom;
      if (sTo !== undefined) nextStars[from] = sTo;
      else delete nextStars[from];
      if (sFrom !== undefined) nextStars[to] = sFrom;
      else delete nextStars[to];
      loadout = nextLoadout;
      slotStars = nextStars;
      synth.play('snap', 0.45);
      refresh();
    },
    onUninstall(slot) {
      if (view !== 'build' || launched || stage.mode !== 'garage') return;
      if (!slot || !loadout[slot]) return;
      const nextLoadout = { ...loadout };
      const nextStars = { ...slotStars };
      delete nextLoadout[slot];
      delete nextStars[slot];
      loadout = nextLoadout;
      slotStars = nextStars;
      synth.play('snap', 0.35);
      refresh();
    },
    onRemoveDenied() {
      if (view === 'build' && stage.mode === 'conveyor') {
        showNotice(MESSAGES[localeStore.get()].lab.lockedPart);
      }
    },
    onHoverPart() {
      /* Part details display on tap/inspect so mouse hover never draws a toast over the brief. */
    },
    onInspect(target) {
      if (view !== 'build' || launched) return;
      if (target.kind === 'offer') {
        installOffer(target.uid, null);
      } else {
        const p = loadout[target.slot];
        if (p) {
          const M = MESSAGES[localeStore.get()];
          const st = resolveSlotStars(currentSave())[target.slot] ?? 1;
          showNotice(`${M.parts[p].name} ★${st} · ${M.parts[p].effect}`);
        }
      }
    },
    onDragState() {
      /* deck highlight handled in scene */
    },
    onLeverPull() {
      launch();
    },
    onOverclockChange(value) {
      overclock = clampOverclock(value);
      focusOc = false;
      synth.setDrive(driveOf(overclock));
      renderHuds();
      updatePrediction();
    },
    onUserGesture() {
      synth.unlock();
    },
    onAudio(cue, intensity, step) {
      synth.play(cue, intensity, step);
    },
    onRoar(level, pitch) {
      synth.roar(level, pitch);
    },
    onClashEvent(ev) {
      if (view !== 'clash') return;
      const tick = Math.round(clashFrameState.time * CLASH_TICK_HZ);
      const b = campaignBeatOf(tick, ev);
      if (b) {
        const L = MESSAGES[localeStore.get()].lab;
        const text = formatMessage(L.beats[b.atom], {
          part: b.part ? MESSAGES[localeStore.get()].parts[b.part].name : '',
          mult: HAMMER_KNOCK_MULT,
        });
        clashFrameState.beat = text;
        renderHuds();
      }
    },
    onClashFrame(snap) {
      if (view !== 'clash' || unmounted) return;
      clashFrameState.playerX = snap.player.x;
      clashFrameState.enemyX = snap.enemy ? snap.enemy.x : null;
      clashFrameState.coreHp = stage.win === 'core' && snap.enemy ? Math.max(0, snap.enemy.hp / Math.max(1, snap.enemy.maxHp)) : null;
      clashFrameState.time = snap.time;
      if (snap.time < 1.5) {
        const mBox = scene.getScreenPoints().machines;
        const cRect = canvas.getBoundingClientRect();
        const anchor = (b: ScreenBox | null | undefined): ScreenPoint | null =>
          b ? { x: cRect.left + (b.l + b.r) / 2, y: cRect.top + b.t } : null;
        clashFrameState.intro = { you: anchor(mBox?.player), rival: anchor(mBox?.target) };
      } else {
        clashFrameState.intro = null;
      }
      scene.setBattleInsets?.({ top: stageHud.topHeight(), right: 0, bottom: 0, left: 0 });
      renderHuds();
    },
    onClashDone(result) {
      if (unmounted || view !== 'clash' || !pendingRun || pendingRun.token !== clashToken) return;
      // GATE-0 finale: after the gatekeeper, roll straight into the iron door with the same machine.
      if (stage.gatePhases !== undefined && pendingRun.judgement.cleared && gatePhase === 0) {
        const machine = currentMachine(currentSave());
        const finale = machine ? runGateFinale(stage, machine) : null;
        pendingRun = null;
        if (!machine || !finale) return;
        gateJudgements = [finale.phases[0]];
        gatePhase = 1;
        startGateRun(machine, finale);
        return;
      }
      const runInfo = pendingRun;
      pendingRun = null;
      launched = false;
      replayMatches = (result.winner === 'player') === runInfo.judgement.cleared;

      let settlement: NonNullable<typeof lastShot>['settlement'] = null;
      let needsSalvage = false;
      // The finale only settles on the door verdict, and it must have both phases cleared.
      const finalJudgement =
        runInfo.stage.gatePhases !== undefined
          ? judgeGateFinale(runInfo.stage, currentMachine(currentSave())!, [
              gateJudgements[0] ?? runInfo.judgement,
              { ...runInfo.judgement, cleared: runInfo.judgement.cleared },
            ])
          : runInfo.judgement;
      if (finalJudgement.cleared) {
        const sRes = settleStageClear(currentSave(), runInfo.stage, finalJudgement);
        campaignStore.save(sRes.save);
        metaStore.save(syncUnlockablesToMeta(sRes.save, metaStore.load()));
        needsSalvage = sRes.needsSalvage;
        settlement = {
          scrapGained: sRes.scrapGained,
          prototypeAdded: sRes.prototypeAdded,
          chassisAdded: sRes.chassisAdded,
          phase1CertifiedNow: sRes.phase1CertifiedNow,
          phase2CertifiedNow: sRes.phase2CertifiedNow,
          unlockableAdded: sRes.unlockableAdded,
          gateBrokenNow: sRes.gateBrokenNow,
        };
      }

      lastShot = {
        stageId: runInfo.stage.id,
        judgement: runInfo.judgement,
        closest: runInfo.closest,
        fail: runInfo.fail,
        timeline: runInfo.timeline,
        advice: adviceFor(runInfo.judgement, runInfo.closest),
        settlement,
      };

      if (needsSalvage && runInfo.stage.salvagePool) {
        salvageStage = runInfo.stage;
        view = 'salvage';
      } else {
        view = 'result';
      }
      setAudio('build');
      refresh();
    },
  };

  shell.setSceneCallbacks(callbacks);

  const unsubLocale = localeStore.subscribe((l) => {
    if (unmounted) return;
    hubHud.setLocale(l);
    stageHud.setLocale(l);
    scene.setLocale(l);
    refresh();
  });

  const onKeyDown = (ev: KeyboardEvent): void => {
    synth.unlock();
    if (unmounted || ev.code !== 'Space' || ev.repeat) return;
    if (hubHud.isModalOpen() || stageHud.isModalOpen() || isTextFieldFocused(document)) return;
    const el = ev.target as HTMLElement | null;
    if (el?.isContentEditable) return;
    if (!canLaunchNow()) return;
    ev.preventDefault();
    launch();
  };
  const syncLayoutOnResize = (): void => {
    if (unmounted) return;
    if (view === 'clash') {
      renderHuds();
      scene.setBattleInsets?.({ top: stageHud.topHeight(), right: 0, bottom: 0, left: 0 });
      return;
    }
    if (view === 'result' && !resultFromSalvage) {
      renderHuds();
      scene.setBattleInsets?.({ top: stageHud.topHeight(), right: 0, bottom: stageHud.resultHeight(), left: 0 });
      return;
    }
    if (view === 'build') {
      renderHuds(buildConsoleHeight());
      scene.syncPrepReserve?.(Math.max(110, stageHud.reserveHeight()));
      return;
    }
    renderHuds();
    scene.refreshBuild();
  };
  const scheduleLayoutSync = (): void => {
    if (unmounted) return;
    if (layoutRaf) cancelAnimationFrame(layoutRaf);
    layoutRaf = requestAnimationFrame(() => {
      layoutRaf = 0;
      syncLayoutOnResize();
    });
  };
  const onResize = (): void => {
    scheduleLayoutSync();
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);

  const appEl = (canvas.parentElement as HTMLElement | null) ?? document.body;
  const disposeFrame = watchFrame(appEl, window, () => {
    scheduleLayoutSync();
  });

  const statusSnapshot = (): CampaignTestStatus => {
    const save = currentSave();
    return {
      mode: 'campaign',
      locale: localeStore.get(),
      view,
      stageId: view === 'hub' ? null : stage.id,
      save: JSON.parse(JSON.stringify(save)) as CampaignSave,
      filter,
      chassisId,
      loadout: { ...loadout },
      stars: resolveSlotStars(save),
      unlockedSlots: unlockedSlotsOf(chassisId),
      conveyor: currentConveyor(save).map((c) => ({ uid: c.uid, part: c.part, star: c.star })),
      page,
      pages: pagesForBuild(save),
      overclock,
      conveyorStep,
      salvageOptions: view === 'salvage' && salvageStage?.salvagePool ? [...salvageStage.salvagePool] : [],
      lastResult: lastShot
        ? {
            stageId: lastShot.stageId,
            cleared: lastShot.judgement.cleared,
            stars: lastShot.judgement.stars,
            fail: lastShot.fail,
            replayMatches,
          }
        : null,
      audioPhase,
      overloadUnlocked: overloadUnlockedNow(save),
      overloadPick: resolvedOverloadPick(save),
      collection: campaignCollectionSummary(save, CAMPAIGN_STAGES),
    };
  };

  if (shell.testMode) {
    const bridge: CampaignTestBridge = {
      getStatus: statusSnapshot,
      getScreenPoints: () => {
        const p = scene.getScreenPoints();
        const box = canvas.getBoundingClientRect();
        const mapPt = (pt: ScreenPoint): ScreenPoint => ({ x: pt.x + box.left, y: pt.y + box.top });
        const parts: Record<string, ScreenPoint> = {};
        for (const [k, v] of Object.entries(p.parts)) parts[k] = mapPt(v);
        const slots = {} as Record<SlotId, ScreenPoint>;
        for (const [k, v] of Object.entries(p.slots)) slots[k as SlotId] = mapPt(v);
        return { ...p, lever: mapPt(p.lever), knob: p.knob ? mapPt(p.knob) : null, parts, slots };
      },
      getConsoleHeight: () => scene.getConsoleHeight(),
      isModalOpen: () => hubHud.isModalOpen() || stageHud.isModalOpen(),
      getView: () => view,
    };
    window.__RIG0_TEST__ = bridge;
  }

  setAudio('build');
  refresh();

  return {
    unmount() {
      unmounted = true;
      clashToken++;
      if (hubRaf) cancelAnimationFrame(hubRaf);
      if (layoutRaf) cancelAnimationFrame(layoutRaf);
      if (noticeTimer) clearTimeout(noticeTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      unsubLocale();
      disposeFrame();
      hubHud.dispose();
      stageHud.dispose();
      synth.roar(0, 0);
    },
  };
}
