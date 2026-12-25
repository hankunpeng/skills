# My skills ٩(^ᴗ^)۶

English | [简体中文](README_zh.md)

A collection of custom AI agent skills for improving daily work efficiency.

## Available Skills

This repository contains the following skills:

### 1. Conventional Commits (`cc`)
* **Description**: Enforce, validate, lint, and manage Conventional Commits (semantic changelogs and `commit-msg` git hooks), plus perform scoped Git commits that include verified companion assets while preserving unrelated edits and staged work. Run `$cc` / `$cc @file` to commit locally only; pass `-p` / `--push` (e.g., `$cc -p` or `$cc -p @file`) to also verify and push to remote.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill cc
  ```

### 2. Semantic Version Recommender (`svr`)
* **Description**: Intelligently analyze code changes, API contract diffs, and commit history to recommend the next Semantic Version (SemVer 2.0.0 MAJOR, MINOR, or PATCH) with concrete rationales and breaking change detection. Outputs bare 3-segment SemVer by default (`$svr`), with optional second-precision build-metadata timestamps (`MAJOR.MINOR.PATCH+YYYYMMDDHHmmss`) via `-t` / `--timestamp` (`UTC` by default), `--tz` (e.g., `$svr --tz Asia/Singapore`, `$svr --tz America/Los_Angeles`, `$svr --tz UTC+8`), or `EXTEND.md` (`default_timestamp: 1`, `default_timezone: UTC`), plus `$svr --no-timestamp` to force bare SemVer.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill svr
  ```

### 3. GitHub Flavored Markdown (`gfm`)

Write a document in GitHub Flavored Markdown with `$gfm Write a document about…`.

```bash
npx skills add hankunpeng/skills --skill gfm
```

### 4. Obsidian Flavored Markdown (`ofm`)

Use `$ofm` to select Obsidian Flavored Markdown, then say what to do. For example, `$ofm Summarize the discussion above` replies in chat, and `$ofm Save the discussion above as meeting-notes.md` writes a file.

```bash
npx skills add hankunpeng/skills --skill ofm
```

### 5. Explain Like I'm 5 (`eli5`)
* **Description**: Explain complex topics in plain, intuitive prose using clean single-file HTML artifacts with playable micro-demos and a 1-question check. Pass a topic (`$eli5 Raft consensus`), run bare `$eli5` to explain the discussion so far, or add a leading ISO 639-1 language flag right after `$eli5` / `/eli5` (for example, `$eli5 -zh KV Cache` or `/eli5 -en`; `zh` defaults to Simplified Chinese and `en` to American English) to specify the output language.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill eli5
  ```

### 6. In Your Own Words (`yw`)

Use `$yw` or `/yw` to have the agent restate the problem, goal, and key boundaries in its own words and wait for confirmation before making changes. Pass a new request (`$yw Refactor token refresh…`) or run bare `$yw` to align on the discussion so far; add an ISO 639-1 language flag right after `$yw` / `/yw` (for example, `$yw -zh <issue>` or `/yw -en`; `zh` defaults to Simplified Chinese and `en` to American English) to specify the output language.

```bash
npx skills add hankunpeng/skills --skill yw
```

### 7. YouTube Video Summarizer (`yt-summarize`)
* **Description**: Downloads YouTube subtitles and summarizes the video content using Gemini models while filtering out sponsor promotions.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill yt-summarize
  ```

### 8. Twitter Posting (`twitter`)
* **Description**: Posts content (text and up to 4 images) to X (Twitter) using Chrome Computer Use Mode.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill twitter
  ```

### 9. Antigravity CLI Statusline (`antigravity-cli-statusline`)
* **Description**: Customizes the Antigravity CLI status bar into a unified single-line layout showing shortcuts, folder icons, cwd, active model, context tokens, and 5H/7D token quota usage with live countdown.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill antigravity-cli-statusline
  ```

### 10. Chinese Copywriting Linter (`chinese-copywriting-linter`)
* **Description**: Lint and automatically format Chinese copywriting and typesetting in Markdown documents according to the Chinese Copywriting Guidelines.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill chinese-copywriting-linter
  ```

### 11. LlamaParse Document Parsing (`llama-parse`)
* **Description**: Parses complex PDFs, Word documents (docx), PowerPoint presentations (pptx), Excel sheets (xlsx), and images into clean Markdown or structured JSON using the LlamaParse API. Preserves layouts and extracts tables accurately.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill llama-parse
  ```

