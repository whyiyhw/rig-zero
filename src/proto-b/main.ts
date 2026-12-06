import { ClashSynth } from './audio';
import {
  createClashScene,
  type BuildView,
  type ClashSceneHandle,
  type ConveyorItem,
  type ProtoBScreenPoints,
} from './scene';
import { createHud, type CertificateData, type HudController, type Phase, type PopupKind } from './hud';
import {
  CODE_ALPHABET,
  PART_SPECS,
  clampOverclock,
  createClash,
  decodeVsCode,
  encodeVsCode,
  isRedZone,
  modelTitle,
  pickConveyorParts,
  predictImpactEnergy,
  snapOverclock,
  suggestSlot,
  targetForRound,
  type ClashEvent,
  type ClashResult,
  type ClashSnapshot,
  type Loadout,
  type SlotId,
  type VsCode,
} from './core';

// ---------------------------------------------------------------------------
// Read-only test contract (mounted only with ?test=1)
// ---------------------------------------------------------------------------
interface TestStatus {
  readonly phase: Phase;
  readonly round: number;
  readonly loadout: Loadout;
  readonly overclock: number;
  readonly predictedEnergy: number;
  readonly leverLocked: boolean;
  /** uids of the parts currently offered on the conveyor */
  readonly conveyor: readonly string[];
  readonly combo: number;
  readonly joules: number;
  readonly maxHitEnergy: number;
  readonly wins: number;
  readonly lastResult: ClashResult | null;
  readonly certificate: {
    readonly visible: boolean;
    readonly passed: boolean;
    readonly modelName: string;
    readonly vsCode: string;
    readonly link: string;
    readonly hasPhoto: boolean;
  } | null;
  readonly vsTarget: string | null;
  readonly opponent: string | null;
  readonly muted: boolean;
  readonly consoleHeight: number;
  readonly portrait: boolean;
}

interface ProtoBTestBridge {
  getScreenPoints(): ProtoBScreenPoints;
  getStatus(): TestStatus;
}

const TOTAL_ROUNDS = 5;
const ROUND_CLEAR_MS = 1500;
const HINT = '传送带 3 选 1 · 点零件自动安装，拖到槽位可指定位置或替换旧件 · 拧旋钮超频，红区发射可能震脱零件 · 拉红杆发射';

function parseQuery(): { testMode: boolean; seed: number; vs: VsCode | null } {
  const params = new URLSearchParams(window.location.search);
  const testMode = params.get('test') === '1';
  const rawSeed = Number(params.get('seed'));
  const seed = Number.isFinite(rawSeed) && rawSeed !== 0 ? Math.floor(rawSeed) : 42;
  const vsRaw = params.get('vs');
  return { testMode, seed, vs: vsRaw ? decodeVsCode(vsRaw) : null };
}

