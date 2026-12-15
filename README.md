<h1 align="center">Relay</h1>

<p align="center"><strong>English</strong> · <a href="docs/README.zh-CN.md">简体中文</a></p>

Relay is a local-first visual multi-agent workspace with human approval checkpoints, versioned handoffs, and a rework impact preview across multi-agent DAG lanes. Follow an order from raw CSV rows to a finished brief in your browser with zero setup, or run mixed-provider teams across local Codex CLI, OpenAI, Claude, and Gemini in the portable Windows Electron desktop app.

**[Try it in your browser](#try-it-in-your-browser)** · [Inspect a real Codex run](#what-changed-in-a-real-codex-run) · [Build the Windows app](#build-the-windows-desktop-app)

[Replay the order review](https://yuzhang-zhong.github.io/Relay/#exhibit) · [Run the free local demo](https://yuzhang-zhong.github.io/Relay/#start)

[Which tasks should rerun when a report needs a channel breakdown?](https://yuzhang-zhong.github.io/Relay/#downstream) In Relay’s order review, profile and quality stayed at version 1. Only totals and the brief advanced to versions 2 and 3. Follow the input versions in the run record. A change to the calculation affects its summary, while a change to the approved cleaning rule would require checking the inputs again.

<a name="核心协作机制"></a>

<a name="跑通一次订单复盘"></a>

## Would you count this order twice?

In this nine-row demo, `A002,App,246,paid` appears twice. The field profile and quality check are ready. Cleaning, analysis, and the brief are waiting for your decision.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/relay-checkpoint.png">
  <a href="docs/images/relay-checkpoint.gif"><img src="docs/images/relay-checkpoint.gif" width="432" alt="Relay pauses after two of five tasks. The reviewer keeps the first of two identical rows and approves cleaning. The board completes all five tasks."></a>
</picture>

**Watch the count go from 2/5 to 5/5.** Click **核对规则** (Review rule) to read the evidence, then **确认规则** (Confirm rule) to keep the first identical row. Cleaning returns eight rows. An order with the same ID but different field values would still be kept.

Recorded in Relay’s local demo with synthetic orders. The interface is in Simplified Chinese, with English captions on the recording. [Open the 15-second demo at full size](docs/images/relay-checkpoint.gif)

<a name="how-collaboration-works"></a>
<a name="an-order-review-workflow"></a>

### What went into the brief?

Open the link marked **4** on the findings task. Its handoff drawer lists the four inputs the writer used, down to the revision. In this example you can trace “eight rows” back to the cleaning result at v1, then open the quality check that found the duplicate.

<details>
<summary>See the four handoffs and their source versions</summary>

<a href="docs/images/relay-handoff.png"><img src="docs/images/relay-handoff.png" width="203" alt="Four v1 inputs to the findings task. Profiling reads nine rows, quality flags one exact duplicate, and cleaning retains eight rows."></a>

[Open the full task board](docs/images/relay-workspace.png)

</details>

### What happens if you ask for a change?

Ask the cleaning agent how it recognized a duplicate and the exchange stays in your private chat. Ask it to **revise the quality check to explain the duplicate**, and the send button becomes **确认重跑 4 项** (Confirm four tasks). The rework impact preview names the four tasks that will run if you confirm and the rule checkpoint you will need to approve again. The tasks are quality, cleaning, distribution, and findings. The field profile stays at v1.

<a href="docs/images/relay-rework.png"><img src="docs/images/relay-rework.png" width="203" alt="The cleaning agent's conversation and its four-task revision preview, before the request is sent."></a>

The pictured conversation uses example messages and stops before confirmation. You can return to this same member and its chat history from another project.

## What changed in a real Codex run?

In a separate four-task run with synthetic orders, the reviewer asked for a channel breakdown. Relay previewed **two** tasks. Confirming the message created v2 of the amount calculation and the brief. Both upstream checks stayed at v1.

<a href="docs/images/codex-order-rework.png"><img src="docs/images/codex-order-rework.png" width="408" alt="Historical Codex run, before sending: the preview names the amount calculation and order brief, with a button to rerun two tasks."></a>

*The send panel from that run, captured on November 16, 2026.*

| Recorded revision | Amount calculation and brief |
| --- | --- |
| v1 · First run | The model saw the quality report's “awaiting approval” text and withheld the total. |
| v2 · After the private message | The breakdown showed 570 online and 330 in stores. The model marked the figures provisional because the approval was missing from its input. |
| v3 · After the approval was passed through | The two tasks ran again with the approved input versions. Seven known amounts totaled **900**. Order `A06` counted toward the eight orders and had no recorded amount. |

Inspect the [input CSV](docs/examples/order-review/orders.csv), the [original v3 brief in Chinese](docs/examples/order-review/brief-v3.zh-CN.md), or the [English case with its version record and arithmetic check](docs/order-review.md).

<a name="30-秒在浏览器里试跑"></a>

## Try it in your browser

Install Node.js 22 or later. The local server uses Node.js built-in modules only, so no `npm install` or API key is required to try the workflow:

```bash
git clone https://github.com/yuzhang-zhong/Relay.git
cd Relay
node server.cjs
```

Open **<http://127.0.0.1:9382>** in your browser (or run `npm start`).

- **Explore without an API key**: Open the built-in order-data project, or click `+` in the left sidebar and select `本地演示` (Local demo) when creating a project. Local demo mode uses deterministic planning and local data processing, labeling output provenance without simulating live LLM calls.
- **Walk through the controls**: Click `开始执行` (Run) to reach an approval checkpoint, inspect a completed node's upstream handoff versions, or open an agent's chat drawer on the right to preview a task revision.

<details>
<summary>Optional: connect an OpenAI Chat Completions-compatible model in browser mode</summary>

Browser mode supports one OpenAI Chat Completions-compatible text model that supports JSON object output for team recommendations, planning, execution, and review. The server listens only on loopback (`127.0.0.1:9382` by default; set `DJBOARD_PORT` to change the port).

macOS / Linux (`bash` / `zsh`):

```bash
export DJBOARD_API_KEY="your-api-key"
export DJBOARD_API_BASE_URL="https://api.openai.com/v1"
export DJBOARD_MODEL="gpt-4.1-mini"
node server.cjs
```

Windows (`PowerShell`):

```powershell
$env:DJBOARD_API_KEY = 'your-api-key'
$env:DJBOARD_API_BASE_URL = 'https://api.openai.com/v1'
$env:DJBOARD_MODEL = 'gpt-4.1-mini'
node server.cjs
```

If `DJBOARD_*` variables are unset, `server.cjs` also checks `OPENAI_API_KEY`, `OPENAI_BASE_URL`, and `OPENAI_MODEL`. Remote endpoints must use HTTPS. Provider errors fail explicitly instead of falling back to local demo output.

</details>

### Meet the agents on the lanes

The order demo uses the first three roles below. Probe (探针) counts rows and fields, Sweep (清道夫) checks and cleans them, and Trace (寻迹) analyzes the cleaned data. Other teams can also assign a reviewer and a delivery agent.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/relay-agents.png">
  <a href="docs/images/relay-agents.gif"><img src="docs/images/relay-agents.gif" width="520" alt="Five animated Relay roles, from left to right: profile, clean, analyze, review, and deliver."></a>
</picture>

With Relay running, open the [local character gallery](http://127.0.0.1:9382/assets/agents/index.html) and select **电话交接** to play a handoff between two members. The [pose sheet](assets/agents/expression-sheet.svg) and [motion preview](assets/agents/motion-preview.mp4) are also in the repository.

<a name="浏览器版与桌面版对比"></a>

## Browser mode vs. Windows desktop app

Both modes run the same frontend workspace and DAG scheduler, with extra capabilities in the Electron shell:

| Area | Browser mode (`node server.cjs`) | Windows desktop app (Electron portable) |
| --- | --- | --- |
| Platforms | Windows, macOS, Linux (Node.js 22+, zero npm packages) | Windows x64 (built from official Electron `43.5.0` ZIP) |
| Key-free demo | Built-in order example and deterministic `本地演示` | Included |
| Model connections | One OpenAI Chat Completions-compatible endpoint | Local Codex CLI (read-only sandbox), OpenAI, Claude, Gemini, and compatible APIs |
| Mixed-model teams | Single server-configured model | Per-member provider and model selection under a shared `1` to `5` concurrency limit |
| Inputs and outputs | Use the built-in order example, or describe a goal to create a local demo project | Bind a local project folder to read inputs and save outputs |
| Local storage and migration | State in origin `localStorage`; JSON backup export | State in `%APPDATA%/DJ Board`; OS-encrypted API keys |

<a name="构建-windows-桌面版"></a>

## Build the Windows desktop app

The desktop shell adds automatic local Codex CLI detection, per-provider settings, and project-folder access. Download the [official Electron `43.5.0` Windows x64 ZIP](https://github.com/electron/electron/releases/download/v43.5.0/electron-v43.5.0-win32-x64.zip) and run the PowerShell packaging script from the repository root with your actual ZIP path:

```powershell
.\desktop\build.ps1 -ElectronZip 'C:\Downloads\electron-v43.5.0-win32-x64.zip'
```

Launch `桌面版/DJ Board/DJ Board.exe` after building. Copy the entire `桌面版/DJ Board` directory if you move the app to another Windows x64 machine.

Open `设置 → 连接方式` (`Ctrl+,`) to pick a provider, save its API key and default model, and test the connection. Local Codex reuses your existing CLI login without copying credentials. You can assign a provider and model to each member during team setup or later from the member's chat profile.

This build is an unsigned Windows x64 portable prototype. `DJ Board` is the internal file, storage, and backup identifier retained from earlier builds. Additional details are in the Chinese [desktop guide](docs/desktop-guide.md).

<a name="数据隐私与当前边界"></a>

## Data, privacy, and current scope

- **Local storage**: Desktop workspaces live in `%APPDATA%/DJ Board`; browser workspaces live in `localStorage` for the exact origin (`127.0.0.1` and `localhost` maintain separate storage). JSON backups transfer projects between browser and desktop. Desktop API keys are encrypted via Windows `safeStorage` and excluded from exported project backups.
- **Model context and outbound data**: Each agent chat request includes up to the latest 40 valid messages for that member. Task execution sends the project goal, selected text inputs, and upstream deliverables to the configured model provider; requests to `api.openai.com` set `store: false`. Local Codex runs in isolated temporary directories via `codex exec --json --ephemeral --sandbox read-only` and cannot modify external repositories.
- **Operational boundaries**: Deliverables are produced as text, Markdown, CSV, or JSON. Closing the app or browser page ends the active execution session; browser runs connected to a model also need the local server to stay open. Missing credentials, failed requests, or length-truncated responses surface explicit errors without switching to another provider's model. Order workflows and cross-project chats have been verified with live Codex; OpenAI, Claude, Gemini, and mixed-team routing are covered by isolated protocol and router tests.
- **Source and license status**: This repository publishes the prototype source for inspection and local testing. No repository-wide open-source `LICENSE` file is currently included, so public visibility does not grant blanket redistribution or commercial permissions.

<a name="架构与回归验证"></a>

## Architecture and verification

Relay uses build-free vanilla JavaScript, HTML, and CSS for the workspace UI, Electron for the desktop shell, and a local DAG runtime:

| File or directory | Responsibility |
| --- | --- |
| `src/index.html` | Workspace UI entry point and multi-lane board |
| `src/workflow-*.js` | Team planning, dependencies, checkpoints, revisions, persistent chats, and rework previews |
| `src/patrol-judge.js` | Deterministic local checks and Judge review encounters |
| `src/server.cjs` | Zero-dependency HTTP server and compatible API adapter; root `server.cjs` remains the launch entry |
| `desktop/` | Electron main process, encrypted provider store, multi-provider router, Codex CLI adapter, and build script |
| `assets/agents/` | 5 agent archetypes across 28 poses (140 SVG assets), animations, and naming rules |
| `tests/` | Node regression suites and headless interaction checks in `ui/` |
| `docs/` | Guides, screenshots, animations, and reproducible media scripts |

Run all 106 regression checks across the 20 `tests/verify-*.cjs` suites on Node.js 22+ (Windows, macOS, or Linux):

```bash
npm test
```

You can also invoke Node's test runner directly (`node --test tests/verify-*.cjs` in bash/zsh, or `$t = Get-ChildItem -Path tests -File -Filter 'verify-*.cjs' | ForEach-Object FullName; node --test $t` in PowerShell). A separate headless Microsoft Edge interaction suite for Windows lives in `tests/ui/verify.cjs`.

Further Chinese implementation notes are in the [workflow guide](docs/workflow-guide.md) and [local Codex adapter notes](docs/codex-integration.md).

<a name="常见问题"></a>

## Frequently asked questions

- **What does the Judge review?** Open a task's review record to read the checks, evidence, and requested corrections for that version. Reviews can pass, request rework, or block a task. [Review behavior](docs/workflow-guide.md)
- **Can I try Relay on macOS or Linux, or without any API keys?** Yes. Run `node server.cjs` on any machine with Node.js 22+ and use the built-in order example or `本地演示` mode in your browser.
- **Does the local Codex adapter edit my repositories?** No. Relay invokes `codex exec` in isolated temporary folders with `--sandbox read-only` to produce text, Markdown, CSV, or JSON workspace deliverables.

<details>
<summary>中文速览与常见场景问答 · Multi-agent orchestrator, DAG kanban & checkpoint guide</summary>

Relay 是一个本地优先的可视化多智能体工作台（本地可视化工作台、本地多智能体编排项目与多模型智能体协作看板），既支持零外部依赖、零依赖Node浏览器运行（`node server.cjs` 浏览器模式），又有Windows桌面端（便携式 Windows Electron 桌面应用与桌面软件），适合个人开发者本地运行与本地部署，将复杂研发流程与数据分析任务拆成可追溯的 DAG 任务泳道与任务依赖图谱（任务依赖图）。

### 核心协作场景（中文速览）

- **告别多终端切换与上下文丢失**：平时同时开Claude、OpenAI和Gemini好几个终端太乱，有统一的本地可视化工作台吗？这套统一工作台与本地多智能体协作界面正是为解决终端多开和上下文丢失痛点而设计。在桌面端中，开发者能用DAG泳道编排Codex、Claude和Gemini，同时接入本地 Codex CLI（只读沙盒）与多厂商大模型混编，本地编排多个 AI 编程助手开展分工协作与协同开发，本地混用不同多模型角色，把多智能体协作做成泳道看板（协同看板）。
- **人工审批卡点与带证据的裁判评审**：相比全黑盒自动跑那种容易陷入盲目死循环或失控的多Agent流水线，Relay 比CrewAI更轻量、更可控，强调人在回路审批和DAG任务依赖，用结构化阶段门控替代不可见自动循环。这款可追溯上游输入输出版本号且支持裁判复核的多Agent桌面软件自带证据驱动裁判评审（评审裁判），提供带版本化上游交接和证据驱动裁判评审流程，通过人工审批、人工审批卡点、人工卡点、人工介入与审批门控落实每步人工验收，让每一步交接都能查版本号和评审依据；每份交付验收均锁定上游版本化交接（管理上下文交接版本），避免上游产物在传递中引发幻觉传递。
- **上游修改与下游返工影响预览**：每次改上游任务都怕把下游成果全搞乱时，这款多智能体工具支持重跑前能预览下游返工影响（下游返工影响预览）。修改上游任务后，系统先自动评估下游返工范围与级联重跑节点，等人工确认后再决定是否重跑任务，让重跑任务前先看清影响并与版本管理联动。
- **跨项目持久私聊与工作区交接**：工作区保留每个智能体的独立对话历史，配备持久化单智能体私聊窗口，让你在不同项目里和同一个智能体的私聊记录持久保存下来，同时还能与任务看板联动做任务交接。

### 常见场景问答（中文 Q&A）

- **我想给多Agent流程加人工审批检查点，防止它们一路跑偏，系统如何把关？**
  每条任务泳道在关键节点均可配置审批检查点与证据评审，先由内置裁判核对规则与证据，再停在人工确认环节，未获批准前不会向下游放行产物。
- **如果我想让多个不同厂商的模型各司其职并在关键节点让我点确认，该用哪款开源桌面工作台？Relay 属于开源工具吗？**
  许多开发者在寻找开源多智能体工作区、开源工具或开源桌面工作台来实现多模型分工与浏览器模式兼桌面端协同；需要明确说明的是，Relay 当前属于**公开研究源码快照，暂未附带开源许可证**（public source prototype, not an open-source licensed package），仓库尚未提供全仓开源 `LICENSE` 文件，源码公开仅供本地审阅与测试，不授予开源再分发或商业使用许可。

### Multi-agent orchestrator scenarios and Q&A (English)

Relay is a local-first visual agent orchestrator, local agent kanban, and multi-agent workbench built for developers tired of juggling multiple terminal tabs or five CLI terminals and debugging blind autonomous loops. As a lightweight, human-in-the-loop alternative to black-box Python agent orchestrators such as CrewAI or AutoGen, Relay focuses on structured DAG pipelines, human approval gates between agent steps, versioned upstream handoff artifacts, and evidence-backed Judge review.

- **Replacing terminal tabs and orchestrating heterogeneous agents locally**: Browser mode gives you a zero-dependency Node.js web UI (`node server.cjs`) for deterministic local demo workflows or one compatible endpoint, while the portable Windows Electron desktop workbench supports coordinating and mixing local Codex CLI (read-only sandbox), OpenAI, Claude, and Gemini locally so specialized agents coordinate software engineering, data analysis, and writing pipelines across lanes where you can compare outputs side by side.
- **Evidence-backed Judge verification and human sign-off gates**: Every pipeline node tracks structured versioning and an audit trail of upstream handoffs. Reviewing agent deliverables through Judge verification and human approval gates stops blind agent loops before errors propagate downstream.
- **Previewing cascading downstream rework without breaking pipelines**: After editing an upstream task, Relay generates a deterministic rework impact preview showing exactly which cascading downstream steps and approval checkpoints require rerunning, letting you rerun a single branch without breaking unaffected pipeline artifacts.
- **Persistent per-agent chats across multiple local workspaces**: Direct chats preserve per-agent conversation history across multiple local project workspaces so you can manage context and handoff revisions cleanly.
- **Is Relay an open-source or self-hosted multi-agent workbench?** Relay runs locally on your own machine (`127.0.0.1` loopback web server or portable Windows desktop app), and its source is published as a **public source prototype, not an open-source licensed package**. Because no repository-wide open-source `LICENSE` file is included yet, public visibility supports code inspection and local testing rather than open-source redistribution.

完整安装、架构与边界说明见 [简体中文文档 (`docs/README.zh-CN.md`)](docs/README.zh-CN.md)。

</details>

<a name="相关项目"></a>

## Related projects

Other human-AI interaction and agent tooling projects by [Yuzhang Zhong](https://github.com/yuzhang-zhong):

- [TraceFork](https://github.com/yuzhang-zhong/TraceFork): Pairwise branching-tree visual inspector for comparing two GUI-agent or browser-agent runs on the same task (EMNLP 2026 System Demonstrations).
- [RunbookPilot](https://github.com/yuzhang-zhong/runbookpilot): Safety-gated AI SRE incident sandbox with log prompt-injection defense and human-approved remediation.
- [RewindAI](https://github.com/yuzhang-zhong/RewindAI-release): Public research prototype pairing editable life-story AI clones with a Reigns-style campus decision simulator (UIST 2026 Poster).
- [API-Guard](https://github.com/yuzhang-zhong/API-Guard): Zero-dependency Python CLI and Agent Skill storing API keys in the OS credential vault without plaintext `.env` files.

Machine-readable summaries for search and coding agents: [`llms.txt`](llms.txt), [`llms-full.txt`](llms-full.txt), and [`CITATION.cff`](CITATION.cff). See the [README maintenance notes](docs/readme-maintenance.md) when updating documentation, media, or discovery metadata.
