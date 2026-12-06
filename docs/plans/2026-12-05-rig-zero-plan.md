# 《RIG-0》工程实施方案

- **主题**：《RIG-0》（零号调机台 / Calibrator Zero）——面向 Tripothon S1.5 Game Jam（Chapter Zero）的哑光工业玩具风 3D 轻肉鸽概率调机游戏
- **目标仓库**：`whyiyhw/rig-zero`（本机路径 `~/code/github/rig-zero`，自动对齐 butler 多仓路由 `RepoBase/rig-zero`）
- **创建日期**：2026-12-05 ｜ **修订日期**：2026-12-05（2 轮 `triage-review` 收敛，第 1 批止损闸触发方向重构）
- **状态**：`paused_at_stop_gate`（第 1 批止损闸触发方向重构，候选方案见 `docs/plans/2026-12-05-rig-zero-v2-candidates.md`）
- **批准记录**：`2026-12-05 批准第 1 批（步骤 1–2：骨架、无人值守合并闸、L1–L2 极简灰盒原型与双前置探针）；主目标采用推荐选项 A（0-0-0 归零校准标靶 ZERO LOCK），托管探针采用 Cloudflare Pages。`

## 八关进度表

| 关 | 记录摘要 |
|---|---|
| 1 定档 | 2026-12-05 定档：风格 4（Teenage Engineering 哑光工业玩具 + LED 点阵屏）、5 关轻肉鸽三选一、10 模块 3 流派、14 Tripo GLB、目标 12/31 前上线 |
| 2 方案 | 2026-12-05 落盘本文件（`docs/plans/2026-12-05-rig-zero-plan.md`） |
| 3 方案评审 | 2026-12-05 自动 `triage-review`（设计工程师 + 红队）2 轮收敛通过：首轮 11 项 + 复核 6 项全部合入，验证员判定收敛通过 |
| 4 实施 | 2026-12-05 第 1 批（骨架、合并闸、L1–L2 灰盒与探针 B 上线）已完成；人工 10 分钟灰盒止损闸实测发现引导过弱、拉杆单薄与 Tripo 展示度不足，已按 Opus 5.5 + ZCode GLM-5.4 会诊沉淀双候选重构方案（见 `docs/plans/2026-12-05-rig-zero-v2-candidates.md`） |
| 5 代码评审+简化 | —（待第 1 批人工止损闸后随主批统一复审） |
| 6 本机真实路径 | 2026-12-05 第 1 批已通过 `env -i` 三道合并闸（typecheck/test 6/6/build-budget 140.1KB gzip）及 Playwright SwiftShader 真实 Pointer 拖拽+拉杆验收（0 errors） |
| 7 测试环境 | 2026-12-05 已上线 Cloudflare Pages（`https://rig-zero.pages.dev`），一键部署 `npm run deploy:cf`（`scripts/deploy-cf.sh`）；直连热加载 ~1.2s、桌面/竖屏手机/iframe 音频解锁 Playwright 实测全过（0 errors） |
| 8 收工反思 | — |

---

## 1. 要解决的问题

参加 **Tripothon S1.5 Game Jam（主题：Chapter Zero）**，在约 3.5 周内（目标 **2026-12-31 前上线**，吃满 2027-01-01 开启的 First Play Fest 全球玩家试玩节流量；官方硬截止 2027-01-31），利用 **butler 多 Agent 自主研发 + Tripo 3D 资产管线** 交付一款可浏览器秒开试玩（3–5 分钟、≤15 分钟）的 Web 3D 游戏：

- **主攻赛道**：解谜与策略（Puzzle & Strategy）
- **务实冲刺特别奖**：**最佳 Tripo 应用奖** + **玩家选择奖**（不再空喊「AI 创新机制奖」，把火力集中在可实证的 Tripo 3D 工业模型把玩体验与上瘾解谜循环；若第 2 批余力充足且 L5 自适应反制做出可观测诊断日志，再评估加报）。
- **核心产品问题**：借用三滚轮拉杆的 5 秒上手认知与强解压反馈，彻底剥离赌博/博彩味，改造成 **“第零批原型机（Batch #000）出厂前夜，红队质检师用物理改装模块掰弯概率分布 + 过关轻肉鸽三选一构筑”** 的高辨识度独立游戏。

---

## 2. 现状与约束

