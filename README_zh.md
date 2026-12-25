# 我的 AI 技能包 ٩(^ᴗ^)۶

[English](README.md) | 简体中文

用于提升日常工作效率的自定义 AI Agent 技能集合。

## 可用技能

本仓库包含以下技能：

### 1. 约定式提交规范 (`cc`)
* **说明**：在 Git 仓库中强制执行、验证、检查和管理约定式提交（Conventional Commits），支持生成语义化变更日志、安装 `commit-msg` Git Hooks，以及上下文与依赖感知的作用域提交流程。默认执行 `$cc` / `$cc @file` 仅本地提交指定或当前任务改动及其引用的本地配套资源（如博客文章关联的 `assets/img/posts/<slug>/` 配图）并严格隔离无关改动与暂存区；附加 `-p` / `--push` 参数（如 `$cc -p` / `$cc -p @file`）时同步执行远端预检、推送与校验。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill cc
  ```

### 2. 语义化版本智能推导 (`svr`)
* **说明**：智能分析代码改动、API 契约 Diff 和 Commit 提交记录，推导并推荐符合语义化版本规范（SemVer 2.0.0 MAJOR、MINOR 或 PATCH）的版本号，并提供决策依据与破坏性变更检测。默认输出纯 3 段 SemVer（如 `$svr`），可通过 `-t` / `--timestamp`（默认 `UTC`）、`--tz`（如 `$svr --tz Asia/Singapore`、`$svr --tz America/Los_Angeles`、`$svr --tz UTC+8`）或 `EXTEND.md` 配置（`default_timestamp: 1`、`default_timezone: UTC`）启用精确到秒的构建元数据时间戳（`MAJOR.MINOR.PATCH+YYYYMMDDHHmmss`），也支持通过 `$svr --no-timestamp` 强制输出纯 SemVer。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill svr
  ```

### 3. GitHub Flavored Markdown (`gfm`)

输入 `$gfm 写一份关于……的文档`，即可用 GitHub Flavored Markdown 撰写文档。

```bash
npx skills add hankunpeng/skills --skill gfm
```

### 4. Obsidian Flavored Markdown (`ofm`)

用 `$ofm` 指定 Obsidian Flavored Markdown 格式，后面的自然语言决定具体动作。例如，`$ofm 总结上面的讨论` 会在对话中给出总结，`$ofm 把上面的讨论保存为 meeting-notes.md` 会写入文件。

```bash
npx skills add hankunpeng/skills --skill ofm
```

### 5. 深入浅出通俗解释 (`eli5`)
* **说明**：用零基础也能秒懂的地道语言解释复杂主题，输出内置可玩微交互演示与 1 道秒懂自测题的单文件 HTML Artifact。既可附带主题（如 `$eli5 注意力机制`），也可在讨论后单独发送 `$eli5` 解释上文机制；紧跟 ISO 639-1 两字母语言参数（如 `$eli5 -zh KV Cache` 或 `/eli5 -en`，其中 `zh` 默认简体中文、`en` 默认美国英语）可指定输出语言。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill eli5
  ```

### 6. 需求复述对齐 (`yw`)

输入 `$yw` 或 `/yw`，让 Agent 先用自己的话复述要解决的问题、期望目标与关键边界，并停下等待确认后再动手修改。既可以附带新需求（如 `$yw 重构登录态刷新逻辑`），也可以在讨论后单独发送 `$yw` 对齐当前任务；紧跟 ISO 639-1 两字母语言参数（如 `$yw -zh <英文 Issue>` 或 `/yw -en`，其中 `zh` 默认简体中文、`en` 默认美国英语）可指定输出语言。

```bash
npx skills add hankunpeng/skills --skill yw
```

### 7. YouTube 视频总结 (`yt-summarize`)
* **说明**：下载 YouTube 字幕并使用 Gemini 模型总结视频内容，同时自动过滤赞助商推广信息。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill yt-summarize
  ```

### 8. Twitter 自动发帖 (`twitter`)
* **说明**：使用 Chrome 电脑使用模式（Computer Use Mode）向 X (Twitter) 发布内容（支持文本和最多 4 张图片）。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill twitter
  ```

### 9. Antigravity CLI 状态栏定制 (`antigravity-cli-statusline`)
* **说明**：将 Antigravity CLI 状态栏重构为紧凑的单行布局，在单行内优雅整合快捷键提示、工作目录、当前模型、上下文消耗与 5 小时/7 天 Token 配额（带实时刷新倒计时与自适应宽度保护）。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill antigravity-cli-statusline
  ```

### 10. 中文排版纠错 Linter (`chinese-copywriting-linter`)
* **说明**：根据《中文文案排版指南》，对 Markdown 文档中的中文文案和排版格式进行检查并自动格式化。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill chinese-copywriting-linter
  ```

### 11. LlamaParse 文档解析 (`llama-parse`)
* **说明**：使用 LlamaParse API 将复杂的 PDF、Word 文档 (docx)、PowerPoint 演示文稿 (pptx)、Excel 表格 (xlsx) 和图像解析为干净的 Markdown 或结构化 JSON。可精确保留排版布局并准确提取表格。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill llama-parse
  ```

