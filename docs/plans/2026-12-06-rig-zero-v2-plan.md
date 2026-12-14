# 《RIG-0》方案 B 主线完整实施方案（v2 Plan）：UNIT-0 怪机器工坊 × 单轨对撞 × 异步斗蛐蛐

- **创建日期**：2026-12-06
- **状态**：`approved`
- **定档**：`pipeline`（核心物理/道具/羁绊重铸 + 主入口升格 + 中英双语 + Tripo 3D 资产管线 + Cloudflare Pages Functions/KV 异步 PvP）
- **批准记录**：2026-12-06 用户批准全案（Batch 0–Batch 4，采纳全部 5 项默认推荐决策：1A 单一主入口清理旧原型 / 2 六轮+2格完整性 / 3A `pointerdown` 秒发 / 4 先离线 20 种子+`V2` 挑战码后 Batch 4 接 KV / 5 Batch 0 同步 `rig-zero/AGENTS.md`）；2026-12-06 增量补充：批准将可选 Jev System-1 智能匹配导演与记仇宿敌 AI（⚡ JEV AI）记入 v0.2（Batch 4A），v0.1（Batch 1–3）保持纯前端零外部依赖不变；2026-12-06 增量补充 #2：批准将纯前端「冠军车库收藏墙 + UNIT CODEX 点亮 + 10 枚工业质检勋章」记入 v0.1.5（Batch 3.5，位于 Batch 3 上线之后、Batch 4 之前），零后端、不影响 v0.1 发布。

## 八关进度表

| 关 | 记录摘要 |
|---|---|
| 1 定档 | `pipeline`（本文件） |
| 2 方案 | 本文件 |
| 3 方案评审 | 2026-12-06 已自动 `triage-review`（设计工程师+红队+运维三方评审首轮合入 15 条；修复验证 2 轮收敛，无新增高/中危） |
| 4 实施 | 进行中（2026-12-06 Batch 0 已落地，Batch 1 Card 1 派发中） |
| 5 代码评审+简化 | — |
| 6 本机真实路径 | — |
| 7 测试环境 | — |
| 8 收工反思 | — |

---

> **2026-12-12 补充（肉鸽冻结，转测解谜方向）**：设计者试玩 6 轮后的结论是「没有再来一局的冲动」。现有 6 轮肉鸽、每日挑战、幽灵、悬赏、超载等级的逻辑与数值**冻结不删**，新方向「碰撞实验室」（`?lab=1`）按 [2026-12-12-rig-zero-crash-lab-plan.md](2026-12-12-rig-zero-crash-lab-plan.md) 实施并试玩，以「自愿回访率」决定继续还是止损。求解器的两条实测发现：① 玩家胜局约 93% 是出界、打爆核心不到 0.1%，HUD 主打的冲击焦耳基本不决定胜负；② 赢法被单件垄断（打 Boss 时磁力窃贼占 45–70%，没有窃贼时充气锤成为新的万能件）。详见实验室方案 §1.2。

## 1. 要解决的问题

