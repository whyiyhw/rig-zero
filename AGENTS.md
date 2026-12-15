# RIG-0 仓库工作规则

> 本仓库为 `whyiyhw/rig-zero`（Tripothon S1.5 Game Jam 参赛项目）。所有面向本仓工作的 agent 必须遵守以下契约；当前线上为极简双模式（默认 `/` 进 6 轮肉鸽 + `?mode=sandbox` 自由试车台），战役方案见 `docs/plans/2026-12-14-rig-zero-breakout-campaign-plan.md`（历史基线保留 `docs/plans/2026-12-06-rig-zero-v2-plan.md`）。

## 目录所有权（并行隔离）
- `packages/core/`：纯 TS 确定性 2.5D 单轨物理、道具/羁绊、`?vs=CODE`、契约定义与 `i18n` 词典；自由试车台内核（`sandbox.ts`）与战役内核（`campaign.ts` 存档/拆件/升星、`campaignLevels.ts` 关卡表、`clashTypes.ts` 的 `TrackMod` 环境词条）。**禁止** import `three`、DOM 或 WebWorker API。
- `packages/scene/`：Three.js 渲染、Toon+Outline 着色、LED `CanvasTexture`、发车/超频操纵台、Pointer Events 拖拽吸附、工位态 0 号骨架与零件星级渲染。
- `packages/audio/`：纯 Web Audio API 工业合成器音效（零大音频文件，首次用户手势解锁）。
- `packages/assets/`：`manifest.json`、Tripo GLB、`scripts/optimize.mjs`、`src/loader.ts` 与潮玩程序化部件工厂（`proceduralParts.ts`）。
- `packages/ui/`：极薄原生 DOM HUD（双语切换、6 轮与完整性状态、折叠悬赏卡、`UNIT CODEX`、《出厂/报废证》、异步幽灵客户端；试车台侧 `sandboxHud.ts`；战役侧 `hubHud.ts` 零号调机台工位与 `campaignStorage.ts` 持久存档）。
- `functions/`：Cloudflare Pages Functions + KV 异步幽灵接口（独立 `functions/tsconfig.json`，仅相对导入 `packages/core/`、禁止 DOM）。
- `src/`：极薄装配入口（单一 `AppShell`：`main.ts`；默认 `/` 进 6 轮肉鸽，`sandbox.ts` 承载 `?mode=sandbox` 自由试车台，`campaign.ts` 承载 `?mode=campaign` 战役路由并保留 `?mode=rogue` / `?vs=CODE` / `?lab=1` 分流；`testBridge.ts` 提供只读测试桥接。并行卡不得触碰 `src/main.ts`）。

## 依赖与合并闸
- 本机 `node`/`npm` 可能位于 `$HOME/.nvm`，**所有门禁与验证统一走 `bash scripts/run-gate.sh <typecheck|test|balance|build-budget>`**（自动加载 nvm 并在 `package-lock.json` 变化或缺失 `node_modules` 时执行 `npm ci --prefer-offline`）。
- 仓库合并闸定义在 `.butler/merge-gates.json`，每次合并前由 butler 自动执行。
- 禁止引入运行时外网 CDN 链接（`MeshoptDecoder` 等依赖必须本地打包）。

## 硬红线
1. **去博彩合规**：运行态代码与前端资源（`src/`、`packages/`、`index.html`、`public/`、`functions/`）严禁出现博彩相关术语、货币/筹码/赔率/内购元素；高风险超频统一使用工业超临界过载与越级悬赏口径。
2. **包体预算**：构建产物全量 JS chunks 合计 ≤ 500KB（gzip），`preload: true` 首屏 GLB ≤ 1.5MB，总 GLB ≤ 3MB。
3. **测试契约**：Web 端保留 `?test=1&seed=<int>` 确定性模式并仅在该模式挂载只读 `window.__RIG0_TEST__`（`getScreenPoints()` 与 `getStatus()`），Playwright 必须走真实 Pointer 拖拽，禁止绕过渲染层直调 `core`。
4. **交互底线**：固定机位，禁止 `OrbitControls`；拖拽统一使用 Pointer Events + `setPointerCapture` + `touch-action: none`。
5. **多语言（i18n）**：所有游戏页面支持多语言（当前 `zh` / `en`，默认 `zh`），语言由注册表驱动——新增语言只加词典与注册项，不改 UI 结构；界面常驻**单个**语言入口（顶栏固定位置的图标按钮，显示当前语言代码，点开为可滚动语言列表），不得占用主操作区；支持 `?lang=<code>` 与 `localStorage` 记忆，未知代码回退 `zh`；所有 HUD、弹窗、3D 铭牌/标签、证书与图鉴文案统一走 `i18n` 词典，严禁在 UI 或场景逻辑里硬编码单一语言文本。
