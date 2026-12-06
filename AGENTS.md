# RIG-0 仓库工作规则

> 本仓库为 `whyiyhw/rig-zero`（Tripothon S1.5 Game Jam 参赛项目）。所有面向本仓工作的 agent 必须遵守以下契约；工程实施方案见 `docs/plans/2026-12-05-rig-zero-plan.md`。

## 目录所有权（并行隔离）
- `packages/core/`：纯 TS 确定性物理与规则核心。**禁止** import `three`、DOM 或 WebWorker API。
- `packages/scene/`：Three.js 渲染、Toon+Outline 着色、LED `CanvasTexture`、Pointer Events 拖拽吸附、Web Worker 概率壳。
- `packages/audio/`：纯 Web Audio API 工业合成器音效（零大音频文件，首次用户手势解锁）。
- `packages/assets/`：`manifest.json`、Tripo GLB、`optimize.mjs` 与缺省程序化占位体工厂。
- `packages/ui/`：极薄原生 DOM HUD（纯图标质检单、肉鸽三选一、重开、徽章架）。
- `src/`：极薄装配入口（仅骨架卡与汇流卡修改；并行卡不得触碰 `src/main.ts`）。

## 依赖与合并闸
- 本机 `node`/`npm` 可能位于 `$HOME/.nvm`，**所有门禁与验证统一走 `bash scripts/run-gate.sh <typecheck|test|balance|build-budget>`**（自动加载 nvm 并在 `package-lock.json` 变化或缺失 `node_modules` 时执行 `npm ci --prefer-offline`）。
- 仓库合并闸定义在 `.butler/merge-gates.json`，每次合并前由 butler 自动执行。
- 禁止引入运行时外网 CDN 链接（`MeshoptDecoder` 等依赖必须本地打包）。

## 硬红线
1. **去博彩合规**：运行态代码与前端资源（`src/`、`packages/`、`index.html`、`public/`）严禁出现博彩相关术语、货币/筹码/赔率/内购元素；核心目标为工业归零标靶 **`0-0-0`（ZERO LOCK）**。
2. **包体预算**：首屏 JS ≤ 500KB（gzip），`preload: true` 首屏 GLB ≤ 1.5MB，总 GLB ≤ 3MB。
3. **测试契约**：Web 端保留 `?test=1&seed=<int>` 确定性模式并仅在该模式挂载只读 `window.__RIG0_TEST__.getScreenPoints()`，Playwright 必须走真实 Pointer 拖拽，禁止绕过渲染层直调 `core`。
4. **交互底线**：固定机位，禁止 `OrbitControls`；拖拽统一使用 Pointer Events + `setPointerCapture` + `touch-action: none`。
