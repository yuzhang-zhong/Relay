# Relay · 多 Agent 协作工作台

[English](README.en.md)

Relay 是一个可视化 AI Agent 协作桌面原型。把目标交给一组成员，在看板上查看任务依赖、交接产物和复核结果，在检查点确认规则，并通过成员私聊发起有明确影响范围的修改。

A visual multi-agent workspace with persistent agent chats, versioned handoffs, human approval checkpoints, and support for Codex, OpenAI, Claude, and Gemini.

![Relay 多 Agent 看板与跨项目成员私聊](docs/images/relay-workspace.png)

示例项目界面，使用测试数据与模拟模型回复。

## 可以做什么

- **看见协作过程**。成员沿各自轨道执行任务，独立任务可并行，交接记录标明使用的上游产物版本。
- **在检查点确认**。查看待确认规则和已有产物，确认后继续后续步骤。
- **和同一位成员接着聊**。私聊记录与草稿保存在工作区，新项目可以选择已有成员，继续原来的对话。
- **确认影响后返工**。明确要求修改任务时，先显示会重跑的任务和需重新确认的检查点，再提交修改。
- **查看复核依据**。Judge 检查已提交产物，记录结论、证据和修改要求。
- **按成员选择模型**。Windows 桌面版支持同一团队使用不同模型服务，并共享可调整的并发队列。

![Relay 私聊中的任务返工预览与确认](docs/images/relay-rework.png)

示例项目界面，展示确认前的返工范围。

## 先在浏览器里体验

准备 Node.js 22 或更新版本，在终端执行以下命令。

```powershell
git clone https://github.com/yuzhang-zhong/Relay.git
cd Relay
node server.cjs
```

打开 [http://127.0.0.1:9382](http://127.0.0.1:9382)。服务使用 Node.js 内置模块，直接启动即可。

可以从内置的订单数据示例开始，或在新建项目时选择「本地演示」。本地演示使用固定编排规则和本地数据处理，产物会标明来源。真实模型对话需要配置模型连接。

浏览器版支持一个兼容 OpenAI Chat Completions 的 API 连接。在启动服务的终端中设置环境变量，然后运行服务。

```powershell
$env:DJBOARD_API_KEY = 'your-api-key'
$env:DJBOARD_API_BASE_URL = 'https://api.openai.com/v1'
$env:DJBOARD_MODEL = 'your-model-id'
node server.cjs
```

选择支持 JSON 对象输出的文本模型，用于团队推荐、计划和任务执行。服务仅监听本机，默认端口为 `9382`，可通过 `DJBOARD_PORT` 修改。

## 构建 Windows 桌面版

桌面版支持本机 Codex、独立的多服务模型配置和项目文件夹。准备 PowerShell 及 Electron `43.5.0` 的 Windows x64 发行 ZIP，在仓库根目录执行以下命令，并替换 ZIP 的实际路径。[下载官方 Electron ZIP](https://github.com/electron/electron/releases/download/v43.5.0/electron-v43.5.0-win32-x64.zip)

```powershell
.\desktop\build.ps1 -ElectronZip 'C:\Downloads\electron-v43.5.0-win32-x64.zip'
```

构建后打开 `桌面版/DJ Board/DJ Board.exe`。移动到其他电脑时，复制完整的 `桌面版/DJ Board` 文件夹。

在「设置 → 连接方式」选择服务，保存密钥与默认模型，再检查连接。本机 Codex 会使用已有 CLI 登录状态。创建团队时可为每位成员选择服务和型号，之后也可从私聊顶部进入成员资料修改。

这是 Windows x64 便携原型，当前构建尚未签名。`DJ Board` 是源码与存储目录沿用的早期名称。详细操作见[桌面版使用说明](桌面版使用说明.md)。

## 一个订单复盘流程

1. 新建项目，写明订单复盘目标，在桌面版选择包含 CSV 的项目文件夹。
2. 确认成员分工、执行步骤与检查点，开始分析。
3. 在检查点核对订单口径，确认后继续。
4. 点任务查看产物、版本及上游交接记录，点成员打开私聊。
5. 发送「请把订单简报缩短到一页」，选择目标任务，核对重跑范围后确认。

## 数据与当前范围

工作区、成员聊天和草稿保存在本机。桌面数据目录为 `%APPDATA%/DJ Board`，浏览器数据按访问地址保存在 `localStorage`。两种环境可通过备份与恢复迁移数据。

模型每次读取该成员最近最多 40 条有效会话消息。执行任务时，相关目标、输入文件和上游产物会发送到配置的模型服务。桌面版的服务密钥使用系统加密保存。

当前交付物包括文本、Markdown、CSV 和 JSON。应用关闭后任务停止。真实 Codex 已验证订单任务与跨项目续聊，其他服务的协议、路由及混合团队流程有隔离测试覆盖，实际效果取决于所选模型与输入。

## 开发与验证

前端使用原生 JavaScript、HTML 和 CSS，桌面壳使用 Electron，任务调度由本地依赖图驱动。主要模块位于以下文件。

| 文件 | 用途 |
| --- | --- |
| `DJ Board - 桌宠原型.html` | 应用入口与看板 |
| `workflow-runtime.js` | 依赖、检查点、并发与版本 |
| `workflow-people.js` / `workflow-person-chat.js` | 成员身份、长期私聊与返工确认 |
| `patrol-judge.js` | 产物复核 |
| `server.cjs` | 浏览器本地服务与兼容 API 接入 |
| `desktop/` | 桌面应用、模型连接与构建 |
| `Agent 素材/` | 成员外观与动画 |

在 PowerShell 中运行回归测试。本次发布已在 Node.js 22.23.5 和 26.13.1 上通过全部 106 项检查。

```powershell
$tests = Get-ChildItem -File -Filter 'verify-*.cjs' | Select-Object -ExpandProperty FullName
node --test $tests
```

进一步阅读[工作流说明](运行新版工作流.md)和[本机 Codex 接入说明](desktop/Codex接入.md)。
