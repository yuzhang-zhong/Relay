# 本地 Codex 适配器

桌面版自动检测本机 Codex CLI 和登录状态；已有登录直接复用，不复制密钥。新项目配置中可选 Codex 或本地演示，已有工作流右上角也可以切换。切换仅影响后续执行；已完成的任务需要明确返工才重新运行。

团队推荐、步骤编排、任务执行、Judge 复核都通过同一个适配接口调用 Codex。DJ Board 负责依赖、检查点、同轨串行与跨轨并行；适配器最多同时运行 3 个 Codex 进程。每次任务拥有独立目录和临时会话，显式传入角色、任务、输入、上游产物和返工要求，不共享一个聊天上下文。

这版通过 `codex exec --json --ephemeral --sandbox read-only` 接入，属于 DJ Board 内置本地连接器，不是安装进 Codex 的插件，也不会控制 Codex 桌面聊天。任务材料和执行记录在应用数据目录 `codex-runs` 中。超时 4 分钟，取消会终止本次进程树；失败不会伪装为已完成。现阶段交付物为看板内的文本、Markdown、CSV、JSON；尚不支持写入用户代码仓库、代码合并或长驻会话。默认的只读执行范围不会因拖动而升级权限。

## 参考范围

静态检查本机 Huabu 的 `resources/server/server.js` 中 Codex 注册段，发现其使用外部 `codex-acp`，配置列有 ChatGPT/API 登录说明。未运行 Huabu 的适配器，未验证其运行行为；没有复制其代码。DJ Board 选择直接使用已安装的 Codex CLI，并由自身 DAG 处理多 Agent。

## 验证

`node verify-codex.cjs` 覆盖并行上限、独立目录、排队取消、格式错误拒绝；工作流原有测试继续覆盖依赖、暂停、版本与检查点。真实 Codex 单任务测试产物保存在 `验收/codex-test`。