### 1.1 背景与需求依据
- 本方案基于 [2026-12-05-rig-zero-v2-candidates.md](file:///Users/whyiyhw/code/github/rig-zero/docs/plans/2026-12-05-rig-zero-v2-candidates.md) §3 方案 B 口径与 2026-12-06 用户在线真机试玩拍板：**选定方案 B（UNIT-0 怪机器组装 + 2.5D 单轨迎面对撞）作为主线方向，升格取代 v1 三滚轮原型**。
- **前置 PRD 说明**：经用户确认跳过独立 PRD 文档；产品上游口径以 `2026-12-05-rig-zero-v2-candidates.md` §3 及用户 2026-12-06 试玩指令（"方案 B 潜力更大但当前可玩性太小，需要多多益善的道具与以小博大的可能性，且游戏强制支持多语言"）为准，不再复述上游原文。

### 1.2 当前方案 B 原型（`src/proto-b/` @ `bd17db1`）的五大短板
1. **道具池过薄、复玩率低**：目前仅 6 件零件（`rocket`/`anvil`/`spring`/`magnet`/`bomb`/`duck_head`）与固定 4 槽（`front`/`top`/`back`/`core`），2 局即看穿全部组合，4 轮满槽后无法扩容或升星。
2. **胜负线性拼面板，缺乏以弱克强深度**：当前物理核（[core.ts](file:///Users/whyiyhw/code/github/rig-zero/src/proto-b/core.ts)）主要比拼「质量 × 推力 × 威力倍率」，重装高配车天然碾压轻车，缺少克制链、针对拆家、质量反噬与临界博弈。
3. **缺少多轮风险决策与轻快逆转**：单一固定对手序列缺少"常规班次 vs 越级悬赏"风险抉择，也没有战败一次后的返修针对换装机会。
4. **缺少全栈多语言（i18n）支持**：`src/proto-b/hud.ts` 与 `src/proto-b/core.ts` 混杂硬编码中文，不满足 [AGENTS.md](file:///Users/whyiyhw/code/github/rig-zero/AGENTS.md) 硬红线 #5。
5. **单体原型耦合阻挡并行与赛事交付**：`src/proto-b/scene.ts`（2,348 行）与 `src/proto-b/core.ts`（1,490 行）未按 `packages/*` 解耦；`optimize.mjs`（先量化后改 `POSITION` 且缺贴图压缩）与 `vite.config.ts`（缺 `.glb` 打包）尚无法承接真 Tripo 3D 资产与 Cloudflare Pages Functions/KV 异步玩家幽灵池。

---

## 2. 现状与约束

### 2.1 代码与部署基线（`main` @ `bd17db1` + `AGENTS.md` 硬红线 #5）
- **方案 B 现有资产**：[src/proto-b/core.ts](file:///Users/whyiyhw/code/github/rig-zero/src/proto-b/core.ts)、[scene.ts](file:///Users/whyiyhw/code/github/rig-zero/src/proto-b/scene.ts)、[audio.ts](file:///Users/whyiyhw/code/github/rig-zero/src/proto-b/audio.ts)、[hud.ts](file:///Users/whyiyhw/code/github/rig-zero/src/proto-b/hud.ts)、[main.ts](file:///Users/whyiyhw/code/github/rig-zero/src/proto-b/main.ts)、[clash.test.ts](file:///Users/whyiyhw/code/github/rig-zero/src/proto-b/__tests__/clash.test.ts)（36/36 通过）。
- **包依赖真实基线**：核查 [package-lock.json](file:///Users/whyiyhw/code/github/rig-zero/package-lock.json) 确认 `meshoptimizer@0.22.0`、`@gltf-transform/functions@4.5.1`、`sharp@0.35.6` 均已锁定在本地依赖树中；`@cloudflare/workers-types` 与 `wrangler` 未进入锁文件（保持零锁文件变更以保证 `run-gate.sh` 的 `npm ci --prefer-offline` 离线稳定）。
- **v1 与多页现状**：根目录 [index.html](file:///Users/whyiyhw/code/github/rig-zero/index.html) 与 `packages/*` 尚挂载 v1 `0-0-0` 机械校准代码；`proto-a.html` / `proto-b.html` 为原型对照入口，当前全量打包 JS gzip `202.6KB <= 500KB`。
- **发布与门禁脚本**：[scripts/deploy-cf.sh](file:///Users/whyiyhw/code/github/rig-zero/scripts/deploy-cf.sh) 已打通 `rig-zero.pages.dev`（需 unset 代理 env）；[scripts/run-gate.sh](file:///Users/whyiyhw/code/github/rig-zero/scripts/run-gate.sh) 与 [scripts/check-budget.mjs](file:///Users/whyiyhw/code/github/rig-zero/scripts/check-budget.mjs) 控制门禁。

### 2.2 不可逾越硬约束（逐条机械校验）
1. **去博彩红线**：`src/`、`packages/`、`public/`、`index.html`、`functions/`（第 3 步扫描统一跳过 `**/__tests__/**` 构造用串）严禁出现匹配 `FORBIDDEN_GAMBLING_RE` 的词汇。`functions/api/ghosts.ts` 的昵称拦截正则采用字符编码或分段拼接动态构造 `RegExp`，不在源码中明文写出违禁词。金色稀有度统一命名为 **金阶 / `legendary`（`L`）**，高风险超频统一命名 **超临界过载 / 越级悬赏**。
2. **全量包体与零外网 CDN**：`check-budget.mjs` 按 `dist/` 下**全部 JS chunks 合计 gzip `<= 500KB`** 校验（含动态 import 分包，如 `GLTFLoader` + `meshoptimizer/meshopt_decoder.module.js`）；`preload: true` GLB `<= 1.5MB`、磁盘及 manifest 全部 GLB 之和 `<= 3.0MB`（单件 `<= 95KB`、`<= 2500` 三角面）；零外部 CDN URL（第 3 步**严禁**做 `//` 去注释以免吞掉 `https://`）。
3. **纯物理核隔离**：`packages/core/src/`（非 `__tests__` 文件）严禁 import `three`、DOM 或 WebWorker API；为避免注释/文案误杀，`check-budget.mjs` 第 4 步先用原始文本拦截实际 `/(?:from|import)\s*['"]three['"]/`，再在剥离注释后的文本（对 `i18n.ts` 并额外剥离字符串字面量）中校验 `three` / `window` / `document` / `Worker` / `self.postMessage` 代码引用，同时核心非词典文件与注释中仍避免出现相关词，绝不放漏任何真依赖或 DOM 访问。
4. **交互与测试契约**：固定机位禁 `OrbitControls`；Pointer Events（含杠杆 `lever`）全量调用 `setPointerCapture` + `touch-action: none`；**任一弹窗（`UNIT CODEX`、车库/勋章、R3 底盘选择、悬赏详情、返修重选、出厂/报废证）打开或焦点位于输入框时强制锁定 `Space` 发射与画面触控**；手机竖屏 `390×844` 零横向溢出（`scrollWidth <= clientWidth`）；保留 `?test=1&seed=<int>` 及只读 `window.__RIG0_TEST__`（含 `getScreenPoints()`、`getStatus()` 与资产就绪摘要 `assets: { readyExpected, readyLoaded, failedIds }`）。
5. **多语言（i18n）硬约束**：默认中文 `zh`，界面显眼位置常驻 `EN / 中文` 实时切换（`z-index` 高于任何弹窗），支持 `?lang=zh|en` 与 `localStorage`（key `rig0.lang`）；HUD、弹窗、3D 铭牌/传送带标签、证书与图鉴全部走 `packages/core/src/i18n.ts` 纯数据词典。
6. **门禁、编译与并行约束**：
   - 根 [tsconfig.json](file:///Users/whyiyhw/code/github/rig-zero/tsconfig.json) 须补充 `"resolveJsonModule": true`，[vite.config.ts](file:///Users/whyiyhw/code/github/rig-zero/vite.config.ts) 须补充 `assetsInclude: ['**/*.glb']`；
   - Batch 1–2 在 `packages/` 新建的 v2 文件名**不得与 v1 现有文件重名**，保证全仓 `tsc --noEmit` 在每批合并后零报错；
   - 在 Batch 1 冻结 `packages/core/src/contracts.ts` 与 `manifest.json` v2 骨架，并同步将 `balance` 闸接入 `.butler/merge-gates.json`，避免 Batch 2 双卡并行时接口/资源版本脱节。

---

## 3. 方案设计

### 3.1 模块边界重构与接口前置冻结（适配 Butler `WIP=2`）
先在 **Batch 1（Card 1）** 确立纯核与跨模块共享契约，再释放 Batch 2（`Card 2A ∥ Card 2B`）零共享文件并行开发：
- `packages/core/src/`（纯 TS，零 DOM/three，与 v1 既有文件无重名）：
  - `clashTypes.ts`：24 `PartId`、6 `SlotId`（含 `ext_front`/`ext_rear`）、3 `ChassisId`、4 `SynergyId`、`StarLevel`（1|2|3）、`EnemyIntel`（Batch 3/4A 以可选字段 `aiTag?` 向后兼容扩展）、`ClashEvent`
  - `contracts.ts`：**前置冻结跨包接口**——`ManifestV2`、`TripoMeta`、`ClashSceneHandle`（含 `setLocale`、`readyAssets`、`capturePortrait(params: { loadout, chassis, stars, locale })`）、`BuildView`、`CertificateParams`（结构化参数，支持弹窗开着时动态重绘双语）、`HudController`（含 `isModalOpen(): boolean` 供 `Space` 门锁判断）、以及跨批 API DTO（`GhostRecord`、`GhostFeedResponse` 含 `source: 'kv' | 'empty' | 'unbound' | 'disabled'`、`GhostSubmitPayload`；Batch 1 冻结契约供 v0.1 消费，Batch 3/3.5/4A 以严格向后兼容的可选字段扩展 `GhostRecord.aiTag?: { provider: 'jev'; mode?: 'matchmaker' | 'nemesis'; intentKey: JevIntentKey }`、可选摘要入参 `GhostFeedContext` 与 `GhostFeedResponse.source` 增量值 `'jev'`，不破坏进行中的 Batch 1）
  - `parts.ts`：24 件零件数值规格、Lv.1–Lv.3 成长规则（含轻系升星不增重）、3 底盘及扩槽表
  - `synergy.ts`：4 大流派羁绊（按去重 `PartId` 计数 2/3 件激活）与标签反制查询
  - `clash.ts`：120Hz 确定性 2.5D 单轨对撞求解器（同帧共享 `stepChargeKinematics` 推进与预测、严格保序双车不交叉 + 双向出界判定、同归两阶段提交、借力反噬、铺油、偷件、越甲、过载）
  - `draft.ts`：6 轮赛程、R3 解锁的"常规 vs 越级悬赏"双选、加权 3 选 1、第 3 轮底盘改装、同名自动/手动叠星
  - `codec.ts`：`V2` `?vs=CODE` 18 字符编解码 + `isLegalBuildForRound(decoded, round)` 合法性校验 + 独立固化 `V1_PART_IDS` 向下兼容 6 位旧码
  - `i18n.ts`：中英双语全量词典（24 道具、4 羁绊、3 底盘、悬赏标签、UI/图鉴/证书模板）
  - `achievements.ts` *(Batch 3.5)*：纯 TS 跨局留存与成就评估纯计算（冠军车库记录归一化、`UNIT CODEX` 使用/`Lv.3` 点亮计算、10 枚工业质检勋章含 `summary.defeatedJevNemesis` 条件判定，严格零 DOM/`window`/`localStorage`）
  - `__tests__/clashV2.test.ts` & `__tests__/balance.balance.test.ts`（显式 `{ timeout: 30000 }`）& `__tests__/achievements.test.ts` *(Batch 3.5)*
- `packages/assets/`：
  - `manifest.json`（Batch 1 先落 v2 24+3+杂物骨架；Batch 4B 填充真 GLB 与实测 `tripoMeta`）
  - `scripts/optimize.mjs`（Batch 1 同步升级正确顺序：烘焙缩放归一化 → 动态减面 → `sharp` 纹理压缩 ≤256px WebP → `meshopt` 压缩 → 校验 `<=95KB` & `<=2500` 面）
  - `src/proceduralParts.ts` & `src/loader.ts`（`import.meta.glob('../glb/*.glb', { query: '?url', import: 'default' })` + `meshoptimizer/meshopt_decoder.module.js` + `preloadReady()` + 热替换）
- `packages/scene/src/`：`stageLayout.ts`、`consoleDeck.ts`、`clashVfx.ts`、`clashScene.ts`
- `packages/audio/src/`：`brawlerSynth.ts`
- `packages/ui/src/`：`locale.ts`、`brawlerHud.ts`、`codexModal.ts`、`certificateModal.ts`、`ghostClient.ts`、`garageStorage.ts` *(Batch 3.5，`localStorage` 持久化 + `?test=1` 内存隔离)*、`garageModal.ts` *(Batch 3.5，冠军车库收藏墙/勋章双页签弹窗)*
- `functions/api/ghosts.ts` + `functions/lib/jevClient.ts` + `functions/tsconfig.json` + `functions/__tests__/ghosts.test.ts`

### 3.2 首批 24 件高差异道具 + 叠星升阶 + 特化底盘扩槽

#### 3.2.1 槽位扩张、3 种特化底盘与同名叠星规则
- **基础槽位（R1–R2）**：`front`、`top`、`back`、`core`（4 槽）。
- **扩槽与 3D 防拥挤布局（R3–R6 上限 6 槽）**：新增外延扩展槽 `ext_front`（底盘前端低位斜伸架，相对 `front` 前移 `+0.48m` 下移 `-0.14m`，中心距 `0.500m`）与 `ext_rear`（底盘后端高位尾架，相对 `back` 后移 `-0.46m` 上移 `+0.26m`，中心距 `0.528m`），配合原 `top/core` 间距 `0.520m`，确保在 `390×844` 竖屏 `width=4.8m` 取景下 **6 槽相邻中心距全部 `>= 0.50m`**（对应 `~41px+`），且 `nearestSlot` 设为 `32px` 视觉半径内的 Voronoi 最近邻高亮；扩展槽通过**击败 R3–R5 越级悬赏**或**第 3 轮底盘改装**解锁（累计上限 6 槽）。
- **第 3 轮特化底盘三选一**：
  1. `standard`（标准试验底盘）：`24 kg` / `95 HP`，自带 `ext_rear`（5 槽），均衡无惩罚。
  2. `feather`（碳纤轻跃底盘）：`14 kg` / `70 HP`，**轻甲鬼手核心载体**——加速推力利用率 `+25%`、自身受地形减速降半、自带**己方端磁吸防出界缓冲**（对称判定 `car.x * car.dir < -4.2` 时所受负向冲量与硬直震荡减半，避免轻车撞重车后先自己飞出己方边界，玩家与带 `feather` 的敌车公平共享）。
  3. `crawler`（履带重压底盘）：`38 kg` / `135 HP`，解锁 `ext_front` + `ext_rear` 满 6 槽，受击击退衰减 `25%`（但**不再**彻底免疫 `oil_sprayer` 打滑或 `wedge` 挑飞，地形减速仅减轻 `40%`，保留明确弱点）。
- **同名叠星进化（解决满槽僵局 & 轻系负收益问题）**：
  - **轻点交互规则**：从传送带轻点已有同 `PartId`（且当前 `< Lv.3`）零件时，**优先叠星升级到该已有槽位**（即使全 6 槽已满也可成功合星！）；仅当手动拖拽到其他空/异零件槽位时才安装为新件或替换。
  - `Lv.2`：耐久与主动特效数值 `+35%`，3D 模型 `scale ×1.12` + 金色外描边；**质量加成按系别区分——`trickster`（轻盈鬼手）系升星零增重，其余系别仅增重 `+15%`**，确保轻系叠星绝不破坏质量差优势。
  - `Lv.3`：激活质变词条（见下表 `Lv.3 质变`），3D 底座加装双环高亮底座。

#### 3.2.2 首批 24 件道具全表（4 系 × 6 件，稀有度 `C` 白 / `R` 蓝 / `E` 紫 / `L` 金阶）

| # | `id` | 中文名 / English | 系别(默认槽) | 稀有 | 羁绊 | 质量/HP | 核心机制（含 Lv.3 质变） |
|---|---|---|---|---|---|---|---|
| 1 | `rocket` | 工业火箭 / Rocket Thruster | 推进 (`back`) | C | `thermo` | 4 / 60 | 基础高推力 `155N`；**Lv.3**：贴身首撞附带热浪灼伤敌方前件 |
| 2 | `firework` | 土制烟花簇 / Firework Pack | 推进 (`back`) | C | `thermo` | 3 / 35 | 多段脉冲加速，被毁掉落时向敌方齐射 3 发小爆竹；**Lv.3**：齐射 6 发并破盾 |
| 3 | `twin_turbo` | 双联涡扇 / Twin Turbo | 推进 (`back`) | R | `juggernaut` | 7 / 75 | 持续攀升推力（每秒 `+18%`，进共享 `stepChargeKinematics`）；**Lv.3**：叠层速率翻倍 |
| 4 | `nitro_brake` | 液氮急刹口 / Cryo Brake | 推进 (`back`) | E | `trickster` | 4 / 55 | 接触前 `0.15s` 短暂急刹减损后二次爆冲，并让高速敌车陷入 `0.5s` `overextend` 易伤硬直（保持 `p.x < e.x` 不穿模）；**Lv.3**：额外冻结敌方推进 `0.5s` |
| 5 | `gas_canister` | 失控煤气罐 / Rogue Tank | 推进 (`back`) | R | `thermo` | 6 / 30 | 高推力 `185N`，被毁/震脱后化作定额 `26 HP` 爆裂飞弹飞砸对面前件；**Lv.3**：附带小范围击退 |
| 6 | `warp_thruster` | 瞬冲脉冲喷口 / Pulse Thruster | 推进 (`back`) | L | `trickster` | 3 / 50 | 发车 `0.35s` 瞬间触发高倍前冲加速（纳入共享 `stepChargeKinematics` 保证 LED 预测 100% 准确），抢先中线主动权且不跌闭合速度；**Lv.3**：首撞自身受到的反冲减半 |
| 7 | `anvil` | 铸铁重砧 / Cast Anvil | 前械 (`front`) | C | `juggernaut` | 16 / 130 | 高重量双倍撞击力 `power=2.0`（保留被挑飞与踩油脆弱点）；**Lv.3**：耐久提至 190 且每次碰撞额外稳压重心减半眩晕 |
| 8 | `spring` | 超级弹簧锤 / Coil Ram | 前械 (`front`) | C | `toybox` | 6 / 65 | 撞击将敌方弹向空中（`vy <= 7.0` 留镜内）并触发落地二次砸击；**Lv.3**：若己方更轻，二次砸击伤害 `+55%` |
| 9 | `wedge` | 楔形铲刀 / Wedge Scoop | 前械 (`front`) | R | `trickster` | 5 / 65 | **以小博大王牌**：把比自己重的对手高高挑飞并顺势推进压迫对手右边界；**Lv.3**：挑飞击退距离 `+45%` |
| 10 | `oil_sprayer` | 机油喷洒器 / Oil Sprayer | 前械 (`front`) | R | `trickster` | 5 / 60 | 开局朝敌方半场必经区间（按 `car.dir` 镜像生成相对敌方前方 `[-0.4, +1.6]`）铺设持久 **`2.6s`** 的油区；质量 `>34kg` 的重车踩上推进力乘 `0.18` 打滑；**Lv.3**：油区被热系撞击点燃附加持续灼烧 |
| 11 | `buzzsaw` | 圆盘电锯 / Buzzsaw | 前械 (`front`) | E | `juggernaut` | 8 / 80 | 贴身接触窗口最多触发 3 段高速削锯伤害（随 `RATTLE_SEC` 正常弹开防无限粘滞），专克厚甲铁砧；**Lv.3**：锯毁敌件回复自身 `18 HP` |
| 12 | `suction_grapple` | 吸盘钩爪 / Suction Claw | 前械 (`front`) | L | `trickster` | 5 / 70 | 距 `2.6m` 发射吸盘拽拉对手前倾降速并在撞后产生同向牵引拖拽（严格维持 `p.x < e.x` 不越位）；**Lv.3**：直接顺带扯坏敌方 1 件前排配件耐久 |
| 13 | `bomb` | 爆裂核心 / Blast Core | 核心 (`core`) | C | `thermo` | 6 / 22 | 首次碰撞即引爆，范围炸飞并造成 `1.45x` 冲击；**Lv.3**：战败前尚未引爆则在核心清零同帧同归引爆（双方结算后按 `integrityRatio` 裁决） |
| 14 | `magnet` | 工业大磁铁 / Mag Clamp | 核心 (`core`) | R | `juggernaut` | 9 / 80 | 近身吸走质量 `<=12kg` 的前件吸上自己底盘增重；**Lv.3**：上限提至 `17kg`（可抓走铁砧） |
| 15 | `reflect_mirror` | 动量反射镜 / Momentum Mirror | 核心 (`core`) | E | `trickster` | 4 / 55 | **借力反杀核心**：将受击伤害的 `50%`（随 `weightRatio` 放大并封顶单次自身总件 HP `1.4倍`、标 `reflected:true` 禁二次递归反弹）反弹给施暴者，自身减伤 `30%`；**Lv.3**：反伤比例升至 `75%` |
| 16 | `mag_thief` | 磁暴偷件线圈 / Mag Thief | 核心 (`core`) | L | `trickster` | 4 / 50 | **首撞瞬间双方同帧原子结算**：从对手除 `core` 外的最高价值槽位（按 `['back','top','front','ext_front','ext_rear']`）抢走 1 件≤10kg 配件装上自己空槽（满槽时转为临时 `+90N` 推力，不抢走对手核心）；**Lv.3**：同时复制目标 1 层星级增益 |
| 17 | `microwave_core` | 微波炉过载芯 / Microwave Core | 核心 (`core`) | E | `thermo` | 7 / 75 | 随超频倍率线性升温，超过蓝区 `1.40x` 后每 `+0.1x` 附加 `10%` 护甲穿透比（直穿进底盘）；**Lv.3**：红区发射首撞附带电磁震荡减敌推 `0.5s` |
| 18 | `chrono_watch` | 老怀表滞缓核 / Chrono Watch | 核心 (`core`) | L | `toybox` | 3 / 45 | 撞击后敌方 `thrustCut` 硬直 `+50%`，己方硬直减半为 `0.5x`（非 `0`，彻底杜绝粘连帧级磨血）；**Lv.3**：在底盘归零进入 `destroyCar` 前检测保命标记，保留 `18 HP` 续命 1 次 |
| 19 | `duck_head` | 橡皮鸭头 / Rubber Duck | 玩具 (`top`) | C | `toybox` | 2 / 40 | `40%` 概率触发 `QUACK ×1.5` 暴击；**Lv.3**：暴击率升至 `65%` |
| 20 | `scream_chicken` | 尖叫橡皮鸡 / Screaming Chicken | 玩具 (`top`) | R | `toybox` | 2 / 35 | 每触发一次独立受击事件（内置 `0.25s` 冷却防电锯刷屏），全队暴击倍率在本轮 `+0.2x`（上限 `+0.8x`）；**Lv.3**：尖叫声波把对方击退 `0.35m` |
| 21 | `toaster_eject` | 烤面包机弹射座 / Toaster Pod | 玩具 (`top`) | E | `toybox` | 5 / 60 | 撞前抬升车体触发强制高位越甲：损伤路由显式跳过 `front`/`ext_front` 直击 `['top','core','back','ext_rear']`（若目标上/后无任何配件直接漏到底盘，只吃 `65%` 穿防伤害防秒杀）；**Lv.3**：喷出两片焦吐司挡掉 1 次前排伤害 |
| 22 | `inflatable_hammer` | 充气大头锤 / Boing Hammer | 玩具 (`top`) | C | `toybox` | 3 / 50 | 超轻高击退玩具，自身受反冲减小，将对方震得高抬头失衡；**Lv.3**：第 2 次命中必使敌方熄火 `0.45s` |
| 23 | `mini_welder` | 迷你焊枪臂 / Mini Welder | 玩具 (`top`) | R | `juggernaut` | 7 / 75 | 每秒自动修复底盘与前件耐久并附带少量减伤护盾；**Lv.3**：开局焊接 1 层铁皮抵消首撞 `35%` 伤害 |
| 24 | `crown_beacon` | 零号王冠灯塔 / Crown Beacon | 玩具 (`top`) | L | `toybox` | 4 / 65 | 放大全车触发概率 `+18%`，出厂证照片自带金色皇冠光晕；**Lv.3**：全槽配件耐久与推力 `+20%` |

*(多推进器规则统一：多个推进系部件同装时，保持主推全额 + 额外推进器 `0.6x` 共享燃油管路衰减规则。)*

### 3.3 四大流派羁绊与克制循环
同场底盘存在 **不同 ID** 的同标签零件（`2件小成 / 3件质变`）即激活，全部设置确定数值上限防畸形溢出：
1. **`trickster`（轻盈鬼手）**：2 件使 `weightRatio` 挑飞/反弹门槛降低且偷件/铺油效果 `+25%`；3 件触发**轻巧反制：己方总质量低于对手时，每少 1kg 获 `+1%` 减伤（硬封顶 `30%`）与 `+1.2%` 挑飞动能（硬封顶 `+35%`）**。
2. **`juggernaut`（重装压路机）**：2 件底盘与前件护甲 `+22%`；3 件触发**钢铁厚甲：普通击退与地形减速衰减 `50%`（保留半幅效果，依旧被 `wedge` 挑飞与 `oil_sprayer` 重车打滑显著压制）**。
3. **`thermo`（热力学灾难）**：2 件爆破/灼烧伤害 `+30%`；3 件触发**热裂散射：己方零件被震脱或击碎时，向敌方射出固定 `18 HP` 灼热碎片弹（而非直接免费引爆完整核弹，仍保留损失关键高星部件的真实博弈成本）**。
4. **`toybox`（荒诞玩具箱）**：2 件全局暴击概率 `+15%`；3 件触发**喜剧连锁：每次暴击令敌方进入 `0.3s` 失衡打滑并叠一层 `+10%` 冲击增伤**。

**闭环克制关系**：`juggernaut`（高血正面压制） → 被 `trickster`（`wedge` 挑飞 + `oil_sprayer` 打滑 + `mag_thief` 抢件）克制 → `trickster`（轻甲薄皮 + 反伤封顶）被 `thermo` / `toybox`（范围爆裂破片 + `toaster_eject` 高位直穿）打穿 → `thermo` 高热自损缺防反易被重装正面碾碎或被防反换掉。

### 3.4 四种「以小博大 / 以弱克强」确定性物理与数值契约
全部物理规则写入纯 TS 核 `packages/core/src/clash.ts` 并经 `stepChargeKinematics` 共享给 LED 预测板：
1. **质量反噬系数（借力打力）**：
   - `weightRatio = clamp(enemy.mass / Math.max(12, player.mass), 1.0, 2.6)`。
   - 装配 `wedge`、`spring`、`reflect_mirror` 时，挑飞速度分量（上限 `vy <= 7.0 m/s`）、反伤与敌方击退按 `weightRatio` 放大；搭配 `feather` 左端防出界缓冲制动，与双侧出界检查 `Math.abs(car.x) > TRACK_HALF`（`0.25s` 内双出界走 `integrityRatio` 判定），彻底避免轻车反把自己弹下左端。
2. **精准拆家与绕甲**：
   - 严格保持 1D 轴向 `p.x < e.x`（禁止闪现/钩爪穿越换边）；
   - `toaster_eject` 高位路由直击 `['top','core','back','ext_rear']`；`mag_thief` 首撞同帧快照对称结算；`oil_sprayer` 镜像铺在敌方半场持续 `2.6s`。
3. **三档过载 + 干脆拉杆发车**：
   - 过载旋钮升级为 **`1.00x – 2.55x`**（步进 `0.05x`，严格 **`32` 档 `0..31`**，完美容纳进 1 位 `CODE_ALPHABET`）：
     - 蓝区 `1.00x – 1.40x`：0% 震脱；
     - 黄区 `1.45x – 2.00x`：`4% – 24%` 震脱；
     - **超临界红区 `2.05x – 2.55x`**：`28% – 52%` 震脱并附加 **`1.3x -> 2.1x` 穿甲比**（直接将部分撞击伤害穿过前件直击底盘）。
   - **拉杆交互默认极简爽脆（决策点 #3 优先方案甲）**：维持 `pointerdown` **瞬间零延迟发射**（与 R1 零文字引导完全统一，不加易误触窄窗 QTE，LED 预测值 100% 等同真实首撞）；第 8 章仍列出方案乙（无死区 `>= 450ms` 二段长按超燃，R1 禁用且采用 `performance.now()`）供最终确认。
4. **越级踢馆悬赏（R3 起开启）**：
   - R2 专注解锁 3 选 1 与超频旋钮不叠悬赏；**第 3–5 轮**推出「常规班次 vs 越级悬赏 `BOUNTY`」情报双选（手机端默认顶部单行胶囊，点开看敌方纯图标与 2 字弱点徽标如 `怕油/怕铲`），击败悬赏必掉紫/金高阶 3 选 1 + 解锁 1 个扩展槽。

### 3.5 6 轮紧凑节奏与返修容错（严控单局 3.5–4.5 分钟）
- **单局收敛为 6 轮**，并调整视觉结算节拍常数（`SETTLE_TICKS: 150 -> 75` 约 `0.6s`，`ROUND_CLEAR_MS: 1500 -> 950ms`）：
  - **R1**：零文字 15 秒引导，单火箭一杆轰碎 18 块带眼杂物墙；
  - **R2**：传送带 3 选 1 + 超频旋钮解锁（单目标轻松练手）；
  - **R3**：底盘三选一改装（`standard` / `feather` / `crawler`）+ 开启常规/越级悬赏双选；
  - **R4–R5**：高阶部件、同名叠星 Lv.2/Lv.3 质变与 6 槽扩满；
  - **R6**：终局 Boss `@UNIT_00_PRIME` 或通过 `?vs=CODE` 传入的挑战对手。
- **2 格完整性返修重战（无白嫖刷件漏洞）**：玩家初始 2 格完整性（全 6 轮包括 R6 均生效）。落败 1 次扣 1 格完整性，提示败因并**免费允许“重洗当前传送带（1 次替换机会）或自由调整已有零件位置/超频档位”立刻复仇重战，不白送额外净零件数量**；仅当 **2 格完整性耗尽**才触发结束出具《报废证》，6 轮通关出具《出厂证》。HUD 轮次圆点改为记录每轮状态数组（不再误读 `wins`）。
  - **2026-12-11 补充（修「升星后战败无法降级」）**：落败后本轮**不结算**，本轮所选零件在返修台仍可「卸下重选」（升星退回原星级、新装件卸掉，传送带回来）。卸下即离开返修台（计为一次重战，未用的重洗作废，卡片上明示「想重洗请先重洗」），必须从同一传送带重选才能发车；被返修替换掉的本轮零件、以及第 1 轮单选项起手件不可在返修台卸下。卸一选一，**仍不白送净零件**。服务端每日回放 `draftAllows` 同步承认这条路径（本轮起始配装 + 至多一次「返修台上在车零件」的替换 + 重选本轮传送带；悬赏轮两条带两种顺序，含「替掉一件、重选另一件」）。

### 3.6 `V2` `?vs=CODE` 挑战码（18 字符严格对齐 + v1 兼容）
- **格式**：前缀 `V2`（2 字符）+ `底盘(1字符，0..2)` + `6槽×(零件索引0..24 1字符 + 星级0..2 1字符 = 12字符)` + `过载索引(1字符，0..31对应1.00x–2.55x)` + `校验和(2字符)` = **18 字符**（全程使用 `32` 字符 `CODE_ALPHABET`，绝不越界 `undefined`）。
- **向下兼容**：`decodeVsCode` 先识别 `V2` 18 位；若为 6 位无前缀字串，走独立的 `V1_PART_IDS = ['rocket','anvil','spring','magnet','bomb','duck_head']` 映射，自动升级为 `standard` 底盘 Lv.1。

### 3.7 全栈中英双语（i18n）规范
- `packages/core/src/i18n.ts` + `packages/ui/src/locale.ts` 实现默认中文 `zh`、`?lang=zh|en`、`localStorage('rig0.lang')` 与右上角常驻 `EN / 中文` 按钮（`.pb-util-row` `z-index` 高于全部弹窗）。
- 切换语言即时通知 `ClashSceneHandle.setLocale(locale)` 与 HUD 重绘：**3D 龙门架铭牌、传送带标签、悬浮飘字前缀、DOM 羁绊/悬赏胶囊、CODEX 弹窗与开着的《出厂证/报废证》（基于 `CertificateParams` 动态生成型号名与原因）**全部同步刷新。`.pb-banner` 允许折行且设 `max-width: 94vw`，所有弹窗 `.pb-modal` 改 `align-items: flex-start` + 内容区 `margin: auto` 防小屏裁头；任意弹窗打开期间或输入框聚焦时锁定 `Space` 发射快捷键。

### 3.8 Tripo 3D 资产管线与 `UNIT CODEX` 诚实证据闭环
- **修复 `optimize.mjs` 量化破坏与纹理压缩**：重写 [packages/assets/scripts/optimize.mjs](file:///Users/whyiyhw/code/github/rig-zero/packages/assets/scripts/optimize.mjs) 管道顺序：
  1. `flatten()` 烘焙节点层级矩阵 + `dedup()` + `weld()`；
  2. 几何归中贴齐 `attachOrigin`（`bottom_center` / `top_mount` / `back_mount` / `center`）与朝向统一 `+X` 放缩至 `targetExtent`；
  3. 按 `manifest.budgets.maxTrisPerModel`（`2500`）动态计算目标 `ratio` 执行 `simplify`；
  4. 调用 `textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [256, 256] })`（超过 `95KB` 上限触发标量简化与报错提示）；
  5. **最后**才执行 `meshopt({ encoder: MeshoptEncoder, level: 'medium' })`（之后不再修改 `POSITION`），并回写实际 `tris` 与 `sizeBytes` 至 `manifest.json`。
- **Vite 打包与同版解码对齐**：`loader.ts` 使用 `import.meta.glob('../glb/*.glb', { query: '?url', import: 'default' })` 让 Vite 将所有已生成 GLB 正式打进 `dist/assets/`，并使用同版本 **`meshoptimizer/meshopt_decoder.module.js`（0.22.0）**；对加载 PBR 贴图的 Tripo 模型在**主 `scene` 与 `capturePortrait` 独立离屏 `stage` 均附加轻量 `RoomEnvironment` `envMap`**避免发黑；提供 `preloadReady()` 与场景热替换钩子，防止 `capturePortrait` 拍到旧白模。
- **诚实分层与预算核算**：Batch 4B 优先替换 **12–16 件核心高露脸零件 + 3 底盘 + 杂物墙（每件 `<= 90KB`，`preload` 底盘+火箭+杂物 `<= 400KB << 1.5MB`，全部磁盘 GLB `<= 2.4MB << 3.0MB`）**。`UNIT CODEX` 如实展示 `assetOrigin: 'tripo' | 'procedural'` 标签——**只为真实存在的 Tripo GLB 展示 Prompt / 模型版本 / 三角面数 / 生成耗时，程序化潮玩部件如实标为 `Procedural Toy Geometry`，绝不造假 metadata**。

### 3.8.1 v0.1.5 跨局留存：冠军车库收藏墙 + 图鉴点亮 + 工业质检勋章（Batch 3.5，纯前端）
在 **v0.1（Batch 3）上线之后、v0.2（Batch 4）之前**，通过纯前端增强小包补齐跨局收集感与玩法引导（零后端接口、零新依赖、不阻塞 v0.1 发布）：
1. **冠军车库 / 出厂档案柜（Trophy Wall / Garage）**：
   - 玩家赢通 6 轮后自动收录进本地档案（FIFO 上限 12 辆），`localStorage` 键 `rig0.garage.v1` 仅保存轻量化 JSON（`v: 1`、18 位 `V2` `vsCode`、型号、底盘、主羁绊、剩余护盾、时间戳，总量 `< 4KB`），**严禁在 `localStorage` 中存入任何 base64 截图**；
   - 打开「车库 / 勋章」弹窗时不批量离屏渲染 12 台车，仅在玩家点击某辆收藏车时**单次按需调用 `capturePortrait` 现场拍摄 3D 定妆照**（防移动端内存/帧率卡顿），并支持重看《出厂证》、一键复制 `?vs=CODE` 与**「一键设为靶车自测」**（直接复用 `?vs=CODE` 本地靶车挑战流程）。
2. **`UNIT CODEX` 图鉴点亮进度**：
   - `rig0.codex.v1` 持久化记录 `usedPartIds`（`X/24` 已装车使用）与 `goldStarPartIds`（`Y/24` 合出过 `Lv.3` 质变，卡片展示镀金边）；
   - 未曾用过的零件轻灰标注「未入库 / Unlogged」，**仍保持随时可点开查全部参数与诚实来源（`Tripo GLB` / `Procedural`）**，绝不藏锁阻断构筑学习。
3. **工业质检勋章（10 枚跨局成就）**：
   - `rig0.achievements.v1` 持久存储已解锁勋章集合，全部 10 枚 ID 与条件由纯函数统一判定：
     - `david_stone`（大卫之石）：己方总质量比对手轻 `>= 15 kg` 反杀获胜；
     - `supercritical_miracle`（超临界奇迹）：红区过载 `>= 2.05x` 且零零件震脱获胜；
     - `flawless_factory`（零损出厂）：满 `2` 格完整性护盾一局通关；
     - `star_craftsman`（金星工匠）：单局合出任意 `Lv.3` 质变零件；
     - `bounty_hunter`（悬赏猎人）：单局击败 `>= 2` 个越级悬赏目标；
     - `master_trickster` / `master_juggernaut` / `master_thermo` / `master_toybox`（四大流派制霸）：分别以对应流派激活 3 件羁绊通关 6 轮；
     - `anti_predict_master`（反预判大师，**v0.1.5 标 `v0.2` 预告且不阻塞 v0.1.5 `9/9` 全清统计**）：击败 `⚡ JEV 宿敌`（Batch 4A 上线后凭可选 `aiTag?.provider === 'jev' && aiTag?.mode === 'nemesis'` 自动联动解锁）。
   - 解锁瞬间仅在屏幕顶部/角落弹出轻量非阻塞双语 Toast（`pointer-events: none`，不中断物理或手势）。
4. **隔离与健壮性硬契约**：
   - 全部判定与归一化纯计算放入 `packages/core/src/achievements.ts`，严格零 DOM / 浏览器存储 API 引用（守住 `AGENTS.md` L6 与 `check-budget.mjs` 第 4 步）；
   - 浏览器持久化封装在 `packages/ui/src/garageStorage.ts`，读写全包 `try/catch`（隐私模式/配额异常静默降级）并通过 `decodeVsCode` 校验入库/读取的 `vsCode` 合法性；**`?test=1` 模式下强制切为纯内存空库，绝不读写浏览器 `localStorage`**，防止污染 Playwright 确定性测试。
5. **交互与全量双语硬契约**：
   - 车库/勋章弹窗纳入 `hud.isModalOpen()` 统一门锁，打开期间严格锁定 `Space` 发射；`.pb-modal` 沿用 `align-items: flex-start` 且满足手机 `390×844` 零横向溢出（`scrollWidth <= clientWidth`）；
   - 车库按钮/列表、图鉴进度标签、10 枚勋章标题与条件说明、解锁 Toast **全部进入 `packages/core/src/i18n.ts` 双语词典**，支持打开弹窗时点击右上角 `EN / 中文` 实时无刷新重绘。

### 3.9 异步玩家对抗后端（Cloudflare Pages Functions + KV）
- **端点契约（`functions/api/ghosts.ts`）**：
  - 熔断开关环境变量 **`GHOSTS_MODE = 'on' | 'readonly' | 'off'`**（默认 `'on'`；Dashboard 秒切无需发版）。
  - `GET /api/ghosts?round=2..6&limit=6`：按轮次分片读取 `bucket:r{N}:s{0..3}` 之一。返回明确携带 `source: 'kv' | 'empty' | 'unbound' | 'disabled' | 'jev'`（HTTP 200；v0.1 仅启用 `'kv' | 'empty'`，Batch 4A 启用 Jev 时放行 `'jev'`）。`?test=1` 模式跳过 Jev 与 KV 双方、前端不请求 `/api/ghosts` 直走确定性本地 20 种子库（该 20 种子单源置 `packages/core/src/` 供 `packages/ui` 与 `functions/` 共享，守住 `functions/` 仅导入 `packages/core/` 的约束）；非 `?test=1` 且 `res.ok && content-type.includes('application/json') && (source === 'kv' || source === 'jev') && ghosts.length > 0` 时采用云端列表，前端超时放宽至 **`900ms`**（为服务端 Jev `320ms` 超时后回退 KV 留足余量），其余异常/超时/空池均无声退回本地 20 种子库。
  - `POST /api/ghosts`：
    1. 限单包 `<= 1KB`；使用 Edge **`caches.default`** 按 `CF-Connecting-IP` 做 `Cache-Control: max-age=15` 边缘限频（**零 KV 写消耗，且避开 KV `expirationTtl >= 60` 报错限制**）；
    2. 校验 `decodeVsCode(vsCode)` + **`isLegalBuildForRound(decoded, round)`**（核对第 `round` 轮合法槽位数/总星级/底盘解锁阶段，拦截 `R2` 全 6 槽金阶毒包）+ 昵称仅留安全字符截断至 `16` 字并用**动态构造的合规过滤正则（源码无明文违禁词）**拦截；
    3. 按客户端单局最多上报 1 次（如局末同时提交其最后通过轮次与终局记录）写入对应分片 `bucket:r{N}:s{rand(0..3)}`（保留最近 60 条，`expirationTtl: 2592000`），`KV.put` 包裹 `try/catch` 防止超免费日写配额时抛 500；
    4. 新建 `functions/tsconfig.json`（不继承 DOM lib，配置 `"lib": ["ES2022", "WebWorker"]`、`moduleResolution: "bundler"`、`noEmit: true`，内联最小 `KVNamespace`/`PagesFunction`/`CacheStorage.default` 接口、无 `.ts` 后缀相对导入 `../../packages/core/src/codec`，并保证 `codec.ts`/`parts.ts` 内部全用 `./` 相对路径），并在 `npm run typecheck` 及 `deploy-cf.sh` 串联静态校验与**显式带 `env -u ...PROXY...` + `--noproxy '*'` 的 `/api/ghosts?round=2` 探针**（Batch 4 部署后验证 `source !== 'unbound'`）。

#### 3.9.1 可选智能匹配导演与记仇宿敌 AI（Jev System-1，Batch 4A）
1. **密钥隔离、双层熔断与日志脱敏**：仅在 Cloudflare Pages Functions 服务端通过 Secret `JEV_API_KEY` + 环境变量 `JEV_MODE = 'on' | 'matchmaker_only' | 'off'` + 可选 `JEV_API_URL`（Batch 4A 开工时按当时 TypeSafe Jev 官方 API 文档核准请求体 Schema）启用；Key 绝不进前端。**`?test=1` 跳过 Jev 与 KV 双方、前端不请求服务端直接走确定性本地 20 种子库**；仅在非 `?test=1` 模式下，当 `JEV_API_KEY` 未配置、`JEV_MODE=off`、单次请求 `AbortSignal.timeout(320)` 超时（为前端 `900ms` 超时前顺畅回退 KV 留足余量）或接口异常时，**零报错静默退化**回常规 KV 鬼魂池 → `packages/core/src/` 本地 20 种子库。错误/降级路径仅记录脱敏原因枚举（`timeout | http_error | illegal_build | disabled`），严禁将 `JEV_API_KEY`、`Authorization`、`env` 或上游原始响应体打印到日志或透传进客户端 JSON。
2. **先亮牌、不偷看与优先级铁律**：**R6 存在合法 `?vs=CODE` 时具有最高优先级，直接匹配挑战码对手并跳过 Jev Matchmaker / Nemesis**；其余常规/悬赏波次，前端在 `GET /api/ghosts` 中可选透传极简脱敏历史摘要（仅前几轮已结算底盘、主导羁绊、超频倾向与当前剩余完整性盾数，**严禁传本轮未锁配装**），保证玩家永远先看清对手再改装反制。
3. **双玩法模式与单源种子 / 防 N+1 外呼**：
   - **智能匹配导演（Smart Matchmaker，R2–R6）**：服务端从 KV 分片桶 + **`packages/core/src/` 单源 20 种子池**（严禁 `functions/` 导入 `packages/ui/`）取出合法候选，**优先使用 1 次批量 HTTP 请求调用 Jev `Score`**（若上游接口仅支持单项则硬限预筛候选 `<= 4` 个，严禁循环 N+1 外呼触撞 CF Workers 6 并发出站限制），挑出「纸面战力略高于玩家、但留有以弱克强破局点、且贴合当前剩余盾数紧张度」的对局。
   - **记仇宿敌 AI（`⚡ JEV NEMESIS`，R4 / R6 且无 `?vs=CODE`）**：在玩家本轮改装开始**之前**，由 Jev 依据玩家前几轮暴露套路从当轮预设合法模板/候选中以单次 `Choice` 构造 1 台针对性对手车（严禁逐槽位/逐件循环外呼）；产出必须通过纯核 `isLegalBuildForRound(decoded, round)` 硬校验，不合格即丢弃并回退 KV/种子。
4. **全量双语可感知呈现（零聊天弹窗，符合硬红线 #5）**：仅通过可选字段 `GhostRecord.aiTag`（`{ provider: 'jev'; mode?: 'matchmaker' | 'nemesis'; intentKey: 'anti_heavy' | 'anti_trickster' | 'anti_overclock' | 'anti_toybox' | 'balanced_rival' }`）在对手名牌旁渲染紧凑徽标与极简 4 字战术意图标签（如 `针对重甲` / `Anti-Heavy`）；**`⚡ JEV AI`、`⚡ JEV 宿敌 / ⚡ JEV NEMESIS` 徽标文案与 5 个 `intentKey` 全部纳入 `packages/core/src/i18n.ts` 双语词典**，严禁在 `brawlerHud.ts` 硬编码单语字符串。
5. **零新依赖与零 GET 写 KV 控本防刷**：`functions/lib/jevClient.ts` 仅用 Workers 原生 `fetch` + `AbortSignal.timeout(320)`，不改 `package-lock.json`；**严禁在 `GET /api/ghosts` 中触发 `KV.put`（守住免费层 `1k writes/day` 给 `POST`）**——改用 Edge `caches.default` 对 `(round, summaryBucket)` 做 `30–60s` 响应缓存与按 `CF-Connecting-IP` 限频（零 KV 写消耗），全局日调用预算硬上限交由 Jev 侧 Key 配额限制与 Dashboard `JEV_MODE=off` 熔断兜底。

### 3.10 已知取舍
1. **沿用纯 TS 2.5D 单轨物理核不引入 Rapier WASM**：确保全包 JS gzip 保持在 `~220KB << 500KB` 红线内。
2. **手机端悬赏卡默认单行胶囊，第 3 轮起开放双目标选择**：牺牲首两轮对峙选择换取 0–120 秒极简学习曲线与充足 3D 车体拖拽操作区。
3. **CF KV 分片桶仅单向采样不加外部锁**：4 分片桶 + 单局最多 1 次上报把免费层 `1k writes/day` 撑到高安全余量；偶发覆盖对娱乐异步幽灵池无影响。
4. **`UNIT CODEX` 诚实区分 `Tripo GLB` 与 `Procedural`**：待 Probe A 与核心 12–16 件模型打磨完成后逐批切正。

---

## 4. 不做什么

1. **不做 WebSocket / Durable Objects 实时匹配对战**。
2. **不做窄窗按键蓄力 QTE（除非第 8 章明确选保留无失败死区蓄力方案乙）**。
3. **不保留旧 v1 三滚轮 `0-0-0` 玩法与 `proto-a` 冗余入口（第 8 章 #1 批准后在 Batch 3 收口清理）**。
4. **不做账号登录、氪金、外部 CDN 拉取或虚假 Tripo 图鉴信息**。

---

## 5. 验收标准

### ① 代码实现与物理/数值核心
- [ ] `env -i HOME="$HOME" PATH="/usr/bin:/bin:/opt/homebrew/bin" bash scripts/run-gate.sh typecheck` 退出码 `0`（含 `src/`、`packages/` 与 `functions/`）。
- [ ] `env -i HOME="$HOME" PATH="/usr/bin:/bin:/opt/homebrew/bin" bash scripts/run-gate.sh test` 全量通过，`packages/core` 单测 `>= 85` 用例，覆盖 24 道具（含 Lv.3）、4 羁绊（含 `trickster` 上限）、3 底盘 6 槽、同帧 `mag_thief`、双向出界与同归判定、`V2` 18 字符（`1.00x–2.55x` 全边界）+ `v1` 独立表兼容、`isLegalBuildForRound`、`i18n` 完整键核对。
- [ ] `env -i HOME="$HOME" PATH="/usr/bin:/bin:/opt/homebrew/bin" bash scripts/run-gate.sh balance`（10,000 局探针）通过（无死锁/`NaN`、克制轻量配装对重装胜率 `>= 30%`、单局平均预估时长在 `3.5–4.5m` 且 `.butler/merge-gates.json` 已接入 `balance`）。

### ② 包体与合规预算
- [ ] `env -i HOME="$HOME" PATH="/usr/bin:/bin:/opt/homebrew/bin" bash scripts/run-gate.sh build-budget` 退出码 `0`：全量 chunks JS gzip `<= 500KB`、`preload` GLB `<= 1.5MB`、全量磁盘/manifest GLB（含孤儿校验）`<= 3.0MB`、零违禁词（含 `functions/` 扫描）、零外网 CDN、`packages/core` 零渲染/DOM 引用。

### ③ 接口对齐与端到端真机路径（Playwright 无头 Chrome + Functions 检查）
- [ ] Desktop `1280×800` 与 Mobile `390×844` 访 `?test=1&seed=42` 均 `0 console.error`、`0 pageerror`、`touchAction === 'none'`、`scrollWidth <= clientWidth`、`assets.failedIds.length === 0`：
  - R1 零文字破墙 → R2 单目标配装超频 → R3 底盘选择 + 悬赏切换 → 轻点同 ID 自动叠星 → R6 结算；
  - 顶部 `EN / 中文` 按钮在主屏、打开弹窗与《出厂证/报废证》态均可实时无刷新重绘，含 `?lang=en` 初始化；**打开 `UNIT CODEX`、底盘改装或《出厂证》等任一弹窗期间按 `Space` 不得触发发射**；
  - 《出厂证》含 3D 定妆照与 `V2` `?vs=CODE`，新开带该 `?vs=` 参数页能正确加载作为 R6 对手；`UNIT CODEX` 诚实区分 `Tripo GLB` 与 `Procedural`。
- [ ] `functions/__tests__/ghosts.test.ts` + `wrangler pages functions build` 校验通过（合法 `POST` 写入、`round=2` 越界毒包返回 `400`、`GHOSTS_MODE=off` 熔断、断网/HTML 响应无报错无缝回退种子库），并含 `jevClient` mock 单测（无 `JEV_API_KEY` 静默降级、`320ms` 服务端超时降级回 KV 且不触发前端 `900ms` 中断、`JEV_MODE=off` 熔断、`?test=1` 跳过 Jev/KV、R6 存在合法 `?vs=CODE` 时跳过 Jev、Jev 返回非法配装被 `isLegalBuildForRound` 拦截回退、日志/响应零 Secret 或上游 body 泄露、`aiTag` 徽标与 `intentKey` 全入 `i18n` 双语键核对、零 `GET` 触发 `KV.put`）。
- [ ] **v0.1.5（Batch 3.5）验收**：`achievements.test.ts` 覆盖 10 枚勋章条件（含 `summary.defeatedJevNemesis`）与图鉴/车库 FIFO 归一化；`garageStorage` 单测覆盖隐私模式/脏 JSON 降级（零 base64 落盘）与 `?test=1` 内存隔离；Playwright 验证「6 轮通关入库 → 勋章 Toast/解锁 → 点开收藏车按需拍 3D 定妆照与 `?vs=CODE` 一键设为靶车 → 弹窗打开按 `Space` 不发射 → `EN / 中文` 实时重绘弹窗 → `390×844` 零溢宽」。

### ④ 文档同步与边界清理
- [ ] Batch 3 清理前已打保护 tag 并添加 `public/_redirects`，`manifest.json` 无旧 v1 ID 残留（已在 Batch 1 替换），源码与 `index.html` 零旧符号悬挂。
- [x] `rig-zero/AGENTS.md` 目录契约与硬红线口令已按第 8 章及补充授权全量同步更新。

### ⑤ 归档条
- [ ] 本 plan 状态字段改 `done`（须八关进度表第 5、6、8 关均已有实际验证记录后勾选）。

---

## 6. 任务拆解（文件级 Change-Point 清单与 Butler 并行编排）

### Batch 0 / 前置同步（随用户批准本方案立即落地，先于 Batch 1 派卡）
- [rig-zero/AGENTS.md](file:///Users/whyiyhw/code/github/rig-zero/AGENTS.md)、[tsconfig.json](file:///Users/whyiyhw/code/github/rig-zero/tsconfig.json)、[vite.config.ts](file:///Users/whyiyhw/code/github/rig-zero/vite.config.ts)、[src/vite-env.d.ts](file:///Users/whyiyhw/code/github/rig-zero/src/vite-env.d.ts)
  - [x] 已按第 8 章 #5 同步 `rig-zero/AGENTS.md` 既有提案条目并保留硬红线 #5。
  - [x] `tsconfig.json` 补 `"resolveJsonModule": true`；`vite.config.ts` 补 `assetsInclude: ['**/*.glb']`；新增 `src/vite-env.d.ts`。
- [scripts/run-gate.sh](file:///Users/whyiyhw/code/github/rig-zero/scripts/run-gate.sh)、[scripts/deploy-cf.sh](file:///Users/whyiyhw/code/github/rig-zero/scripts/deploy-cf.sh)、[scripts/check-budget.mjs](file:///Users/whyiyhw/code/github/rig-zero/scripts/check-budget.mjs)
  - [x] `run-gate.sh` 与 `deploy-cf.sh` `source nvm.sh` 前后加 `set +u`/`set -u`，更新 `run-gate.sh` L67 文案、补齐 Homebrew PATH 检测与 `wrangler@^4` 版本校验；
  - [x] `check-budget.mjs` 补齐 `functions/` + 全扩展名 + 根 `.html` 扫描（跳过测试目录且不剥离 `//`）、第 4 步改用 TS Lexer/AST 精准防 `'three/...'` 绕过与 `${...}` 逃逸、规范化 `glb/` 孤儿路径校验 `tripoMeta.tris` 与 80% 预警。

---

### Batch 1 · Card 1：Pure Core + 前置接口冻结 + v2 Manifest/Optimize 升级 + 10k 平衡探针（独占 `packages/core/src/**`、`packages/assets/manifest.json`、`packages/assets/scripts/optimize.mjs`、`.butler/merge-gates.json`）
- [packages/core/src/clashTypes.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/clashTypes.ts) *(new)* & [packages/core/src/contracts.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/contracts.ts) *(new)*
  - [ ] 定义 24 零件/6 槽/3 底盘/4 羁绊类型及**冻结供 Batch 2A/2B 并行消费的 `ManifestV2` / `ClashSceneHandle` / `HudController` / `CertificateParams` 接口**。
- [packages/core/src/parts.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/parts.ts) *(new)* & [synergy.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/synergy.ts) *(new)* & [draft.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/draft.ts) *(new)*
  - [ ] 24 零件参数 + Lv.1–Lv.3 规则（轻系零增重）、3 底盘、2/3 羁绊硬上限、6 轮赛程（R3 起悬赏+底盘选择）与 2 格返修无刷件逻辑。
- [packages/core/src/clash.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/clash.ts) *(new)*
  - [ ] `stepChargeKinematics` 共享推进、保序防穿模 `p.x < e.x`、双向出界、`0.25s` 同归 `integrityRatio`、`weightRatio` 反噬+`feather` 左端缓冲、同帧原子偷件、镜像铺油、`toaster_eject` 高位越甲、`chrono_watch` `0.5x` 硬直与破坏前保命。
- [packages/core/src/codec.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/codec.ts) *(new)* & [i18n.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/i18n.ts) *(new)*
  - [ ] `V2` 18 字符（`1.00x–2.55x` 32 档）编解码 + `isLegalBuildForRound` + 独立 `V1_PART_IDS` 兼容表；全量 `zh`/`en` 字典。
- [packages/core/src/__tests__/clashV2.test.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/__tests__/clashV2.test.ts) *(new)* & [balance.balance.test.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/__tests__/balance.balance.test.ts) *(new)* & [index.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/index.ts)
  - [ ] `>= 85` 单测 + 10,000 局探针（显式 `30000ms` 超时）；更新 `index.ts` 保留 v1 同时导出 v2；`.butler/merge-gates.json` 接入 `balance`。
- [packages/assets/manifest.json](file:///Users/whyiyhw/code/github/rig-zero/packages/assets/manifest.json) & [packages/assets/scripts/optimize.mjs](file:///Users/whyiyhw/code/github/rig-zero/packages/assets/scripts/optimize.mjs)
  - [ ] `manifest.json` 删去旧 14 条 v1 占位并升级 `version: 2`（24 零件 + 3 底盘 + 杂物）骨架；`optimize.mjs` 重写烘焙归一化 + 动态减面 + `sharp` 256px WebP 压缩 + 尾置 `meshopt()`。
- **验收双层标注**：
  - `{车道可跑:静态审计 packages/core 无 three/DOM 引用、i18n 键值对齐、codec 与 physics 不变量代码复核}`
  - `{not-in-lane:merge-gate 四闸 typecheck/test/balance/build-budget|why:只读验证车道禁用 run-gate 写缓存与 npm|merge:合并前主会话本地连跑四闸}`
- **依赖**：Batch 0 完成。

---

### Batch 2（`WIP=2` 并行双卡，目录完全互斥，共同实现 Card 1 冻结的 `contracts.ts`）
#### Card 2A：3D 潮玩模型 + GLB Loader + 2.5D 舞台与 VFX + 合成器（独占 `packages/assets/src/**`、`packages/scene/src/**`、`packages/audio/src/**`）
- [packages/assets/src/proceduralParts.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/assets/src/proceduralParts.ts) *(new)* & [loader.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/assets/src/loader.ts) *(new)*
  - [ ] 24 件辨识度潮玩几何（含 Lv.2 金框/Lv.3 双环）与 3 底盘 6 槽模型；`loader.ts` 用 `import.meta.glob` + `meshoptimizer/meshopt_decoder.module.js` + `RoomEnvironment` PBR 保护（主舞台 + `capturePortrait` 离屏舞台）+ `preloadReady()` + `assets` 就绪计数；`capturePortrait` 按 `contracts.ts` 接收 `{ loadout, chassis, stars, locale }`。
- [packages/scene/src/{stageLayout,consoleDeck,clashVfx,clashScene}.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/scene/src/) *(new)* & [packages/audio/src/brawlerSynth.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/audio/src/brawlerSynth.ts) *(new)*
  - [ ] 6 槽 `>= 0.50m` 错位排布、`nearestSlot` 32px Voronoi 吸附、`tickAngle` 重映射到 `2.55x`、杠杆 `setPointerCapture`、实例级 `part:star` 对象池、油渍/灼烧/锯片/偷件 VFX、`setLocale` 重绘 3D 铭牌/标签。
- **验收双层标注**：
  - `{车道可跑:检查实现全部 contracts.ts 签名、无 OrbitControls、导入 meshoptimizer 非 CDN、objects/pool 均收敛实例内}`
  - `{not-in-lane:run-gate typecheck/test/build-budget + headless Chrome 6 槽竖屏坐标检查|merge:合并前主会话跑三闸}`
- **依赖**：Batch 1。

#### Card 2B：全套双语 HUD + 悬赏折叠卡 + 图鉴 + 证书 + 幽灵客户端（独占 `packages/ui/src/**`）
- [packages/ui/src/{locale,brawlerHud,codexModal,certificateModal,ghostClient}.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/ui/src/) *(new)* & `__tests__/ui.test.ts` *(new)*
  - [ ] 顶栏 6 轮状态、2 格完整性盾标、`EN / 中文` 实时最高层切换、R3 起折叠式纯图标悬赏胶囊、Lv.1–Lv.3 与羁绊胶囊、`UNIT CODEX` 诚实展示 `Tripo GLB` vs `Procedural`、`CertificateParams` 实时重绘《出厂证/报废证》、`isModalOpen()` 弹窗状态暴露、`.pb-banner` 折行 & `.pb-modal` `flex-start` 防裁切、`ghostClient` 严格判 `content-type: application/json` + `900ms` 超时降级回退（放行 `source === 'kv' | 'jev'` 且 `?test=1` 直走本地 20 种子库，支持可选前几轮历史摘要参数与 `aiTag` 徽标位）。
- **验收双层标注**：
  - `{车道可跑:审查 locale 解析优先级、i18n 零硬编码字符串、FORBIDDEN_GAMBLING_RE 扫描 packages/ui 零命中、CSS 竖屏无 nowrap 溢宽}`
  - `{not-in-lane:run-gate typecheck/test/build-budget + UI 单测|merge:合并前主会话跑三闸}`
- **依赖**：Batch 1（与 Card 2A 完全正交并行）。

---

### Batch 3 · Card 3：主入口汇流升格 + 保护标签与重定向 + v1/原型清理 + 全链路真机上线（独占 `src/`、`index.html`、`public/`、`vite.config.ts`、`README.md` 及废旧文件清理；若 Batch 1 尚未预置可选 `aiTag?`/`GhostFeedContext`，授权本串行卡顺手在 `packages/core/src/{contracts,clashTypes}.ts` 向后兼容补齐）
- [src/main.ts](file:///Users/whyiyhw/code/github/rig-zero/src/main.ts)、[index.html](file:///Users/whyiyhw/code/github/rig-zero/index.html)、[public/_redirects](file:///Users/whyiyhw/code/github/rig-zero/public/_redirects) *(new)*、[vite.config.ts](file:///Users/whyiyhw/code/github/rig-zero/vite.config.ts)、[README.md](file:///Users/whyiyhw/code/github/rig-zero/README.md)（按需同步 [packages/core/src/{contracts,clashTypes}.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/) 可选 `aiTag?`/`GhostFeedContext` 保障 `tsc --strict` 通过）
  - [ ] 打保护 tag `archive/v1-and-protos` 后，将 `src/main.ts` / `index.html` 重写为 v2 主入口（`keydown` 监听 `hud.isModalOpen()` 与输入框焦点锁 `Space`，并在 `src/main.ts` 预留极薄可选透传：非 `?test=1` 且 R6 无 `?vs=CODE` 时把前几轮已结算摘要传给 `ghostClient`、把可选 `aiTag` 透传给 `brawlerHud`，v0.1 无 Jev 调用零副作用，使 Batch 4A 无需触碰 `src/main.ts`）；配置 `/proto-a.html / 301` 与 `/proto-b.html / 301`；`vite.config.ts` 恢复单一 `main: index.html` 入口并清理 v1/原型文件（**保留共用 `packages/scene/src/toonOutline.ts`** 及按需保留 `ledCanvas.ts`），同步清理 `packages/core/src/index.ts` 中已删 v1 导出并复核 `manifest.json` 零旧 v1 ID。
- **主会话本地验收与上线**：全闸通过 + Playwright 桌面/手机完整真机全链路验证通过 → `bash scripts/deploy-cf.sh` 部署上线 → 线上 `https://rig-zero.pages.dev/` 实测通过。
- **验收双层标注**：
  - `{车道可跑:grep 核对源码与 index.html 零 v1 悬挂引用、manifest.json 无旧占位 id、public/_redirects 完整}`
  - `{not-in-lane:四闸全绿 + Playwright 完整真机流 + deploy-cf.sh 线上冒烟|merge:主会话执行完整端到端验收后合并并上线}`
- **依赖**：Batch 2（Card 2A + 2B）。

---

### Batch 3.5 · Card 3.5（v0.1.5 首个纯前端增强小包）：冠军车库收藏墙 + 图鉴点亮 + 工业质检勋章（串行单卡，位于 Batch 3 上线之后、Batch 4 之前，无并行卡冲突）
- [packages/core/src/achievements.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/achievements.ts) *(new)*、[packages/core/src/__tests__/achievements.test.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/__tests__/achievements.test.ts) *(new)*、[packages/core/src/i18n.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/i18n.ts)、[packages/core/src/index.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/core/src/index.ts)（若 Batch 1/3 尚未预置可选 `aiTag?` / `mode?`，授权本串行卡一并在 `packages/core/src/{contracts,clashTypes}.ts` 向后兼容补齐）
  - [ ] 实现纯 TS 冠军车库记录归一化（12 辆 FIFO）、`UNIT CODEX` 使用/`Lv.3` 点亮纯计算及 10 枚工业质检勋章判定（**提前支持 `summary.defeatedJevNemesis` 判定并复用 Batch 3 预留的可选 `aiTag?.provider === 'jev' && aiTag?.mode === 'nemesis'`，使 Batch 4 Card 4A 仍无需触碰 `src/main.ts`**），全量双语进 `i18n.ts`，严格零 DOM/浏览器存储引用，配套单测。
- [packages/ui/src/garageStorage.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/ui/src/garageStorage.ts) *(new)*、[packages/ui/src/garageModal.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/ui/src/garageModal.ts) *(new)*、[packages/ui/src/{brawlerHud,codexModal}.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/ui/src/)、[packages/ui/src/__tests__/ui.test.ts](file:///Users/whyiyhw/code/github/rig-zero/packages/ui/src/__tests__/ui.test.ts)、[src/main.ts](file:///Users/whyiyhw/code/github/rig-zero/src/main.ts)
  - [ ] 实现 `rig0.garage.v1` / `rig0.codex.v1` / `rig0.achievements.v1` 安全读写（全 `try/catch` + `decodeVsCode` 校验、严禁 base64 截图落盘、`?test=1` 纯内存空库隔离）；实现车库/勋章双页签弹窗（单车点击按需 `capturePortrait`、重看《出厂证》、复制 `?vs=CODE`、「一键设为靶车自测」、非阻塞解锁 Toast、`isModalOpen()` 锁 `Space`）；`codexModal` 展示点亮进度与 `Lv.3` 镀金态；在 `src/main.ts` 接入局末入库、勋章结算与 `summary.defeatedJevNemesis` 透传。
- **主会话本地验收与上线**：四闸全绿 + Playwright 桌面/手机验证（含通关入库、勋章解锁、点击单车按需定妆照与 `?vs=CODE`、弹窗锁 `Space`、实时双语重绘、`?test=1` 不污 storage）通过 → `bash scripts/deploy-cf.sh` 部署发布 **v0.1.5**。
- **验收双层标注**：
  - `{车道可跑:人工审计 packages/core/src/achievements.ts 零 DOM/window/localStorage/sessionStorage 引用（check-budget 仅自动检 window/document/Worker）、garageStorage 零 base64 落盘且 ?test=1 内存隔离、10 枚勋章与 Toast 全入 i18n.ts、FORBIDDEN_GAMBLING_RE 零命中}`
  - `{not-in-lane:四闸 typecheck/test/balance/build-budget + Playwright 端到端留存流程 + deploy-cf.sh 上线 v0.1.5|merge:主会话实测全通后合并并部署 v0.1.5}`
- **依赖**：Batch 3（v0.1）上线。

---

### Batch 4（`WIP=2` 并行双卡：CF Functions/KV 真异步 PvP + Probe A 与核心 Tripo GLB 热替换）
#### Card 4A：Cloudflare Pages Functions + KV 真异步 PvP + 可选 Jev AI 匹配/宿敌（独占 `functions/**`、`scripts/deploy-cf.sh` 探测段、`package.json`、`README.md` 环境变量段，及 Batch 3/3.5 合并后严格向后兼容的 `aiTag`/单源种子接线 `packages/core/src/{contracts,clashTypes,i18n,seedGhosts}.ts`、`packages/ui/src/{ghostClient,brawlerHud}.ts`、`packages/ui/src/__tests__/ui.test.ts`——**严禁触碰 `src/main.ts`**，与 Card 4B 独占的 `packages/assets/{raw,glb,manifest.json}` 100% 互斥）
- [functions/tsconfig.json](file:///Users/whyiyhw/code/github/rig-zero/functions/tsconfig.json) *(new)*、[functions/lib/jevClient.ts](file:///Users/whyiyhw/code/github/rig-zero/functions/lib/jevClient.ts) *(new)*、[functions/api/ghosts.ts](file:///Users/whyiyhw/code/github/rig-zero/functions/api/ghosts.ts) *(new)*、[functions/__tests__/ghosts.test.ts](file:///Users/whyiyhw/code/github/rig-zero/functions/__tests__/ghosts.test.ts) *(new)*、[package.json](file:///Users/whyiyhw/code/github/rig-zero/package.json)（`typecheck` 补串联 `-p functions/tsconfig.json`）、[README.md](file:///Users/whyiyhw/code/github/rig-zero/README.md)（仅补 Cloudflare Pages 可选环境变量 `GHOSTS_MODE` / `JEV_API_KEY` / `JEV_MODE` / `JEV_API_URL` 说明）
  - [ ] 实现分片桶、Edge `caches.default` 15s 限频、`isLegalBuildForRound`、动态构造违禁词过滤正则（源码无明文）、`GHOSTS_MODE` 熔断、`source: 'unbound' | 'empty' | 'kv' | 'disabled' | 'jev'` 区分、`functions/tsconfig.json`（`["ES2022", "WebWorker"]` + 相对无后缀 `./codec` 导入）、单测及 `deploy-cf.sh` 去代理探针；若 Batch 1 `draft.ts` 未独立导出 20 种子池则下沉单源 `packages/core/src/seedGhosts.ts`（仅 `./` 相对路径）供 `packages/ui` 与 `functions/` 共同消费；实现 `functions/lib/jevClient.ts`（`JEV_API_KEY` + `JEV_MODE` + `AbortSignal.timeout(320)` + 单次批量/`<=4` 预筛或预设模板 `Choice` + Smart Matchmaker / `⚡ JEV NEMESIS` + `isLegalBuildForRound` 硬校验 + 零 `GET` 写 `KV.put` + 脱敏错误枚举）及 `aiTag` 双语徽标/胶囊展示（`⚡ JEV AI` / `⚡ JEV 宿敌` / 5 个 `intentKey` 全入 `i18n.ts`，零新 npm 依赖，不改 `src/main.ts`）。
- **验收双层标注**：
  - `{车道可跑:核查相对导入 ../../packages/core/src/codec、functions/tsconfig.json lib 配置、源码无明文违禁词、expirationTtl>=60、无内存 IP Map 幻觉、isLegalBuildForRound 完整、JEV_API_KEY/Authorization/上游body不泄露不进前端、AbortSignal.timeout(320)、零 GET 写 KV.put、单次批量/<=4外呼、?test=1 与 ?vs=CODE 跳过 Jev、徽标全入 i18n.ts、零新 npm 依赖、未触碰 src/main.ts}`
  - `{not-in-lane:functions 与 jevClient/ui mock 单测 + wrangler pages functions build + Dashboard 绑定 RIG0_GHOSTS 及配/未配 JEV_API_KEY 双态线上探针|merge:主会话与人工一次绑 KV 后验证}`
- **依赖**：Batch 3.5（v0.1.5）上线（Batch 4A 返回 `aiTag?.provider === 'jev' && aiTag?.mode === 'nemesis'` 时自动联动解锁 `anti_predict_master`，无需触碰 `src/main.ts`）。

#### Card 4B：Tripo 3D Probe A 真机实测 + 12–16 核心零件 & 底盘 GLB 批量入库（独占 `packages/assets/raw/**`、`packages/assets/glb/**`、`packages/assets/manifest.json`）
- 先用首枚 Tripo `.glb` 执行 **Probe A**：跑升级版 `optimize.mjs` 实测几何尺度、纹理压缩后 `<= 95KB`、PBR + 轮廓光影与 `__RIG0_TEST__.getStatus().assets` 加载成功；再分批接入 12–16 核心零件 + 底盘 + 杂物壁，总 GLB 严格控在 `<= 2.4MB`（`preload <= 400KB`），回填真实 `tripoMeta`。
- **验收双层标注**：
  - `{车道可跑:校验 manifest.json 每项 ready 文件存在、tripoMeta 字段只写给真实 GLB 模型、非真实模型标注 procedural}`
  - `{not-in-lane:npm run optimize:assets + check-budget.mjs + Playwright 验证 assets.failedIds === []|merge:主会话实机截图目检 Tripo 材质与轮廓后合入}`
- **依赖**：Batch 3.5（v0.1.5）上线 + Tripo `.glb` 素材就位（`optimize.mjs` 已在 Batch 1 备好）。

---

## 7. 工作量估算

| 批次 | 卡片 | 并行模式 | 预估时间（单卡 / 墙钟） | 说明 |
|---|---|---|---|---|
| Batch 0 | 前置小改 + 配置准备 | 主会话即时落地 | ~10m | `AGENTS.md` / `tsconfig` / `vite.config` / `scripts` |
| Batch 1 | Card 1（Core + Contracts + ManifestV2 + 10k 探针） | 串行基石 | 40–55m / 55m | 含 24 零件平衡调参与 `optimize.mjs` 升级 |
| Batch 2 | Card 2A（Assets/Scene/Audio） ∥ Card 2B（UI/i18n/Codex） | **Butler 双卡并行** | 各 35–50m / ~50m | 严格实现冻结契约，无共享文件 |
| Batch 3 | Card 3（主入口汇流 + 清理 + 真机全验 + 部署） | 单卡 + 主会话验 | 30m + 15m | 上线全量 24 道具主线版 **v0.1** 至 `https://rig-zero.pages.dev/` |
| Batch 3.5 | Card 3.5（v0.1.5 冠军车库 + 图鉴点亮 + 质检勋章） | **串行单卡** | 30–40m / ~40m | v0.1 上线后首个纯前端留存增强小包并发布 **v0.1.5** |
| Batch 4 | Card 4A（CF KV PvP + Jev AI 匹配/宿敌） ∥ Card 4B（Probe A & Tripo GLB） | **Butler 双卡并行** | 4A `35–50m` / 4B `25–40m` / 墙钟 `~50m` | 完成云端联机、可选 Jev 对手大脑与赛事 Tripo 3D 真机证明（**v0.2**） |
| **合计** | **7 张卡 / 5 批 + Batch 0** | — | **总墙钟约 3.9–4.6 小时**（不含 Tripo 生模） | Batch 3 即可试玩 v0.1，Batch 3.5 升级 v0.1.5 |

---

## 8. 已批准决策记录（随 2026-12-06「批准全案」定稿）

1. **【落点与形态】主入口升格与旧原型（v1 与 `proto-a`）去留**：
   - **选项 A（推荐）**：Batch 3 将方案 B 正式版直接升格为根入口 `index.html`（`https://rig-zero.pages.dev/`），打好 `archive/v1-and-protos` 标签后**清理旧 v1、移除 `proto-a.html` / `proto-b.html` 冗余文件并配置 `301` 重定向**，释放 ~40KB gzip 并保入口唯一。
   - **选项 B**：保留 `proto-a.html` 仅作为对照页，仅替换 `index.html` 为方案 B 正式版。
2. **单局轮次与返修容错（已按红队时长测算调优）**：
   - **倾向推荐**：**6 轮制 + 2 格结构完整性**（R1 破墙 → R2 单目标入门 → R3 底盘改装与双目标悬赏开启 → R4–R5 叠星成型 → R6 Boss/挑战者；落败扣 1 格并免费换位/重洗传送带 1 次、不白送额外净零件，全清约 3.5–4.5 分钟）。
3. **拉杆操作手感**：
   - **选项 A（推荐，方案甲）**：维持 `pointerdown` **零延迟秒发**（仅补 `setPointerCapture`），让玩家专注拼配+悬赏博弈，LED 预测能量 100% 等同真实首撞，新手与触屏零误操作。
   - **选项 B（方案乙）**：保留长按发车，改成无中间失败死区的 `>= 450ms` 二段稳态超燃锁（R1 禁用）。
4. **异步 PvP 上线节奏**：
   - **倾向推荐**：Batch 1–3 先携带 **本地 20 种子库 + 完整 18 字符 `V2` `?vs=CODE` 挑战码** 率先发布（断网/好友分享对撞全通），Batch 4 再并入 CF Pages Functions + KV 真云端幽灵池。
5. **`rig-zero/AGENTS.md` v2 正文同步时机确认（按铁律呈上拟改 diff，不越权自改）**：
   - **建议（响应运维审稿）**：批准本方案进入 Batch 1 时**同步完成以下 `AGENTS.md` diff 更新**，避免 Batch 1–2 的编码与评审 agent 被旧的 `0-0-0（ZERO LOCK）` 与 `2026-12-05-rig-zero-plan.md` 口径误导：
   ```diff
   - > 本仓库为 `whyiyhw/rig-zero`（Tripothon S1.5 Game Jam 参赛项目）。所有面向本仓工作的 agent 必须遵守以下契约；工程实施方案见 `docs/plans/2026-12-05-rig-zero-plan.md`。
   + > 本仓库为 `whyiyhw/rig-zero`（Tripothon S1.5 Game Jam 参赛项目）。所有面向本仓工作的 agent 必须遵守以下契约；当前主线实施方案见 `docs/plans/2026-12-06-rig-zero-v2-plan.md`。
   ...
   - - `packages/core/`：纯 TS 确定性物理与规则核心。**禁止** import `three`、DOM 或 WebWorker API。
   - - `packages/scene/`：Three.js 渲染、Toon+Outline 着色、LED `CanvasTexture`、Pointer Events 拖拽吸附、Web Worker 概率壳。
   + - `packages/core/`：纯 TS 确定性 2.5D 单轨物理、道具/羁绊、`?vs=CODE`、契约定义与 `i18n` 词典。**禁止** import `three`、DOM 或 WebWorker API。
   + - `packages/scene/`：Three.js 渲染、Toon+Outline 着色、LED `CanvasTexture`、发车/超频操纵台、Pointer Events 拖拽吸附。
   ...
   - 1. **去博彩合规**：运行态代码与前端资源（`src/`、`packages/`、`index.html`、`public/`）严禁出现博彩相关术语、货币/筹码/赔率/内购元素；核心目标为工业归零标靶 **`0-0-0`（ZERO LOCK）**。
   + 1. **去博彩合规**：运行态代码与前端资源（`src/`、`packages/`、`index.html`、`public/`、`functions/`）严禁出现博彩相关术语、货币/筹码/赔率/内购元素；高风险超频统一使用工业超临界过载与越级悬赏口径。
   ```
6. **【v0.2 增量功能】Jev System-1 智能匹配导演与记仇宿敌 AI（2026-12-06 用户拍板记入 Batch 4A）**：
   - **范围边界**：v0.1（Batch 1–3）零外网 AI 变更、继续维持纯前端零外部依赖率先上线（仅由 Batch 3 在 `src/main.ts` 预留薄透传，Card 4A 不碰 `src/main.ts`）；Batch 4A 新增 `functions/lib/jevClient.ts`（共享 `packages/core/src/` 单源 20 种子池），并按严格向后兼容的可选字段扩展 `GhostRecord.aiTag` 与 `GhostFeedResponse.source = 'jev'`（徽标与 `intentKey` 全入 `i18n.ts`）。
   - **默认保护策略**：仅靠 Cloudflare Secret `JEV_API_KEY` + 环境变量 `JEV_MODE` 激活（Key 不进前端、零新 npm 依赖、脱敏日志）；强制「先亮牌不偷看本轮未锁配装 + `?test=1` 与 R6 `?vs=CODE` 跳过 Jev + `isLegalBuildForRound` 硬校验 + 服务端 `320ms` / 前端 `900ms` 协同超时静默降级至 KV/20 种子池 + 零 `GET` 写 `KV.put`」。
7. **【v0.1.5 增强小包】冠军车库收藏墙 + 图鉴点亮 + 10 枚工业质检勋章（2026-12-06 用户拍板记入 Batch 3.5）**：
   - **定位与隔离**：插在 Batch 3（v0.1）上线之后、Batch 4（v0.2）之前以**串行单卡（Card 3.5）**执行，零后端、不阻塞 v0.1；`packages/core/src/achievements.ts` 严格纯 TS 零 DOM/存储，并预先支持 `summary.defeatedJevNemesis` 判定（复用 Batch 3 预留可选 `aiTag`），使后续 Card 4A 仍无需修改 `src/main.ts`。
   - **性能与测试硬护栏**：`localStorage` 仅存轻量化 JSON + 18 位 `V2` 码（FIFO 12 辆，**严禁落盘 base64 截图**，单车点击按需 `capturePortrait`），全包 `try/catch` + `decodeVsCode` 校验；`?test=1` 走纯内存空库不污染存储；全套弹窗/Toast/`i18n` 纳入 `isModalOpen()` 锁 `Space` 与 `390×844` 零溢宽。
