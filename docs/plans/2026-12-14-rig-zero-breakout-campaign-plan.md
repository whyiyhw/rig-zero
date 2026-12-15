# RIG-0 零号冲闸战役（Breakout Campaign：收集养成 + 30 关推图 + 拼回 0 号原型车撞穿 GATE-0）

主题：为 RIG-0 建立统一大目标，把持久车库收集/升级/搭配、6 区 30 关推图、现有 6 轮轻肉鸽/日赛与 GATE-0 终极冲闸合流为一个闭环 | 创建：2026-12-14 | 状态：done（Phase 1 + Phase 2 + Phase 3）
批准记录：2026-12-14 用户明确指令「实施吧」，批准 Phase 1（步骤 1–4）及 §9 全部 3 项推荐决策；2026-12-14 Phase 1 全部代码与验证收口，用户随后指令「同步 and 继续推进 Phase 2」→ 区 3–6 与 3 条环境词条同日收口；同日「开工 Phase 3」→ GATE-0 终极冲闸战收口
需求基线：2026-12-13 两轮 `grilling` 拍板共识（Q1–Q8 全部按推荐确认）+ Web Gemini（Neon）调研结论；无独立 PRD 文档，本方案经批准即作为唯一实施基线。

## 八关进度

| 关 | 记录摘要 |
|----|----------|
| 1 定档 | major feature（跨 `core`/`scene`/`audio`/`ui`/`src`/`scripts`/`package.json`；新增持久车库存档、统一首页工位、战役关卡与残骸拆件/升星循环；分 Phase 1 / 2 / 3 三批实施，本方案含全案架构与 Phase 1 文件级可执行清单） |
| 2 方案 | 本文件（`docs/plans/2026-12-14-rig-zero-breakout-campaign-plan.md`） |
| 3 方案评审 | 收敛通过（2026-12-14 `triage-review` 第 1 轮设计工程师 + 红队共 13 条发现已全部合入；修复验证员核验零新增打得穿/坏功能并收敛） |
| 4 实施 | 已完成（Phase 1 步骤 1–4 落地于 `feat/breakout-campaign-p1`；Phase 2 区 3–6 共 20 关与 3 条环境词条 2026-12-14 续接完成；Phase 3 GATE-0 两段式终极冲闸战同日完成） |
| 5 代码评审+简化 | 已收敛（Gate 5 只读 Code Reviewer 0 High / 5 Medium / 4 Low 全部修复；`consoleDeck.resize` 缓存、`renderBriefTrack` 复用、`result` 冻帧与 `suggestSlot()` 简化均已合入；Phase 2 复用 `railSpanOf`/`maxTicksOf` 单一真源，求解器不再散落常量） |
| 6 本机真实路径 | 全绿收口（Phase 2 最终改动后：`typecheck` 0 错；`test` 34 文件 / 675 用例全过；`build-budget` JS gzip `339.0KB <= 500KB`；`balance.balance` + `campaign.balance` 21/22 全过（`campaign.balance` 9/9 含新增区 3–6 四护栏），全量 `run-gate.sh balance` 当时仅余 `main` 既有 `lab-06`/`lab-08` G10b（2026-12-15 已收口）；`e2e-campaign.mjs` 80/80、`e2e-two-page.mjs` 929/929、`e2e-lab.mjs` 198/198 全过并完成三视口截图人工复核；另用一次性 harness 实测 `shortTrack` 场景轨与阴影同步缩短） |
| 7 测试环境 | 已合并并部署（`main` = `ddc468b`，已推 `origin/main`；Cloudflare Pages 生产部署成功，生产站 200、`?lab=1` 200、资产 `main-xYx9mhYz.js` 200；线上 `?test=1` 实测 6 区 / 30 关 / 4 个环境词条徽标 / 6 盏灯 / 单 canvas、零页面错误） |
| 8 收工反思 | 已完成（Phase 1：`check-agents` 只读合规审查通过并已按用户确认同步 `AGENTS.md` 方案索引与目录所有权；Phase 2：数值经双向求解器三轮重调后方达标，遗留「★2 白件可过 ≤3 关」为刻意取舍） |

---

## 1. 要解决的问题

1. **缺少 5 秒一眼看懂的统一大目标**：主模式开局只有干巴巴的 `1/6` 与眼前小车，玩家不知道打完 6 轮要去哪；撞车实验室藏在 `?lab=1` 下是 8 张平铺的孤立工单，打完第 8 单没有终局高潮。
2. **缺少持久收集、升级与搭配的跨关成长**：现有主模式每 6 轮清零重抽，实验室是固定小箱子，没有「收集零件 → 逐步拿到稀有/史诗/传说件 → 确定性升星 → 自由搭配闯多关」的长线正反馈（而引擎底层 `packages/core/src/parts.ts` 早已做好 27 件 C/R/E/L 零件、★1–★3 升星与 `hasPerk` 特技、3 底盘与 4 套羁绊）。
3. **入口割裂与资产浪费**：主模式（6 轮肉鸽 + 过载 1–5 阶 + 每日榜单）与撞车实验室各自独立，没有服务于同一个世界观目标。

---

## 2. 现状与约束

### 2.1 可复用资产（已核实）
- **核心零件与升星引擎**（`packages/core/src/clashTypes.ts`、`packages/core/src/parts.ts`）：27 个 `PartId`（24 基础件 + 3 解锁件 `bumper_pad` / `jet_skates` / `party_horn`），4 档稀有度 `C / R / E / L`，3 种底盘 `standard / feather / crawler`，4 套羁绊 `trickster / juggernaut / thermo / toybox`，6 槽位 `ext_front / front / top / core / back / ext_rear`，★1–★3 体系（`STAR_EFFECT_MULT = 1.35`，24 基础件具备 `hasPerk(part, 3)` 机制特技；3 个解锁件当前无 ★3 分支，本方案在步骤 1 补齐其 ★3 数值倍率 `1.55×`）。
- **既有实验室交互与配乐**（`packages/ui/src/labHud.ts`、`packages/audio/src/musicPattern.ts`）：顶部工单牌、功率面板、结果页诊断、120BPM 五声配乐与滑轨/红区/拿星音效。**注**：现有 `lab-01 ~ lab-08` 与 `packages/core/src/lab.ts` 的 `labSelection`/`labLayout`/`labBuild`/`labOcNudge` 强耦合固定小箱子与 ★1 固定底盘，**不直接套进自由车库战役**（详见 §3.3）；现有 `?lab=1` 与 `scripts/e2e-lab.mjs`（198 项）在 Phase 1 保留完整兼容。
- **6 轮肉鸽与云端生态**（`src/main.ts`、`packages/core/src/postgame.ts`、`packages/core/src/runReplay.ts`、`functions/`）：完整 6 轮传送带轻肉鸽、过载 1–5 阶、异步幽灵、针对难度 `/api/counter`、每日挑战与服务端重放排行榜、`?vs=CODE` 挑战码。