### 2.1 已有基础
- 公共 GitHub 仓库 `whyiyhw/rig-zero` 已建立并克隆至 `~/code/github/rig-zero`。
- 美术方向锁定为 **风格 4：哑光工业玩具机 + 红绿 LED 点阵屏**（灰白哑光底机身 + 安全橙 + 炭黑 + 明黄点缀 + 粗黑轮廓描边；同时为高阶模块与 3 枚 3D 纪念徽章保留 Tripo 复杂造型与烘焙法线/AO 细节，避免纯色平涂抹平 3D 优势）。
- 已注册 Tripo 账号，可用于批量生成 3D GLB 并保留使用证明。
- **无独立 PRD 理由**：Jam 总工期 3.5 周、内容体量高度收敛（5 关 + 10 模块），本方案第 3 章直接承载完整产品与数学规格作为单一事实源，避免重文档拖慢第 1 批灰盒止损验证。

### 2.2 硬约束
1. **Web 性能与双层包体预算**：
   - 首屏 JS ≤ 500KB（gzip）；
   - **首屏 GLB（`preload: true`：机台套件 + 2 个初始模块）≤ 1.5MB**；
   - **全量 GLB ≤ 3MB**（其余模块与通关徽章按需懒加载）；
   - `MeshoptDecoder` 随包本地打包，**零外网 CDN 运行时依赖**，确保国内外浏览器 3 秒内可交互。
2. **彻底去博彩合规**：
   - 运行态代码与前端资源（`src/`、`packages/`、`index.html`、`public/`）不得出现金币、筹码、钞票、赔率表、内购及博彩关键词；
   - 通过 **3 秒首屏冷测**（盲测者看首屏 3 秒描述题材）复核视觉去博彩效果，不只依赖关键词扫描。
3. **Tripo 硬性要求**：必须实际使用 Tripo Studio / API 生成 3D 模型用于实机（含外壳工业饰件、拉杆手柄、10 个物理模块、3 枚可 360° 检视的雕塑级通关徽章），并留存 `docs/tripo-proof/`（原模 / 压模 / 实机着色三对照图）。
4. **butler 自主研发与无人值守合并契约**：
   - `packages/core` 零渲染/DOM 依赖，纯 TS 确定性运行；
   - Web 端支持 `?test=1&seed=<int>` 确定性测试模式：仅在测试模式挂载只读 `window.__RIG0_TEST__.getScreenPoints()`（由真实 Three.js 物体经相机投影算 2D 坐标），Playwright 走真实 Pointer 拖拽，禁止绕过渲染层直调 `core`；
   - `.butler/merge-gates.json` 统一经 **`scripts/run-gate.sh`** 调用（自动探测并加载 `$HOME/.nvm` 节点 PATH，按 `package-lock.json` sha256 与 `node_modules/.lock-hash` 比对并在不一致时自动执行 `npm ci --prefer-offline`），避免本机 launchd 无人值守环境报 `npm: command not found` 或主检出 `node_modules` 漂移；
   - **按真实 WIP=2 排期**（butler 当前常驻默认上限为 2）；第 1 批一次锁全运行与测试依赖（含 Playwright）；第 2 批先合入 0.5 天契约冻结卡（锁死完整 `types.ts` 与事件接口）再开并行泳道，且每张并行卡 `next_step` 明确列全自身带扩展名文件、不触碰共享入口，最后由独立汇流卡接入 `src/main.ts`。
5. **交互与音频合规**：
   - 固定机位，**禁止自由 `OrbitControls`**（避免与拖拽模块冲突）；
   - `dragSnap.ts` 强制使用 **Pointer Events（`pointerdown/move/up` + `setPointerCapture`）+ `canvas { touch-action: none; }`**，保住移动端/平板试玩流量；
   - Web Audio `AudioContext` 仅在首次用户手势后解锁，兼容 itch.io 等 iframe 策略。

---

## 3. 方案设计

### 3.1 技术栈与并行目录所有权
- **框架选型**：`Vite + TypeScript + 原生 Three.js` + 原生 DOM 极薄 HUD + 纯 Web Audio 合成器 + `Vitest` + `Playwright`。
- **目录所有权**：

