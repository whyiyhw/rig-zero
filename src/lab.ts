/**
 * Crash lab entry (`?lab=1`): a fixed work order, a fixed part crate, one launch, a judged result.
 * Reuses the clash scene for building and playback; rules live in `@core/lab`, copy in
 * `MESSAGES[locale].lab`. Plan: docs/plans/2026-12-12-rig-zero-crash-lab-plan.md §3.4-§3.6.
 */
import type { ClashSnapshot, Clash, PartId, SlotId } from '@core/clashTypes';
import type { BuildView, ClashSceneHandle, ConveyorOfferView, ScreenPoint, SlotDropKind } from '@core/contracts';
import { HAMMER_KNOCK_MULT, createClash } from '@core/clash';
import { MESSAGES, formatMessage } from '@core/i18n';
import { LAB_BOARD_H, LAB_BOARD_H_NARROW, LAB_GOAL_H, LAB_GOAL_H_NARROW, LAB_GOAL_NARROW_MAX, LAB_POWER_GAP_PX, TOPBAR_PX, labPowerPx } from '@core/layout';
import {
  labAdvice,
  labBeatOf,
  labBuild,
  labCapacity,
  labFailOf,
  labLayout,
  labOcNudge,
  labOpenSlots,
  labRulePreview,
  labSelection,
  labShelf,
  labTarget,
  labTimeline,
  labUndoSlots,
  labUnlockedSlots,
  playLab,
  type LabBeat,
  type LabFail,
  type LabJudgement,
  type LabLevel,
} from '@core/lab';
import { LAB_LEVELS } from '@core/labLevels';
import { OVERCLOCK_MAX, OVERCLOCK_MIN, OVERCLOCK_RED_MIN, PART_SPECS, clampOverclock, overclockIndexOf } from '@core/parts';
import { createAssetLoader } from '@assets/loader';
import { BrawlerSynth } from '@audio/brawlerSynth';
import { createClashScene } from '@scene/clashScene';
import { LAB_STAR_FILL_MS, createLabHud, type LabHudState, type LabPoint, type LabShotView } from '@ui/labHud';
import { createLabStore, type LabStars } from '@ui/labStorage';
import { createLocaleStore } from '@ui/locale';
import { watchFrame } from '@ui/orientation';
import { readMuted, writeMuted } from '@ui/soundPref';
import type { LabTestBridge, LabTestStatus, LabView } from './testBridge';

/** The scene's conveyor shows three items; the crate pages through the rest. */
const PAGE_SIZE = 3;
const NO_STARS: LabStars = [false, false, false];
const copyStars = (s: LabStars): LabStars => [s[0], s[1], s[2]];
const NOTICE_MS = 2200;
/** Clash opening: watching banner + name tags over both cars, then only the colour markers. */
const INTRO_MS = 1500;
/** At most one "no controls" bubble per this long. */
const BUBBLE_GAP_MS = 1000;
/** Each play-by-play line stays on the ticker at least this long. */
const BEAT_HOLD_MS = 600;
/** "Tune overdrive" pulse on the power panel. */
const FOCUS_MS = 1300;
/** Detent clicks while dragging the power slider: at most one per this long. */
const OC_TICK_GAP_MS = 45;
/** Result stars light up on the HUD's beat; the chimes follow the same numbers. */
const STAR_FIRST_MS = LAB_STAR_FILL_MS.first;
const STAR_GAP_MS = LAB_STAR_FILL_MS.gap;

interface LastShot {
  readonly levelId: string;
  readonly view: LabShotView;
  readonly fail: LabFail | null;
  readonly timeline: readonly LabBeat[];
  readonly parts: readonly PartId[];
  readonly overclock: number;
  readonly winner: string;
  readonly reason: string;
  replayMatches: boolean | null;
}