### 2.2 不可逾越的硬约束（`AGENTS.md`）
1. **目录隔离**：`packages/core/` 严禁 import `three`、DOM 或 WebWorker API。
2. **去博彩/去抽卡/去货币化合规**：运行态代码与文案严禁任何博彩术语、货币/筹码/赔率/内购/盲盒概率。战役中英文严禁出现 `花费 / 购买 / 商店 / 价格 / 余额 / 抽 / 盲盒 / 掉落率` 或 `credits / coins / tokens / currency / buy / shop / price / roll / draw / loot / gacha`，统一使用工业车间口径（中文：`余料 / 废件 / 熔焊 / 残骸拆解 / 蓝图`；英文：`scrap / weld / upgrade / salvage / blueprint`）。
3. **包体预算**：构建产物全量 JS gzip ≤ 500KB（当前 312.5KB，余量 ~187KB），`preload: true` 首屏 GLB ≤ 1.5MB，总 GLB ≤ 3MB；严禁外网 CDN。
4. **日赛与重放零破坏**：`packages/core/src/runReplay.ts` 与每日挑战（`mode: 'daily'`）保持独立固定传送带和规则（`draftOptionsFor('daily')` 不含 `UNLOCKABLE_PART_IDS`、`trackMod` 恒为 `undefined`），战役持久车库解锁/升星仅影响战役与自由模式。
5. **交互与测试契约**：固定机位（禁止 `OrbitControls`）、Pointer Events + `setPointerCapture` + `touch-action: none`、`?test=1&seed=<int>` 确定性只读 `window.__RIG0_TEST__`。
6. **多语言 i18n**：所有新增 UI、工位、地图、拆件台、升星与原型件文案必须成对入 `MESSAGES.zh` / `MESSAGES.en`，顶栏维持单个语言入口（且不能破坏 `e2e-two-page.mjs` 的 360px 顶栏防重叠检查）。

---

## 3. 方案设计

### 3.1 统一大目标、首页工位（Zero Hub）与前 3 分钟节奏
- **一句话大目标**：你被困在废弃潮玩测试场的「零号调机台」，单轨尽头是焊死的**封锁闸门 GATE-0**（亮着 6 盏红灯）——**找回 6 块丢失的「0 号原型件」焊回首页 0 号车骨架、熄灭全部 6 盏红灯，拉满红区超频一头撞穿 GATE-0，领取真正的《0 号出厂证》**。
- **常驻视觉锚点**：默认入口 `/` 直接进入「零号调机台工位」：
  - 复用全局唯一 Three.js 单轨舞台（见 §3.4 App Shell），工位态隐藏底部传送带（`BuildView.hubMode = true`），中央停放 0 号原型车 6 槽骨架（`ext_front / front / top / core / back / ext_rear`），已找回槽位实装显示、未找回槽位显示虚线线框；
  - 顶部常驻 GATE-0 6 盏红灯进度条（`k/6` 原型件），每找回 1 块当场播放实装与灭灯反馈。
- **前 3 分钟完整闭环（解决「开局 0/6 不动」落差）**：
  - 首次访问（0 关记录、无旧存档）以 1.2s 焦点提示扫过「空骨架 → GATE-0 6 红灯」，唯一高亮主按钮直入 **1-1 首单（30 秒教学关）**；
  - **1-1 首通立刻兑现三大即时反馈**：① 直接夺回第 1 块原型件 **「① 0 号主车架」**，切回工位当场焊上骨架并**熄灭第 1 盏红灯（`1/6`）**；② 弹出「战后残骸 3 选 1 拆件台」带回第 1 个新件；③ 1-1 首通附赠 `+2 废件`（含未选 2 件转化），让玩家在第 2 分钟就能在车库亲手完成**首次 ★1 → ★2 确定性熔焊升星**，3 分钟内完整走通「装车 → 自动对撞 → 熄灭首灯 → 拆件 → 升星 → 自由搭配闯 1-2」。
- **多入口与老玩家兼容**：
  - `/`：默认进入「零号调机台工位（Campaign Hub）」；
  - `?vs=CODE`：直达原有 6 轮挑战对决（不绕工位）；
  - `?mode=rogue`：直达原有 6 轮轻肉鸽（用于 `scripts/e2e-two-page.mjs` 929 项全量回归与老玩家直链）；
  - `?lab=1`：Phase 1 **保留直达现有 `src/lab.ts`**，确保现有 `scripts/e2e-lab.mjs`（198 项）零破坏，后续在 Phase 2 评估正式退役或保留归档；
  - 若检测到真实 `localStorage` 中存在旧存档 `rig0.meta.v1` 且 `clears > 0 || dailyRuns > 0`，自动写入 `legacyMetaUnlocked = true`，首访工位即开放「废品场耐力赛（6 轮肉鸽）」与「每日质检」入口（不影响 1-1 首次推荐高亮）。

### 3.2 持久车库、残骸 3 选 1 拆件、蓝图补齐与确定性升星
新增纯模块 `packages/core/src/campaign.ts`，存档键 `rig0.campaign.v1`（`?test=1` 时走 `memoryOnly: true`，严禁读取真实 `localStorage` 中的 `rig0.lab.v1`/`rig0.meta.v1`）：

```ts
export interface OwnedPart {
  readonly star: StarLevel; // 1 | 2 | 3
  /** 重复拆得的同件复刻数（升星时优先消耗）。 */
  readonly copies: number;
}

/** 精确 8 个原型件来源（凑满任意 6 个即可熄灭 GATE-0 全部 6 盏红灯）。 */
export const PROTOTYPE_SOURCES = [
  'stage_1_1',   // ① 1-1 首单（前 1 分钟灭第 1 灯）
  'zone_1_boss', // ② 区 1 Boss 1-5
  'zone_2_boss', // ③ 区 2 Boss 2-5
  'zone_3_boss', // ④ 区 3 Boss 3-5（Phase 2）
  'zone_4_boss', // ⑤ 区 4 Boss 4-5（Phase 2）
  'zone_5_boss', // ⑥ 区 5 Boss 5-5（Phase 2；区 6 封锁线直通 GATE-0 终极冲闸）
  'rogue_clear', // ⑦ 自由模式 6 轮首次通关（溢出补位模组）
  'rogue_peak',  // ⑧ 过载 1 阶通关或完成 1 次每日质检（溢出补位模组）
] as const;
export type PrototypeSourceId = (typeof PROTOTYPE_SOURCES)[number];

export interface CampaignSave {
  readonly v: 1;
  readonly inventory: Partial<Record<PartId, OwnedPart>>;
  /** 已在通关残骸池或试玩关中见过、尚未拥有的件：随时可用废件确定性熔焊出 ★1，杜绝全图鉴死档。 */
  readonly seenBlueprints: readonly PartId[];
  readonly chassis: readonly ChassisId[];
  /** 通用精密废件（整数，工业余料口径，非货币）。 */
  readonly scrap: number;
  readonly stages: Readonly<Record<string, StageProgress>>;
  readonly prototypes: readonly PrototypeSourceId[];
  readonly gateBroken: boolean;
  /** Phase 1 阶段通关认证（区 2 Boss 2-5 通关后颁发《先期试车通行证》）。 */
  readonly phase1Certified: boolean;
  /** 防刷计数（UTC+8 YYYY-MM-DD）：日赛每日限领 1 次，自由肉鸽每日废件上限 4。 */
  readonly lastDailyRewardDay?: string;
  readonly dailyRogueScrapDay?: string;
  readonly dailyRogueScrap: number;
  readonly legacyMetaUnlocked: boolean;
  readonly legacyLabMigrated: boolean;
}
```

- **原型件与 6 槽映射规则**：首页 0 号车 6 个展示槽位按获得顺序依次点亮（第 `i` 个获得的 `PrototypeSourceId` 焊入第 `i` 槽并熄灭第 `i` 盏红灯，最多 6 槽）。主线来源显示对应具名原型件，肉鸽来源显示「备用原型模组（可补任意空槽）」，无映射冲突。
- **初始车库**：4 个 C 级白件（`rocket`、`anvil`、`spring`、`duck_head`，均 ★1）+ `standard` 底盘。
- **战后残骸 3 选 1 拆件 + 已见蓝图确定性熔焊（零抽卡、零永久漏件）**：
  - 每关在 `campaignLevels.ts` 中静态写死 `salvagePool: readonly [PartId, PartId, PartId]`（零 RNG，且全部来自该关敌车真实装配或本区主题件）；战前敌车预览中，对玩家尚未拥有的件标亮「未拆解 / NEW」；
  - 首次通关后弹出「残骸拆解台」，玩家**任选 1 件**入库（新件得 ★1，已有件 `copies + 1`），未选的 2 件自动压成 `+1 通用废件`（1-1 首单为 `+2 废件` 以保证第 1 分钟即可首次升星）**并自动记入 `seenBlueprints`**；
  - 车库中所有 `seenBlueprints`（见过但未拥有）随时可用固定废件确定性熔焊出 ★1（`C=2 / R=3 / E=4 / L=6` 废件）——既无重复刷旧关痛点，又保证 27 件全图鉴永不死档；
  - 已领首通拆件的关卡，重打不再发拆件，仅在达成新副目标星时每颗发 `+2 废件`。