| 目录 | 职责 | 依赖规则 |
|---|---|---|
| `packages/core/` | 纯 TS 确定性模拟核心：PRNG、1D 滚轮 Symplectic Euler 力矩核、LUT 查表与纯函数概率估计、10 模块 `RigModifier`、5 关与 `UNIT-00` 预告反制、肉鸽三选一、10,000 局蒙特卡洛 | 禁止 import `three`、DOM 或 WebWorker API |
| `packages/scene/` | Three.js 场景、Web Worker 异步概率预览壳、精确内框架 + Tripo 饰件装配、哑光 Toon+平滑法线描边管线、`256×128` LED 点阵 `CanvasTexture`（脏标记刷新）、Pointer 磁吸拖拽、侧窗齿轮与拉杆动画 | 仅消费 `packages/core` 只读状态与事件回调 |
| `packages/audio/` | 纯 Web Audio API 工业合成器音效（齿轮咔哒、磁铁吸附、拨动开关、点阵升调、目标对齐和弦） | 独立事件监听，零大音频文件 |
| `packages/assets/` | `manifest.json`（含 `preload`/`targetExtent`/`attachOrigin`）、Tripo GLB、`gltf-transform` 压缩脚本、**缺省程序化占位体工厂** | 代码卡不被真实模型阻塞 |
| `packages/ui/` | 纯图标质检单、过关三选一托盘、1 秒重开按钮、360° 徽章检视架 | 不直接操作 Three 场景图 |
| `src/` | 极薄装配入口 `main.ts`（解析 `?test=1&seed=N`、串联各包） | 仅由骨架卡与最终汇流卡修改 |

### 3.2 核心数学模型（1D 确定性力矩方程与快速采样）
滚轮采用 **3 个单自由度角运动学 ODE**，使用 **Symplectic（半隐式）Euler 积分**（`ω_{n+1} = ω_n + τ_net(θ_n, ω_n)·dt`，`θ_{n+1} = θ_n + ω_{n+1}·dt`），固定整数 tick 步长 `dt = 1/120 s`：

1. **角度坐标系与 8 格精确环形排布**：
   - `θ = 0` 定义为**正前方观测窗中心线**；每根滚轮均布 `N = 8` 格（每格 `45°`，槽中心 `φ_k = k·π/4`，`k ∈ {0..7}`）：
     - `k = 0`：**主目标标靶**（已拍板 **`0` 归零校准标靶 ZERO LOCK**，高磁导核心 `μ_mag = 1.0`）；
     - `k = 2, 6`：**次级铁质齿轮**（低磁导干扰槽 `μ_mag = 0.25`，与主目标呈 4:1 磁响应差——单磁铁即可把主目标显著拉出波峰，同时保留次级尖峰供 `repulsor_block` 进一步提纯）；
     - `k = 1, 3, 4, 5, 7`：**普通/干扰槽**（`μ_mag = 0`，其中 `k = 4` 为对面重干扰叉号，受 `repulsor_block` 强排斥）。
2. **力矩方程与停机硬保护**：
   ```
   τ_net(θ_i, ω_i) = -c_damp * ω_i
                   + τ_detent(θ_i)               // 8 槽机械棘爪势能 -A_d * sin(8 * θ_i)
                   + τ_wedge(θ_i, ω_i, tools)    // 校准楔低速定向软漏斗力矩（无硬瞬移）
                   + τ_magnet(θ_i, tools)        // 磁铁/线圈按槽位 μ_mag 施加定向引力矩
                   + τ_gravity(θ_i, tools)       // 配重块使目标槽在观测线 θ=0 达势能最低点 -A_g * sin(θ_i)
                   + τ_repel(θ_i, tools)         // 斥力块推离干扰槽（含次级铁齿轮/叉号）
                   + τ_coupling(θ_prev, tools)   // 联动齿轮/偏心凸轮跨轮耦合力矩
   ```
   - **防永动与停机判据**：当 `|ω_i| < 0.08 rad/s` 且 `|τ_net| < τ_eps` 连续 12 ticks（0.1s）判定该轮停稳并吸附最近槽中心；全局硬上限 **`MAX_TICKS = 600`（5s）**，触顶强制收敛最近槽并记录 `clampedTick` 诊断标志（CI 断言模拟中触顶率 = 0）。
   - **逐列停转与耦合优先级**：默认初角速度设严格递增梯度 `ω_0 < ω_1 < ω_2`，保证左 → 中 → 右依次停转（为 `gear_2to1` / `cam_eccentric` 提供因果顺序）；当 L3 机械咬合或 `pin_dual` 生效时，被耦合两轮共享统一初速与相移约束，覆盖为**同步停转**。
   - **无穿帮 `wedge_yellow`**：通过**可调减速阻尼带 + 低速软漏斗势能**（扩大目标格吸引盆并缩窄初角速度抖动区间）实现，绝对禁止低速瞬移或硬墙卡死。
   - **`weight_matte` 单件上限约束**：重力势能 `A_g` 设定为高于棘爪势能的适中比值，使单件 `weight_matte` 仅将单轮命中率抬至 **45%–55%**，绝不单件 100% 通杀，必须配合齿轮/凸轮冲上 85%+。
