/**
 * RIG-0 Free Test Bench (Sandbox) orchestrator (`build <-> clash -> stay in build`).
 * Shares the global single AppShell WebGL scene via `shell.setSceneCallbacks(...)` and releases
 * all DOM/listeners cleanly on `unmount()`.
 */
import type { MusicPhase } from '@audio/brawlerSynth';
import { CLASH_TICK_HZ, HAMMER_KNOCK_MULT, createClash, isRedZone, predictImpactEnergy } from '@core/clash';
import {
  PART_IDS,
  SLOT_IDS,
  type ChassisId,
  type ClashEvent,
  type ClashTarget,
  type Loadout,
  type MachineBuild,
  type PartId,
  type SlotId,
} from '@core/clashTypes';
import { campaignBeatOf, campaignChassisSlots } from '@core/campaign';
import type { BuildView, SceneCallbacks, ScreenBox, ScreenPoint } from '@core/contracts';
import { MESSAGES, formatMessage } from '@core/i18n';
import {
  OVERCLOCK_MAX,
  OVERCLOCK_MIN,
  PART_SPECS,
  clampOverclock,
  makeBuild,
  massOfBuild,
  suggestSlot,
} from '@core/parts';
import {
  SANDBOX_PRESETS,
  randomSandboxBuild,
  summarizeSandboxClash,
  type SandboxShotSummary,
} from '@core/sandbox';
import { createSandboxHud, type SandboxFilter, type SandboxHudState } from '@ui/sandboxHud';
import { watchFrame } from '@ui/orientation';
import { isTextFieldFocused } from '@ui/uiKit';
import type {
  AppShell,
  ModeHandle,
  SandboxTestBridge,
  SandboxTestStatus,
  SandboxView,
} from './testBridge';

const TRAY_SIZE = 3;

export interface MountSandboxOptions {
  readonly onBackToRogue: () => void;
}

interface BuildSnapshot {
  readonly chassisId: ChassisId;
  readonly loadout: Loadout;
  readonly overclock: number;
}