- **确定性升星 + 装车星级档位可选（杜绝「升星反被惩罚」）**：
  - `★1 → ★2`：消耗 `1 份同件复刻`（优先）或 `2 废件`；启用 `STAR_EFFECT_MULT = 1.35`；
  - `★2 → ★3`：消耗 `2 份同件复刻`（优先，可用 `1 复刻 + 2 废件` 混合补齐）或 `4 废件`；24 基础件启用 `hasPerk(part, 3)` 机制特技，3 解锁件（`bumper_pad` / `jet_skates` / `party_horn`）在 `parts.ts` 补齐 `★3 = 1.55×` 数值倍率（零影响日赛，因为日赛不含此 3 件）；
  - **装车允许自选已解锁星级（默认用最高星，点击已装件可切回 ★1/★2）**：彻底消除因 `STAR_MASS_MULT = 1.15` 增重或推力变大导致 `win:'core'`/`maxMass` 关倒挂的「升级惩罚」。
- **旧存档只读迁移规则（仅非 `memoryOnly` 首次建档执行一次）**：
  - `rig0.meta.v1`：若 `clears > 0 || dailyRuns > 0`，置 `legacyMetaUnlocked = true`，若 `clears > 0` 自动点亮 `rogue_clear`，若 `overload >= 1 || dailyRuns > 0` 自动点亮 `rogue_peak`；
  - `rig0.lab.v1`：不跳过 1-1 ~ 2-5 首通拆件（避免老玩家丢拆件），仅按已通关旧工单数发放一次性启动礼（每单 `+1 废件`，上限 `+6 废件`）并置 `legacyLabMigrated = true`。

### 3.3 6 区 × 5 关 = 30 关结构、Phase 1 专属 10 关设计与 `oilFloor` 精确物理

每区固定 `3 关自由配装推图 + 1 关传送带试玩调剂关 + 1 关守区 Boss`。**关键纠偏**：战役不直接复用 `lab.ts` 的固定箱判定与 `lab-01 ~ lab-08` 原表，而是建立独立的自由配装构建/判定器 `buildCampaignMachine` / `judgeCampaignStage`（支持玩家自由放槽与移槽、切换已解锁底盘、应用车库星级与 `trackMod`），并为区 1–2 重编贴合 C/R/E 投放节奏与敌车真实装配的 10 张战役关：

| 阶段 | 废品区 | 关卡 | 夺回原型件 / 里程碑 | 单轨环境词条（`TrackMod`） | 新增底盘/零件投放（敌车真实装配） | 节奏与解锁 |
|---|---|---|---|---|---|---|
| **Phase 1** | 区 1·生锈试车坪 | 1-1 ~ 1-5 | 1-1 夺回 **① 0 号主车架**（60 秒灭第 1 灯）；1-5 Boss 夺回 **② 0 号助推总成**（灭第 2 灯） | `none`（标准轨） | 初始 4 白件 + 本区残骸投放 4 件 C/R（`firework / inflatable_hammer / wedge / gas_canister`，累计 8 件） | 1-1 首通灭第 1 灯+拆件+够升首颗 ★2；1-4 为传送带试玩关 |
| **Phase 1** | 区 2·油污斜坡道 | 2-1 ~ 2-5 | 2-5 Boss 夺回 **③ 0 号强抓地轮组**（灭第 3 灯）+ 颁发 **《先期试车通行证》** | `oilFloor`（见下方精确定义） | 本区残骸投放 4 件 R/E（`twin_turbo / oil_sprayer / mini_welder / buzzsaw`，累计 12 件）+ **`crawler` 底盘** | 2-4 为传送带试玩关；2-5 通关 **解锁 6 轮轻肉鸽与每日质检** |
| **Phase 2** | 区 3·高压电弧区 | 3-1 ~ 3-5 | 3-5 Boss 夺回 **④ 0 号高压电容核** | `redHeat`（黄/红区震脱风险阶梯提升） | +4 件 R/E（`magnet / scream_chicken / nitro_brake / reflect_mirror`）+ **`feather` 底盘** | 3 底盘齐、4 羁绊全激活 |
| **Phase 2** | 区 4·磁轨断桥段 | 4-1 ~ 4-5 | 4-5 Boss 夺回 **⑤ 0 号矢量防推盾** | `shortTrack`（轨道半长 0.78×） | +4 件 E/L（`microwave_core / toaster_eject / mag_thief / suction_grapple`） | 首批传说件入手 |
| **Phase 2** | 区 5·报废压榨机 | 5-1 ~ 5-5 | 5-5 Boss 夺回 **⑥ 0 号红区超频阀** | `fastClock`（时限 4.5s） | +4 件 C/L（`warp_thruster / chrono_watch / crown_beacon / bomb`） | 24 基础件齐 |
| **Phase 2** | 区 6·闸前封锁线 | 6-1 ~ 6-5 | 精英车队验收（补齐 27 件 + 高额废件冲 ★3） | `mixed`（各关轮换前 5 区词条） | +3 解锁件（`bumper_pad / jet_skates / party_horn`，27 件全图鉴） | 为冲闸冲星 |
| **Phase 3** | **终局·GATE-0** | 终极冲闸战 | 6 盏灯全灭即开放 | 红区超频冲闸战（撞飞守门车+碎铁门） | 颁发正式**《0 号出厂证》**（原 6 轮通关证书改称《轨道突围合格证》） | 开启无尽过载与全图鉴 |

- **Phase 1 终局收口（杜绝「亮灯撞空墙」）**：Phase 1 最多可点亮 `5/6` 盏灯（`stage_1_1` + `zone_1_boss` + `zone_2_boss` + 2 个肉鸽溢出源），打通 2-5 Boss 即颁发 Phase 1 阶段认证并解锁 6 轮耐力赛与每日质检，绝不出现凑满 `6/6` 却无法点击 GATE-0 的坏状态。
- **Phase 2 终局收口**：区 3–5 Boss（`zone_3_boss` / `zone_4_boss` / `zone_5_boss`）补齐剩下 3 盏灯，`6/6` 全灭由**区 5 Boss** 达成（杜绝「打穿区 6 却无灯可灭」的空转）；区 6 是闸前封锁线，负责集齐 27 件图鉴与高额废件冲 ★3，其守关 `6-5` 颁发《终局试车通行证》。
- **Phase 3 终局形态**：6 盏灯全灭即开放 GATE-0（不要求 6-5，保留「早开门」的自由度；`6-5` 之后「下一关」按钮也会直接把玩家送进终局）。两段连战用**同一台已装配的车**：① 撞飞守门车 `@GATEKEEPER`（推下轨即可，`redHeat` 轨）；② 铁门段是 18 块闸砖的 `wall` 目标，**额外要求超频 ≥ ×2.05（红区）**，把「拉满红区撞穿闸门」做成玩家真做出来的动作而不是过场动画。撞穿后车会顺势滑出轨尾，这一段不算「自己掉下去」。
- **`1-4` / `2-4` 传送带试玩关精确规格**：
  - 模式为 `mode: 'conveyor'`：单场对撞，发车前给玩家 **2 轮固定种子的 3 选 1 传送带装车**（仅用本关专属固定试玩池，预先塞入本区或下一区高稀有件如 `buzzsaw` / `reflect_mirror` 让玩家提前试爽，使用 `standard` 底盘、不可用个人车库）；
  - 首通奖励：`+2 通用废件` + 将本关主打试玩件记入 `seenBlueprints`（不弹 3 选 1 拆件台），单独纳入 `campaign.balance.test.ts` 验证至少 2 条选件路径可过关。