function bootstrap(): void {
  const canvas = document.getElementById('rig-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root');
  if (!canvas || !hudRoot) throw new Error('Missing #rig-canvas or #hud-root');

  const { testMode, seed, vs } = parseQuery();
  const synth = new ClashSynth();
  // Test mode derives every draw from the URL seed; live play mixes in time entropy
  const runSeed = testMode ? seed >>> 0 : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  const conveyorSeed = (round: number): number => (runSeed + round * 1009) >>> 0;

  const state = {
    phase: 'build' as Phase,
    round: 1,
    wins: 0,
    loadout: {} as Loadout,
    overclock: 1,
    conveyor: [] as ConveyorItem[],
    target: targetForRound(1, vs),
    /** Round 1 is wordless and the lever stays dark until the first part clicks in */
    firstInstallDone: false,
    leverNag: false,
    launchCount: 0,
    maxHitEnergy: 0,
    lastResult: null as ClashResult | null,
    banner: null as { kind: 'clear' | 'scrap'; text: string } | null,
    certificate: null as CertificateData | null,
    combo: 0,
    joules: 0,
    muted: false,
  };

  let scene!: ClashSceneHandle;
  let hud!: HudController;
  let timer = 0;

  const later = (ms: number, fn: () => void): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(fn, ms);
  };

  const leverLocked = (): boolean => state.round === 1 && !state.firstInstallDone;
  const predicted = (): number => predictImpactEnergy(state.loadout, state.overclock, state.target);
  /** Round 1 reads 0 until the first part clicks in, then the board rolls up to 850+ J */
  const ledPrediction = (): number => (leverLocked() ? 0 : predicted());
  const wordsAllowed = (): boolean => state.round > 1;

  // ----- HUD ---------------------------------------------------------------
  const copyText = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const field = hudRoot.querySelector<HTMLInputElement>('[data-role="cert-link"]');
        if (!field) return false;
        field.focus();
        field.select();
        return document.execCommand('copy');
      } catch {
        return false;
      }
    }
  };

  hud = createHud(hudRoot, {
    onRestart: () => resetRun(),
    onToggleMute: () => {
      state.muted = !state.muted;
      synth.setMuted(state.muted);
      renderHud();
    },
    onCopyLink: copyText,
  });

  const renderHud = (): void => {
    const wordless = state.round === 1;
    const opponent = state.target.kind === 'ghost' ? state.target.name : '假人墙';
    hud.render({
      phase: state.phase,
      round: state.round,
      wins: state.wins,
      muted: state.muted,
      vsLabel: vs ? `@${encodeVsCode(vs.loadout, vs.overclock)}` : null,
      opponent: wordless ? null : opponent,
      banner: state.phase === 'roundEnd' ? state.banner : null,
      certificate: state.certificate,
      hint: state.phase === 'build' && !wordless ? HINT : null,
      consoleHeight: scene.getConsoleHeight(),
    });
  };

  // ----- scene callbacks ---------------------------------------------------
  const getBuild = (): BuildView => ({
    round: state.round,
    loadout: state.loadout,
    target: state.target,
    conveyor: state.conveyor,
    guidedUid: state.round === 1 && !state.firstInstallDone ? (state.conveyor[0]?.uid ?? null) : null,
    overclock: state.overclock,
    knobVisible: state.round > 1,
    leverLocked: leverLocked(),
    leverWiggle: state.leverNag,
    labelsVisible: state.round > 1,
    spotlight: state.round === 1 && !state.firstInstallDone,
  });

  const onInstall = (uid: string, slot: SlotId | null): void => {
    if (state.phase !== 'build') return;
    const index = state.conveyor.findIndex((item) => item.uid === uid);
    if (index < 0) return;
    const item = state.conveyor[index];
    const targetSlot = slot ?? suggestSlot(state.loadout, item.part);
    if (!targetSlot) {
      scene.flashSlots();
      synth.play('locked');
      return;
    }
    state.loadout = { ...state.loadout, [targetSlot]: item.part };
    // Round 1 offers a single part; rounds 2-5 are a 3-pick-1, so the two offers left on the belt withdraw
    state.conveyor = [];
    state.firstInstallDone = true;
    if (state.round === 1) state.leverNag = true;
    scene.refreshBuild();
    scene.setPrediction(ledPrediction(), isRedZone(state.overclock));
    // Heavy magnet snap: screen kick scales with how heavy the part is
    scene.kick(0.42 + PART_SPECS[item.part].mass / 60);
    synth.play('snap', 0.8 + PART_SPECS[item.part].mass / 40);
    renderHud();
  };

  const onLeverPull = (): void => {
    if (state.phase !== 'build' || leverLocked()) return;
    state.phase = 'clash';
    state.leverNag = false;
    state.launchCount++;
    const clashSeed = testMode ? (runSeed + state.launchCount * 7919) >>> 0 : Math.floor(Math.random() * 0xffffffff);
    scene.playClash(
      createClash({ player: state.loadout, overclock: state.overclock, target: state.target, seed: clashSeed }),
    );
    renderHud();
  };

  const popup = (text: string, at: { readonly x: number; readonly y: number }, kind: PopupKind = 'joule'): void => {
    hud.popup(text, at.x, at.y, kind);
  };

  const onClashEvent = (ev: ClashEvent, at: { readonly x: number; readonly y: number }): void => {
    const words = wordsAllowed();
    switch (ev.type) {
      case 'hit':
        synth.play('hit', Math.min(1.5, Math.max(0.35, ev.joules / 1500)), ev.combo);
        if (ev.tags.includes('quack')) synth.play('quack');
        if (ev.tags.includes('spring')) synth.play('spring');
        popup(`${Math.round(ev.joules).toLocaleString('en-US')} J`, at, ev.crit ? 'crit' : 'joule');
        if (ev.crit && words) popup('QUACK! ×1.5', at, 'word');
        break;
      case 'wall_break':
        synth.play('wall', 0.8, ev.combo);
        if (ev.cause === 'direct' && ev.joules >= 150) popup(`${Math.round(ev.joules).toLocaleString('en-US')} J`, at);
        break;
      case 'break':
        synth.play('break');
        if (words) popup(ev.car === 'enemy' ? '零件飞脱!' : '零件掉了!', at, 'word');
        break;
      case 'shakeoff':
        synth.play('break');
        if (words) popup(ev.car === 'player' ? '超频震脱!' : '对面震脱!', at, 'word');
        break;
      case 'second_slam':
        synth.play('slam');
        popup(`${Math.round(ev.joules).toLocaleString('en-US')} J`, at, 'crit');
        if (words) popup('二次砸击!', at, 'word');
        break;
      case 'bomb_blast':
        synth.play('bomb');
        popup(`${Math.round(ev.joules).toLocaleString('en-US')} J`, at, 'crit');
        if (words) popup('BOOM!', at, 'word');
        break;
      case 'magnet_yank':
        synth.play('magnet');
        if (words) popup(ev.car === 'player' ? '磁铁扯件!' : '前件被扯飞!', at, 'word');
        break;
      case 'out_of_bounds':
        synth.play('out');
        break;
      case 'core_destroyed':
        synth.play('destroyed');
        break;
      case 'end':
        break;
    }
  };

  const onClashDone = (result: ClashResult, snapshot: ClashSnapshot): void => {
    state.lastResult = result;
    state.maxHitEnergy = Math.max(state.maxHitEnergy, result.maxHitEnergy, snapshot.maxHitEnergy);
    state.combo = snapshot.combo;
    state.joules = snapshot.totalEnergy;
    const won = result.winner === 'player';
    if (won) state.wins++;
    state.phase = 'roundEnd';
    state.banner = won
      ? { kind: 'clear', text: `ROUND ${state.round} CLEAR` }
      : { kind: 'scrap', text: 'UNIT-0 SCRAPPED' };
    synth.play(won ? 'win' : 'lose');
    hud.hideTicker(false);
    renderHud();
    if (won && state.round < TOTAL_ROUNDS) {
      later(ROUND_CLEAR_MS, () => startRound(state.round + 1));
    } else {
      later(ROUND_CLEAR_MS, () => showCertificate(won));
    }
  };

  scene = createClashScene(
    canvas,
    {
      getBuild,
      onInstall,
      onLeverPull,
      onOverclockChange(next) {
        state.overclock = snapOverclock(next);
        scene.setPrediction(ledPrediction(), isRedZone(state.overclock));
      },
      onUserGesture: () => synth.unlock(),
      onAudio: (cue, intensity, step) => synth.play(cue, intensity, step),
      onRoar: (level, pitch) => synth.setRoar(level, pitch),
      onClashEvent,
      onClashFrame(snapshot) {
        state.combo = snapshot.combo;
        state.joules = snapshot.totalEnergy;
        hud.setTicker(snapshot.combo, snapshot.totalEnergy);
      },
      onClashDone,
    },
    testMode,
  );

  // ----- run flow ----------------------------------------------------------
  const startRound = (round: number): void => {
    state.round = round;
    state.phase = 'build';
    state.target = targetForRound(round, vs);
    state.conveyor =
      round === 1
        ? [{ uid: 'r1-rocket', part: 'rocket' }]
        : pickConveyorParts(conveyorSeed(round), 3).map((part, i) => ({ uid: `r${round}-${i}-${part}`, part }));
    state.banner = null;
    state.combo = 0;
    state.joules = 0;
    hud.hideTicker();
    scene.refreshBuild();
    scene.setPrediction(ledPrediction(), isRedZone(state.overclock));
    renderHud();
  };

  const resetRun = (): void => {
    window.clearTimeout(timer);
    state.wins = 0;
    state.loadout = {};
    state.overclock = 1;
    state.firstInstallDone = false;
    state.leverNag = false;
    state.launchCount = 0;
    state.maxHitEnergy = 0;
    state.lastResult = null;
    state.certificate = null;
    startRound(1);
  };

  const showCertificate = (passed: boolean): void => {
    const vsCode = encodeVsCode(state.loadout, state.overclock);
    const serialIndex = (runSeed + state.launchCount * 7919) % (CODE_ALPHABET.length * CODE_ALPHABET.length);
    const serial = `MK-${CODE_ALPHABET[Math.floor(serialIndex / CODE_ALPHABET.length)]}${CODE_ALPHABET[serialIndex % CODE_ALPHABET.length]}`;
    state.certificate = {
      passed,
      modelName: modelTitle(state.loadout),
      serial,
      overclock: clampOverclock(state.overclock),
      maxJoules: Math.round(state.maxHitEnergy),
      wins: state.wins,
      vsCode,
      link: `${window.location.origin}${window.location.pathname}?vs=${vsCode}`,
      photo: scene.capturePortrait(state.loadout),
      scrappedBy: passed ? null : state.target.kind === 'ghost' ? state.target.name : '假人墙',
    };
    state.phase = 'certificate';
    state.banner = null;
    hud.hideTicker();
    renderHud();
  };

  window.addEventListener('keydown', (ev) => {
    if (ev.repeat) return;
    if (ev.code === 'Space') {
      ev.preventDefault();
      synth.unlock();
      onLeverPull();
    } else if (ev.code === 'KeyR' && state.phase === 'certificate') {
      resetRun();
    }
  });

  if (testMode) {
    // Read-only bridge: real Pointer input only, no mutation helpers
    const bridge: ProtoBTestBridge = {
      getScreenPoints: () => scene.getScreenPoints(),
      getStatus: () => ({
        phase: state.phase,
        round: state.round,
        loadout: { ...state.loadout },
        overclock: state.overclock,
        predictedEnergy: predicted(),
        leverLocked: leverLocked(),
        conveyor: state.conveyor.map((item) => item.uid),
        combo: state.combo,
        joules: state.joules,
        maxHitEnergy: state.maxHitEnergy,
        wins: state.wins,
        lastResult: state.lastResult,
        certificate: state.certificate
          ? {
              visible: state.phase === 'certificate',
              passed: state.certificate.passed,
              modelName: state.certificate.modelName,
              vsCode: state.certificate.vsCode,
              link: state.certificate.link,
              hasPhoto: state.certificate.photo.startsWith('data:image/jpeg'),
            }
          : null,
        vsTarget: vs ? encodeVsCode(vs.loadout, vs.overclock) : null,
        opponent: state.target.kind === 'ghost' ? state.target.name : null,
        muted: state.muted,
        consoleHeight: scene.getConsoleHeight(),
        portrait: scene.isPortrait(),
      }),
    };
    (window as unknown as { __RIG0_TEST__?: ProtoBTestBridge }).__RIG0_TEST__ = Object.freeze(bridge);
  }

  startRound(1);
}

bootstrap();
