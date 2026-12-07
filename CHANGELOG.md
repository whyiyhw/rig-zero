# 更新日志（CHANGELOG）

## v0.2.2（未部署，分支 drive/c_t4ebcf）
- 难度：R2/R3 种子幽灵调弱并对 R2/R3 云端/Jev 幽灵加上限（超频、船体、星级）；新手策略过 R2/R3 约 0.85/0.83（随机选）、0.79/0.68（只选稀有）。balance 套件新增新手 bot 守护。
- 零件属性可见：首点预览（信息条：品质/名称/槽位 + 重量/耐久/推力/冲击与现装差值 + 一句效果），再点或「安装」确认；长按、悬停、对手预览同样可看。
- 备战 / 对战拆成两页：备战页只留车、三选一、信息条、超频滑条与底部主按钮；拉杆后进入全屏对战页（双方耐久、关键事件、静音），结算后手动「回到备战」。
- 修复：回合通过横幅 `{n}` 未替换；上一轮连击/焦耳数残留。
- 难度曲线（第二轮调整）：R3→R4 断崖的根因是 R4 种子幽灵整体跳档（5 件里 2 台履带、2 台带额外推进、超频 1.25–1.6，宿敌也从这批里挑），R5 和 R6 Boss 同理。R4/R5 种子改为「一个看得懂的点子、无升星、超频 1.0–1.6」，Boss 去掉额外双涡轮与履带、超频升到 1.40（蓝区上沿）。前几轮选卡质量：R3 不再出史诗件、R4 不出传说件（稀有度不等于新手好用，只选稀有的新手被坑得最狠）。新手胜率（累计过关，R2–R6）：随机选 0.85/0.82/0.76/0.63/0.45，只选稀有 0.78/0.69/0.50/0.34/0.16；高手（愿望单 + 超频 1.4）通关 0.67。balance 套件新增护栏：随机选各轮下限、R6 区间、相邻两轮跌幅 ≤0.2（随机与只选稀有）、高手通关 0.5–0.85。
- 自适应匹配：新增 `packages/core/src/matchmaker.ts`（`ghostHeft` / `adaptivePool` / `pickFromPool`）。打输过一轮后，后续对手只从较轻的一半里挑；重试同一轮不换对手。客户端离线挑选、云端给 Jev 的候选、balance 模拟三处同一规则。
- Jev 改为真接 Jev：此前「Jev」实际调用的是 OpenRouter chat/completions 上的 minimax/minimax-m3.1-flash。现在默认走 `https://openrouter.ai/api/alpha/decisions` + `typesafe/jev-1.14-20261014`，用两个 `choice` 问题选对手和意图；低置信度（<0.3）丢弃。本地真 Key 实测：4 次全部返回合法 aiTag，耗时 0.44–1.19s，单次约 $0.00003。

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