- **`oilFloor` 词条精确物理定义（与 `clash.ts` 完全对齐）**：
  - **不改动 `ROLL_FRICTION`**，也不伪造 `OilZoneState`（避免误触发 `oil_slip`/`oil_ignite` 与油区特效，也不被 `recalc(car)` 覆盖）；
  - 在 `packages/core/src/clash.ts` 的 `applyGrip` 中新增 `trackMod === 'oilFloor'` 独立分支：仅在 `trackMod === 'oilFloor'` 时，对所有非 `crawler` 底盘车辆的抓地力施加 `b.grip *= 1 - 0.35 * b.terrain`（`standard` 的 `terrain=1` 抓地 ×0.65 明显打滑、`juggernaut` 3 件或 `feather` 的 `terrain=0.5` 抓地 ×0.825、`crawler` 履带底盘免疫油面抓地损失 ×1.0），与 `oil_sprayer` 乘法叠加；`trackMod === undefined` 时完全跳过该分支，保证既有主模式与日赛重放**逐 bit 等价**；
  - 同步为 `predictImpactEnergy(player, target, trackMod?)` 透传 `trackMod`，保持 LED 预测与实测首撞一致；文案统一写「油污轨：非履带车抓地下降，履带底盘稳抓地面」，消除与 `oil_sprayer` 口径矛盾。
- **战役求解器双向护栏（`campaign.balance.test.ts`，接入 `package.json` `test:balance`）**：
  - **下限（防软锁）**：对区 1–2 的每一关，按玩家可能经历的 3 选 1 最弱拆件分支（仅靠初始 4 件 + 此前关卡 3 选 1 中任一最差选择，全 ★1）遍历，要求至少存在 ≥ 1 套（普通关 ≥ 2 套）蓝区/安全档确定性过关解；
  - **上限（防无脑平推）**：验证区 2 的普通关与 Boss 关（2-1 ~ 2-5）不能被「仅初始 4 白件升 ★2、不换新件/底盘」全部平推（最多允许过 ≤ 1 关），且 `win: 'core'` 关敌车配置具备防推重甲，确保高星推力不会把对手推下轨导致倒挂；
  - **副星合理性**：战役副星严禁设置「未拥有某件即可白嫖的 `noPart`」，`maxMass` 副星均以 `★1` 与 `★2` 均可达或可调星档验证。
- **肉鸽与日赛反哺防刷**：自由模式 6 轮按胜场发废件（每胜 2 轮 `+1`、通关 6 轮额外 `+2`），**单日上限 4 废件**（按 UTC+8 `dailyRogueScrapDay` 重置）；日赛完赛 `+2 废件`，**每日限领 1 次**（`lastDailyRewardDay`）。

### 3.4 统一 App Shell 与音频/画布/测试桥生命周期（防 WebGL 崩溃与串台）
- **单一画布与单一场景实例**：`packages/scene/src/clashScene.ts` 的 `dispose()` 会调用 `renderer.forceContextLoss()` 永久销毁该 `<canvas>` 的 WebGL 上下文。因此 `src/main.ts` 改为顶层 **App Shell**：
  - 全局只初始化一次 `loader`、`synth`、`localeStore` 与 `createClashScene(canvas, proxyCallbacks, ...)`；
  - `proxyCallbacks` 将全部 scene 回调转发给当前活跃模式的 `activeCallbacks`；
  - 战役与肉鸽各自实现 `mountCampaign(shell, opts): ModeHandle` 与 `mountRogue(shell, opts): ModeHandle`（`ModeHandle = { unmount(): void }`）；
  - 切模式前顺序执行：① `current.unmount()`（解绑全部 `window`/`document`/`canvas` 监听、`watchFrame`、`localeStore.subscribe`、清理全部 timers 与 `hud.dispose()`）；② 清理残留战斗（`scene.refreshBuild()` 切回静默 build 态）；③ 切换音频状态（进肉鸽调 `synth.resetToCueMusic()`，进战役调 `synth.musicPhase('off')`）；④ 挂载新模式并原子替换 `?test=1` 下的 `window.__RIG0_TEST__`。
- **音频复位口（`packages/audio/src/brawlerSynth.ts`）**：新增 `resetToCueMusic()`，将 `this.phase = null`、`this.drive = 0`、调用 `resetOcZone()` 与 `roar(0, 0)`，并把 `MusicPlayer` 切回 `'main'` 主题、总线增益 `0.24` 后 `start()`，彻底消灭「工位进肉鸽后 BGM 永久静音/误用 lab duck」的串台 bug。
- **肉鸽返回工位按钮位置**：放进 `brawlerHud.ts` 右上角 `☰` 折叠菜单内部（仅在传入 `onReturnToHub` 回调时渲染），**绝不新增顶栏按钮**，确保 360px/390px 窄屏 `e2e-two-page.mjs` `topbarCheck` 零回归；肉鸽挂载器支持 `initialMode: 'free' | 'daily'`，从工位点「每日质检」可直接以日赛启动。

### 3.5 已知取舍
1. **分三批实施（Phase 1 → 2 → 3）**：Phase 1 先交付 10 关（区 1–2）+ 完整车库/残骸拆件/蓝图熔焊/确定性升星/工位/肉鸽合流闭环，真机与求解器验实后再扩区 3–6 与 GATE-0 终局碎门演出。
2. **建造页与场景扩展复用现有骨架**：在 `contracts.ts` / `consoleDeck.ts` / `clashScene.ts` 仅增最小增量（`ConveyorOfferView.star`、`BuildView.hubMode` 隐藏传送带展示 0 号骨架），并在 `labHud.ts` 抽离通用 `StageBriefView`（摆脱 `LabClientId` 8 元素封闭联合），控制 JS gzip 增量在 +30–45KB 内。

---

## 4. 不做什么

- 不做抽卡、盲盒概率、体力限制、货币/商店词汇或任何博彩语义；
- 不阉割原有 6 轮轻肉鸽单局体验，不改动日赛服务端重放契约与 `?vs=CODE` 编码；
- Phase 1 不退役 `src/lab.ts` 与 `scripts/e2e-lab.mjs`（保留 `?lab=1` 完整通过）；
- 不新增外部 GLB 资产（保持总 GLB 预算不变）；
- Phase 1 不实施区 3–6 的 20 关与 GATE-0 终极碎门动画（留给 Phase 2 / Phase 3）。

---

## 5. 验收标准（Phase 1 + Phase 2，全部可校验，覆盖完成度 5 档）

**Phase 1（区 1–2）**

