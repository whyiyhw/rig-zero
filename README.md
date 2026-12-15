# RIG-0（零号调机台 / Calibrator Zero）

面向 **Tripothon S1.5 Game Jam** 的潮玩工业风 2.5D 单轨对撞轻肉鸽。界面默认 **中文（`zh`）**，右上角常驻单个语言图标按钮（点击展开可滚动语言列表），支持 `?lang=<code>` 与 `localStorage` 记忆。

## 玩法一览

- **6 轮肉鸽模式（默认入口 `/`）**：24 种零件 / 6 个槽位 / 3 种底盘 / 4 套羁绊 / 6 轮：每轮从传送带 3 选 1 装机，拧旋钮超频（黄区起可能震脱零件，红区为工业超临界过载），拉红杆发车与对手单轨对撞；右上角常驻 `🔧 试车台` 快捷切换钮（与 `☰` 菜单内入口）可无损切往**自由试车台**，同一 WebGL 舞台平滑切换，不销毁上下文。
- **自由试车台（`?mode=sandbox`，右上角 `🔧 试车台` 切入）**：零解锁门槛、无败局阻断弹窗的自由组装实验场：
  - 开放全 27 种零件与 3 种底盘，支持按家族筛选、`🎲 随机配车`、`↺ 撤销改件`、一键清空；
  - 靶标可切换测试墙与 13 台种子原型对手，支持「🎯 设为靶子」自检镜像对撞；
  - 每次对撞后不弹遮罩结算框，原位回到配装台并保持当前车身与靶标，仅展示单行因果战报（胜者、耗时、`WinReason`、首个震脱/损坏件、较同靶上次对比）。
- **统一工位与寻件突围战（`?mode=campaign` 直达）**：Zero Bay 工位围绕「寻回 6 块 0 号原型件灭掉 GATE-0 全部红灯、夺回 0 号原型车并冲闸」统一展开（Phase 1 交付区 1–2 共 10 关，Phase 2 续接区 3–6 共 20 关，合计 **6 区 30 关**全部可玩；GATE-0 终极冲闸战与正式《0 号出厂证》在 Phase 3；方案见 [docs/plans/2026-12-14-rig-zero-breakout-campaign-plan.md](docs/plans/2026-12-14-rig-zero-breakout-campaign-plan.md)）：
  - `rig0.campaign.v1` 持久化车库收藏、`seenBlueprints`、精密废件与 6 槽原型件进度；
  - **1-1 首通即灭第 1 盏红灯**（① 0 号主车架）并获 `+2` 废件，战后残骸 **3 选 1 拆件**、**废件确定性熔焊 ★1 蓝图**（C=2/R=3/E=4/L=6）、**★1→★2→★3 升星**（支持已装槽位降星切换）；
  - 每区固定「3 关自由配装 + 1 关传送带试玩 + 1 关守区 Boss」，区 1–6 共 30 关；打通区 2 守关 `2-5` 颁发《先期试车通行证》并解锁 **6 轮肉鸽耐力赛** 与 **每日质检**，打通区 6 守关 `6-5` 颁发《终局试车通行证》；
  - **四条单轨环境词条**（`TrackMod`）：`oilFloor` 油污打滑（2-1 解锁履带底盘 `crawler` 抵抗）、`redHeat` 黄/红区震脱风险 ×1.6（区 3）、`shortTrack` 轨道与出界线缩短至 0.78×（区 4，场景轨道、接触阴影与碎屑落点同步缩短）、`fastClock` 对撞时限压到 4.5 秒（区 5）；区 6 轮换前四条；
  - 区 3 解锁 `feather` 轻型底盘，区 3–6 每次首通投放本区 4 件零件与 1 件解锁件（`bumper_pad` / `jet_skates` / `party_horn`），集齐 27 件全图鉴；
  - **终局 GATE-0 终极冲闸战与 v0.5.0 终局收口**：6 盏红灯全灭后工位横幅解锁，两段连战用同一台车——先撞飞 `@GATEKEEPER` 守门车，再拉满红区（≥ ×2.05）一头撞穿 18 块铁门；两段全过颁发正式《0 号出厂证》（`gateBroken` 存档位），重打不再重复发证；
  - **破闸解锁无尽过载 1–5 阶**：`gateBroken` 自动同步至 `MetaProgress.overload = 5`，工位横幅与外场耐力试车 dock 开放过载 `常规 / 1–5` 阶直选开局（展示当前阶位规则），每日质检仍恒定常规同种、服务端重放契约零影响；
  - **全图鉴与满星收口**：工位底部总览条与车库抽屉顶部实时展示「已入库 n/27」「★3 满星 n/27」与「30 关满星 k/30（共 84 颗可拿星，含 24 自由关 3 星与 6 传送带关 2 星）」，并点亮「全图鉴 27/27」「全件 ★3 满星」「30 关全满星」三项终局成就徽章；从工位进入肉鸽时 `☰` 菜单支持直接「返回零号工位」。
