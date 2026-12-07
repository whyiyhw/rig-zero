# 更新日志（CHANGELOG）

## 已上线 v0.2.4（后端）· 2026-12-07（部署提交 3b5b528；远端 D1 已应用 0001_init.sql）
- c_sjuwlg：每日排行榜与匿名流失统计后端。新开 D1 `rig-zero-stats`（绑定 `DB`，`migrations/0001_init.sql`）；`POST /api/runs`（一局一行，start / leave / end / share，服务端重放对局记录重算成绩，日赛校验每场种子）与 `GET /api/leaderboard`（每日前 20 与「击败 X%」，边缘缓存 45s）；`packages/core/src/daily.ts`（UTC+8 日期、每日种子、排名分）与 `runReplay.ts`；前端 `packages/ui/src/statsClient.ts`（未接线，由 c_77rchn 接）。不存 IP / UA；`STATS_MODE=off` 熔断。
- c_sjuwlg 安全返修：日赛对手固定为 `dailyTarget`（种子对手 / 预设悬赏 / Boss，不走幽灵池与 `?vs=`）；档位与胜负按重放结果，谎报胜利只记 mismatch 并截断；失败次数按 `INTEGRITY_CELLS`，J 只算赢下的场次；日赛逐轮核对选件来自当天传送带（`bad_draft`）；限流改为加盐 IP 哈希 + 每 IP 每日 200 次；昵称不再被默认名覆盖、过滤加入博彩词；body 流式限长；写库统一 `internal`；榜单改读 `daily_best`，超 5000 人时百分位用缓存切片 + 分桶 COUNT；昨日宽限缩到跨日后 2 小时；他人 runId 返回 `not_owner`。
- c_sjuwlg 安全复审返修：日榜昵称不再被后续不带名字的上报覆盖；限流按 IPv4 / IPv6 /64 计、每 2 秒 3 次，日上限放宽为 start/leave 300、end/share 500，客户端 end/share 遇 429 退避重试；同日同一份对局记录（规范化指纹）后到者不进前 20（`duplicate_log`）；读榜只收今天和昨天、未命中缓存才查 D1 且每网络每分钟 20 次、前 20 用 LIMIT、百分位用走覆盖索引的 COUNT、人数由触发器计数；同分按 `achieved_at` 先到先排；免费局跨午夜结束不再 403；昵称过滤做全角/大小写/分隔符/形近字归一化并补繁体词。
- c_sjuwlg 第三轮返修：日志指纹保留槽位与旋钮、只统一编码（指纹相同必同分）；每网络每天最多 5 个新上榜身份（`network_cap`，计数在边缘缓存，D1 不存任何 IP 派生值）；百分位改走触发器维护的分数直方图 `daily_hist`（200 人以内精确），GET 把整天直方图缓存为一条；同一客户端并发首报不再丢高分；触发器不用 `INSERT OR IGNORE`（被外层 UPSERT 改写会中止）；昵称词表补彩票、百家乐、slot、lotto。
- c_sjuwlg 第四轮返修（B6）：`dup` 进索引等值前缀——`daily_best_rank(day, dup, score DESC, achieved_at)`、`daily_best_fp(day, log_fp, dup)`，前 20 与日志归属查询不再随重复行线性变长；小人数精确路径用 `dup IN (0, 1)` 保持覆盖索引。

## 已上线 v0.2.3 · 2026-12-07（部署提交 b47274d）
- c_byjjge：撤回自动横屏，全程竖屏；手机横放时备战页显示「竖起手机」遮罩，对战页照常播放。进入对战时镜头先对准自己的车，再用 280ms 淡入过渡；对战镜头按双方车的包围盒取景，左右各留 5% 边距。
- 安装：零件拖进槽位圈（投影半径 + 12px）就能装上，拖动时的瞄准点取卡片中心。槽位圈按颜色区分：绿色装入、金色升星、橙色替换、暗色不可用。圈旁标签带槽名，如「装入·尾舱」，窄屏上标签自动错开不重叠。目标圈有脉冲光晕，并画在车身之上。
- 按钮写明目标槽，如「装到尾舱」「装到尾舱并开战」，不再自动安装。
- 本轮装上的零件可以卸下（`uninstallThisRound` + `roundPicks` 栈，悬赏轮可以逐件卸）。
- 两页顶栏都有 🔊/🔇 音效开关，状态存在 localStorage（`rig0.muted.v1`），刷新后保持。
- e2e 共 294 项检查，单元测试 295 项。