### 12. Web Clipper (`clip`)
* **Description**: Fetch any URL and convert it to clean, ad-free Markdown or structured JSON using Chrome CDP with multi-layer ad blocking enabled by default (network-level ad domain blocking, DOM/Shadow-DOM widget purification, and semantic heading normalization) and site-specific adapters (X/Twitter with a default-on `api.fxtwitter.com` fast path and automatic Chrome CDP fallback, YouTube transcripts, Hacker News threads, and generic web pages via Defuddle). Supports `-g` (GFM alerts + standard links) and `-o` (OFM single-line callouts + `![[...]]` local embeds), automatically enabling OFM inside `.obsidian/` vaults and defaulting to GFM elsewhere.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill clip
  ```

### 13. Use System Chrome (`use-system-chrome`)
* **Description**: Configure and enforce browser automation tools (Playwright, Puppeteer / `puppeteer-core`, Selenium, `@playwright/mcp`, `browser-use`, and `agent-browser`) to reuse the system's installed Google Chrome instead of downloading bulky bundled browser binaries (~500 MB to 2 GB each). Includes configuration templates, skip-download environment setup, and verification scripts.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill use-system-chrome
  ```

### 14. Codex Session Cleanup (`csc`)

Run `$csc` to preview the active sessions in the current working directory’s `/resume` list. Use `$csc Delete the other active sessions in this directory and keep this session` to permanently delete the other sessions. Requires Python 3.8 or later and a local Codex CLI with `thread/delete` support.

```bash
npx skills add hankunpeng/skills --skill csc
```

### 15. Project Initialization (`project-init`)
* **Description**: Idempotently initialize a project directory for AI agent collaboration: creates `.agents/skills/`, scaffolds `AGENTS.md` with a starter heading template if missing, and ensures `.gitignore` exists with deduplicated `# OS files` (`.DS_Store`) and `# AI files` (`.agents/`, `.claude/`, `.gemini/`, `.*buddy/`) rules.
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill project-init
  ```

### 16. Socratic Tutor (`tutor`)
* **Description**: Personal Socratic tutor that guides you to mastery through diagnostic placement, a persistent `0-5` skill map (`~/.tutor/`), dual-clock spaced review (calendar + every 4 questions), stuck-state circuit breaking, and a final mixed assessment. Pass a topic (`$tutor Raft consensus`), run bare `$tutor` on the active discussion, add a leading ISO 639-1 language flag right after `$tutor` / `/tutor` (for example, `$tutor -zh KV Cache` or `/tutor -en`; `zh` defaults to Simplified Chinese and `en` to American English), or trigger naturally with "teach me…" / "quiz me…".
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill tutor
  ```

### 17. Short Explainer Video (`reel`)
* **Description**: Create a crisp, narrated short explainer video (`MP4`, 1080p, ~15s by default) using zero extra frameworks — self-contained HTML/SVG rendered deterministically frame-by-frame via system Google Chrome CDP and muxed with FFmpeg. Audio-first workflow prefers the model's native TTS and falls back to `edge-tts`, with mandatory QC keyframe inspection. Run bare `$reel` to explain the current repo's architecture, pass a topic or path (`$reel -zh Raft 共识算法`), or request vertical/longer outputs (`$reel -zh 9:16 30s 讲解 KV Cache`, `1:1`, `--duration 30`).
* **Installation**:
  ```bash
  npx skills add hankunpeng/skills --skill reel
  ```


---


## Installation

To list all available skills in this repository:

```bash
npx skills add hankunpeng/skills -l
```

You can install all skills in this repository:


```bash
npx skills add hankunpeng/skills
```

Or install all skills globally:

```bash
npx skills add hankunpeng/skills -g --all
```


Or install a specific skill by specifying its name:

```bash
npx skills add hankunpeng/skills --skill <skill-name>
```

Or install multiple specific skills:

```bash
npx skills add hankunpeng/skills --skill <skill-name-1> --skill <skill-name-2>
```


## License

This repository is licensed under the [MIT License](LICENSE).


## Star History

<a href="https://www.star-history.com/?repos=hankunpeng%2Fskills&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=hankunpeng/skills&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=hankunpeng/skills&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=hankunpeng/skills&type=date&legend=top-left" />
 </picture>
</a>