export function bootLab(canvas: HTMLCanvasElement, hudRoot: HTMLElement, opts: { readonly testMode: boolean }): void {
  const localeStore = createLocaleStore();
  const synth = new BrawlerSynth();
  const loader = createAssetLoader();
  void loader.preloadReady();
  const store = createLabStore({ memoryOnly: opts.testMode });
  let muted = readMuted();
  synth.setMuted(muted);

  let view: LabView = 'orders';
  let level: LabLevel = LAB_LEVELS[0]!;
  let selection: PartId[] = [];
  let page = 0;
  let overclock = OVERCLOCK_MIN;
  let exportText: string | null = null;
  let copyState: 'idle' | 'ok' | 'fail' = 'idle';
  let noticeText: string | null = null;
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let last: LastShot | null = null;
  /** Last shot per work order, for the "versus last run" column. */
  const prevByLevel = new Map<string, LabShotView>();
  let prevForResult: LabShotView | null = null;
  let clashLive: { readonly token: number } | null = null;
  let token = 0;
  let frame: { playerX: number; enemyX: number | null; coreHp: number | null } = { playerX: 0, enemyX: null, coreHp: null };
  let frameCount = 0;
  let clashStartedAt = -Infinity;
  let lastBubble = -Infinity;
  /** Bottom ticker during a clash: the line on show, since when, and the next one waiting. */
  let beat: { text: string; at: number } | null = null;
  let beatNext: string | null = null;
  let beatTimer: ReturnType<typeof setTimeout> | null = null;
  let focusUntil = 0;
  let focusTimer: ReturnType<typeof setTimeout> | null = null;
  const clearFocus = (): void => {
    focusUntil = 0;
    if (focusTimer) clearTimeout(focusTimer);
    focusTimer = null;
  };
  let lastOcTick = -Infinity;
  const starTimers: ReturnType<typeof setTimeout>[] = [];
  const clearStarTimers = (): void => {
    while (starTimers.length) clearTimeout(starTimers.pop()!);
  };
  /** Music follows the page: silent list and result panel, workbench beat on build, full beat in a clash. */
  const musicFor = (v: LabView): 'off' | 'build' | 'clash' => (v === 'build' ? 'build' : v === 'clash' ? 'clash' : 'off');
  // Retest controls (?test=1 only): `labswap` puts the rival's car on the left and the player's on
  // the right for the mirrored identity shots (no pixels flip — LED text stays readable);
  // `labgoal` picks the goal-picture variant (a = shipping two-panel, b = about-to-tip, none = baseline).
  const retestParams = new URLSearchParams(window.location.search);
  const swapMode = opts.testMode && retestParams.get('labswap') === '1';
  const notextMode = opts.testMode && retestParams.get('labnotext') === '1';
  const goalParam = opts.testMode ? retestParams.get('labgoal') : null;
  const goalVariant: 'a' | 'frame1' | 'frame2' | 'frame3' | 'none' | undefined =
    goalParam === 'frame1' || goalParam === 'frame2' || goalParam === 'frame3' || goalParam === 'none' ? goalParam : undefined;

  const M = () => MESSAGES[localeStore.get()];
  const carName = (l: LabLevel): string => M().lab.clients[l.client].car;
  const loadout = () => labLayout(level, selection) ?? { ...level.locked };
  const remaining = (): PartId[] => labShelf(level).filter((p) => !selection.includes(p));
  const pageCount = (): number => Math.max(1, Math.ceil(remaining().length / PAGE_SIZE));
  const onPage = (): PartId[] => remaining().slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const best = (id: string): LabStars => store.get().best[id] ?? NO_STARS;
  const lockedSlots = (): SlotId[] => Object.keys(level.locked ?? {}) as SlotId[];

  const notice = (text: string | null): void => {
    noticeText = text;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = text
      ? setTimeout(() => {
          noticeText = null;
          noticeTimer = null;
          hud.notice(null);
        }, NOTICE_MS)
      : null;
    hud.notice(text);
  };

  // ---- the build the stage draws ----------------------------------------------------------------
  /**
   * Canvas-px ceiling for the build-page player marker: the goal panel's bottom + 12. Derived from
   * layout constants (top bar + 8 gap + the panel height at the current breakpoint) instead of the
   * live DOM rect, so the value never depends on whether the HUD happened to paint first.
   */
  const goalMarkerLimit = (): number => {
    // matchMedia 与目标面板 CSS 的 media query 同源（canvas 宽在有滚动条时可能与视口宽分裂）
    const narrow = window.matchMedia(`(max-width: ${LAB_GOAL_NARROW_MAX}px)`).matches;
    const boardH = (narrow ? LAB_BOARD_H_NARROW : LAB_BOARD_H) + (narrow ? LAB_GOAL_H_NARROW : LAB_GOAL_H);
    return TOPBAR_PX + 8 + boardH + 12 - canvas.getBoundingClientRect().top;
  };
  const buildView = (): BuildView => {
    const lo = loadout();
    const conveyor: ConveyorOfferView[] =
      view === 'build' ? onPage().map((p) => ({ uid: p, part: p, rarity: PART_SPECS[p].rarity, bonus: false })) : [];
    // Every open socket takes a drop (the canonical layout decides the real place); a full order
    // still lets the drop through so the refusal can say why.
    const open = labOpenSlots(level);
    const offerSlots: Record<string, Record<SlotId, SlotDropKind | null>> = {};
    for (const c of conveyor) {
      const per = {} as Record<SlotId, SlotDropKind | null>;
      for (const s of labUnlockedSlots(level)) per[s] = open.includes(s) ? 'new' : null;
      offerSlots[c.uid] = per;
    }
    const L = M().lab;
    return {
      round: 1,
      chassis: level.chassis,
      loadout: lo,
      stars: {},
      unlockedSlots: labUnlockedSlots(level),
      target: labTarget(level, carName(level)),
      conveyor,
      guidedUid: null,
      overclock,
      // The 3D knob stays off-screen; the DOM power panel takes the rows above the deck.
      knobVisible: true,
      prepReservePx: labPowerPx(window.innerHeight) + LAB_POWER_GAP_PX,
      leverLocked: view !== 'build' || selection.length === 0,
      leverWiggle: false,
      // notext retest shots must be wordless: the crate part-name labels go too
      labelsVisible: !notextMode,
      spotlight: false,
      repair: false,
      locale: localeStore.get(),
      offerSlots,
      undoSlots: labUndoSlots(level, lo),
      plate: `${L.clients[level.client].name} | ${carName(level)}`,
      sideMarkers: true,
      quietSockets: true,
      capacity: labCapacity(level),
      // The build-page marker must stay clear of the goal strip (its bottom + 12, in canvas px);
      // with the baseline variant the strip is gone, so no ceiling.
      ...(goalVariant === 'none' ? {} : { markerTopPx: goalMarkerLimit() }),
      markerSwap: swapMode,
    };
  };

  /** Top centre of each car in page px while the clash opening lasts, else null. */
  const introAnchors = (): { you: LabPoint | null; rival: LabPoint | null } | null => {
    if (performance.now() - clashStartedAt >= INTRO_MS) return null;
    const m = scene.getScreenPoints().machines;
    if (!m) return { you: null, rival: null };
    const box = canvas.getBoundingClientRect();
    const at = (b: { l: number; r: number; t: number }): LabPoint => ({ x: box.left + (b.l + b.r) / 2, y: box.top + b.t });
    // labswap: the player's car stands on the target side, so the "you" tag follows it there.
    return swapMode
      ? { you: m.target ? at(m.target) : null, rival: at(m.player) }
      : { you: at(m.player), rival: m.target ? at(m.target) : null };
  };

  // ---- HUD state ----------------------------------------------------------------------------------
  const hudState = (): LabHudState => {
    if (view === 'orders') {
      return {
        view,
        cards: LAB_LEVELS.map((l) => ({ id: l.id, client: l.client, kind: l.kind, rules: l.stars, best: store.get().best[l.id], resume: l.id === resumeId() })),
        exportText,
        copy: copyState,
      };
    }
    if (view === 'build') {
      return {
        view,
        level,
        best: store.get().best[level.id],
        mounted: selection.length,
        page,
        pages: pageCount(),
        left: remaining().length,
        overclock,
        consoleHeight: scene.getConsoleHeight(),
        checks: labRulePreview(level, selection, labBuild(level, selection, overclock)),
        nudge: labOcNudge(level, selection, overclock),
        focus: performance.now() < focusUntil,
      };
    }
    if (view === 'clash') return { view, level, ...frame, intro: introAnchors(), overclock: last?.overclock, beat: beat?.text ?? null };
    return {
      view: 'result',
      level,
      best: best(level.id),
      shot: last!.view,
      prev: prevForResult,
      fail: last!.fail,
      timeline: last!.timeline,
      hasNext: LAB_LEVELS.findIndex((l) => l.id === level.id) < LAB_LEVELS.length - 1,
      overclock: last!.overclock,
      advice: labAdvice(level, last!.parts, last!.overclock, last!.view.judgement.cleared, last!.view.closest),
    };
  };
  /** First order without a clear: the list marks it "resume" (none once every order is done). */
  const resumeId = (): string | null => LAB_LEVELS.find((l) => !store.get().best[l.id]?.[0])?.id ?? null;

  // ---- clash ticker -------------------------------------------------------------------------------
  const clearBeats = (): void => {
    if (beatTimer) clearTimeout(beatTimer);
    beatTimer = null;
    beat = null;
    beatNext = null;
  };
  /** Show a play-by-play line; a line that arrives too soon waits (only the newest one waits). */
  const pushBeat = (text: string): void => {
    const now = performance.now();
    if (beat && now - beat.at < BEAT_HOLD_MS) {
      beatNext = text;
      if (!beatTimer) {
        beatTimer = setTimeout(() => {
          beatTimer = null;
          if (beatNext !== null && view === 'clash') {
            const t = beatNext;
            beatNext = null;
            beat = null;
            pushBeat(t);
          }
        }, BEAT_HOLD_MS - (now - beat.at));
      }
      return;
    }
    beat = { text, at: now };
    render();
  };

  const syncInsets = (): void => {
    scene.setBattleInsets?.({ top: hud.topHeight(), right: 0, bottom: hud.resultHeight(), left: 0 });
  };
  /** Insets are measured once per page change (or resize), not every clash frame (forced layout). */
  let insetView: LabView | null = null;
  const render = (force = false): void => {
    synth.musicPhase(musicFor(view));
    if (view !== 'result') clearStarTimers();
    hud.render(hudState(), muted);
    if ((view === 'clash' || view === 'result') && (force || insetView !== view)) syncInsets();
    insetView = view;
  };
  const refresh = (): void => {
    scene.refreshBuild();
    render();
  };

  // ---- actions ------------------------------------------------------------------------------------
  const openLevel = (id: string): void => {
    const next = LAB_LEVELS.find((l) => l.id === id);
    if (!next) return;
    unlockAudio();
    level = next;
    selection = [];
    page = 0;
    overclock = OVERCLOCK_MIN;
    synth.resetOcZone();
    clearFocus();
    view = 'build';
    token++;
    clashLive = null;
    clearBeats();
    notice(null);
    refresh();
  };

  const toOrders = (): void => {
    view = 'orders';
    token++;
    clashLive = null;
    clearBeats();
    clearFocus();
    exportText = null;
    copyState = 'idle';
    synth.roar(0, 0);
    notice(null);
    refresh();
  };

  const install = (part: PartId, slot: SlotId | null): void => {
    if (view !== 'build' || !level.bin.includes(part) || selection.includes(part)) return;
    const L = M().lab;
    if (slot && level.locked?.[slot]) {
      hud.flashPips();
      notice(L.lockedPart);
      return;
    }
    if (selection.length >= labCapacity(level)) {
      hud.flashPips();
      notice(formatMessage(L.capReached, { n: labCapacity(level) }));
      return;
    }
    const next = labSelection(level, [...selection, part]);
    const lo = labLayout(level, next);
    if (!lo) {
      hud.flashPips();
      return;
    }
    selection = next;
    page = Math.min(page, pageCount() - 1);
    synth.play('snap', 1);
    refresh();
    const landed = (Object.keys(lo) as SlotId[]).find((s) => lo[s] === part);
    if (landed) scene.pulseSlot(landed);
  };

  const uninstall = (slot: SlotId): void => {
    if (view !== 'build') return;
    if (level.locked?.[slot]) {
      notice(M().lab.lockedPart);
      return;
    }
    const part = loadout()[slot];
    if (!part) return;
    selection = selection.filter((p) => p !== part);
    refresh();
  };

  const launch = (): void => {
    if (view !== 'build') return;
    if (selection.length === 0) {
      hud.flashPips();
      notice(M().lab.emptyLaunch);
      return;
    }
    const build = labBuild(level, selection, overclock);
    const played = playLab(level, selection, overclock, level.seed, true);
    if (!build || !played) return;
    const j: LabJudgement = played.judgement;
    store.record({ levelId: level.id, parts: selection, overclock, stars: j.stars, cleared: j.cleared, tick: j.tick, at: Date.now() });
    const shot: LabShotView = { judgement: j, closest: played.run.closest ?? 0 };
    prevForResult = prevByLevel.get(level.id) ?? null;
    prevByLevel.set(level.id, shot);
    const until = j.cleared && j.tick !== null ? j.tick : Number.POSITIVE_INFINITY;
    last = {
      levelId: level.id,
      view: shot,
      fail: labFailOf(level, played.run, j),
      timeline: labTimeline(played.run, until),
      parts: [...selection],
      overclock,
      winner: played.run.result.winner,
      reason: played.run.result.reason,
      replayMatches: null,
    };
    synth.setDrive((overclock - OVERCLOCK_MIN) / (OVERCLOCK_MAX - OVERCLOCK_MIN));
    clearFocus();
    view = 'clash';
    notice(null);
    const live = { token: ++token };
    clashLive = live;
    frame = { playerX: 0, enemyX: null, coreHp: null };
    clearBeats();
    clashStartedAt = performance.now();
    // The clash on screen is the judged run: same build, same target, the order's fixed seed.
    // labswap (retest only) displays the mirrored pairing — rival's construction on the player
    // side, the player's car as the ghost target — while the judgement above stays the normal run.
    const rivalTarget = labTarget(level, carName(level));
    const clash: Clash = swapMode
      ? createClash({
          player: rivalTarget.kind === 'ghost' ? rivalTarget.build : build,
          target: { kind: 'ghost', name: carName(level), build },
          seed: level.seed,
        })
      : createClash({ player: build, target: rivalTarget, seed: level.seed });
    render();
    scene.playClash(clash);
  };

  const finish = (result: { winner: string; reason: string }): void => {
    if (!clashLive || view !== 'clash' || !last) return;
    clashLive = null;
    last.replayMatches = result.winner === last.winner && result.reason === last.reason;
    clearBeats();
    view = 'result';
    render();
    const j = last.view.judgement;
    synth.stinger(j.cleared);
    clearStarTimers();
    if (j.cleared) {
      const lit = j.stars.slice(0, 1 + level.stars.length).filter(Boolean).length;
      for (let i = 0; i < lit; i++) starTimers.push(setTimeout(() => view === 'result' && synth.starChime(i), STAR_FIRST_MS + STAR_GAP_MS * i));
    }
  };

  /** Power slider / knob change: detent click (pitch climbs), red-zone warning, "you're there" chime. */
  const setOverclock = (value: number): void => {
    if (view !== 'build') return;
    unlockAudio();
    const next = clampOverclock(value);
    if (next === overclock) return;
    const was = labOcNudge(level, selection, overclock);
    overclock = next;
    const red = overclock >= OVERCLOCK_RED_MIN - 1e-9;
    const warned = synth.ocZone(red);
    const now = performance.now();
    const nudge = labOcNudge(level, selection, overclock);
    if (was && was.steps !== 0 && nudge && nudge.steps === 0) synth.ocTarget();
    else if (!warned && now - lastOcTick >= OC_TICK_GAP_MS) {
      lastOcTick = now;
      synth.ocStep(overclockIndexOf(overclock));
    }
    refresh();
  };

  const nextLevel = (): void => {
    const i = LAB_LEVELS.findIndex((l) => l.id === level.id);
    const next = LAB_LEVELS[i + 1];
    if (next) openLevel(next.id);
  };

  const unlockAudio = (): void => synth.unlock();

  // ---- scene --------------------------------------------------------------------------------------
  const scene: ClashSceneHandle = createClashScene(
    canvas,
    {
      getBuild: buildView,
      onInstall(uid, slot) {
        install(uid as PartId, slot);
      },
      // Where a part sits is decided by the canonical layout, so a move only snaps back; a drop on
      // the pre-fitted slot blinks so it never sounds like the move worked.
      onMovePart(_from, to) {
        if (view !== 'build') return;
        if (level.locked?.[to]) {
          hud.flashPips();
          notice(M().lab.lockedPart);
        }
        scene.refreshBuild();
      },
      onUninstall(slot) {
        uninstall(slot);
      },
      onRemoveDenied(slot) {
        if (view === 'build' && level.locked?.[slot]) notice(M().lab.lockedPart);
      },
      onDragState() {
        // nothing: the HUD has no drag-dependent rows
      },
      onLeverPull() {
        launch();
      },
      onOverclockChange(value) {
        setOverclock(value);
      },
      onUserGesture: unlockAudio,
      onAudio(cue, intensity, step) {
        // the lab plays its own result phrase when the panel opens (judged result, not the scene's verdict)
        if (cue === 'win' || cue === 'lose') return;
        synth.play(cue, intensity, step);
      },
      onRoar(lv, pitch) {
        synth.roar(lv, pitch);
      },
      onClashEvent(ev) {
        // the bottom ticker tells the story as it happens (same words as the post-clash timeline)
        if (view !== 'clash') return;
        const L = M().lab;
        if ((ev.type === 'out_of_bounds' || ev.type === 'core_destroyed') && ev.car === 'enemy') {
          pushBeat(ev.type === 'out_of_bounds' ? L.endOut : L.endCore);
          return;
        }
        const b = labBeatOf(0, ev);
        if (!b) return;
        pushBeat(formatMessage(L.beats[b.atom], { part: b.part ? M().parts[b.part].name : '', mult: HAMMER_KNOCK_MULT }));
      },
      onClashFrame(snapshot: ClashSnapshot) {
        if (view !== 'clash') return;
        const e = snapshot.enemy;
        frame = { playerX: snapshot.player.x, enemyX: e ? e.x : null, coreHp: e && e.maxHp > 0 ? e.hp / e.maxHp : null };
        // The rail readout is a glance, not an animation: every third frame is plenty.
        if (++frameCount % 3 === 0) render();
      },
      onClashDone(result) {
        finish(result);
      },
    },
    { locale: localeStore.get(), loader },
  );

  const hud = createLabHud(hudRoot, {
    locale: localeStore.get(),
    persistLocale: (l) => localeStore.set(l),
    // Retest controls only: never honoured outside ?test=1.
    noText: notextMode,
    swap: swapMode,
    goalVariant,
    actions: {
      onOpen: openLevel,
      onOrders: toOrders,
      onPage(delta) {
        if (view !== 'build') return;
        const n = pageCount();
        page = (page + delta + n) % n;
        refresh();
      },
      onOverclock(value) {
        setOverclock(value);
      },
      onLaunch() {
        unlockAudio();
        launch();
      },
      onAgain() {
        if (view !== 'result') return;
        clearFocus();
        view = 'build';
        token++;
        page = Math.min(page, pageCount() - 1);
        refresh();
      },
      onTune() {
        if (view !== 'result') return;
        clearFocus();
        view = 'build';
        token++;
        page = Math.min(page, pageCount() - 1);
        focusUntil = performance.now() + FOCUS_MS;
        focusTimer = setTimeout(() => {
          focusTimer = null;
          if (view === 'build') render();
        }, FOCUS_MS + 50);
        refresh();
      },
      onNext: nextLevel,
      onExport() {
        exportText = store.exportJson();
        copyState = 'idle';
        render();
      },
      onCopy() {
        const text = exportText ?? store.exportJson();
        const done = (ok: boolean): void => {
          copyState = ok ? 'ok' : 'fail';
          render();
        };
        try {
          void navigator.clipboard.writeText(text).then(
            () => done(true),
            () => done(false),
          );
        } catch {
          done(false);
        }
      },
      onToggleMute() {
        muted = !muted;
        synth.setMuted(muted);
        writeMuted(muted);
        if (!muted) {
          synth.unlock();
          synth.play('snap', 0.35);
        }
        render();
      },
    },
  });

  localeStore.subscribe((l) => {
    scene.setLocale(l);
    hud.setLocale(l);
    // A rebuild would stop a clash mid-playback (and pose the stage under the result panel).
    if (view === 'build' || view === 'orders') scene.refreshBuild();
    render();
  });

  window.addEventListener('keydown', (ev) => {
    unlockAudio();
    if (ev.code !== 'Space' || ev.repeat || hud.isModalOpen() || view !== 'build') return;
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    ev.preventDefault();
    launch();
  });
  // The clash plays itself: a tap on the stage says so (at most once a second) instead of doing nothing.
  canvas.addEventListener('pointerdown', (ev: PointerEvent) => {
    if (view !== 'clash') return;
    const now = performance.now();
    if (now - lastBubble < BUBBLE_GAP_MS) return;
    lastBubble = now;
    hud.bubble(M().lab.noControl, ev.clientX, ev.clientY);
  });
  // the scene reserves the power panel's height (short-screen break) and the board's ceiling (narrow break)
  let powerPx = labPowerPx(window.innerHeight);
  let narrowBoard = window.matchMedia(`(max-width: ${LAB_GOAL_NARROW_MAX}px)`).matches;
  window.addEventListener('resize', () => {
    const next = labPowerPx(window.innerHeight);
    const nextNarrow = window.matchMedia(`(max-width: ${LAB_GOAL_NARROW_MAX}px)`).matches;
    if ((next !== powerPx || nextNarrow !== narrowBoard) && view === 'build') scene.refreshBuild();
    powerPx = next;
    narrowBoard = nextNarrow;
    render(true);
  });
  const appEl = (canvas.parentElement as HTMLElement | null) ?? document.body;
  watchFrame(appEl, window, () => render(true));

  // ---- test bridge (read-only, ?test=1 only) ------------------------------------------------------
  if (opts.testMode) {
    const status = (): LabTestStatus => ({
      mode: 'lab',
      locale: localeStore.get(),
      view,
      lab: {
        levelId: view === 'orders' ? null : level.id,
        phase: view,
        stars: copyStars(best(level.id)),
        lastResult: last
          ? {
              levelId: last.levelId,
              cleared: last.view.judgement.cleared,
              tick: last.view.judgement.tick,
              stars: copyStars(last.view.judgement.stars),
              fail: last.fail,
              parts: [...last.parts],
              overclock: last.overclock,
              replayMatches: last.replayMatches,
            }
          : null,
      },
      selection: [...selection],
      loadout: { ...loadout() },
      lockedSlots: lockedSlots(),
      conveyor: view === 'build' ? onPage().map((p) => ({ uid: p, part: p })) : [],
      page,
      pages: pageCount(),
      capacity: labCapacity(level),
      overclock,
      notice: noticeText,
      shots: store.get().shots.length,
    });
    const bridge: LabTestBridge = {
      getStatus: status,
      getScreenPoints: () => {
        const p = scene.getScreenPoints();
        const box = canvas.getBoundingClientRect();
        const m = (pt: ScreenPoint): ScreenPoint => ({ x: pt.x + box.left, y: pt.y + box.top });
        const parts: Record<string, ScreenPoint> = {};
        for (const [k, v] of Object.entries(p.parts)) parts[k] = m(v);
        const slots = {} as Record<SlotId, ScreenPoint>;
        for (const [k, v] of Object.entries(p.slots)) slots[k as SlotId] = m(v);
        return { ...p, lever: m(p.lever), knob: p.knob ? m(p.knob) : null, parts, slots };
      },
      getConsoleHeight: () => scene.getConsoleHeight(),
      isModalOpen: () => hud.isModalOpen(),
      getView: () => view,
      getExport: () => store.exportJson(),
    };
    window.__RIG0_TEST__ = Object.freeze(bridge);
  }

  refresh();
}