3. **10ms 实时概率屏加速架构（杜绝主线程卡顿与图实不符）**：
   - 每次工具变动时，先将单轮静态力矩 `τ_static(θ)` 预编译为 **256 格角度查表 LUT**（积分循环内 0 次 `Math.sin`，速度提升 ~15×），并与 `runSpin` **共用同一 Symplectic 积分核**；
   - 前台预览跑在 **Web Worker（latest-only 去抖，N = 512 分层初速采样）**，单次更新 < 8ms 不阻塞 3D 渲染；
   - Vitest 硬断言：`estimateProbabilities` 与 `runSpin` 10,000 次蒙特卡洛分布总变差距离 **TVD < 0.03**，保证“点阵怎么绿、拉杆就怎么中”。

### 3.3 锚点拓扑表、10 模块 × 3 流派与 5 关递进

#### 锚点拓扑表（步骤 2 `types.ts` 一次性定型，禁止后期推翻）

| 锚点 ID | 机身物理位置 | 允许模块标签 | 作用滚轮 | 容量 |
|---|---|---|---|---|
| `bottom_0/1/2` | 3 根滚轮正下方槽位 | `wedge`, `clamp` | 对应单轮 `i` | 每槽 1 |
| `side_left_0/1` | 机箱左侧面（上下 2 位） | `magnet`, `repulsor`, `weight` | 左轮 100%，中轮 35% 衰减 | 左侧最多 2 |
| `side_right_0/1` | 机箱右侧面（上下 2 位） | `magnet`, `repulsor`, `weight` | 右轮 100%，中轮 35% 衰减 | 右侧最多 2 |
| `top_bridge_0/1` | 滚轮间顶部桥接孔（0-1 / 1-2） | `pin`, `coil` | 相邻两轮或全机磁铁 | 每孔 1 |
| `window_gear_0/1` | 左侧熏黑亚克力窗内（2 轴位） | `gear`, `cam` | 跨轮传动（左→中 / 全三轮） | 每轴 1 |
| `panel_switch_0` | 右侧面板独立拨动开关位 | `switch` | 全机生效 | 1 |

#### 10 模块 × 3 流派（含生命周期规则）
- **生命周期统一规定**：所有「弹飞 / 震落」效果**仅限本杆或本关退回工具盒（下一杆可重装或本关锁定该槽），过关后工具盒全量复原，绝不整局永久销毁工具**。
- **短局防稀释与选牌时序**：开局自带 `wedge_yellow` + `magnet_orange`；**每打通 L1/L2/L3/L4 后（进入下一关前）各触发 1 次过关三选一**（全流程共 4 次选牌）；L1 过关后**不刷违禁件**（先熟悉基础流派）；L2–L4 过关三选一保证**至少 1 张与已持有模块同流派的协同件**；L2 起 **1 杆通关** 时下一轮三选一必刷 1 个橙黑违禁件。
- **10 模块清单**：
  1. `wedge_yellow`（初始｜物理卡死流｜`bottom_*`）：软漏斗减速带，单轮命中率由 12.5% 抬至 ~50%。
  2. `pin_dual`（物理卡死流｜`top_bridge_*`）：锁紧相邻两轮同步停转与相对相位差。
  3. `clamp_overdrive`（违禁｜物理卡死流｜`bottom_*`）：将单轮强锁至 95% 绿区，拉杆后弹回工具盒且本关该槽冷却 1 杆。
  4. `magnet_orange`（初始｜磁场引力流｜`side_*`）：定向磁力矩吸引主目标（`μ=1.0`）与弱吸铁齿轮（`μ=0.25`）。
  5. `coil_bipolar`（磁场引力流｜`top_bridge_*`）：全机已装磁铁引力 ×1.5、压低次级铁齿轮响应，并将侧置磁铁磁场以 50% 耦合传导至对侧第三根滚轮（保证磁场流覆盖全三轮）。
  6. `repulsor_block`（磁场引力流｜`side_*`）：强排斥干扰叉号与次级铁齿轮，把磁场流主目标提纯至 85%+。
  7. `weight_matte`（齿轮重力流｜`side_*`）：为目标槽挂平衡配重使 `θ=0` 成势能谷（单件抬升至 ~50%）。
  8. `gear_2to1`（齿轮重力流｜`window_gear_*`）：左轮命中目标时给中轮注入强正向相位牵引。
  9. `cam_eccentric`（齿轮重力流｜`window_gear_*`）：前两轮越接近目标，第三轮目标势阱深度指数放大。
  10. `switch_overload`（违禁｜齿轮重力流｜`panel_switch_0`）：扳下后本杆全机工具效力 ×2，拉完随机震落 1 件外部工具回工具盒。