### 12. 网页剪藏 (`clip`)
* **说明**：基于 Chrome CDP 与默认开启的多层级去广告引擎（网络层广告域名拦截、DOM/Shadow-DOM 广告与视频列表清洗、伪标题层级归一化），配合 X/Twitter（默认启用 `api.fxtwitter.com` 免浏览器快路径并在受限或不完整时自动回退 Chrome CDP）、YouTube 字幕、Hacker News 及通用网页（Defuddle）适配器抓取网页并转换为干净的 Markdown 或结构化 JSON，支持登录/验证码交互等待与本地媒体下载。支持通过 `-g`（GitHub Alerts + 标准相对媒体链接）与 `-o`（Obsidian 单行 Callout + `![[...]]` 本地媒体嵌入）切换输出格式；未传参时检测到目标目录位于 `.obsidian/` 库内则自动切换为 OFM，否则默认输出 GFM。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill clip
  ```

### 13. 复用系统 Chrome (`use-system-chrome`)
* **说明**：配置并强制 Playwright、Puppeteer（`puppeteer-core`）、Selenium、`@playwright/mcp`、`browser-use` 及 `agent-browser` 等浏览器自动化工具复用系统中已安装的 **Google Chrome** 浏览器，避免重复下载体积庞大的内置浏览器二进制文件（每个约 500 MB ~ 2 GB）。提供跨框架配置模板、环境变量配置脚本与验证脚本。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill use-system-chrome
  ```

### 14. Codex 会话清理 (`csc`)

输入 `$csc` 可预览当前工作目录 `/resume` 列表中的活动会话。输入 `$csc 删除当前目录中除当前会话外的其他活动会话` 可永久删除这些会话。需要 Python 3.8 或更新版本，以及支持 `thread/delete` 的本地 Codex CLI。

```bash
npx skills add hankunpeng/skills --skill csc
```

### 15. 项目初始化 (`project-init`)
* **说明**：幂等初始化项目的 AI Agent 协作环境：自动检查并补建 `.agents/skills/` 目录，在缺少 `AGENTS.md` 时生成带基础标题模板的文件，并按单行去重策略确保 `.gitignore` 包含 `# OS files`（`.DS_Store`）与 `# AI files`（`.agents/`、`.claude/`、`.gemini/`、`.*buddy/`）忽略规则。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill project-init
  ```

### 16. 苏格拉底式导师 (`tutor`)
* **说明**：通过苏格拉底式提问引导你真正掌握任意主题的私人导师：内置前置可观测判据与诊断定级、持久化 `0 ~ 5` 级技能图谱（`~/.tutor/`）、双时钟间隔复习（日历周期 + 会话内每 4 题无预警抽查）、连续失败熔断与终局综合考核。既可附带主题（如 `$tutor 注意力机制`），也可在讨论后单独发送 `$tutor` 围绕上文主题展开教学；紧跟 ISO 639-1 两字母语言参数（如 `$tutor -zh Raft consensus` 或 `/tutor -en`，其中 `zh` 默认简体中文、`en` 默认美国英语）可指定输出语言，亦支持「教我……」「考考我……」等自然语言触发。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill tutor
  ```

### 17. 短视频讲解生成器 (`reel`)
* **说明**：零额外框架生成带配音的短视频讲解（`MP4`，默认 1080p、约 15 秒）：采用音频优先流水线，优先使用模型原生 TTS 并自动兜底 `edge-tts`，再将单文件 HTML/SVG 场景通过系统 **Google Chrome** CDP 逐帧确定性渲染，由 FFmpeg 合成 H.264/AAC 视频并强制抽帧质检。支持直接发送 `$reel` 讲解当前仓库架构、附带主题与 ISO 639-1 语言参数（如 `$reel -zh Raft 共识算法`），以及指定画幅与时长（如 `$reel -zh 9:16 30s 讲解 KV Cache`、`1:1`、`--duration 30`）。
* **安装**：
  ```bash
  npx skills add hankunpeng/skills --skill reel
  ```


---


## 安装方法

列出本仓库中所有可用的技能：

```bash
npx skills add hankunpeng/skills -l
```

您可以安装本仓库中的所有技能：

```bash
npx skills add hankunpeng/skills
```

或者全局安装所有技能：

```bash
npx skills add hankunpeng/skills -g --all
```


或者通过指定名称安装特定技能：

```bash
npx skills add hankunpeng/skills --skill <skill-name>
```

或者安装多个特定的技能：

```bash
npx skills add hankunpeng/skills --skill <skill-name-1> --skill <skill-name-2>
```


## 开源协议

本项目采用 [MIT 协议](LICENSE) 开源。


## Star 历史

<a href="https://www.star-history.com/?repos=hankunpeng%2Fskills&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=hankunpeng/skills&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=hankunpeng/skills&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=hankunpeng/skills&type=date&legend=top-left" />
 </picture>
</a>