- **无尽试车（v0.6.0）**：第 6 轮出厂结算一键「继续 · 无尽试车」续跑——同一台车从第 7 轮继续，每 6 轮一圈、圈末 Boss 胜利回满完整性，打到报废或 999 轮顶；对手逐圈加星、上重件、换履带底盘，超频爬向红区，传送带每圈发卡且稀有度随圈上移；本地记录最深一轮（`MetaProgress.endlessBest`），工位常驻「无尽最佳」读数。无尽段纯客户端：不上报、不投幽灵池、服务端重放契约零改动。
- 第 1 轮是撞墙教学；第 3 轮起可换底盘、选择常规班次或越级悬赏（奖励紫金零件与扩展槽）；第 6 轮是终局对手。
- 完整性 2 格：输一轮扣 1 格并进入返修台（重洗传送带换件，或自由挪动零件与改超频；本轮刚装的零件含升星可卸下、回传送带重选），再复仇重战；2 格耗尽即报废。
- 通关颁发《出厂证》，失败颁发《报废证》，均带 4:3 机台照片与 18 位挑战码。
- **`?vs=CODE`**：打开他人的挑战链接，对方的机台会在第 6 轮等你（非法或伪造的码会被忽略）。
- 异步幽灵：第 2 轮起从 `/api/ghosts` 拉取其他玩家的机台，超时或离线时自动退回本地 20 台种子对手。
- 对手难度（仅自由模式）：☰ 菜单里的「对手：普通 / 🎯 针对」。普通＝照常随机挑对手；针对＝第 2–5 轮的常规班次用你**上一轮发车的配装**推演出最克制你的那台（顶栏对手按钮变 🎯，对手卡写明针对什么、由谁选定），再交给 Jev 在前四名里挑。今日挑战不提供此项。
- `UNIT CODEX`（零件图鉴）展示每个模型的来源与 Tripo 生成记录。
- **撞车实验室（`?lab=1`，试玩中）**：解谜模式。每张工单给一台固定对手车、一箱固定零件和过关目标，拼一台车一发解决；加星挑战（限时 / 车重 / 件数 / 不装某件）各给一颗星，可以分别用不同的车拿。装配页目标以动态示意动画（碰撞 → 推下深渊 → 胜利信号；`prefers-reduced-motion` 时定格）讲清过关条件。第一章 8 关由求解器闸门把关（`lab.balance.test.ts`）：**G1–G10b 全 8 关全过**——含 G10b「装最重的也能过」不再成立（lab-06 的敌车加了前铲、lab-08 的箱子里加了会挤掉最重位的焊枪，单调策略两档都过不去）。隐藏入口，不在主菜单；方案见 `docs/plans/2026-12-12-rig-zero-crash-lab-plan.md`。

## 快速开始

```bash
npm install
npm run dev
```