#### 5 关递进（3–5 分钟，含预告式反制）
- **L1（30s｜零字引导）**：目标「任意双目标对齐」，限 **5 杆**；高亮引导玩家连续放置 `黄色校准楔`（`bottom_1`）+ `安全橙磁铁`（`side_left_0`），**按引导摆放后 5 杆累计通关率 ≥ 95%**，彻底杜绝教学关翻车；过关后进入首次三选一（基础池，无违禁件）。
- **L2（45s｜流派成形）**：目标「4 杆内累计命中 2 次双目标，或 1 杆直出三连对齐」（限 4 杆）；检验首轮选牌后的协同效应，过关后进入第 2 次三选一（自 L2 起启用 1 杆通关必刷违禁件）。
- **L3（60s｜机械咬合）**：目标「三连对齐」，限 4 杆；左中两轮默认机械咬合（同步停转），逼玩家利用联动/配重/磁场组合。
- **L4（60s｜过载限制）**：目标「3 杆内累计命中 2 次双目标或 1 次三连」，限 3 杆 + 过载红灯（机身同侧最多装 1 件），考验左右均衡与跨轮联动。
- **L5（60s｜`UNIT-00` 预告式反制高潮）**：**拉杆前由机顶红灯与点阵图标明确预告本杆反制动作**（例如：`中轮本杆将附加 +1 格相位偏移` 或 `左锚点拉杆后释放震荡波`），且偏移已计入实时 LED 概率屏——玩家可主动顺势利用偏移（提前把波峰调到前 1 格让机器帮你推正）或换位抗震，变“脸黑惩罚”为“见招拆招的解谜高潮”；通关爆闪并弹出第零号 3D 雕塑徽章，切入 *Beyond Chapter Zero* 收尾页。

### 3.4 机台装配、着色管线与 Tripo 资产策略
- **精准内框架 + Tripo 模块化外饰（彻底避开 Blender 布尔开窗黑洞）**：
  - 滚轮腔体、3 块 LED 屏、拉杆转轴、熏黑侧窗框和 **12 个吸附锚点** 坐标由 **程序化精准内框架** 固定，保证毫米级对齐、零穿模；
  - **14 个 Tripo GLB 资产**全部落在视觉回报最高且零开窗风险的位置：**1 组机台外廓护甲与拉杆手柄**（GLB 内拆为独立命名子节点 `body_shell` 与 `lever_handle`，手柄枢轴归位于转轴原点，确保拉杆动画不带动护甲旋转）+ **10 个高辨识度工业改装模块** + **3 枚复杂雕塑级通关纪念 3D 徽章**（支持通关后 360° 旋转把玩，保留 Tripo 烘焙法线/AO 细节而非纯色平涂，打穿「最佳 Tripo 应用奖」）。
- **着色与描边管线**：
  - 统一色板：哑光灰白 `#EDEDEA`、炭黑 `#1E1F22`、安全橙 `#FF5A1F`、校准黄 `#FFD000`、LED 绿 `#22E568`、LED 红 `#FF2E2E`、描边 `#141416`。
  - `MeshToonMaterial` 配套 3 阶梯度图，强制 `minFilter = magFilter = THREE.NearestFilter` 且 `generateMipmaps = false`。
  - Outline 采用**构建/加载期预计算位置焊接平滑法线（`aSmoothNormal`）+ 屏幕空间等宽外扩**；若实机探针发现 Tripo 非水密薄壳仍破面，直接启用降级预案（深度+法线缓冲后处理描边）。
  - LED 滚轮与概率柱状图使用 **`256×128` 清晰圆点阵列 `CanvasTexture`** + 脏标记按需上传（概率屏仅在模块变动或预告变更时重绘，不每帧上传纹理）。
- **资产清单与压缩**：`packages/assets/manifest.json` 为每个 GLB 登记 `id`、`path`、`preload`、`targetExtent`（精确目标三维尺寸，防止开关和线圈一样大）、`attachOrigin`（吸附基准面），由 `optimize.mjs` 统一压面（≤ 2,500 tris）+ meshopt 压缩 + 归一化。

### 3.5 已知取舍
1. **放弃线上实时 Tripo API 生成**：全离线预生成 14 模型入包，彻底消除试玩节高峰 API 限流、几十秒白屏与公开页面密钥防刷风险。
2. **放弃 3D 刚体物理引擎**：采用确定性 1D Symplectic 力矩核 + 离散锚点吸附，换取 100% 回放一致性、8ms 实时概率屏与蒙特卡洛自动化平衡验收。

---

