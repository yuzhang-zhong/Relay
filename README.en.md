# Relay · Visual multi-agent workspace

[简体中文](README.md)

Relay is a desktop prototype for coordinating AI agents. Follow tasks on a visual board, inspect versioned handoffs, approve checkpoints, and keep a conversation with each agent across projects.

The Windows app connects to Codex, OpenAI, Claude, Gemini, and OpenAI-compatible services. Each team member can use its own provider and model.

![Relay multi-agent task board with a persistent agent conversation](docs/images/relay-workspace.png)

Example workspace with test data and simulated model replies.

## What you can do

- **Follow agent collaboration.** Independent tasks run in parallel. Handoff records identify the exact upstream artifact versions used.
- **Approve checkpoints.** Review rules and available outputs before continuing to the next stage.
- **Keep personal agent conversations.** Chat history and drafts belong to the workspace. Select an existing member when creating a new project to continue the same conversation.
- **Preview rework.** An explicit task-change request shows the affected tasks and checkpoints before you confirm execution.
- **Inspect review evidence.** A Judge reviews submitted artifacts and records findings, supporting evidence, and revision requests.
- **Choose models per member.** The desktop app supports mixed-provider teams with a shared, adjustable concurrency limit.

![Relay task-change preview showing affected tasks before confirmation](docs/images/relay-rework.png)

Example workspace showing the rework scope before confirmation.

## Try it in your browser

With Node.js 22 or later installed, run these commands in a terminal.

```powershell
git clone https://github.com/yuzhang-zhong/Relay.git
cd Relay
node server.cjs
```

Open [http://127.0.0.1:9382](http://127.0.0.1:9382). The server uses Node.js built-in modules and starts directly.

Start with the included order-data example, or select `本地演示` when creating a project. This local demonstration uses deterministic planning and local data processing, with output sources identified in the interface. Model-backed conversations require a configured connection. The application interface is currently in Chinese.

The browser version supports one OpenAI Chat Completions-compatible API connection. Set the environment variables in the same terminal before starting the server.

```powershell
$env:DJBOARD_API_KEY = 'your-api-key'
$env:DJBOARD_API_BASE_URL = 'https://api.openai.com/v1'
$env:DJBOARD_MODEL = 'your-model-id'
node server.cjs
```

Use a text model that supports JSON object output for team recommendations, planning, and task execution. The server listens on loopback at port `9382`. Set `DJBOARD_PORT` to use another port.

## Build the Windows desktop app

The desktop app provides local Codex integration, independent provider settings, and project-folder access. Obtain the Electron `43.5.0` Windows x64 ZIP and run the existing PowerShell build script from the repository root, using the actual ZIP path. [Download the official Electron ZIP](https://github.com/electron/electron/releases/download/v43.5.0/electron-v43.5.0-win32-x64.zip)

```powershell
.\desktop\build.ps1 -ElectronZip 'C:\Downloads\electron-v43.5.0-win32-x64.zip'
```

Open `桌面版/DJ Board/DJ Board.exe` after the build. Copy the entire `桌面版/DJ Board` folder when moving the application to another computer.

In `设置 → 连接方式`, choose a service, save its API key and default model, then check the connection. Local Codex uses the existing CLI login. Assign providers and models while configuring a team, or edit an existing member from their chat profile.

The current build is an unsigned Windows x64 portable prototype. `DJ Board` is the earlier name retained in source and storage paths. The [desktop guide](桌面版使用说明.md) provides further details in Chinese.

## An order-review workflow

1. Create a project with an order-review goal. In the desktop app, select a project folder containing the input CSV.
2. Confirm the team, execution steps, and approval checkpoints.
3. Review the order-counting rules at a checkpoint and approve continuation.
4. Open a task to inspect its output, versions, and input handoffs. Open a member to chat.
5. Ask for a concrete revision, such as shortening the order brief to one page. Select the target task, review the affected tasks, then confirm rework.

## Data and current scope

Workspaces, conversations, and drafts are stored locally. Desktop data lives in `%APPDATA%/DJ Board`. Browser data is stored in `localStorage` for the exact origin used to open the app. Backup and restore can transfer a workspace between these environments.

Each model request includes up to the latest 40 relevant messages in that member's conversation. Task execution sends the relevant goal, input files, and upstream outputs to the configured model provider. Desktop API keys use system-backed encryption.

Current artifacts include text, Markdown, CSV, and JSON. Tasks stop when the application closes. Order tasks and cross-project conversations have been verified with real Codex. Other provider protocols, routing, and mixed-team behavior have isolated test coverage. Output quality depends on the selected model and inputs.

## Development and verification

Relay uses vanilla JavaScript, HTML, and CSS, with Electron for the desktop shell and a local dependency-graph scheduler.

| File | Purpose |
| --- | --- |
| `DJ Board - 桌宠原型.html` | Application entry and task board |
| `workflow-runtime.js` | Dependencies, checkpoints, concurrency, and versions |
| `workflow-people.js` / `workflow-person-chat.js` | Agent identity, persistent chat, and rework confirmation |
| `patrol-judge.js` | Artifact review |
| `server.cjs` | Local browser server and compatible API connection |
| `desktop/` | Desktop application, model providers, and build script |
| `Agent 素材/` | Agent appearance and animation |

Run the regression suite in PowerShell. All 106 checks passed on Node.js 22.23.5 and 26.13.1 for this snapshot.

```powershell
$tests = Get-ChildItem -File -Filter 'verify-*.cjs' | Select-Object -ExpandProperty FullName
node --test $tests
```

See the [workflow guide](运行新版工作流.md) and [local Codex integration notes](desktop/Codex接入.md) for additional implementation details in Chinese.
