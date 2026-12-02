<h1 align="center">Relay</h1>

<p align="center">A local-first workspace for multi-agent collaboration</p>

<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong></p>

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/relay-agents.png">
  <img src="docs/images/relay-agents.gif" width="1080" alt="Relay's five agents profiling, cleaning, analyzing, reviewing, and delivering, using their in-app character animations">
</picture>

**[Try in your browser](#try-it-in-your-browser)** · [Browser vs. desktop](#browser-mode-vs-windows-desktop-app) · [Collaboration](#how-collaboration-works) · [Desktop build](#build-the-windows-desktop-app) · [Architecture & tests](#architecture-and-verification)

Relay is a local-first visual workspace prototype for coordinating AI agents. Give a goal and input files to a small role-based team, track parallel and dependent tasks on a lane board, approve stage checkpoints before downstream work runs, keep a persistent direct chat with each agent across projects, and preview exact rework impact before re-running any task.

The cross-platform browser server runs with zero external npm dependencies and includes a key-free local demo. The Windows desktop app adds local Codex CLI integration, encrypted credentials for OpenAI, Anthropic Claude, Google Gemini, and OpenAI-compatible services, and mixed-model teams where each member uses its own provider and model.

![Relay order-review board: three agents complete five tasks along role-based lanes, connected by upstream dependencies](docs/images/relay-workspace.png)

Example workspace using synthetic order data and simulated model replies. The animation above uses the application's own character motions. The application interface is currently in Simplified Chinese (`zh-CN`).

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

## How collaboration works

- **Task lanes and versioned handoffs**: Up to 5 agents work along dedicated lanes across up to 6 stages and 20 tasks. Independent tasks run in parallel, and each handoff records the exact upstream artifact version used. Selecting an older version updates input links and review notes to match that snapshot.
- **Human-in-the-loop approval checkpoints**: Stages marked for approval pause downstream tasks so you can verify rules (such as duplicate-order handling) and intermediate artifacts before execution continues.
- **Persistent agent conversations across projects**: Direct messages (`私聊`) and drafts belong to the workspace. Reuse an existing member in a new project to keep the conversation going. Direct chat has no tool permissions, so casual questions never mutate tasks or files behind your back.
- **Scoped rework preview before execution**: Asking for a task change (`修改任务`) shows every downstream task that will re-run and every checkpoint that will reopen before you confirm, keeping previous versions intact.
- **Evidence-backed Judge review**: A dedicated Patrol Judge checks submitted deliverables against inputs, dependencies, and deterministic local rules, recording `pass`, `needs-rework`, or `blocked` with cited evidence rather than rubber-stamping animations.

Chat normally. When changing a task, review the tasks to re-run and the checkpoints to reopen before confirming.

<a href="docs/images/relay-rework.png"><img src="docs/images/relay-rework.png" width="450" alt="An agent's persistent chat showing four tasks to re-run and checkpoints to reopen before sending a change request"></a>

<details>
<summary>Inspect handoffs: each input points to a specific upstream revision</summary>

<a href="docs/images/relay-handoff.png"><img src="docs/images/relay-handoff.png" width="450" alt="Task drawer listing four upstream deliverables and their pinned v1 revisions"></a>

</details>

Both drawers show the same example project. Click an image to view it at full size.

## An order-review workflow

1. Open the built-in order example in the browser, or describe a goal to create a local demo project. To read your own CSV, bind a project folder in the desktop app.
2. Review the proposed team, task dependencies, and approval checkpoints, then start execution.
3. Check the order-counting rules at the first checkpoint and approve continuation.
4. Click any task node to inspect its deliverable, version history, and upstream handoffs. Click a member to open direct chat.
5. Ask for a concrete revision (for example, shortening the order brief to one page), select the target task, verify the affected downstream tasks, and confirm rework.

## Build the Windows desktop app

The desktop shell adds automatic local Codex CLI detection, per-provider settings, and project-folder access. Download the [official Electron `43.5.0` Windows x64 ZIP](https://github.com/electron/electron/releases/download/v43.5.0/electron-v43.5.0-win32-x64.zip) and run the PowerShell packaging script from the repository root with your actual ZIP path:

```powershell
.\desktop\build.ps1 -ElectronZip 'C:\Downloads\electron-v43.5.0-win32-x64.zip'
```

Launch `桌面版/DJ Board/DJ Board.exe` after building. Copy the entire `桌面版/DJ Board` directory if you move the app to another Windows x64 machine.

Open `设置 → 连接方式` (`Ctrl+,`) to pick a provider, save its API key and default model, and test the connection. Local Codex reuses your existing CLI login without copying credentials. You can assign a provider and model to each member during team setup or later from the member's chat profile.

This build is an unsigned Windows x64 portable prototype. `DJ Board` is the internal file, storage, and backup identifier retained from earlier builds. Additional details are in the Chinese [desktop guide](docs/desktop-guide.md).

## Data, privacy, and current scope

- **Local storage**: Desktop workspaces live in `%APPDATA%/DJ Board`; browser workspaces live in `localStorage` for the exact origin (`127.0.0.1` and `localhost` maintain separate storage). JSON backups transfer projects between browser and desktop. Desktop API keys are encrypted via Windows `safeStorage` and excluded from exported project backups.
- **Model context and outbound data**: Each agent chat request includes up to the latest 40 valid messages for that member. Task execution sends the project goal, selected text inputs, and upstream deliverables to the configured model provider; requests to `api.openai.com` set `store: false`. Local Codex runs in isolated temporary directories via `codex exec --json --ephemeral --sandbox read-only` and cannot modify external repositories.
- **Operational boundaries**: Deliverables are produced as text, Markdown, CSV, or JSON. Closing the app or browser page ends the active execution session; browser runs connected to a model also need the local server to stay open. Missing credentials, failed requests, or length-truncated responses surface explicit errors without switching to another provider's model. Order workflows and cross-project chats have been verified with live Codex; OpenAI, Claude, Gemini, and mixed-team routing are covered by isolated protocol and router tests.
- **Source and license status**: This repository publishes the prototype source for inspection and local testing. No repository-wide open-source `LICENSE` file is currently included, so public visibility does not grant blanket redistribution or commercial permissions.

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

Run all 106 regression checks across the 20 `verify-*.cjs` suites on Node.js 22+ (Windows, macOS, or Linux):

```bash
npm test
```

You can also invoke Node's test runner directly (`node --test tests/verify-*.cjs` in bash/zsh, or `$t = Get-ChildItem -Path tests -File -Filter 'verify-*.cjs' | ForEach-Object FullName; node --test $t` in PowerShell). A separate headless Microsoft Edge interaction suite for Windows lives in `tests/ui/verify.cjs`.

Further Chinese implementation notes are in the [workflow guide](docs/workflow-guide.md) and [local Codex adapter notes](docs/codex-integration.md).

## Frequently asked questions

- **How does Relay organize multi-agent collaboration?** Relay proposes a team, task dependencies, and approval checkpoints from your goal. Every handoff pins an upstream revision, agent chats continue across projects, and task changes show their rework scope before execution. These controls are available in the current prototype.
- **Can I try Relay on macOS or Linux, or without any API keys?** Yes. Run `node server.cjs` on any machine with Node.js 22+ and use the built-in order example or `本地演示` mode in your browser.
- **Does the local Codex adapter edit my repositories?** No. Relay invokes `codex exec` in isolated temporary folders with `--sandbox read-only` to produce text, Markdown, CSV, or JSON workspace deliverables.

## Related projects

Other human-AI interaction and agent tooling projects by [Yuzhang Zhong](https://github.com/yuzhang-zhong):

- [TraceFork](https://github.com/yuzhang-zhong/TraceFork): Pairwise branching-tree visual inspector for comparing two GUI-agent or browser-agent runs on the same task (EMNLP 2026 System Demonstrations).
- [RunbookPilot](https://github.com/yuzhang-zhong/runbookpilot): Safety-gated AI SRE incident sandbox with log prompt-injection defense and human-approved remediation.
- [RewindAI](https://github.com/yuzhang-zhong/RewindAI-release): Public research prototype pairing editable life-story AI clones with a Reigns-style campus decision simulator (UIST 2026 Poster).
- [API-Guard](https://github.com/yuzhang-zhong/API-Guard): Zero-dependency Python CLI and Agent Skill storing API keys in the OS credential vault without plaintext `.env` files.

Machine-readable summaries for search and coding agents: [`llms.txt`](llms.txt), [`llms-full.txt`](llms-full.txt), and [`CITATION.cff`](CITATION.cff). See the [README maintenance notes](docs/readme-maintenance.md) when updating documentation, media, or discovery metadata.