## 4. 不做什么（范围红线）
- 不做货币、筹码、商店、赔率表、内购与任何博彩术语；
- 不做长文本对话、人物建模与骨骼动画；
- 不做超过 10 模块 / 5 关的横向内容膨胀（12/20 硬冻结范围）；
- 不做独立移动端竖屏布局（以桌面 16:9 为主，通过 Pointer Events 保住移动端基础可玩性）。

---

## 5. 验收标准（覆盖完成度 5 档）

- [ ] **① 代码、类型与依赖隔离**：`bash scripts/run-gate.sh typecheck` 退出码 0；`packages/core` 零 `three`/DOM import（grep 命中 0）。
- [ ] **② 快速单测与蒙特卡洛平衡**：
  - `bash scripts/run-gate.sh test`（快速核心单测，< 3s）全绿：同种子回放停位偏差 === 0、`MAX_TICKS` 触顶率 === 0、纯函数 `estimateProbabilities`（LUT + 512 分层采样）与 `runSpin`（LUT 核 10,000 次）分布 `TVD < 0.03`、磁铁/楔子/配重/联动方向性与边界全过；
  - `bash scripts/run-gate.sh balance`（10,000 局蒙特卡洛套件）全绿：
    - L1–L5 裸机单杆达标率 ≤ 15%；
    - L1 按引导摆放后 5 杆累计通关率 ≥ 95%，首 1–2 次推荐拖拽使目标格概率提升 ≥ +25pp；
    - **防单件通杀**：任意非违禁**单件**模块作用于受影响单轮时，**单轮命中率 ≤ 55%**（其中 `weight_matte` 落在 45%–55%）；
    - 三条流派最优构筑在各关限杆数内通关率 ≥ 90%（覆盖 L2–L5，含 L4 多杆与 L5 `UNIT-00` 预告反制），0 NaN / 0 死局。
- [ ] **② 双层包体与无头 3D 回归**：
  - `bash scripts/run-gate.sh build-budget` 全绿：首屏 JS ≤ 500KB（gzip）、`preload` 首屏 GLB ≤ 1.5MB、总 GLB ≤ 3MB、零外网 CDN 引用；
  - Playwright（`--use-gl=angle --use-angle=swiftshader`）走 `?test=1&seed=42` 与 `?test=1&seed=108` + 1 条 L5 反制路径，通过 `window.__RIG0_TEST__.getScreenPoints()` 执行真实 Pointer 拖拽，断言 0 console/WebGL error、画布非纯色/非黑屏并落关键帧截图。
- [ ] **③ 下游、合并闸与赛事对齐**：`.butler/merge-gates.json` 经 `scripts/run-gate.sh` 在干净 PATH 模拟无人值守环境实跑通过；14 个 Tripo GLB 全部登记在 `manifest.json` 且产出 `docs/tripo-proof/` 三对照图；第 1 批末即完成 1 个真实 Tripo 模型探针与目标 CDN/iframe 实测。
- [ ] **④ 文档同步**：`README.md`、`AGENTS.md`、八关进度表与实际目录及命令完全一致。
- [ ] **⑤ 合规与人工闸**：运行态目录（`src/`、`packages/`、`index.html`、`public/`）由 Node `RegExp` 扫描 `/\b(bets?|betting|jackpots?|casinos?|gambl\w*|wager\w*|payouts?|poker\s*chips?)\b|赌博?|筹码|赔率|金币|钞票/i` 命中 0；人类亲自通过 **第 1 批灰盒止损门** 与 **第 3 批盲测门（含 3 秒首屏去博彩冷测 + 20 秒首次变绿实测 + 手机触屏冒烟）**；**本 plan 状态字段改 `done`**。

---

## 6. 分批任务拆解（文件级 change-point 清单）

### 第 1 批：立项骨架 + 极简灰盒止损原型 + 两条前置探针（2–3 天）

#### 步骤 1：仓库骨架、依赖锁定与无人值守合并闸
- `docs/plans/2026-12-05-rig-zero-plan.md`
  - [x] 评审收敛后写入批准记录与第 3 关摘要
- `.gitignore`
  - [x] 忽略 `node_modules/`、`dist/`、`.butler-commit.md`、`.butler-verify.md`、`.butler-persona.md`、`test-results/`、`playwright-report/`
- `AGENTS.md` / `README.md`
  - [x] 定义目录所有权、worktree 依赖口径、`?test=1&seed=N` 契约、去博彩红线与自检命令
- `scripts/run-gate.sh`
  - [x] 自动加载 `$HOME/.nvm` 节点 PATH；校验 `package-lock.json` sha256 与 `node_modules/.lock-hash`（缺或漂移时执行 `npm ci --prefer-offline`）；分发 `typecheck` / `test` / `balance` / `build-budget`