- [x] **① 核心规则与音频单测全绿**：`bash scripts/run-gate.sh test` 全绿；新建 `packages/core/src/__tests__/campaign.test.ts` 覆盖初始 4 件车库、残骸 3 选 1 + `seenBlueprints` 确定性蓝图熔焊、★1→★2→★3 确定性升星（含 3 解锁件 ★3 = `1.55×`）、可选降星装车、精确 8 选 6 原型件溢出、肉鸽单日 4 废件上限与日赛 UTC+8 每日 1 次防刷、旧存档迁移与 `memoryOnly` 隔离、`oilFloor` 物理与 `predictImpactEnergy` 一致且 `trackMod === undefined` 逐 bit 等价；`music.test.ts`（12 用例）覆盖 `resetToCueMusic()` 切回主模式主题与总线增益。
- [x] **② 求解器双向护栏全绿（战役 + 主线）**：`balance.balance.test.ts`（11/11）+ `campaign.balance.test.ts`（5/5）全绿（`package.json` `test:balance` 已登记 `campaign.balance.test.ts`），验证区 1–2 全部 10 关（含 `1-4` / `2-4` 传送带关）上下限双过；注：`lab.balance.test.ts` 的 `lab-06`/`lab-08` G10b 已于 2026-12-15 按「改题面不放宽阈值」收口（lab-06 敌车补前铲、lab-08 箱子加焊枪），全量 `balance` 不再有既存红线。
- [x] **③ 下游消费与端到端真实路径全绿**：新建 `scripts/e2e-campaign.mjs` 在三视口（1280×800 / 1366×768 / 390×844）与中英文下跑通 65/65 项：首访工位 → 1-1 真实拖拽过关（灭第 1 灯 + 残骸 3 选 1 拆件）→ 车库升星至 ★2 → 自由搭配/移槽闯 1-2 → 区 2 `oilFloor` 过关与 `crawler` 解锁 → 2-5 通关发证 → 进入肉鸽/日赛并通过 `☰` 返回工位（连续切 3 次无 WebGL 报错/无重复发车/BGM 正常）。
- [x] **④ 门禁与既有套件全量回归**：`typecheck`、`build-budget`（0 博彩词、0 外链、`packages/core` 零 `three`/DOM/Worker 引用）、`scripts/e2e-two-page.mjs`（`?mode=rogue`，929/929）与 `scripts/e2e-lab.mjs`（`?lab=1`，198/198）全部通过。
- [x] **⑤ 文档同步与边界收口**：更新 `README.md` 反映统一工位与战役入口，`AGENTS.md` 方案索引与目录所有权经用户确认后同步，验证 `?vs=CODE`、`?mode=rogue`、`?lab=1` 全部正常。

**Phase 3（GATE-0 终局）**

- [x] **⑪ 终局结构与开门口径**：`campaign.test.ts` 新增用例验证 `GATE_STAGE` 不在 30 关地图内、`CAMPAIGN_STAGES_ALL` 多一条、两段分别为 `gatekeeper`（推下轨）与 `door`（18 块铁门，需 ≥ ×2.05）、六灯才 `isGateReady`、只过守门车不发证、两段全过才 `gateBroken` 且重打不重发、存档往返保留。
- [x] **⑫ 端到端两段连战**：`e2e-campaign.mjs` 新增 gate 视口（`?test=1&lamps=6`）：六灯预亮 → 工位横幅开门 → 进 `gate-0` 装配页 → 真实指针装车 → 发车进守门车段 → 有判定不卡死，且零 WebGL 丢失 / 零控制台错误（114/114 全过）。
- [x] **⑬ 终局双段护栏接入求解器闸**：`campaign.balance.test.ts` 11/11——新增两条终局护栏：满星满件（全部 ★3、`crawler`）在 ×2.05 / ×2.15 两档红区必须打穿两段；初始 ★2 白件在同样档位必须打不穿，且蓝区（×1.40）即使满级也被铁门拒绝。
- [x] **⑭ 门禁与既有套件零破坏**：`typecheck` 0 错、`test` 35 文件 / 679 用例、`build-budget` JS gzip `341.2KB <= 500KB`、`balance` 23/24（唯一失败仍是 `main` 既有 `lab-06`/`lab-08`）、`e2e-two-page` 929/929、`e2e-lab` 198/198。

**Phase 2（区 3–6）**

- [x] **⑥ 三条环境词条在求解器里真实生效且旧路径零漂移**：`campaign.test.ts` 新增 4 条用例——`redHeat` 黄/红区震脱 ×1.6 且 `mult=1` 与旧签名逐 bit 一致、`shortTrack` 的 `railSpanOf` 收缩 half/end/spawn 且 `ClashSnapshot.rail` 生效、`fastClock` 把上限压到 `FAST_CLOCK_TICKS=540`（4.5s）、`trackMod === undefined` 仍与库存求解器逐 bit 等价。
- [x] **⑦ 区 3–6 双向求解器护栏全绿**：`campaign.balance.test.ts` 9/9 通过——新增区 3–6 四护栏（最差 ★1 拆件分支每关仍可过关、★2 白件最多只过 ≤3 关、4 个传送带试玩关各 ≥2 条胜选路径、区 3–6 全部副星可达）；区 1–2 原五护栏未降级。
- [x] **⑧ 首通奖励与终局认证幂等**：`campaign.test.ts` 验证区 6 三个解锁件首通即入库、重打不重发、`syncUnlockablesToMeta` 同步全部三件、`6-5` 只发一次《终局试车通行证》且存档往返后仍保留。
- [x] **⑨ 端到端与全量回归**：`e2e-campaign.mjs` 80/80（新增 5 项：6 区 30 关齐全、4 个环境词条徽标、区 3–6 初始锁定、工位 dock 可滚动到最后一区、英文 30 关标题已翻译），`e2e-two-page.mjs` 929/929、`e2e-lab.mjs` 198/198 零破坏；三视口截图人工复核通过。
- [x] **⑩ 包体与文档**：`build-budget` JS gzip `339.0KB <= 500KB`（Phase 2 增量约 4KB gzip）；`README.md` 30 关/四词条/双通行证口径与 `AGENTS.md` 主线方案索引同步。

---

## 6. 任务拆解（文件级 change-point 清单）

> 上面四个步骤是 Phase 1；Phase 2 的拆解见本节末尾「Phase 2 任务拆解」。

### 步骤 1：`packages/core/` 战役核心规则、`oilFloor` 物理、3 解锁件 ★3 与区 1–2 关卡数据
- `packages/core/src/clashTypes.ts`
  - [x] 新增 `TrackMod = 'oilFloor' | 'redHeat' | 'shortTrack' | 'fastClock'` 并在 `ClashConfig` 增加可选 `readonly trackMod?: TrackMod`
- `packages/core/src/parts.ts`
  - [x] 新增独立 `partStarMult(part, star)` 供 `partMaxHp`/`partThrust`/`partPower` 调用，为 `UNLOCKABLE_PART_IDS`（`bumper_pad` / `jet_skates` / `party_horn`）补充 `star === 3 ? 1.55 : ...`（保持现有 `starEffectMult(star)` 签名与返回值不变以兼容 `clashV2.test.ts`）
- `packages/core/src/clash.ts`
  - [x] 为 `ChargeBody` 补充 `readonly chassisId: ChassisId`（`makeChargeBody` 从 `stats.chassis.id` 赋值），在 `applyGrip` 中实现 `trackMod === 'oilFloor'` 独立分支（`b.chassisId !== 'crawler'` 乘 `1 - 0.35 * b.terrain`，`undefined` 零分支影响）；同步扩展 `predictImpactEnergy(player, target, trackMod?)`
- `packages/core/src/contracts.ts`
  - [x] `ConveyorOfferView` 增加可选 `readonly star?: StarLevel`；`BuildView` 增加可选 `readonly hubMode?: boolean`（工位展示模式：隐藏底部传送带与操纵杆，仅呈现 0 号原型车 6 槽骨架）
- `packages/core/src/campaign.ts`（新建）
  - [x] 定义 `OwnedPart`、`StageProgress`、`PROTOTYPE_SOURCES`（精确 8 个）、`CampaignSave`、`CampaignStage`（`mode: 'garage' | 'conveyor'`、静态 `salvagePool`、`zone`、`trackMod`、`stars`、`prototypeReward`、`chassisReward`）
  - [x] 实现全部纯函数：`createInitialCampaignSave`、`parseCampaignSave`、`migrateLegacySaves`、`buildCampaignMachine`（支持自由放槽/移槽、选底盘、选星档 `1..ownedStar`）、`judgeCampaignStage`、`settleStageClear`、`claimSalvage`、`weldBlueprint`、`canUpgradePart`、`upgradePart`、`settleRogueReward`（含日上限与 UTC+8 日赛防刷）、`prototypeSlotsView`、`isRogueUnlocked`、`isGateReady`