## 已上线 v0.2.2 · 2026-12-07（部署提交 9190e8a）
- 难度：R2/R3 种子幽灵调弱并对 R2/R3 云端/Jev 幽灵加上限（超频、船体、星级）；新手策略过 R2/R3 约 0.85/0.83（随机选）、0.79/0.68（只选稀有）。balance 套件新增新手 bot 守护。
- 零件属性可见：首点预览（信息条：品质/名称/槽位 + 重量/耐久/推力/冲击与现装差值 + 一句效果），再点或「安装」确认；长按、悬停、对手预览同样可看。
- 备战 / 对战拆成两页：备战页只留车、三选一、信息条、超频滑条与底部主按钮；拉杆后进入全屏对战页（双方耐久、关键事件、静音），结算后手动「回到备战」。
- 修复：回合通过横幅 `{n}` 未替换；上一轮连击/焦耳数残留。
- 难度曲线（第二轮调整）：R3→R4 断崖的根因是 R4 种子幽灵整体跳档（5 件里 2 台履带、2 台带额外推进、超频 1.25–1.6，宿敌也从这批里挑），R5 和 R6 Boss 同理。R4/R5 种子改为「一个看得懂的点子、无升星、超频 1.0–1.6」，Boss 去掉额外双涡轮与履带、超频升到 1.40（蓝区上沿）。前几轮选卡质量：R3 不再出史诗件、R4 不出传说件（稀有度不等于新手好用，只选稀有的新手被坑得最狠）。新手胜率（累计过关，R2–R6）：随机选 0.85/0.82/0.76/0.63/0.45，只选稀有 0.78/0.69/0.50/0.34/0.16；高手（愿望单 + 超频 1.4）通关 0.67。balance 套件新增护栏：随机选各轮下限、R6 区间、相邻两轮跌幅 ≤0.2（随机与只选稀有）、高手通关 0.5–0.85。
- 自适应匹配：新增 `packages/core/src/matchmaker.ts`（`ghostHeft` / `adaptivePool` / `pickFromPool`）。打输过一轮后，后续对手只从较轻的一半里挑；重试同一轮不换对手。客户端离线挑选、云端给 Jev 的候选、balance 模拟三处同一规则。
- Jev 改为真接 Jev：此前「Jev」实际调用的是 OpenRouter chat/completions 上的 minimax/minimax-m3.1-flash。现在默认走 `https://openrouter.ai/api/alpha/decisions` + `typesafe/jev-1.14-20261014`，用两个 `choice` 问题选对手和意图；低置信度（<0.3）丢弃。本地真 Key 实测：4 次全部返回合法 aiTag，耗时 0.44–1.19s，单次约 $0.00003。
- （已在 v0.2.3 撤回）手机对战自动横屏：竖屏手机进对战页时整页旋转 90°，回备战页恢复竖屏；手机本身横屏时反向处理。指针、自绘超频滑条、测试桥坐标统一换算；HUD 改用 container query。
- 结算镜头：按顶栏/血条/结算面板实测可见区，对准被撞飞方，面板写明谁、为什么出局。
- 语言入口：注册表驱动（`LOCALE_REGISTRY`），顶栏单个 🌐 图标，未知代码回退 zh；AGENTS.md 红线 5 同步（用户过目）。
- Jev 送达：服务端首个分桶请求先回 kv/empty、后台问 Jev；客户端在拿到 kv/empty 后 2.5s 重读一次，本轮未发车才替换为 Jev 选的对手。线上实测 R2/R4 第二次读取均返回 source=jev。

## 已进 main、未部署

（空）

## 已上线 v0.2.1 · 2026-12-06（部署提交 adac854）

- c_qilulf：Jev 异步预算 + 分桶缓存（后台 waitUntil，默认 minimax/minimax-m3.1-flash），线上 source=jev 已实测命中

## 已上线 v0.2 · 2026-12-06（部署提交 a62173b）

- c_xhxcpu：Batch 4A CF Pages Functions + KV 异步幽灵池（/api/ghosts）+ 可选 Jev AI（OpenRouter；同步预算下暂不可用，异步化见后续卡）
- c_jpenqf：返修/装配阶段可用指针拖拽已装零件换槽（onMovePart 回调）

## 已上线 v0.1.5 · 2026-12-06（部署提交 b5b7c24）

- c_igzyjl：Batch 3.5 冠军车库收藏墙 + UNIT CODEX 图鉴点亮 + 10 枚工业质检勋章

## 已上线 v0.1 · 2026-12-06（部署提交 f82aa96，https://rig-zero.pages.dev/）

- c_qdnse5：Batch 3 主入口汇流升格——统一 v2 入口、只读测试桥、清理 v1 与 proto-a/proto-b（301 重定向）
- c_azfxar：Batch 2A 3D 零件、GLB 加载器、2.5D 舞台/VFX、合成器音效
- c_l66xa3：Batch 2B 双语 HUD、弹窗、幽灵客户端
- c_cdbcsx / c_qqekzr：方案 A/B 原型切片（已于 Batch 3 清理，存档于 tag archive/v1-and-protos）