export function mountSandbox(shell: AppShell, opts: MountSandboxOptions): ModeHandle {
  const { canvas, hudRoot, scene, synth, localeStore } = shell;
  let unmounted = false;
  let view: SandboxView = 'build';
  let muted = shell.readMuted();
  synth.setMuted(muted);

  let chassisId: ChassisId = 'standard';
  let loadout: Loadout = { back: 'firework', front: 'wedge' };
  let overclock = OVERCLOCK_MIN;
  let filter: SandboxFilter = 'all';
  let page = 0;
  let rivalIdx = 1 < SANDBOX_PRESETS.length ? 1 : 0; // default to @DUCK_LORD so first clash is immediately car-vs-car
  let selfRivalBuild: MachineBuild | null = null;
  let useSelfRival = false;
  let randomSeq = shell.seed + 101;
  let clashSeq = shell.seed + 500;
  let undoStack: BuildSnapshot[] = [];
  let launched = false;
  let clashToken = 0;
  let layoutRaf = 0;
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let clashEvents: ClashEvent[] = [];
  let lastShot: SandboxShotSummary | null = null;
  const prevByRival = new Map<string, SandboxShotSummary>();

  let clashFrameState = {
    playerX: 0,
    enemyX: null as number | null,
    time: 0,
    intro: null as { readonly you: ScreenPoint | null; readonly rival: ScreenPoint | null } | null,
    beat: null as string | null,
    railHalf: undefined as number | undefined,
  };

  const driveOf = (oc: number): number =>
    Math.max(0, Math.min(1, (oc - OVERCLOCK_MIN) / Math.max(0.01, OVERCLOCK_MAX - OVERCLOCK_MIN)));

  const setAudio = (phase: MusicPhase): void => {
    if (unmounted) return;
    synth.musicPhase(phase);
  };

  const pushUndo = (): void => {
    undoStack.push({ chassisId, loadout: { ...loadout }, overclock });
    if (undoStack.length > 20) undoStack = undoStack.slice(-20);
  };

  const unlockedSlotsOf = (cid: ChassisId): SlotId[] => campaignChassisSlots(cid);

  const mountedCount = (): number => SLOT_IDS.filter((s) => Boolean(loadout[s])).length;

  const currentMachine = (): MachineBuild | null => {
    if (mountedCount() <= 0) return null;
    return makeBuild(loadout, { chassis: chassisId, overclock });
  };

  const currentRival = (): { readonly id: string; readonly name: string; readonly target: ClashTarget } => {
    const M = MESSAGES[localeStore.get()];
    if (useSelfRival && selfRivalBuild) {
      return {
        id: 'self',
        name: M.sandbox.selfRival,
        target: { kind: 'ghost', name: M.sandbox.selfRival, build: selfRivalBuild },
      };
    }
    const preset = SANDBOX_PRESETS[rivalIdx] ?? SANDBOX_PRESETS[0]!;
    return {
      id: preset.id,
      name: preset.id === 'wall' ? M.sandbox.wallName : preset.id,
      target: preset.target,
    };
  };

  const trayParts = (): readonly PartId[] => {
    const mounted = new Set(SLOT_IDS.map((s) => loadout[s]).filter((p): p is PartId => Boolean(p)));
    return PART_IDS.filter((p) => !mounted.has(p) && (filter === 'all' || PART_SPECS[p].family === filter));
  };

  const pagesCount = (): number => Math.max(1, Math.ceil(trayParts().length / TRAY_SIZE));

  const currentConveyor = () => {
    const list = trayParts();
    const total = Math.max(1, Math.ceil(list.length / TRAY_SIZE));
    const safePage = Math.max(0, Math.min(page, total - 1));
    return list.slice(safePage * TRAY_SIZE, safePage * TRAY_SIZE + TRAY_SIZE).map((part) => ({
      uid: `sb:${part}`,
      part,
      rarity: PART_SPECS[part].rarity,
      bonus: false,
      star: 1 as const,
    }));
  };

  const buildConsoleHeight = (): number => scene.getBuildConsoleHeight?.() ?? scene.getConsoleHeight();

  const buildViewForScene = (): BuildView => {
    const locale = localeStore.get();
    const rival = currentRival();
    return {
      round: 1,
      chassis: chassisId,
      loadout,
      stars: {},
      unlockedSlots: unlockedSlotsOf(chassisId),
      target: rival.target,
      conveyor: currentConveyor(),
      guidedUid: null,
      overclock,
      knobVisible: false,
      leverLocked: mountedCount() === 0 || view !== 'build' || launched,
      leverWiggle: mountedCount() > 0 && view === 'build' && !launched,
      labelsVisible: true,
      spotlight: false,
      repair: false,
      locale,
      previewUid: null,
      recommendUid: null,
      guide: null,
      prepReservePx: Math.max(120, hud.reserveHeight()),
    };
  };

  const measureBuild = (): { predictedJ: number; massKg: number } => {
    const machine = currentMachine();
    if (!machine) return { predictedJ: 0, massKg: 0 };
    let predictedJ = 0;
    try {
      predictedJ = Math.round(predictImpactEnergy(machine, currentRival().target));
    } catch {
      predictedJ = 0;
    }
    return { predictedJ, massKg: massOfBuild(machine) };
  };

  const renderHuds = (
    consoleHeightOverride?: number,
    metricsOverride?: { predictedJ: number; massKg: number },
  ): number => {
    if (unmounted) return 0;
    const locale = localeStore.get();
    const rival = currentRival();

    let predictedJ = 0;
    let nextState: SandboxHudState;
    if (view === 'build') {
      const metrics = metricsOverride ?? measureBuild();
      predictedJ = metrics.predictedJ;
      const total = pagesCount();
      page = Math.max(0, Math.min(page, total - 1));
      nextState = {
        view: 'build',
        rivalId: rival.id,
        rivalName: rival.name,
        rivalIndex: rivalIdx,
        rivalCount: SANDBOX_PRESETS.length,
        isSelfRival: useSelfRival && Boolean(selfRivalBuild),
        hasSelfRival: Boolean(selfRivalBuild),
        chassisId,
        loadout,
        filter,
        page,
        pages: total,
        mounted: mountedCount(),
        capacity: unlockedSlotsOf(chassisId).length,
        overclock,
        predictedJ: metrics.predictedJ,
        massKg: metrics.massKg,
        consoleHeight: consoleHeightOverride ?? buildConsoleHeight(),
        canLaunch: view === 'build' && !launched && mountedCount() > 0,
        canUndo: undoStack.length > 0,
        lastShot,
      };
    } else {
      nextState = {
        view: 'clash',
        brief: {
          id: 'SB',
          title: MESSAGES[locale].sandbox.title,
          rivalTag: rival.name,
          line: '',
          win: 'out',
          stars: [],
          capacity: unlockedSlotsOf(chassisId).length,
        },
        playerX: clashFrameState.playerX,
        enemyX: clashFrameState.enemyX,
        coreHp: null,
        intro: clashFrameState.intro,
        overclock,
        beat: clashFrameState.beat,
        ...(clashFrameState.railHalf !== undefined ? { railHalf: clashFrameState.railHalf } : {}),
      };
    }
    hud.render(nextState, muted);
    return predictedJ;
  };

  const syncBuildLayout = (): void => {
    if (unmounted || view !== 'build') return;
    const metrics = measureBuild();
    const paintedConsoleH = buildConsoleHeight();
    renderHuds(paintedConsoleH, metrics);
    scene.refreshBuild();
    const actualConsoleH = buildConsoleHeight();
    if (actualConsoleH !== paintedConsoleH) {
      renderHuds(actualConsoleH, metrics);
      scene.syncPrepReserve?.(Math.max(120, hud.reserveHeight()));
    }
    scene.setPrediction(metrics.predictedJ, isRedZone(overclock));
  };

  const refresh = (): void => {
    if (unmounted) return;
    if (view === 'clash') {
      renderHuds();
      scene.setBattleInsets?.({ top: hud.topHeight(), right: 0, bottom: 0, left: 0 });
      return;
    }
    syncBuildLayout();
  };

  const showNotice = (text: string | null): void => {
    hud.notice(text ?? '');
    if (noticeTimer) clearTimeout(noticeTimer);
    if (!text) {
      noticeTimer = null;
      return;
    }
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      if (!unmounted) hud.notice('');
    }, 2200);
  };

  const sanitizeForChassis = (cid: ChassisId): void => {
    const allowed = new Set(unlockedSlotsOf(cid));
    const next: Loadout = {};
    for (const s of SLOT_IDS) {
      if (loadout[s] && allowed.has(s)) next[s] = loadout[s];
    }
    loadout = next;
  };

  const installOffer = (uid: string, targetSlot: SlotId | null): void => {
    if (view !== 'build' || launched) return;
    const offer = currentConveyor().find((o) => o.uid === uid);
    if (!offer) return;
    const allowed = unlockedSlotsOf(chassisId);
    const chosen = targetSlot && allowed.includes(targetSlot) ? targetSlot : suggestSlot(loadout, offer.part, allowed);
    if (!chosen) {
      scene.flashSlots();
      showNotice(formatMessage(MESSAGES[localeStore.get()].lab.capReached, { n: allowed.length }));
      return;
    }
    pushUndo();
    loadout = { ...loadout, [chosen]: offer.part };
    synth.play('snap', 0.55);
    scene.pulseSlot(chosen);
    refresh();
  };

  const launch = (): void => {
    if (view !== 'build' || launched) return;
    const machine = currentMachine();
    if (!machine) {
      scene.flashSlots();
      showNotice(MESSAGES[localeStore.get()].sandbox.needPart);
      return;
    }
    const rival = currentRival();
    const liveClash = createClash({
      player: machine,
      target: rival.target,
      seed: shell.testMode ? shell.seed : ++clashSeq,
    });
    clashToken++;
    launched = true;
    clashEvents = [];
    synth.setDrive(driveOf(overclock));
    clashFrameState = {
      playerX: 0,
      enemyX: 0,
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

  const hud = createSandboxHud(hudRoot, {
    locale: localeStore.get(),
    persistLocale: (l) => localeStore.set(l),
    actions: {
      onBackToRogue() {
        synth.resetToCueMusic();
        opts.onBackToRogue();
      },
      onPrevRival() {
        if (view !== 'build') return;
        if (useSelfRival) {
          useSelfRival = false;
        } else {
          rivalIdx = (rivalIdx - 1 + SANDBOX_PRESETS.length) % SANDBOX_PRESETS.length;
        }
        lastShot = prevByRival.get(currentRival().id) ?? null;
        synth.play('snap', 0.35);
        refresh();
      },
      onNextRival() {
        if (view !== 'build') return;
        if (useSelfRival) {
          useSelfRival = false;
        } else {
          rivalIdx = (rivalIdx + 1) % SANDBOX_PRESETS.length;
        }
        lastShot = prevByRival.get(currentRival().id) ?? null;
        synth.play('snap', 0.35);
        refresh();
      },
      onSetSelfRival() {
        if (view !== 'build') return;
        const machine = currentMachine();
        if (!machine) return;
        selfRivalBuild = machine;
        useSelfRival = true;
        prevByRival.delete('self');
        lastShot = null;
        synth.play('snap', 0.6);
        showNotice(MESSAGES[localeStore.get()].sandbox.selfSaved);
        refresh();
      },
      onRandomRig() {
        if (view !== 'build') return;
        pushUndo();
        const b = randomSandboxBuild(++randomSeq);
        chassisId = b.chassis;
        loadout = { ...b.loadout };
        overclock = b.overclock;
        synth.setDrive(driveOf(overclock));
        synth.play('snap', 0.55);
        refresh();
      },
      onUndoRig() {
        if (view !== 'build' || undoStack.length === 0) return;
        const prev = undoStack.pop()!;
        chassisId = prev.chassisId;
        loadout = { ...prev.loadout };
        overclock = prev.overclock;
        synth.setDrive(driveOf(overclock));
        synth.play('snap', 0.45);
        refresh();
      },
      onClearRig() {
        if (view !== 'build' || mountedCount() === 0) return;
        pushUndo();
        loadout = {};
        synth.play('snap', 0.35);
        refresh();
      },
      onSetFilter(next) {
        filter = next;
        page = 0;
        refresh();
      },
      onSelectChassis(cid) {
        if (view !== 'build' || cid === chassisId) return;
        pushUndo();
        chassisId = cid;
        sanitizeForChassis(cid);
        synth.play('snap', 0.45);
        refresh();
      },
      onPage(delta) {
        const total = pagesCount();
        page = ((page + delta) % total + total) % total;
        refresh();
      },
      onOverclock(value) {
        overclock = clampOverclock(value);
        synth.setDrive(driveOf(overclock));
        const predictedJ = renderHuds();
        scene.setPrediction(predictedJ, isRedZone(overclock));
      },
      onLaunch() {
        launch();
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
      if (view !== 'build' || launched || from === to) return;
      const a = loadout[from];
      if (!a || !unlockedSlotsOf(chassisId).includes(to)) return;
      pushUndo();
      const next: Loadout = { ...loadout, [to]: a };
      if (loadout[to]) next[from] = loadout[to];
      else delete next[from];
      loadout = next;
      synth.play('snap', 0.5);
      scene.pulseSlot(to);
      refresh();
    },
    onHoverPart() {
      /* no floating card needed on sandbox bench */
    },
    onInspect() {
      /* kept clean */
    },
    onUninstall(slot) {
      if (view !== 'build' || launched || !loadout[slot]) return;
      pushUndo();
      const next = { ...loadout };
      delete next[slot];
      loadout = next;
      synth.play('snap', 0.4);
      refresh();
    },
    onRemoveDenied() {
      /* all parts removable in sandbox */
    },
    onDragHover() {
      /* deck highlight handled in scene */
    },
    onDragState() {
      /* deck highlight handled in scene */
    },
    onLeverPull() {
      launch();
    },
    onOverclockChange(value) {
      overclock = clampOverclock(value);
      synth.setDrive(driveOf(overclock));
      const predictedJ = renderHuds();
      scene.setPrediction(predictedJ, isRedZone(overclock));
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
      clashEvents.push(ev);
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
      scene.setBattleInsets?.({ top: hud.topHeight(), right: 0, bottom: 0, left: 0 });
      renderHuds();
    },
    onClashDone(result) {
      if (unmounted || view !== 'clash') return;
      const rivalId = currentRival().id;
      const summary = summarizeSandboxClash(result, clashEvents, prevByRival.get(rivalId) ?? null);
      prevByRival.set(rivalId, summary);
      lastShot = summary;
      launched = false;
      view = 'build';
      setAudio('build');
      refresh();
    },
  };

  shell.setSceneCallbacks(callbacks);

  const unsubLocale = localeStore.subscribe((l) => {
    if (unmounted) return;
    hud.setLocale(l);
    scene.setLocale(l);
    refresh();
  });

  const onKeyDown = (ev: KeyboardEvent): void => {
    synth.unlock();
    if (unmounted || ev.code !== 'Space' || ev.repeat) return;
    if (hud.isModalOpen() || isTextFieldFocused(document)) return;
    const el = ev.target as HTMLElement | null;
    if (el?.isContentEditable) return;
    if (view !== 'build' || launched || mountedCount() === 0) return;
    ev.preventDefault();
    launch();
  };

  const syncLayoutOnResize = (): void => {
    if (unmounted) return;
    if (view === 'clash') {
      renderHuds();
      scene.setBattleInsets?.({ top: hud.topHeight(), right: 0, bottom: 0, left: 0 });
      return;
    }
    renderHuds(buildConsoleHeight());
    scene.syncPrepReserve?.(Math.max(120, hud.reserveHeight()));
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

  const statusSnapshot = (): SandboxTestStatus => ({
    mode: 'sandbox',
    locale: localeStore.get(),
    view,
    rivalId: currentRival().id,
    chassisId,
    loadout: { ...loadout },
    unlockedSlots: unlockedSlotsOf(chassisId),
    conveyor: currentConveyor().map((c) => ({ uid: c.uid, part: c.part })),
    page,
    pages: pagesCount(),
    overclock,
    canUndo: undoStack.length > 0,
    lastShot,
  });

  if (shell.testMode) {
    const bridge: SandboxTestBridge = {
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
      isModalOpen: () => hud.isModalOpen(),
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
      if (layoutRaf) cancelAnimationFrame(layoutRaf);
      if (noticeTimer) clearTimeout(noticeTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      unsubLocale();
      disposeFrame();
      hud.dispose();
      synth.roar(0, 0);
    },
  };
}