- 6 轮肉鸽（默认 `/`）：`http://localhost:5173/`；自由试车台：`http://localhost:5173/?mode=sandbox`；确定性测试模式：`http://localhost:5173/?test=1&seed=42`（不访问外网、不读真实存储；仅此模式挂载只读 `window.__RIG0_TEST__`）
- 零号工位战役：`http://localhost:5173/?mode=campaign`；挑战码对决：`http://localhost:5173/?vs=CODE`
- 碰撞实验室：`http://localhost:5173/?lab=1`；战役 E2E：`node scripts/e2e-campaign.mjs`；肉鸽 E2E：`node scripts/e2e-two-page.mjs`；实验室 E2E：`node scripts/e2e-lab.mjs`（加 `E2E_LAB_TOUR=1` 时 8 关各用已知解真实拖拽通关一次并截图）

## 验证与门禁

所有验证统一走 `run-gate.sh`（自动加载 nvm，并在依赖变化时执行 `npm ci`）：

```bash
bash scripts/run-gate.sh typecheck
bash scripts/run-gate.sh test
bash scripts/run-gate.sh balance
bash scripts/run-gate.sh build-budget
```

`build-budget` 校验：全量 JS gzip ≤ 500KB、首屏 GLB ≤ 1.5MB、总 GLB ≤ 3MB、零博彩术语、零外网 CDN、`packages/core` 不引用 Three / DOM / Worker。

## 部署

```bash
bash scripts/deploy-cf.sh
```

构建并发布到 Cloudflare Pages（`rig-zero`）。`public/_redirects` 将旧原型地址 `/proto-a`、`/proto-b` 301 到首页；旧版本与原型保存在 git 标签 `archive/v1-and-protos`。

`wrangler` v4 已写入 `devDependencies`：查 D1 / 部署等操作一律用 `npx wrangler`（装了本地依赖后直接走 `./node_modules/.bin/wrangler`，不再弹安装提示）。

### Cloudflare Pages 可选环境变量（`/api/ghosts`）

KV 绑定 `RIG0_GHOSTS` 与非密钥变量写在仓库根 `wrangler.toml`；`wrangler pages deploy` 在仓库根执行时会自动带上 `functions/`。密钥只用 `wrangler pages secret put` 注入，绝不进仓库或前端。

| 变量 | 取值 | 说明 |
| --- | --- | --- |
| `GHOSTS_MODE` | `on`（默认）/ `readonly` / `off` | 异步幽灵池熔断：`readonly` 只读不收新记录，`off` 直接回 `disabled` |
| `JEV_API_KEY` | Secret | OpenRouter Key。未配置时 Jev 完全关闭，零报错退回 KV / 本地种子 |
| `JEV_MODE` | `on` / `matchmaker_only` / `off`（默认 `off`） | `on` = 匹配导演 + 宿敌（R4/R6）+ 针对难度（`/api/counter`）；`matchmaker_only` = 匹配 + 针对难度 |
| `JEV_API_URL` | 默认 `https://openrouter.ai/api/alpha/decisions` | Jev decisions 接口（不是 chat/completions：请求体是 `state` + `questions`，回答是每个问题的 `choice` / `probabilities` / `confidence`） |
| `JEV_MODEL` | 默认 `typesafe/jev-1.14-20261014` | Jev 决策模型（TypeSafe）。只能走 decisions 接口，chat/completions 会回 400 |
| `JEV_BG_TIMEOUT_MS` | 默认 `5000`，夹在 `[1000, 8000]` | 后台（`waitUntil`）调用超时。GET 不再同步等 Jev：未命中先返回 KV/空，后台结果按 `jev:{round}:{mode}:{summaryBucket}` 缓存约 600s，下一次同分桶请求命中后返回 `source=jev`；同分桶有在途调用时不重复发 |

日志只记脱敏枚举 `timeout | http_error | illegal_build | low_confidence | disabled`。`?test=1` 与 R6 `?vs=CODE` 不走此接口。

Jev 每次只答两个 `choice` 问题：从候选里挑对手（`opponent`），再给这个对手贴意图标签（`intent`，六个 `AI_INTENT_KEYS`，`anti_thermo` 为针对难度新增）。候选由 `packages/core/src/matchmaker.ts` 先筛：按「重量级」（船体 + 零件耐久、质量、超频推力）排序，打输过一轮后只留较轻的一半，再从轻到重均匀取至多 4 个；Jev 对对手选择的 `confidence < 0.3` 时丢弃，回到确定性挑选。离线（无 Key、超时、`?test=1`）走同一个 `pickFromPool` 规则，balance 套件也用它模拟 Jev。

