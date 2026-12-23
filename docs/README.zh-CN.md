<h1 align="center">Relay</h1>

<p align="center"><a href="../README.md">English</a> · <strong>简体中文</strong></p>

[![Open Source in this Town: Resident](https://opensource-inthistown.com/badge/resident.svg)](https://opensource-inthistown.com/#relay)

Relay 是一个本地优先的多 Agent 协作工作台。跟着一份订单 CSV 看三位成员怎么做出简报，你可以中途决定重复行怎么算，也能在提出修改时看到哪些产物会出新版。

**[在浏览器试跑](#30-秒在浏览器里试跑)** · [看真实 Codex 返工记录](#一次真实-codex-返工改了什么) · [构建 Windows 桌面版](#构建-windows-桌面版)

[多 Agent 协作时，改一张汇总表要重跑哪些任务？](https://yuzhang-zhong.github.io/Relay/zh/) 从九行 CSV 开始，核对只有两项任务更新的版本记录。

[增加渠道表为什么只重跑两项？](https://yuzhang-zhong.github.io/Relay/zh/#downstream) 概况和质检仍是 v1，金额计算与简报先到 v2，修复后再到 v3。将这一做法用于新流程前，先检查记录中各项固定使用的输入版本。

## 这笔订单该不该算两次？

这份演示订单有 9 行，`A002,App,246,paid` 原样出现了两次。字段画像和质量检查已经完成，清洗、统计和简报都在等你确定口径。

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="images/relay-checkpoint.png">
  <a href="images/relay-checkpoint.gif"><img src="images/relay-checkpoint.gif" width="432" alt="看板停在五项任务中的第二项。核对一行完全重复的证据，确认只留首行后，剩余三项依次完成。"></a>
</picture>

**看看板从 2/5 走到 5/5。** 点「核对规则」，可以看到哪份产物发现了重复行。点「确认规则」采用“完全相同的行保留首条”，清洗结果剩 8 行。同一订单号如果其他字段不同，仍会保留。

动图录自 Relay 的本地演示，使用合成订单。[按原尺寸观看 15 秒演示](images/relay-checkpoint.gif)

<a name="核心协作机制"></a>
<a name="跑通一次订单复盘"></a>

### 简报里的 8 行从哪来？

点「整理发现与限制」旁标着 **4** 的交接入口，可以看到它引用的四份上游产物。打开「整理分析数据 v1」就能核对清洗后保留了几行，再往上看「检查数据质量 v1」发现了几行重复。

<details>
<summary>展开交接侧栏，看四份输入和各自的版本</summary>

<a href="images/relay-handoff.png"><img src="images/relay-handoff.png" width="203" alt="简报引用的四份 v1 产物。字段画像读入 9 行，质量检查发现 1 行完全重复，清洗保留 8 行。"></a>

[查看完整任务看板](images/relay-workspace.png)

</details>

### 从私聊发起修改，会动哪几项？

问清道夫“怎么判断重复订单”，消息会留在你们的长期私聊里。输入「请修改检查数据质量任务，列出重复订单的判断依据」，按钮才变成 <strong>「确认重跑 4 项」</strong>。预览列出质量检查、数据清洗、字段分布、整理发现，以及需要再次确认的「认识数据」检查点。字段画像依然是 v1。

<a href="images/relay-rework.png"><img src="images/relay-rework.png" width="203" alt="清道夫的私聊侧栏，输入框上方列出确认发送后重跑的四项任务。"></a>

这张图使用示例对话，截在确认发送之前。切换项目后，仍能从成员目录找到同一位清道夫，接着聊。

## 一次真实 Codex 返工改了什么？

另一次运行用了四项任务和一份合成订单。用户要求按渠道核对金额，发送前提示会重跑**两项**。确认后，金额统计和简报都升到 v2，字段画像和质量检查仍是 v1。

<a href="images/codex-order-rework.png"><img src="images/codex-order-rework.png" width="408" alt="历史 Codex 运行发送前的原始提示，列出金额复算和订单简报两项任务，按钮写着“重跑 2 项”。"></a>

*2026 年 11 月 16 日这次运行中，按下发送按钮前的界面。*

| 版本 | 金额统计和简报发生了什么 |
| --- | --- |
| v1 · 首轮 | 模型读到质量报告写着“待确认”，没有给出总额。 |
| v2 · 确认私聊修改后 | 统计列出线上 570、门店 330。因为输入里缺少批准记录，模型将数字标为试算。 |
| v3 · 补齐批准记录后 | 两项任务按已批准的上游版本重新执行。8 笔订单中有 7 笔金额已知，合计 **900**。订单 `A06` 计入单数，金额保留为空。 |

可以打开这次运行的[输入 CSV](examples/order-review/orders.csv)和[最终 v3 简报原文](examples/order-review/brief-v3.zh-CN.md)，也可以对照[英文案例、版本记录与复算脚本](order-review.md)。

## 30 秒在浏览器里试跑

准备 Node.js 22 或更新版本。服务仅使用 Node.js 内置模块，无需 `npm install`，也不需要先配置模型 API Key：

```bash
git clone https://github.com/yuzhang-zhong/Relay.git
cd Relay
node server.cjs
```

浏览器打开 **<http://127.0.0.1:9382>**（也可运行 `npm start`）。

- **免密钥直接体验**：打开内置的订单数据项目，或点左侧「＋」新建项目并选择 **本地演示**。本地演示使用确定性编排规则与本地数据处理，界面会标明产物来源，不会伪装成大模型输出。
- **体验完整闭环**：启动执行后，工作流会在「认识数据」检查点暂停；确认规则后继续跑完后续节点，点任意节点可查看上游交接版本，点右侧成员可体验修改任务的返工范围预览。

<details>
<summary>可选：在浏览器版接入兼容 OpenAI Chat Completions 的模型服务</summary>

浏览器版支持配置一个兼容 OpenAI Chat Completions 的文本模型接口（需支持 JSON 对象输出，用于团队推荐、步骤编排、任务执行与复核）。服务默认仅监听本机 `127.0.0.1:9382`，可通过 `DJBOARD_PORT` 改用其他端口。

macOS / Linux（`bash` / `zsh`）：

```bash
export DJBOARD_API_KEY="your-api-key"
export DJBOARD_API_BASE_URL="https://api.openai.com/v1"
export DJBOARD_MODEL="gpt-4.1-mini"
node server.cjs
```

Windows（`PowerShell`）：

```powershell
$env:DJBOARD_API_KEY = 'your-api-key'
$env:DJBOARD_API_BASE_URL = 'https://api.openai.com/v1'
$env:DJBOARD_MODEL = 'gpt-4.1-mini'
node server.cjs
```

未设置 `DJBOARD_` 变量时，也会读取同终端已有的 `OPENAI_API_KEY`、`OPENAI_BASE_URL` 与 `OPENAI_MODEL`。远端接口须使用 HTTPS；请求失败会明确报错，不会静默退回本地演示结果。

</details>

### 认一认轨道上的成员

这份订单用到了下图前三位。探针数行和字段，清道夫检查并清洗，寻迹接过清洗结果做统计。其他团队还可以安排专门的复核和交付成员。

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="images/relay-agents.png">
  <a href="images/relay-agents.gif"><img src="images/relay-agents.gif" width="520" alt="五位成员从左到右分别负责画像、清洗、分析、复核和交付。"></a>
</picture>

启动 Relay 后，打开[本机角色动作库](http://127.0.0.1:9382/assets/agents/index.html)，点「电话交接」看两个成员交棒。仓库里也可以直接打开[姿态总览](../assets/agents/expression-sheet.svg)和[动作短片](../assets/agents/motion-preview.mp4)。

## 浏览器版与桌面版对比

两套入口共用同一份看板与工作流前端源码，按运行环境开放不同能力：

| 维度 | 浏览器版（`node server.cjs`） | Windows 桌面版（Electron 便携包） |
| --- | --- | --- |
| 运行平台 | Windows、macOS、Linux（Node.js 22+ 零外部依赖） | Windows x64（基于官方 Electron `43.5.0` 打包） |
| 免密钥演示 | 内置订单复盘示例与确定性「本地演示」 | 同样内置 |
| 模型接入 | 单个 OpenAI Chat Completions 兼容接口 | 本机 Codex CLI（只读沙盒）、OpenAI、Claude、Gemini 与兼容接口 |
| 混合模型团队 | 全项目共用当前服务端模型 | 每位成员可独立指定服务商与型号，共享 `1` 至 `5` 并发队列 |
| 输入与落盘 | 使用内置订单示例，或填写目标创建本地演示项目 | 可绑定本机项目文件夹，直接读取输入并将产物写回磁盘 |
| 本地存储与迁移 | 按访问地址保存在浏览器 `localStorage`（支持导出备份） | 保存在 `%APPDATA%/DJ Board`，API Key 经系统加密存储 |

## 构建 Windows 桌面版

桌面版增加本机 Codex CLI 自动复用、多服务独立加密配置和本机项目文件夹读写。准备 PowerShell 与 [Electron `43.5.0` Windows x64 官方发行 ZIP](https://github.com/electron/electron/releases/download/v43.5.0/electron-v43.5.0-win32-x64.zip)，在仓库根目录执行（替换为 ZIP 实际路径）：

```powershell
.\desktop\build.ps1 -ElectronZip 'C:\Downloads\electron-v43.5.0-win32-x64.zip'
```

构建完成后运行 `桌面版/DJ Board/DJ Board.exe`。复制到其他电脑时，请复制整个 `桌面版/DJ Board` 文件夹。

在「设置 → 连接方式」（快捷键 `Ctrl+,`）中选择服务商、保存密钥与默认模型，再点「检查连接」。本机已登录 Codex CLI 时可直接复用登录态，无需复制密钥。创建团队时可为每位成员分配不同服务商和型号，运行后也能从成员私聊顶部的资料页调整后续执行所用的模型。

当前桌面包为未签名的 Windows x64 便携原型。`DJ Board` 是源码文件、备份格式与本地存储目录沿用的早期内部名称。迁移备份、环境变量与并发上限说明见[桌面版使用说明](desktop-guide.md)。

## 数据、隐私与当前边界

- **本地存储**：桌面版数据位于 `%APPDATA%/DJ Board`，浏览器版按精确访问地址保存在 `localStorage`（`127.0.0.1` 与 `localhost` 互不共用）。两端可通过备份 JSON 互迁；桌面版的服务密钥经系统级加密单独保存，不会写入导出的项目备份。
- **模型上下文与外发范围**：成员私聊每次最多携带该成员最近 40 条有效消息。任务执行会将项目目标、相关输入文本和上游依赖产物发送给所选模型服务；连接官方 `api.openai.com` 时请求默认设置 `store: false`。本机 Codex 任务通过 `codex exec --json --ephemeral --sandbox read-only` 在独立临时目录运行，默认只读，不直接改写外部代码仓库。
- **运行与故障边界**：当前交付物格式为文本、Markdown、CSV 和 JSON；关闭应用或浏览器页面会结束当前执行会话，连接模型的浏览器运行还需保持本地服务开启。服务未配置、鉴权失败或输出截断时会明确报错，不会静默换成另一家模型或伪造本地完成结果。真实本机 Codex 已完成订单任务与跨项目续聊验证，其余服务商协议、目录过滤与混编路由由隔离测试覆盖。
- **许可证**：Relay 的源码、文档和角色素材以 [MIT 许可证](../LICENSE)发布，保留版权声明即可使用、修改和再分发，包括商用。软件仍是原型，不附带任何担保。

## 架构与回归验证

前端采用无构建步骤的原生 JavaScript、HTML 与 CSS，桌面端采用 Electron，调度层由本地有向无环图（DAG）驱动：

| 文件或目录 | 职责 |
| --- | --- |
| `src/index.html` | 工作台主界面与多轨道看板入口 |
| `src/workflow-*.js` | 团队规划、依赖调度、检查点、版本记录、持久私聊与返工预览 |
| `src/patrol-judge.js` | 产物本地规则检查与 Judge 巡场复核 |
| `src/server.cjs` | 零依赖本机 HTTP 服务与兼容 API 接入；根目录 `server.cjs` 保留启动入口 |
| `desktop/` | Electron 主进程、系统加密密钥库、多服务路由、本机 Codex 适配与打包脚本 |
| `assets/agents/` | 5 套角色原型 × 28 种姿态（共 140 张 SVG）、动作与命名规则 |
| `tests/` | Node 回归测试与 `ui/` 下的无头交互验收 |
| `docs/` | 使用说明、界面图片、动图与可复现的媒体脚本 |

仓库包含 20 个 `verify-*.cjs` 回归测试文件（共 106 项检查，覆盖多服务协议、模型目录分页过滤、混编队列取消、检查点版本锁、私聊隔离与加密存储），在 Node.js 22+ 下可直接运行：

```bash
npm test
```

也可以直接调用 Node 内置测试运行器（macOS / Linux 用 `node --test tests/verify-*.cjs`；PowerShell 用 `$t = Get-ChildItem -Path tests -File -Filter 'verify-*.cjs' | ForEach-Object FullName; node --test $t`）。Windows 环境另有无头 Edge 交互验收脚本 `tests/ui/verify.cjs`。

更多细节见[工作流与看板说明](workflow-guide.md)和[本机 Codex 接入说明](codex-integration.md)。

## 常见问题

- **哨兵（Judge）复核什么？** 打开任务的复核记录，可以读到这个版本的检查项、证据和修改要求。复核结果分为通过、要求返工和阻塞。[查看复核机制](workflow-guide.md)
- **不配置 API Key、也不用 Windows 电脑，能体验吗？** 可以。在任意安装了 Node.js 22+ 的 macOS、Linux 或 Windows 上运行 `node server.cjs`，用内置订单示例或「本地演示」即可完整体验看板依赖、检查点放行、哨兵复核与返工预览。
- **本机 Codex 模式会直接改动我的项目代码吗？** 不会。桌面版调用 Codex 时固定开启 `--sandbox read-only` 与独立临时运行目录，产出看板内的文本、Markdown、CSV 或 JSON 交付物；若在桌面版绑定了项目文件夹，保存产物由应用显式写出且不会覆盖同名文件。
- **同一个团队能混用不同厂商的模型吗？** 可以，在 Windows 桌面版里。每个成员可以单独选本机 Codex CLI、OpenAI、Claude、Gemini 或兼容接口，全队共享 1 到 5 的并发上限。浏览器模式只用服务端配置的一个模型。
- **改了上游任务，下游会怎样？** 重跑之前，Relay 会先列出受影响的下游任务和检查点，由你确认后再返工；不受影响的分支保留现有版本。
- **和 CrewAI、AutoGen 有什么不同？** Relay 是可视化工作台，不是 Python 框架。每次交接都有版本号，每一步都可以停在人工审批检查点，哨兵（Judge）会记下每次通过或返工的证据。
- **Relay 是开源的吗？** 是，采用 [MIT 许可证](../LICENSE)。保留版权声明，就可以商用、修改和再分发。

## 相关项目

[Yuzhang Zhong](https://github.com/yuzhang-zhong) 的相关人机协作与智能体工程项目：

- [TraceFork](https://github.com/yuzhang-zhong/TraceFork)：对齐同一任务的两条 GUI / 浏览器智能体执行轨迹，用带截图的分叉树定位行为分歧（EMNLP 2026 System Demonstrations）。
- [RunbookPilot](https://github.com/yuzhang-zhong/runbookpilot)：带日志提示词注入防御与人工审批门禁的 AI SRE 故障诊断沙盒。
- [RewindAI](https://github.com/yuzhang-zhong/RewindAI-release)：通过人生访谈生成可检查、可编辑的个人传记与关系图谱，并在校园卡牌模拟中复盘决策的研究原型（UIST 2026 Poster）。
- [API-Guard](https://github.com/yuzhang-zhong/API-Guard)：把 API 密钥存入系统原生钥匙串、按子进程注入环境变量的零依赖 CLI 与 Agent Skill。

供检索与大模型工具读取的结构化摘要见 [`llms.txt`](../llms.txt)、[`llms-full.txt`](../llms-full.txt) 与 [`CITATION.cff`](../CITATION.cff)。更新文案、图片和检索信息时，参照[README 维护说明](readme-maintenance.md)。