- `packages/core/src/campaignLevels.ts`（新建）
  - [x] 定义 6 区元数据 `CAMPAIGN_ZONES` 与区 1–2 共 10 关 `CAMPAIGN_STAGES`（1-1~1-5、2-1~2-5，含 `1-4`/`2-4` 传送带试玩关，每关敌车真实携带对应投放件、副星无白嫖/无升星倒挂）
- `packages/core/src/i18n.ts`
  - [x] 新增 `campaign` 中英文词典（严守零货币/零博彩工业口径），补充 `bumper_pad`/`jet_skates`/`party_horn` ★3 文案与《先期试车通行证》/《轨道突围合格证》文案
- `packages/core/src/index.ts`
  - [x] 导出 `campaign.ts`、`campaignLevels.ts` 与 `TrackMod`
- `packages/core/src/__tests__/campaign.test.ts`（新建）& `packages/core/src/__tests__/campaign.balance.test.ts`（新建）
  - [x] 覆盖全部纯函数、物理 `oilFloor` 与 `predictImpactEnergy`、区 1–2 全部 10 关双向求解器护栏
- `package.json`
  - [x] 将 `packages/core/src/__tests__/campaign.balance.test.ts` 加入 `test:balance` 脚本
- 完成标志：`bash scripts/run-gate.sh typecheck && bash scripts/run-gate.sh test && npx vitest run packages/core/src/__tests__/balance.balance.test.ts packages/core/src/__tests__/campaign.balance.test.ts` 全绿（`lab.balance.test.ts` 仅余既有 `main` `lab-06`/`lab-08`）
- 依赖：无

### 步骤 2：`packages/audio/`、`packages/scene/` 与 `packages/ui/` 复位口、展示扩展与工位/车库 UI
- `packages/audio/src/brawlerSynth.ts` & `packages/audio/src/__tests__/music.test.ts`
  - [x] 新增 `resetToCueMusic()`（重置 `phase = null`、`drive = 0`、`lastCueAt.clear()`、`resetOcZone()`、`roar(0, 0)`、恢复 `main` 主题、`level = 0` 与 `BUS_GAIN = 0.24` 并 `restart(0)`）并补单测
- `packages/scene/src/clashScene.ts` & `packages/scene/src/consoleDeck.ts`
  - [x] 支持 `ConveyorOfferView.star`（托盘模型与卡片徽标反映零件星级）与 `BuildView.hubMode`（隐藏传送带、展示 0 号车 6 槽骨架状态）
- `packages/ui/src/campaignStorage.ts`（新建）
  - [x] `rig0.campaign.v1` 持久化；`memoryOnly: true`（`?test=1`）严禁读真实 `localStorage`；非测试模式下首访执行一次性无损迁移 `rig0.meta.v1`/`rig0.lab.v1`
- `packages/ui/src/hubHud.ts`（新建）
  - [x] 渲染「零号调机台工位」（GATE-0 6 红灯条、0 号原型车 6 槽进度卡、区 1–2 地图与区 3–6 预告位、车库升星与蓝图熔焊抽屉、解锁后的肉鸽/日赛入口）与「战后残骸 3 选 1 拆件台」弹窗
- `packages/ui/src/labHud.ts`
  - [x] 抽离通用 `StageBriefView`（解除对 `LabClientId` 8 元素联合的强耦合），扩展战役建造页支持：零件星级标、按部位筛选、底盘切换条、星级档位切换、环境词条徽标、敌车未拆件 `NEW` 标（保留原 `LabHudState` 兼容 `lab.test.ts`）
- `packages/ui/src/brawlerHud.ts`
  - [x] 在 `☰` 折叠菜单内增加可选「返回工位」项（仅传入 `onReturnToHub` 时显示，绝不修改顶栏按钮数）
- `packages/ui/src/__tests__/campaignHud.test.ts`（新建）
  - [x] 覆盖工位、残骸 3 选 1、蓝图熔焊、车库升星、双语与零博彩词校验
- 完成标志：`bash scripts/run-gate.sh typecheck && bash scripts/run-gate.sh test` 全绿
- 依赖：步骤 1

### 步骤 3：`src/` 单一 App Shell 合流、肉鸽反哺与只读测试桥
- `src/campaign.ts`（新建）
  - [x] 实现 `mountCampaign(shell, opts): ModeHandle`：编排 `hub ↔ build ↔ clash ↔ salvage ↔ result`（含 `1-4`/`2-4` 传送带试玩关、首访 1-1 聚焦引导、自由放槽与移槽、可选降星装车、`BrawlerSynth` 实验室阶段配乐），`unmount()` 彻底清理全部监听与定时器
- `src/main.ts`
  - [x] 建立顶层 App Shell（全局单实例 `loader`、`synth`、`localeStore`、`createClashScene` + `proxyCallbacks`），将现有肉鸽抽成 `mountRogue(shell, opts): ModeHandle`（支持 `initialMode: 'free' | 'daily'` 与 `onReturnToHub`，`unmount()` 释放 `pagehide`/`visibilitychange`/`keydown`/`resize`/`watchFrame`/`localeStore` 与 `hud.dispose()`）
  - [x] 入口路由：`?lab=1` 保留 `bootLab`；`?vs=CODE` 与 `?mode=rogue` 直入 `mountRogue`；默认 `/` 进入 `mountCampaign`；肉鸽/日赛结算处写入 `campaignStorage` 废件（含防刷上限）与原型件进度并同步 3 解锁件至 `MetaProgress`
- `src/testBridge.ts`
  - [x] 扩展只读测试桥支持 `mode: 'campaign'`，在模式切换时原子更新 `window.__RIG0_TEST__`
- 完成标志：`bash scripts/run-gate.sh typecheck && bash scripts/run-gate.sh test && bash scripts/run-gate.sh build-budget` 全绿
- 依赖：步骤 2

### 步骤 4：三视口 E2E、全量回归与文档收尾
- `scripts/e2e-campaign.mjs`（新建）
  - [x] 三视口（1280×800 / 1366×768 / 390×844）中英文真实指针拖拽跑通：首访工位 → 1-1 过关熄第 1 灯 → 残骸 3 选 1 拆件 → 升星至 ★2 → 自由搭配/移槽闯关 → 区 2 `oilFloor` 与 `crawler` 解锁 → 切入肉鸽并返回工位 3 次无 WebGL 泄漏，截图人工复核
- `scripts/e2e-two-page.mjs`
  - [x] 入口 URL 切至 `?mode=rogue`（929 项断言不降级）
- `README.md`
  - [x] 同步更新玩法一览、统一工位与路由说明
- 完成标志：`e2e-campaign.mjs`（65/65）、`e2e-two-page.mjs`（929/929）、`e2e-lab.mjs`（198/198）及门禁全绿，经 `Code Reviewer` 与 `check-agents` 收尾后归档本 plan 为 `done`
- 依赖：步骤 3

### Phase 3 任务拆解（GATE-0 终极冲闸战，2026-12-14 完成）

- `packages/core/src/lab.ts`
  - [x] `LabWin` 增加 `'wall'` 目标（撞穿铁门），`goal` / `goalShort` 中英各一条