- `.butler/merge-gates.json`
  - [x] 声明合并闸：`typecheck`、`test`、`build-budget`（均走 `bash scripts/run-gate.sh ...`）
- `scripts/check-budget.mjs`
  - [x] 校验产包首屏 JS ≤ 500KB gzip、`manifest.json` 中 `preload` GLB ≤ 1.5MB、总 GLB ≤ 3MB、运行态目录零博彩词（精确正则）与零外网 CDN
- `package.json` / `package-lock.json` / `tsconfig.json` / `vite.config.ts` / `index.html` / `src/main.ts`
  - [x] 一次性锁定 Vite、TypeScript、Three.js、Vitest、Playwright、meshopt/gltf-transform 依赖与 `packages/*` 路径别名；提前搭建 `packages/assets/{manifest.json,scripts/optimize.mjs,src/placeholders.ts}`、`packages/audio/src/synth.ts`、`packages/ui/src/hud.ts` 骨架
- **完成标志**：`env -i HOME="$HOME" PATH="/usr/bin:/bin:/opt/homebrew/bin" bash scripts/run-gate.sh typecheck` 与 `test`、`build-budget` 全绿
- **依赖**：无

#### 步骤 2：极简灰盒闭环 + 双探针（先验好玩度与技术底线）
- `packages/core/src/rng.ts`
  - [x] 实现 Mulberry32 Seeded PRNG
- `packages/core/src/types.ts`
  - [x] 一次性定型完整版锚点拓扑、8 格符号表、`RigModifier` 接口、5 关/反制/肉鸽三选一事件数据结构
- `packages/core/src/torque.ts`
  - [x] 实现 Symplectic Euler 1D 积分器、256 格静态力矩 LUT、`MAX_TICKS=600` 停机护栏与同步/逐列耦合规则
- `packages/core/src/modifiers.ts`
  - [x] 实现 2 个初始模块：`wedge_yellow`（软漏斗减速带）与 `magnet_orange`（主目标 `μ=1.0` / 铁齿轮 `μ=0.25`）
- `packages/core/src/sim.ts`
  - [x] 实现纯 TS `runSpin` 与 `estimateProbabilities`（256 格 LUT + 512 次分层采样，零 WebWorker/DOM 依赖）
- `packages/core/src/levels.ts`
  - [x] 配置 L1（双目标引导，限 5 杆，按引导 ≥95%）与 L2（双目标×2 或三连×1，限 4 杆）
- `packages/core/src/__tests__/torque.test.ts`
  - [x] 单测：同种子零偏差、`MAX_TICKS` 零触顶、纯函数 `estimateProbabilities` 与 `runSpin`（LUT 核 10,000 次）TVD < 0.03、磁铁/楔子方向性、L1 按引导 5 杆 ≥95%、非违禁单件单轮命中率 ≤ 55%
- `packages/scene/src/probWorker.ts`
  - [x] 浏览器侧 Web Worker 异步封装 `packages/core/src/sim.ts`（latest-only 去抖，单次预览 < 8ms）
- `packages/scene/src/toonOutline.ts` / `packages/scene/src/ledCanvas.ts`
  - [x] 实现风格 4 哑光 Toon+平滑法线描边管线（描边禁射线检测）与 `256×128` 圆点阵列 LED 滚轮/概率柱状图 `CanvasTexture`（脏标记刷新）
- `packages/scene/src/machineGreybox.ts`
  - [x] 实现精准内框架白盒三滚轮机台（风格 4 色板、红球拉杆、侧窗占位齿轮、全量锚点高亮）
- `packages/scene/src/dragSnap.ts`
  - [x] 实现 **Pointer Events（`pointerdown/move/up` + `setPointerCapture` + `touch-action: none`）** 拖拽吸附，固定相机无 `OrbitControls`
- `packages/scene/src/scene.ts` + `src/main.ts`
  - [x] 串联核心、Worker 概率屏与灰盒场景；在 `?test=1` 暴露只读 `window.__RIG0_TEST__.getScreenPoints()`；通过事件回调桥接 `packages/audio/src/synth.ts`（零跨包耦合）
- **双前置探针（探针 B 已完成，待探针 A）**：
  - [ ] 探针 A（Tripo 着色探针）：用刚注册的 Tripo 账号试生 1 个工业磁铁 GLB，走通 `optimize.mjs -> MeshToonMaterial(NearestFilter) + aSmoothNormal Outline` 实机渲染，确认无非水密破面；
  - [x] 探针 B（托管探针）：已通过 `scripts/deploy-cf.sh` 推至 Cloudflare Pages（`https://rig-zero.pages.dev`）；实测直连热加载 1.17s、桌面 Playwright 真实 Pointer 拖拽+拉杆全过（0 errors）、竖屏手机自适应取景+触控全过、跨站 `<iframe>` 嵌入手势解锁 `AudioContext=running`。
