# RIG-0 派工单（角色与顺序见 skill）

> **方法论正文不在这里**，在 `minigame-craft` skill 的 `references/roles-and-order.md`
> （本机路径 `~/.agents/skills/minigame-craft/references/roles-and-order.md`，
> 仓库 [whyiyhw/agent-skills · skills/minigame-craft](https://github.com/whyiyhw/agent-skills/tree/main/skills/minigame-craft)）。
> 那份是跨项目复用的判断依据（八角色 / 四条硬顺序 / 成对护栏 / 反模式 / 最小集）。
>
> **本文件只保留 RIG-0 专属的两样东西**：可直接粘贴的派工单，和本仓的闸门命令与基线。
> 两份并存时以 skill 为准；本文件只补充「这个仓怎么落地」。

## 何时读哪份

| 你要做的事 | 读哪里 |
|---|---|
| 判断「该由谁做、按什么顺序、什么算收敛」 | skill 的 `references/roles-and-order.md` |
| 给某个 agent 派活、或者自己验收它交的东西 | 本文 §1 派工单 |
| 查某个门禁现在该是多少、怎么跑 | 本文 §2 |
| 想给别的小游戏复用这套 | skill（不要 copy 本文） |

---

## §1 派工单（整段粘贴，不要改）

```text
你是本批任务的【实施者】，不是【评审者】。你不给自己签发任何结论。

## 你只做这些
按已批准方案实施代码，并在每一步之后跑对应门禁。改前必须先 grep 定位、再 read 精确行，
禁止凭记忆改代码。

## 你不做这些（全部由别人做，你只交材料）
- 不评判「做得好不好」「数值合不合理」「题目够不够难」
- 不给自己批红队结论（红队必须异源：换 lane 或由人类做）
- 不改闸门阈值、不删断言、不把失败测试跳过或标 skip
- 不 commit、不 push、不部署（除非派工单里明确写了）
- 不改 AGENTS.md

## 硬红线（逐条自查）
1. 功能验收用「打得穿 / 坏功能 / 不阻塞」三级口径，不用「感觉」「基本」。
2. 玩家可见文案中英成对，走 `packages/core/src/i18n.ts` 词典，禁止硬编码单语言。
3. JS gzip ≤ 500KB。
4. 每完成一个子项就跑：bash scripts/run-gate.sh typecheck / test / build-budget；
   改动战斗或关卡数值时加跑 npx vitest run packages/core/src/__tests__/<套件>.balance.test.ts。
5. 长任务用后台跑，不要阻塞：e2e-campaign ~5 分钟、e2e-two-page ~12 分钟、e2e-lab ~5 分钟。
6. 新增 UI 必须补 e2e 断言 + 三视口截图（1280×800 / 1366×768 / 390×844），并自己看图确认
   无裁切、无英文溢出、无横向滚动。

## RIG-0 特有红线
- 去博彩词：工业口径 = 废件 / 熔焊 / 残骸拆解 / 蓝图。`build-budget` 会自动扫禁词。
- `packages/core/` 禁止 import three / DOM / WebWorker（`build-budget` 会自动核）。
- `lab.balance.test.ts` 的 G10b（「装最重也能过」）已于 v0.6.0 收口：改动是**题目**，不是阈值
  （lab-06 敌车补前铲、lab-08 箱子加焊枪挤掉最重位）。这类闸门不许放宽，只许改题面。

## 收工只交这四样（不要写自我评价）
1. 改了哪些文件、每个文件改了什么（一句话一条）
2. 门禁数字（基线 → 本次实测），任何一项下降必须显式说明原因
3. 遗留问题 + 明确「没做的事」
4. 给下一角色的材料：新增或改动的关卡表 / 常量 / 阈值 / 复现命令
```

---

## §2 本仓闸门与基线

跑法统一走 `bash scripts/run-gate.sh <gate>`（自动加载 nvm，`package-lock.json` 变化时 `npm ci`）。

| 门禁 | 命令 | 基线（2026-12-14 起） |
|---|---|---|
| 类型 | `bash scripts/run-gate.sh typecheck` | 0 错（含 `functions/tsconfig.json`） |
| 单测 | `bash scripts/run-gate.sh test` | 见 `git log` 最新提交记录（只增不减） |
| 平衡 | `bash scripts/run-gate.sh balance` | `campaign.balance` 11/11、`balance.balance` 11/11；唯一失败是 `lab-06`/`lab-08` |
| 包体＋合规 | `bash scripts/run-gate.sh build-budget` | JS gzip ≤ 500KB、0 博彩词、0 外链、core 零越界 |
| 战役 e2e | `node scripts/e2e-campaign.mjs` | 多视口，含 `gate` / `polish-*` pass |
| 肉鸽 e2e | `node scripts/e2e-two-page.mjs` | 929 项起 |
| 实验室 e2e | `node scripts/e2e-lab.mjs` | 198 项 |

**基线数字不要写死在文档里**（会静默过期）。当前值看最近一次提交的 message，或直接跑一遍。

---

## §3 本仓的实测依据（为什么有这套流程）

详细记录在 `docs/plans/*` 的「八关进度表」：

| 坑 | 在哪 | 结论 |
|---|---|---|
| 先调数值再出题 → 题目被数值反推 | `2026-12-14-…campaign-plan.md` Phase 2 | 敌车经**三轮**求解器重调才双向达标 |
| 只测一侧护栏 → 滑向另一侧缺陷 | 同上 | 上限侧最终**明写接受**「★2 白件最多偷过 ≤3 关（16 关）」 |
| 同源评审漏项 | `2026-12-13-lab-goal-v2-plan.md` | 增援第 2 路（网页版 Gemini）补出 **5 条**主通道全漏的发现 |
| 作者看着代码判「看不看得懂」 | `docs/audit/2026-12-13-lab-retest-2.md` | 34 份盲测里目标对照只有 **2/6** |
| 题目捷径没堵 → 单调策略可通关 | `lab-06`/`lab-08` G10b | 红了 4 个批次；v0.6.0 靠**改题面**（不是放宽阈值）收口 |

要改这套流程，改 skill，不改本文。
