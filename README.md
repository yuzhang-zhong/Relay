<h1 align="center">Relay</h1>

<p align="center">多 Agent 协作工作台 · 本地优先</p>

<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/relay-agents.png">
  <img src="docs/images/relay-agents.gif" width="1080" alt="Relay 的五位 Agent：认识数据、清洗、分析、复核与交付，展示应用内的角色动作">
</picture>

**[浏览器试跑](#30-秒在浏览器里试跑)** · [浏览器与桌面版](#浏览器版与桌面版对比) · [协作机制](#核心协作机制) · [构建桌面版](#构建-windows-桌面版) · [架构与验证](#架构与回归验证)

Relay 是一个本地优先的可视化多 Agent 协作工作台原型。把目标和输入材料交给一组有明确职责的成员，在任务依赖看板（DAG 轨道）上查看并行进度与带版本号的上游交接产物，在阶段检查点核对规则后再放行后续步骤，并可与每位成员保持跨项目私聊、先预览影响范围再发起返工。

![Relay 订单复盘看板：三位成员沿职责轨道完成五项任务，连线展示上游依赖](docs/images/relay-workspace.png)

示例订单复盘看板，使用测试数据与模拟模型回复。上方动图展示应用内的角色动作；当前应用界面为简体中文。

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

## 核心协作机制

- **按轨道看清依赖与交接版本**：最多 5 名成员沿各自轨道推进（最多 6 个阶段、20 项任务），无依赖任务并行执行，交接记录精确绑定上游产物的版本号。切换查看历史版本时，输入链接和复核记录同步对应当时的快照。
- **阶段检查点人工把关**：在关键阶段（如认识数据、确认去重规则）自动拦住下游任务，由人核对中间产物与口径后再继续。
- **跨项目延续的成员私聊**：私聊记录与未发送草稿保存在工作区，新项目复用已有成员即可接着原来的上下文交流。单次私聊无工具执行权限，避免闲聊误改任务。
- **先看影响范围再确认返工**：提出明确修改要求时，界面先列出将重跑的下游任务和需要重新确认的检查点，确认后才执行，旧版本完整保留。
- **有证据支撑的哨兵复核（Judge）**：独立复核角色对照输入、上游依赖和本地检查项审阅已提交产物，记录 `pass`、`needs-rework` 或 `blocked` 结论、具体证据与修改要求，不凭角色动画判通过。

普通私聊继续聊天；修改任务时，先确认将重跑的任务和需要重新确认的检查点。

<a href="docs/images/relay-rework.png"><img src="docs/images/relay-rework.png" width="450" alt="成员长期私聊中的修改预览，发送前列出四项重跑任务和需重新确认的检查点"></a>

<details>
<summary>查看上游交接记录：每份输入对应一个明确版本</summary>

<a href="docs/images/relay-handoff.png"><img src="docs/images/relay-handoff.png" width="450" alt="任务侧栏的交接记录，列出四份上游产物及其 v1 版本"></a>

</details>

两张侧栏截图来自同一示例项目；点击图片可查看原尺寸。

## 跑通一次订单复盘

1. 在浏览器版打开内置订单示例，或填写目标创建本地演示项目；要读取自己的 CSV，可在桌面版选择包含 CSV 的项目文件夹。
2. 查看推荐成员分工、依赖步骤与检查点设置，确认后开始执行。
3. 在阶段检查点核对重复订单处理口径，确认后放行后续清洗与统计步骤。
4. 点击任务节点查看产物正文、版本号及上游交接来源；点击成员头像打开私聊。
5. 在私聊发送「请把订单简报缩短到一页」或点「修改任务」，核对受影响的任务范围后确认重跑。

## 构建 Windows 桌面版

桌面版增加本机 Codex CLI 自动复用、多服务独立加密配置和本机项目文件夹读写。准备 PowerShell 与 [Electron `43.5.0` Windows x64 官方发行 ZIP](https://github.com/electron/electron/releases/download/v43.5.0/electron-v43.5.0-win32-x64.zip)，在仓库根目录执行（替换为 ZIP 实际路径）：

```powershell
.\desktop\build.ps1 -ElectronZip 'C:\Downloads\electron-v43.5.0-win32-x64.zip'
```

构建完成后运行 `桌面版/DJ Board/DJ Board.exe`。复制到其他电脑时，请复制整个 `桌面版/DJ Board` 文件夹。

在「设置 → 连接方式」（快捷键 `Ctrl+,`）中选择服务商、保存密钥与默认模型，再点「检查连接」。本机已登录 Codex CLI 时可直接复用登录态，无需复制密钥。创建团队时可为每位成员分配不同服务商和型号，运行后也能从成员私聊顶部的资料页调整后续执行所用的模型。

当前桌面包为未签名的 Windows x64 便携原型。`DJ Board` 是源码文件、备份格式与本地存储目录沿用的早期内部名称。迁移备份、环境变量与并发上限说明见[桌面版使用说明](docs/desktop-guide.md)。

## 数据、隐私与当前边界

- **本地存储**：桌面版数据位于 `%APPDATA%/DJ Board`，浏览器版按精确访问地址保存在 `localStorage`（`127.0.0.1` 与 `localhost` 互不共用）。两端可通过备份 JSON 互迁；桌面版的服务密钥经系统级加密单独保存，不会写入导出的项目备份。
- **模型上下文与外发范围**：成员私聊每次最多携带该成员最近 40 条有效消息。任务执行会将项目目标、相关输入文本和上游依赖产物发送给所选模型服务；连接官方 `api.openai.com` 时请求默认设置 `store: false`。本机 Codex 任务通过 `codex exec --json --ephemeral --sandbox read-only` 在独立临时目录运行，默认只读，不直接改写外部代码仓库。
- **运行与故障边界**：当前交付物格式为文本、Markdown、CSV 和 JSON；关闭应用或浏览器页面会结束当前执行会话，连接模型的浏览器运行还需保持本地服务开启。服务未配置、鉴权失败或输出截断时会明确报错，不会静默换成另一家模型或伪造本地完成结果。真实本机 Codex 已完成订单任务与跨项目续聊验证，其余服务商协议、目录过滤与混编路由由隔离测试覆盖。
- **源码与许可说明**：本仓库公开原型源码供审阅与本地试跑，当前未附带仓库级开源许可证文件（`LICENSE`），暂不默认授予代码再分发或商业使用许可。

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

更多细节见[工作流与看板说明](docs/workflow-guide.md)和[本机 Codex 接入说明](docs/codex-integration.md)。

## 常见问题

- **Relay 如何组织多 Agent 协作？** Relay 根据目标生成成员分工、任务依赖和阶段检查点。每次交接固定上游版本号，成员私聊可跨项目延续，修改任务前展示重跑范围。这些是当前原型可以直接试跑的协作机制。
- **不配置 API Key、也不用 Windows 电脑，能体验吗？** 可以。在任意安装了 Node.js 22+ 的 macOS、Linux 或 Windows 上运行 `node server.cjs`，用内置订单示例或「本地演示」即可完整体验看板依赖、检查点放行、哨兵复核与返工预览。
- **本机 Codex 模式会直接改动我的项目代码吗？** 不会。桌面版调用 Codex 时固定开启 `--sandbox read-only` 与独立临时运行目录，产出看板内的文本、Markdown、CSV 或 JSON 交付物；若在桌面版绑定了项目文件夹，保存产物由应用显式写出且不会覆盖同名文件。

## 相关项目

[Yuzhang Zhong](https://github.com/yuzhang-zhong) 的相关人机协作与智能体工程项目：

- [TraceFork](https://github.com/yuzhang-zhong/TraceFork)：对齐同一任务的两条 GUI / 浏览器智能体执行轨迹，用带截图的分叉树定位行为分歧（EMNLP 2026 System Demonstrations）。
- [RunbookPilot](https://github.com/yuzhang-zhong/runbookpilot)：带日志提示词注入防御与人工审批门禁的 AI SRE 故障诊断沙盒。
- [RewindAI](https://github.com/yuzhang-zhong/RewindAI-release)：通过人生访谈生成可检查、可编辑的个人传记与关系图谱，并在校园卡牌模拟中复盘决策的研究原型（UIST 2026 Poster）。
- [API-Guard](https://github.com/yuzhang-zhong/API-Guard)：把 API 密钥存入系统原生钥匙串、按子进程注入环境变量的零依赖 CLI 与 Agent Skill。

供检索与大模型工具读取的结构化摘要见 [`llms.txt`](llms.txt)、[`llms-full.txt`](llms-full.txt) 与 [`CITATION.cff`](CITATION.cff)。更新文案、图片和检索信息时，参照[README 维护说明](docs/readme-maintenance.md)。
