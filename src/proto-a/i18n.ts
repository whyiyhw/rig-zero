import type { BlueprintId } from './core';

export type Locale = 'zh' | 'en';

export const DEFAULT_LOCALE: Locale = 'zh';
export const LOCALE_STORAGE_KEY = 'rig0.protoA.lang';

export interface BlueprintText {
  readonly name: string;
  readonly effect: string;
}

export interface ProtoAMessages {
  readonly pageTitle: string;
  readonly machineSubtitle: string;
  readonly badge: string;
  readonly score: string;
  readonly heat: string;
  readonly units: string;
  readonly pull: string;
  readonly hintTap: readonly [string, string];
  readonly hintHold: readonly [string, string];
  readonly hintDrag: readonly [string, string];
  readonly sfxOn: string;
  readonly sfxOff: string;
  readonly langSwitchLabel: string;
  readonly ghostSyncing: string;
  readonly ghostBuilding: string;
  readonly ghostIncoming: string;
  readonly plateNew: string;
  readonly plateSynth: string;
  readonly floatOverclock: string;
  readonly floatScrap: string;
  readonly tiers: readonly string[];
  readonly blueprints: Readonly<Record<BlueprintId, BlueprintText>>;
  readonly bpHead: string;
  readonly bpChoose: string;
  readonly meltdownTitle: string;
  readonly meltOverheat: string;
  readonly meltOverflow: string;
  readonly reportTitle: string;
  readonly reportStamp: string;
  readonly causeOverheat: string;
  readonly causeOverflow: string;
  readonly reportCause: string;
  readonly reportScore: string;
  readonly reportChain: string;
  readonly reportUnits: string;
  readonly reportBest: string;
  readonly reportCounts: string;
  readonly restart: string;
  readonly hub: string;
  readonly startError: string;
}

export function resolveInitialLocale(search: string, stored: string | null): Locale {
  const params = new URLSearchParams(search);
  const param = params.get('lang')?.trim().toLowerCase();
  if (param === 'en' || param === 'zh') return param;
  const saved = stored?.trim().toLowerCase();
  if (saved === 'en' || saved === 'zh') return saved;
  return DEFAULT_LOCALE;
}

export const MESSAGES: Readonly<Record<Locale, ProtoAMessages>> = {
  zh: {
    pageTitle: 'RIG-0 // 合成反应堆',
    machineSubtitle: '合成反应堆',
    badge: 'RIG-0 // 合成反应堆',
    score: '得分',
    heat: '温度',
    units: '图鉴',
    pull: '拉杆',
    hintTap: ['点按', '投放'],
    hintHold: ['长按', '超频'],
    hintDrag: ['拖动', '瞄准'],
    sfxOn: '音效 开',
    sfxOff: '音效 关',
    langSwitchLabel: 'EN',
    ghostSyncing: '同步中',
    ghostBuilding: '连击蓄力',
    ghostIncoming: '废铁来袭！',
    plateNew: '发现新单位',
    plateSynth: '合体进化',
    floatOverclock: '超频 ×2',
    floatScrap: '废铁震碎',
    tiers: ['螺丝虫', '发条鸭', '电容罐', '磁核魔方', '涡轮机', '零号核心'],
    blueprints: {
      mag_coil: { name: '磁吸线圈', effect: '同阶单位互相吸引加速合体' },
      gearbox: { name: '倍增齿轮箱', effect: '连锁倍率翻倍（×2）' },
      cooling_fan: { name: '涡轮散热扇', effect: '合体冷却效果翻倍（×2）' },
      splitter: { name: '裂变分裂器', effect: 'T3+ 合体额外甩出 2 个 T1' },
      prism: { name: '冲击波棱镜', effect: '合体冲击波半径 +50%' },
    },
    bpHead: '外挂改机蓝图',
    bpChoose: '三选一',
    meltdownTitle: '反应堆熔毁',
    meltOverheat: '温度突破红线',
    meltOverflow: '反应槽溢满',
    reportTitle: '班次战报',
    reportStamp: '已熔毁',
    causeOverheat: '过热熔毁',
    causeOverflow: '反应槽溢满',
    reportCause: '熔毁原因',
    reportScore: '最终得分',
    reportChain: '最高连锁',
    reportUnits: '图鉴解锁',
    reportBest: '最高阶单位',
    reportCounts: '投放 / 合体 / 碎铁',
    restart: '再来一局',
    hub: '← 返回主页',
    startError: 'RIG-0 // 合成反应堆启动失败：',
  },
  en: {
    pageTitle: 'RIG-0 // PROTO-A SYNTHESIS REACTOR',
    machineSubtitle: 'SYNTHESIS REACTOR',
    badge: 'RIG-0 // SYNTH-REACTOR',
    score: 'SCORE',
    heat: 'HEAT',
    units: 'UNITS',
    pull: 'PULL',
    hintTap: ['TAP', 'DROP'],
    hintHold: ['HOLD', 'OVERCLOCK'],
    hintDrag: ['DRAG', 'AIM'],
    sfxOn: 'SFX ON',
    sfxOff: 'SFX OFF',
    langSwitchLabel: '中文',
    ghostSyncing: 'SYNCING',
    ghostBuilding: 'CHAIN BUILDING',
    ghostIncoming: 'SCRAP INCOMING',
    plateNew: 'NEW UNIT',
    plateSynth: 'SYNTHESIS',
    floatOverclock: 'OC x2',
    floatScrap: 'SCRAP',
    tiers: ['SCREW WORM', 'WIND-UP DUCK', 'CAPACITOR CAN', 'MAG-CORE CUBE', 'TURBINE', 'ZERO CORE'],
    blueprints: {
      mag_coil: { name: 'MAG-COIL', effect: 'Same-tier units pull together' },
      gearbox: { name: 'GEARBOX', effect: 'Chain multiplier x2' },
      cooling_fan: { name: 'COOLING FAN', effect: 'All cooling x2' },
      splitter: { name: 'SPLITTER', effect: 'T3+ fusions eject 2x T1' },
      prism: { name: 'PRISM', effect: 'Shockwave radius +50%' },
    },
    bpHead: 'BOLT-ON BLUEPRINT',
    bpChoose: 'CHOOSE 1',
    meltdownTitle: 'MELTDOWN',
    meltOverheat: 'HEAT LIMIT EXCEEDED',
    meltOverflow: 'CHAMBER OVERFLOW',
    reportTitle: 'SHIFT REPORT',
    reportStamp: 'SCRAPPED',
    causeOverheat: 'OVERHEAT',
    causeOverflow: 'OVERFLOW',
    reportCause: 'CAUSE',
    reportScore: 'TOTAL SCORE',
    reportChain: 'MAX CHAIN',
    reportUnits: 'UNITS FOUND',
    reportBest: 'BEST UNIT',
    reportCounts: 'DROPS / FUSIONS / SCRAP',
    restart: 'RESTART',
    hub: '← HUB',
    startError: 'RIG-0 // PROTO-A failed to start: ',
  },
};
