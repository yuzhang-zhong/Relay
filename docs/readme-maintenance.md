# README、图片与检索信息维护

Relay 首页使用[英文 README](../README.md)，[简体中文全文](README.zh-CN.md)放在同一份文档目录里。两种语言都按同一条订单路径解释检查点、交接与返工。

## 文案和 SEO / GEO 同步

涉及功能、安装方式、模型支持或限制的变更，同步检查以下内容：

| 位置 | 保持一致的信息 |
| --- | --- |
| 两份 README | 项目定义、运行步骤、浏览器与桌面版区别、当前限制 |
| `llms.txt` | 简短事实摘要、适用场景、指向文档与源码的链接 |
| `llms-full.txt` | 与代码一致的详细能力、参数和实现来源 |
| `CITATION.cff`、`package.json` | 项目名称、作者、仓库地址、许可证、实际运行环境 |
| GitHub About 与 Topics | 简短产品描述，以及项目确实覆盖的技术和用途 |

根目录 `README.md` 只写英文正文，中文写进 `docs/README.zh-CN.md`；代码、界面里的中文标签和锚点不算。两份 README 的常见问题一一对应，不加折叠的关键词段落。

核心内容保留为可读取的文字，用明确的标题、操作步骤、窄表格和真实问题组织。图片补充界面证据，不代替功能说明。模型名称、测试数量和功能边界以当次源码与验证结果为准；模拟数据、真实模型验证和计划中的能力分别写清。

GEO 在这里指让搜索和生成式回答更容易准确理解、引用项目。`llms.txt` 是额外的文档入口，不是排名或引用保证。Google 的 AI 搜索仍沿用基础 SEO 原则，并不要求额外的 AI 专用文件或标记。参见 [Google AI features 指南](https://developers.google.com/search/docs/appearance/ai-features)。

## 媒体制作

- `images/relay-workspace.png`：整体任务轨道与依赖关系。
- `images/relay-handoff.png`：上游交接与版本侧栏。
- `images/relay-rework.png`：私聊中确认修改范围的侧栏。
- `images/relay-agents.gif`：现有角色的循环动画；同名 PNG 用于减少动态效果的系统偏好。
- `images/relay-checkpoint.gif` 和同名 PNG 使用与静态看板相同的九行合成订单。动图录下确认去重规则到完成的过程，并附有英文字幕。
- `images/codex-order-rework.png` 是另一场历史 Codex 运行的发送前截图。其输入、产物和版本记录见[案例](order-review.md)。

当前界面演示由确定性示例数据驱动。历史 Codex 截图沿用当次界面，并在图旁注明时间与版本。角色动画复用 `assets/agents/` 的原生素材。

在仓库根目录执行（Windows、Node.js 22+、Microsoft Edge；动图还需要 FFmpeg）：

```powershell
node docs/media/capture-ui.cjs
node docs/media/capture-checkpoint.cjs
node docs/media/capture-agents.cjs
```

更新图片后检查原尺寸与 README 显示尺寸：文字清晰、角色不遮挡标题、没有私人消息和本机路径；GIF 循环连续、文件大小合理。图片要有描述实际内容的替代文字和相邻说明。参见 [Google 图片最佳实践](https://developers.google.com/search/docs/appearance/google-images)。

## 发布前核对

1. 检查中英文内容、文件路径、语言切换和章节锚点；在 GitHub 渲染中查看桌面宽度和手机宽度。
2. 验证 GIF 默认播放、减少动态效果时显示 PNG，图片原图链接可以打开。
3. 若改动源码路径或启动方式，运行 `npm test`，并核对浏览器入口、静态资源和桌面打包路径。
4. 发布前重新获取远端修改，保留作者在线编辑；发布后确认仓库首页和图片可以正常加载。

后续新增功能时沿用同一套事实与链接，不靠堆关键词扩写重复段落。