- **完成标志**：快速单测全绿；本机与线上灰盒可拖黄楔/橙磁铁看点阵实时变绿、拉杆通关 L1→L2
- **🛑 人工止损闸（第 1 批收尾｜2026-12-05 已触发重构）**：开发者实测 `https://rig-zero.pages.dev` 灰盒后确认三项硬伤——① 新手引导极弱且全屏焦点错误落在拉杆上；② 1D 力矩重算对玩家不可见、拉杆结算缺乏爽感与奖励；③ 三滚轮 + `HIT %` 贴近老虎机视觉语法且展示不出 Tripo 3D 威力。已与 Opus 5.5、ZCode GLM-5.4 完成重构会诊并把含异步对抗的两套候选方案（A 合成反应堆 / B `UNIT-0` 单轨对撞）落盘至 `docs/plans/2026-12-05-rig-zero-v2-candidates.md`，待拍板启动 butler `WIP=2` 并行原型赛。

### 第 2 批：Tripo 资产入库 + butler 多仓并行量产（8–10 天｜按 WIP=2 排期｜另批）
- **步骤 3（资产与契约冻结，约 2–3 天）**：
  - Tripo 生成 ~25 备选 → 用户筛定 14 个 GLB（外壳饰件/手柄 + 10 模块 + 3 雕塑徽章，保留细节法线/AO）→ `optimize.mjs` 压缩入库写全 `manifest.json`；
  - 合入 0.5 天契约冻结卡（锁死全包共享接口，后续 4 泳道严格不碰 `src/main.ts`）。
- **步骤 4（butler 按 WIP=2 分两波并发，每张卡显式列文件清单，约 5–7 天）**：
  - 波次 1（`packages/core` + `packages/audio`）：补齐其余 8 模块、L3–L5（含 `UNIT-00` 预告反制）、肉鸽三选一、10,000 局 `npm run test:balance`；并行完成 Web Audio 工业合成器音效。
  - 波次 2（`packages/scene` + `packages/ui`）：替换 Tripo 资产 + 侧窗齿轮联动 + 360° 徽章陈列；并行完成纯图标质检单、三选一托盘、1 秒重开。
  - 汇流卡：`src/main.ts` 接入四包 + `e2e/` Playwright 多种子（`seed=42`/`108` + L5 反制）真实 Pointer 拖拽回归 + 将 `balance` 挂入 `.butler/merge-gates.json`。

### 第 3 批：范围冻结 + 手感精调 + 盲测 + 参赛 5 件套（12/20–12/31｜另批）
- **步骤 5（12/20–12/25）**：硬冻结范围；真机精调 4 手感参数（阻尼/逐列减速/Hitstop/吸附容差）；3–5 人冷启动盲测（含 3 秒首屏去博彩冷测、20 秒首次变绿实测、手机触屏冒烟）并修卡点。
- **步骤 6（12/26–12/30 专攻宣传与预演，12/31 上线）**：
  - 专留 4 天制作赛事 5 件套：正式上线网址、玩法概念说明、`docs/tripo-proof/` 三对照图、Devlog、30–90 秒 *Beyond Chapter Zero* 实机预告片；
  - 12/30 预发布全链路演练，12/31 正式提交；更新八关进度表并将本 plan 状态改 `done`。

---

## 7. 工作量估算（对齐 WIP=2 现实产能）
- **第 1 批（12/05–12/08）**：2–3 天（骨架 + 灰盒 + 1 模型着色探针 + 托管探针）
- **第 2 批（12/09–12/19）**：8–10 天（Tripo 筛选入库 + 契约冻结 + butler WIP=2 两波并行 + 汇流）
- **第 3 批（12/20–12/31）**：11 天（手感精调与盲测 5 天 + 预告片/Devlog/5 件套 4 天 + 预发布缓冲 2 天）

---

## 8. 决策记录（已拍板）
1. **核心目标符号（2026-12-05 已拍板）**：采用选项 A —— 高对比度工业校准标靶 **`0-0-0`（归零校准 / ZERO LOCK）**。
2. **线上托管探针平台（2026-12-05 已拍板）**：采用 **Cloudflare Pages**（第 1 批末探针 B 实测国内外访问与 iframe 音频解锁）。