- `packages/core/src/campaign.ts`
  - [x] `CampaignStage.gatePhases` + `CampaignGatePhase`（`label` / `win` / `seed` / `target?` / `minOverclock?`）
  - [x] `campaignGatePhases` / `gatePhaseTarget` / `runGateFinale` / `judgeGatePhase` / `judgeGateFinale`：同机两段连战，铁门段要求红区（`minOverclock = 2.05`）
  - [x] `settleStageClear` 增加 `gateBrokenNow` 并写入 `save.gateBroken`（幂等，重打不再发证）
  - [x] `judgeCampaignStage` / `decisiveTick` / `campaignFailOf` 支持 `wall` 目标；撞墙后顺势滑出轨道不再算「自己掉下去」
- `packages/core/src/campaignLevels.ts`
  - [x] `GATE_STAGE`（`zone 6` / `order 5` / `redHeat` / seed 901+902）；`campaignStageById` 改查 `CAMPAIGN_STAGES_ALL`（30 关 + 终局）
- `packages/core/src/i18n.ts`
  - [x] `gateOpenSub` / `gateOpenCta` / `gateLockedSub` / `gateResultTitle` / `gateResultDesc` / `gatePhaseLocked` / `gatePhaseNames` / `gateCrackTitle` / `gateCrackDesc` + `gate-0` 关卡文案（中英）
- `packages/ui/src/hubHud.ts`
  - [x] 工位横幅：六灯未全灭显示「还差 N 盏」禁用态；全灭后显示终局入口；`gateBroken` 后显示终局已破文案与《0 号出厂证》药丸
- `packages/ui/src/labHud.ts`
  - [x] 结算页 `gateBrokenNow` 奖励块；`goal` 系列接受 `wall`
- `src/campaign.ts`
  - [x] `launch` 分流：终局走 `runGateFinale` 预演两段，再逐段回放；`onClashDone` 过守门车后自动进铁门段，最后一段才结算
  - [x] `enterStage` 用 `isGateReady` 判门、`onNext` 在 6-5 之后跳终局、终局无 `hasNext`、`onAgain` 重置段游标
- `src/main.ts`
  - [x] `?test=1&lamps=<0..6>`：内存存档预点亮 N 盏灯，供 e2e 直达终局（真实存档不受影响）
- `scripts/e2e-campaign.mjs`
  - [x] `run()` 支持 `lamps` 参数，新增 gate 视口：六灯预亮 → 工位开门 → 进终局装配页 → 发车过守门车段 → 有判定无卡死
- 完成标志：`typecheck` / `test`（35 文件 / 679 用例）/ `build-budget`（341.2KB）/ `balance`（`campaign.balance` 11/11 含终局双段护栏，全量仅余 `main` 既有 `lab-06`/`lab-08`）/ `e2e-campaign` 114/114 / `e2e-two-page` 929/929 / `e2e-lab` 198/198
- 依赖：Phase 2

### Phase 2 任务拆解（区 3–6 共 20 关 + 3 条环境词条，2026-12-14 完成）

- `packages/core/src/clashTypes.ts`
  - [x] 新增 `RailSpan`（`half` / `end` / `spawn`）；`ClashSnapshot` 增加 `rail` 与 `maxTicks`，HUD 轨道条与相机/阴影/碎屑据此换算
- `packages/core/src/clash.ts`
  - [x] `railSpanOf(trackMod)` / `maxTicksOf(trackMod)`：`shortTrack` 轨道 ×0.78，`fastClock` 540 ticks（4.5 s），其余词条返回库存轨与 720 ticks
  - [x] `ClashSolver` 持有实例级 `rail` 与 `maxTicks`：出生点、`checkBounds`、`integrateCar` 的落轨判定、`groundHeight`（碎屑落点）、`oilZoneFor` 与 `checkTimeout` 全部改读实例值
  - [x] `shakeOffChance(oc, mult = 1)` + `shakeOffMultOf(trackMod)`：`redHeat` 黄/红区 ×1.6（`SHAKEOFF_CHANCE_CAP = 0.9` 封顶），`mult === 1` 与旧签名逐 bit 等价
  - [x] `predictImpactEnergy` 透传实例轨与实例时限，LED 预测与实测首撞仍严格一致
- `packages/core/src/lab.ts`
  - [x] `labEdgeDistance(x, half = 3.4)` 支持短轨，`campaign.runCampaignStage` 改为按快照 `rail.half` 统计最近出界距离
- `packages/core/src/campaign.ts`
  - [x] `CampaignSave.phase2Certified`、`SettleClearResult.phase2CertifiedNow` / `unlockableAdded`，`CampaignStage.certifiesPhase2` 与 `unlockableReward`
  - [x] `settleStageClear` 发放解锁件（幂等，重打不再发）并同步 `phase2Certified`
- `packages/core/src/campaignLevels.ts`
  - [x] `CAMPAIGN_ZONES` 6 区全部 `available: true`（`availableInPhase1` → `available`）
  - [x] 新增区 3–6 共 20 关（3 关自由配装 + 1 关传送带试玩 + 1 关 Boss），区 3 解锁 `feather`，区 6 三个解锁件作首通奖励，`6-5` 颁发《终局试车通行证》
  - [x] 敌车重调至双向求解器护栏：守区 Boss 走满装履带硬壳，普通关保证 ★2 白件不能平推
- `packages/core/src/i18n.ts`
  - [x] 新增 20 条关卡名/引导（中英各一套）、`phase2CertBadge/Title/Desc`、`unlockableRewardBanner`
- `packages/scene/src/stageDressing.ts` / `clashVfx.ts` / `clashScene.ts`
  - [x] `StageDressing.setRailEnd()`、`ClashVfx.setRailEnd()`、`clashScene.buildRail(half, end)`：`shortTrack` 时轨道床/校准线/端部缓冲块重建，接触阴影与碎屑落点跟着缩短
- `packages/ui/src/labHud.ts` / `hubHud.ts`
  - [x] 战役结果页展示《终局试车通行证》与「入库新件」；HUD 轨道条按 `railHalf` 换算（`CampaignStageHudState.railHalf`）
  - [x] 工位地图 6 区全量展开，无「Phase 2 施工中」预告位时底部行切成单列
- `src/campaign.ts`
  - [x] `clashFrameState.railHalf` 由 `liveClash.getSnapshot().rail.half` 注入，`settlement` 透传 `phase2CertifiedNow` / `unlockableAdded`
- `scripts/e2e-campaign.mjs`
  - [x] 新增 4 项工位断言（6 区 30 关、4 个环境词条徽标、区 3–6 初始锁定、dock 可滚动到最后一区）与 1 项英文 30 关标题已翻译
- 完成标志：`bash scripts/run-gate.sh typecheck && bash scripts/run-gate.sh test && bash scripts/run-gate.sh build-budget && npx vitest run packages/core/src/__tests__/campaign.balance.test.ts` 全绿 + `e2e-campaign.mjs` 70/70
- 依赖：Phase 1

---

## 7. 工作量估计

- **Phase 1（已完成）**：步骤 1（Core 规则、物理词条与 10 关双向求解器）→ 步骤 2（音频复位、场景与工位/车库 UI）→ 步骤 3（单一 App Shell 合流）→ 步骤 4（三视口 E2E 与全量回归），约 4 个开发切片。
- **Phase 2（已完成 2026-12-14）**：区 3–6 共 20 关 + 4 条环境词条中的 3 条（`redHeat` / `shortTrack` / `fastClock`，`oilFloor` 已在 Phase 1 落地）+ 求解器双护栏验证；`src/lab.ts` 与 `?lab=1` 选择**保留归档**（不退役：`e2e-lab.mjs` 198 项继续零破坏，独立于战役痛点）。约 1 个切片（含数值重调）。
- **Phase 3（已完成 2026-12-14）**：GATE-0 两段式终极冲闸战（先撞飞守门车、再红区撞穿 18 块铁门）+ 正式《0 号出厂证》+ 六灯开门口径；约 1 个切片。全图鉴满星收口（无尽过载与图鉴成就）留作后续可选打磨。

