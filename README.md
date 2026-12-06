# RIG-0（零号调机台 / Calibrator Zero）

面向 **Tripothon S1.5 Game Jam（Chapter Zero）** 的哑光工业玩具风 3D 轻肉鸽概率调机游戏。

你是一名第零批原型机（Batch #000）出厂前夜的红队质检工程师：把物理改装模块（校准楔、安全橙磁铁、配重圆柱、联动齿轮等）吸附到机台锚点上，亲眼把顶部红绿 LED 点阵概率曲线掰向归零标靶 **`0-0-0`（ZERO LOCK）**，再拉下拉杆完成验收。

## 线上试玩与部署

- 线上地址（Cloudflare Pages）：https://rig-zero.pages.dev
- 线上确定性测试模式：https://rig-zero.pages.dev/?test=1&seed=42
- 一键重新构建并部署上线（先过 `build-budget` 门禁）：

```bash
npm run deploy:cf
```

## 快速开始

```bash
npm install
npm run dev
```

打开浏览器后即可拖拽桌面右侧的 **黄色校准楔** 与 **安全橙磁铁** 到机台高亮锚点，观察上方红绿 LED 点阵概率柱实时变绿，点击/拖拽右侧红球拉杆（或按 `Space`）执行校准测试。

- 确定性测试模式：`http://localhost:5173/?test=1&seed=42`

## 验证与门禁命令

```bash
bash scripts/run-gate.sh typecheck
bash scripts/run-gate.sh test
bash scripts/run-gate.sh build-budget
```

## 文档
- 工程实施方案：[docs/plans/2026-12-05-rig-zero-plan.md](docs/plans/2026-12-05-rig-zero-plan.md)
- 仓库协作契约：[AGENTS.md](AGENTS.md)
