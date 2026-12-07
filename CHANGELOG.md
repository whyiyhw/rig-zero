# 更新日志（CHANGELOG）

## v0.2.2（未部署，分支 drive/c_t4ebcf）
- 难度：R2/R3 种子幽灵调弱并对 R2/R3 云端/Jev 幽灵加上限（超频、船体、星级）；新手策略过 R2/R3 约 0.85/0.83（随机选）、0.79/0.68（只选稀有）。balance 套件新增新手 bot 守护。
- 零件属性可见：首点预览（信息条：品质/名称/槽位 + 重量/耐久/推力/冲击与现装差值 + 一句效果），再点或「安装」确认；长按、悬停、对手预览同样可看。
- 备战 / 对战拆成两页：备战页只留车、三选一、信息条、超频滑条与底部主按钮；拉杆后进入全屏对战页（双方耐久、关键事件、静音），结算后手动「回到备战」。
- 修复：回合通过横幅 `{n}` 未替换；上一轮连击/焦耳数残留。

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