---

## 8. 第 1 轮方案评审（`triage-review`）合并与处置表

| # | 来源 | 严重度 | 位置 | 问题摘要 | 处置状态 |
|---|---|---|---|---|---|
| 1 | 设计工程师 + 红队（互证） | 打得穿 | §3.2 / §3.3 / `lab.ts` | 直接复用 `lab-01~08` 会同时引发纯 ★1 软锁、★2 白件平推、`lab-08` 升星反被推落惩罚、`feather`/`mag_thief` 投放倒挂与 `labSelection` 丢车库件 | 已验证：战役独立构建/判定、重编区 1–2 10 关、允许选星装车、加双向求解器护栏 |
| 2 | 设计工程师 + 红队（互证） | 打得穿 | §3.3 / `clash.ts` | `oilFloor` 改 `ROLL_FRICTION ×0.75` 无效且与既有 `oil_sprayer` 口径相反，且漏改 `predictImpactEnergy` | 已验证：改在 `applyGrip` 内按非 `crawler` 乘 `1 - 0.35 * terrain`，同步 `predictImpactEnergy` |
| 3 | 设计工程师 + 红队（互证） | 打得穿 | §3.2 / §3.3 | 原型件「8 选 6」实际列出 10 个来源、无槽位映射、Phase 1 集齐后无终局收口 | 已验证：锁定精确 8 来源、按序填 6 槽、Phase 1 最多 5/6 并在 2-5 发《先期试车通行证》 |
| 4 | 红队 | 打得穿 | §3.1 / §3.3 | 第 1 盏红灯要打到 1-5 Boss 才灭，前 3 分钟 GATE-0 一动不动且 1-1 废件不够升首颗 ★2 | 已验证：1-1 首通直接灭第 1 灯（① 0 号主车架）并给 `+2 废件`，3 分钟内完整闭环 |
| 5 | 红队 | 打得穿 | §3.2 | 残骸 3 选 1 + 禁重刷导致选错一次永久锁死 27 件全图鉴 | 已验证：新增 `seenBlueprints` 确定性废件熔焊补齐机制（C=2/R=3/E=4/L=6） |
| 6 | 设计工程师 | 打得穿 | §3.4 / `clashScene.ts` / `main.ts` | 切模式 `scene.dispose()` 调用 `forceContextLoss()` 永久黑屏 + 重复监听器泄漏 | 已验证：建立全局单一 App Shell + `proxyCallbacks` + `mount/unmount` 严格释放 |
| 7 | 设计工程师 | 打得穿 | §3.4 / `brawlerSynth.ts` | `musicPhase()` 单向锁死导致工位切进肉鸽 BGM 永久静音/串台 | 已验证：新增 `BrawlerSynth.resetToCueMusic()` 并在切入肉鸽时调用 |
| 8 | 设计工程师 | 坏功能 | §3.2 / `parts.ts` | 3 个解锁件 ★2→★3 零属性变化且零特技 | 已验证：步骤 1 为 3 解锁件补齐 `★3 = 1.55×`（日赛隔离零影响） |
| 9 | 设计工程师 + 红队（互证） | 坏功能 | §3.1 / `e2e-lab.mjs` | `?lab=1` 重定向会直接打断现存 198 项 `e2e-lab.mjs` | 已验证：Phase 1 保留 `?lab=1` 直达 `bootLab`，Phase 2 再议退役 |
| 10 | 设计工程师 | 坏功能 | §6 / `package.json` | `npm run test` 排除 `*.balance.test.ts`，`test:balance` 硬编码文件会静默跳过新建测试 | 已验证：步骤 1 增加 `package.json` 登记项，验收②要求跑 `run-gate.sh balance` |
| 11 | 设计工程师 | 坏功能 | §6 | 漏列 `contracts.ts`、`clashScene.ts`、`consoleDeck.ts`、`brawlerHud.ts`（且返回工位须进 `☰` 菜单防撞破 360px 顶栏） | 已验证：全部补入步骤 1–2 文件清单并写明 `☰` 菜单落点与 `initialMode` |
| 12 | 红队 + 设计工程师（互证） | 坏功能 | §3.2 / §3.3 | 肉鸽废件无上限可刷爆；日赛缺防刷字段；旧存档迁移与 `?test=1` 隔离未写死；`1-4`/`2-4` 传送带关规格空白 | 已验证：补齐日上限 4 + `lastDailyRewardDay` + 迁移/隔离规则 + 传送带关精确规格 |
| 13 | 设计工程师 + 红队 | 不阻塞 | §2.2 / §6 | `labHud.ts` 强耦合 `LabClientId`；自由移槽未明确；工业口径防货币/抽卡擦边词 | 已验证：抽 `StageBriefView`、明确支持自由放/移槽、写死禁用词清单 |

---

## 9. 待拍板的决策点（随批准一起定）

1. **路由与既有测试兼容**：默认 `/` 进统一工位；`?mode=rogue` 直达 6 轮肉鸽（`e2e-two-page.mjs` 切用此入口）；`?vs=CODE` 直达挑战对决；`?lab=1` 在 Phase 1 保持直达旧实验室确保 `e2e-lab.mjs`（198 项）零破坏。➡️ 推荐：**同意**。
2. **老玩家旧存档兼容**：检测到真实 `rig0.meta.v1`（`clears > 0 || dailyRuns > 0`）即解锁肉鸽/日赛入口并迁移对应原型件；`rig0.lab.v1` 按已通单数发一次性废件礼（上限 `+6`）但不跳过 1-1 ~ 2-5 首通拆件。➡️ 推荐：**同意**。
3. **本批批准范围**：本次请求批准并实施 **Phase 1（步骤 1–4）**；Phase 2 / Phase 3 在 Phase 1 真实验收后再分批审批。➡️ 推荐：**同意**。

---

## 10. v0.5.0 打磨批次（破闸无尽过载 + 全图鉴/满星收口）

- **破闸解锁无尽过载（1–5 阶）**：`packages/core/src/campaign.ts` 的 `syncUnlockablesToMeta` 将 `CampaignSave.gateBroken` 同步至 `MetaProgress.overload = OVERLOAD_MAX (5)`，并在 App Shell 启动与切模式时对既有破闸存档幂等补齐；`isRogueUnlocked` 覆盖破闸态。工位（`hubHud.ts`）在破闸后将 GATE-0 横幅切为无尽过载入口，并在外场耐力试车 dock 提供过载 `常规 / 1–5` 阶直选与规则预览，通过 `openRogue` / `mountRogue` 的 `initialLevel` 直开自由模式；每日质检（`mode: 'daily'`）恒走 `draftOptionsFor('daily', ...)` 返回 `{}`、`trackMod` 恒 `undefined`，零影响日赛与服务端重放契约。
- **全图鉴 / 满星收口**：新增 `stageMaxStars` 与 `campaignCollectionSummary`，精确按 27 件 `PART_IDS` 与 30 关真实可拿星槽（24 自由配装关 × 3 星 + 6 传送带试玩关 × 2 星 = 84 星）统计「已入库 n/27」「★3 满星 n/27」「30 关满星 k/30」及三项终局成就状态，落位于工位 dock 总览条与车库抽屉顶部（不增顶栏按钮，守住 360px/390px 顶栏防重叠）；地图关卡按钮同步按真实星槽渲染 2 星或 3 星。
- **工程细节微调与版本号**：`labHud.ts` 固定短标签（词条 / 试玩 / GATE-0）不收缩，窄屏（≤520px）下允许关卡简介 2 行折行并将 `.lab-goalcap` / `.lab-pop` 相对目标条锚定，确保 GATE-0 红区破门规则完整可读；版本号由 `0.4.3` 升级至 `0.5.0`。