### 对手难度：普通 / 针对（v0.4，`/api/counter`）

自由模式的 ☰ 菜单多一项「对手：普通 / 🎯 针对」（偏好存 `localStorage` 的 `rig0.difficulty.v1`，只对自由模式生效；局中切换从下一轮起算）。针对模式下第 2–5 轮的常规班次这样挑对手（`packages/core/src/counterPick.ts`，客户端、服务端、balance 三处同一规则）：

1. **候选**：当轮对手池（云端 + 种子）里**归档在本轮、编码合法、且公平**的机台——沿用 R2/R3 的新手上限（超频上限、不上履带、不升星），R4/R5 另加超频上限 1.5 / 1.6 与星级上限 2；打输过一轮后只留较轻的一半；按重量级均匀取至多 8 台。
2. **推演**：用玩家**上一轮发车的配装**对每台候选打固定 2 个种子（`counterSeeds`，与局种子无关），玩家胜率越低越靠前，并列时看哪台打得更胶着（双方剩余耐久差），再并列取较轻的。排名第一的当场出场（对手卡标「推演选定」）。
3. **Jev**：把已结算轮次的配装（纯文字描述；每个已结算轮一条，取该轮**最后一次发车**的配装，返修补打的轮只算一条，败场数另走 `defeats`）和前四名候选（含推演胜率 / 剩余耐久）`POST /api/counter`，Jev 四选一并从**只描述该玩家配装的标签**（`counterIntentOptions`：主导羁绊、超频习惯、势均力敌）里挑一个意图；服务端复核每个候选合法且公平、意图在允许集合内，答案 `source=jev` 时才替换对手（标「JEV 选定」）。本轮已发车或中途切换难度，则迟到的答案作废。

任何一步不成立都静默退回上一步：Jev 未开启、超时（服务端 2.5s / 客户端 3.5s）、HTTP 错误、`confidence < 0.3`、选出短名单之外的机台或贴切的标签 → 保留推演挑选（`{ source: 'sim', reason }`）；没有可推演的配装（尚未发车）或没有公平候选 → 照常随机挑选。服务端不跑物理、不缓存、不写 KV，每个网络每 10 秒最多一次上游调用，请求体上限 2KB，密钥不出服务端。

balance 套件（`run-gate.sh balance`）实测 1,000 局：针对模式比普通难——随机选通关 0.45 → 0.35，高手 0.71 → 0.64；护栏：新手 R2 ≥ 0.7、R3 ≥ 0.6、任何一轮 ≥ 0.25、相邻轮跌幅 ≤ 0.25、高手通关 ≥ 0.5。

- `?test=1` 下不请求 `/api/counter`；本机 e2e 用 `?test=1&counter=1` 打开并由 Playwright 打桩（`scripts/e2e-two-page.mjs` 的 `runDifficulty`）。
- 线上验收：`node scripts/counter-probe.mjs https://rig-zero.pages.dev`（四个真实配装场景，要求全部 `source=jev` 且意图贴切；加 `--dry-run` 只打印请求）。

### 每日排行榜与匿名流失统计（D1 `DB`，`/api/runs`、`/api/leaderboard`）

D1 库 `rig-zero-stats` 绑定为 `DB`（`wrangler.toml` 的 `[[d1_databases]]`），表结构在 `migrations/`：`runs`（一局一行，漏斗用）、`daily_best`（每人每天最好的一局，榜单只读它），以及由触发器维护的 `daily_count`（每天人数）和 `daily_hist`（每天分数直方图：档位 × 每 1000 J 一桶）。首次上线或改表后执行：

```bash
wrangler d1 migrations apply rig-zero-stats --remote   # 远端（上线前一次）
wrangler d1 migrations apply rig-zero-stats --local    # 本地 wrangler pages dev 用
```

- `POST /api/runs`：`start` 插入，`leave`（`pagehide`，用 `sendBeacon`）与 `end`（结算）只向前更新进度，`share` 只置分享标记；别人的 `runId` 一律 `403 not_owner`。
- 计分全部由服务端重放对局记录（`packages/core/src/runReplay.ts`）得出：胜负、档位按重放结果；J 只算赢下的场次；失败次数按 `INTEGRITY_CELLS`（最多 2 次，第 2 次即结束，一局最多 7 场）。与玩家看到的胜负不一致的场次记 1 次 mismatch，并在该场截断；上榜最多容忍 1 次（求解器用到 `Math.sin` / `Math.hypot`，各 JS 引擎实现可差最低位）。
- 日榜（`mode: 'daily'`）额外校验：对手必须是 `dailyTargetCode(day, round, bounty)`（第 1 轮墙、2–5 轮当天的种子对手或第 3–5 轮的预设悬赏、第 6 轮 Boss，不走幽灵池与 `?vs=`）；每场种子必须是 `dailyClashSeed(day, round, attempt)`；每一轮的车必须能由当天的传送带（`createDraft(dailySeed(day))` 的同一套 `rollConveyor`）选出，含升星、替换、修理重抽的一次替换。昨天的日赛只在 UTC+8 零点后 2 小时内收。
- 重复日志：同一天别人先交过的同一份对局记录（指纹只统一编码，槽位和旋钮都保留，指纹相同必然同分）照常记录、计入人数与百分位，但不进前 20，回 `ranked:false, reason:'duplicate_log'`。每个网络（IPv4 / IPv6 /64）每天最多带来 5 个新的上榜身份，之后的同样处理，回 `reason:'network_cap'`（运营商 NAT 后第 6 位起的诚实玩家只有百分位）。同分按先达成者在前。
- `GET /api/leaderboard?day=YYYY-MM-DD[&stage=&j=]`：只有今天和昨天（UTC+8），其他日期 400 `bad_day`；前 20 名；带 `stage` + `j` 时附「击败 X%」（没人时不返回；200 人以内精确，以上按直方图估算，误差不超过本桶人数占比）。榜单缓存 45s、整天的直方图缓存 120s，换 `j` 不会再打到 D1；昨天的榜过了宽限缓存 1 小时；缓存未命中才查 D1，每个网络每分钟最多 20 次。全部查询走索引，读量估算见 `functions/lib/board.ts`。
- 隐私与限流：只存 localStorage 里的随机 UUID，不存 IP、UA 或账号；限流按网络计（IPv4 地址或 IPv6 的 /64，加盐哈希只在边缘缓存里）：每种上报每 2 秒 3 次，每天 start / leave 300 次、end / share 500 次（按机房近似）；客户端的 end / share 遇 429 会在约 2.5s、5s 后重试。
- 熔断：`wrangler pages secret put STATS_MODE --project-name rig-zero` 写 `off`，两个接口立即回 `disabled`，不用发版。
- 前端客户端：`packages/ui/src/statsClient.ts`，`?test=1` 下不发请求、不碰存储。日期、种子与日赛对手：`packages/core/src/daily.ts`（UTC+8）。

## 目录

- `packages/core`：纯 TS 确定性物理、道具 / 羁绊、挑战码、`i18n` 词典与契约
- `packages/scene`：Three.js 渲染、卡通描边、操纵台与拖拽
- `packages/audio`：纯 Web Audio 合成音效（零音频文件）
- `packages/assets`：模型清单、GLB 加载器与程序化零件
- `packages/ui`：原生 DOM HUD、图鉴、证书与幽灵客户端
- `src/main.ts` / `src/sandbox.ts` / `src/campaign.ts`：单一 App Shell 与肉鸽 / 自由试车台 / 统一工位装配入口（严禁切换销毁 WebGL 上下文）

## 文档
- 现行方案：[docs/plans/2026-12-14-rig-zero-breakout-campaign-plan.md](docs/plans/2026-12-14-rig-zero-breakout-campaign-plan.md)
- 历史主线：[docs/plans/2026-12-06-rig-zero-v2-plan.md](docs/plans/2026-12-06-rig-zero-v2-plan.md)
- 仓库协作契约：[AGENTS.md](AGENTS.md)
