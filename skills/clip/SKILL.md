---
name: clip
description: Fetch any URL and convert it to clean, ad-free Markdown (GFM or OFM) or JSON using fetch CLI (Chrome CDP with network-level ad blocking, DOM/Shadow-DOM ad purification, site-specific adapters for X/Twitter, YouTube transcripts, Hacker News, and generic pages via Defuddle). Ad removal is enabled by default; supports -g (GFM) and -o (OFM) flags with automatic .obsidian/ vault detection. Use when the user invokes $clip or /clip, or wants to save a webpage as Markdown or an Obsidian note.
version: 1.0.0
metadata:
  openclaw:
    homepage: https://github.com/hankunpeng/skills#clip
    requires:
      anyBins:
        - bun
---

# Web Clipper (`clip`)

Use `$clip` in Codex and `/clip` in agents that expose skills as slash commands. Fetches any URL via `fetch` CLI (Chrome CDP + site-specific adapters) with multi-layer ad removal enabled by default, and formats the output as **GitHub Flavored Markdown (`gfm`)** or **Obsidian Flavored Markdown (`ofm`)**.

## Invocation & Flavor Selection

- Optional leading flag right after `$clip` or `/clip`:
  - `-g` or `--gfm` (e.g., `$clip -g https://example.com`) → forces `gfm` output (`--flavor gfm`).
  - `-o` or `--ofm` (e.g., `/clip -o https://example.com`) → forces `ofm` output (`--flavor ofm`).
- **Flavor Precedence** (when no explicit flag is passed):
  1. Explicit flag (`-g` / `--gfm`, `-o` / `--ofm`, or `--flavor <gfm|ofm>`)
  2. `EXTEND.md` `default_flavor` (`gfm` or `ofm`; skipped when `auto` or unset)
  3. Automatic Obsidian vault detection: if the output path or current working directory has a `.obsidian/` folder in itself or any ancestor directory → `ofm`
  4. Default → `gfm`

## Multi-Layer Ad Blocking & Flavor Formatting

1. **CDP Network-Level Ad Blocking**: Blocks requests to major ad networks and outstream video ad widgets (`doubleclick`, `googlesyndication`, `ezoic`, `humix`, `open.video`, `adthrive`, `raptive`, `mediavine`, `freestar`, `connatix`, `primis`, `taboola`, `outbrain`, `carbonads`, etc.) before they execute or inject DOM elements.
2. **DOM & Shadow-DOM Ad Purification**: Strips ad placeholders, floating video playlists (`Now Playing` / `Up Next`), native recommendation widgets, tracking pixels, and non-content navigation blocks, while normalizing pseudo-headings (e.g., `<p class="cpp-section">` → `##`).
3. **Flavor-Specific Callouts & Media**:
   - **GFM (`gfm`)**: Converts callouts/admonitions (LearnCpp `.cpp-note`, GitHub `.markdown-alert`, Docusaurus/VitePress/MkDocs admonitions) into GitHub Alerts (`> [!NOTE|TIP|IMPORTANT|WARNING|CAUTION]`, placing non-redundant titles on line 2 as `> **Title**` and mapping `FAQ` to `NOTE`), and keeps standard Markdown relative media links (`![alt](imgs/...)`, `[label](videos/...)`).
   - **OFM (`ofm`)**: Converts callouts into single-line Obsidian Callouts (`> [!NOTE|TIP|IMPORTANT|WARNING|CAUTION|FAQ] Title`), and rewrites local body media links to Obsidian embeds (`![[imgs/...|alt]]`, `![[videos/...]]`, escaping table pipes with `\|`) while preserving frontmatter `coverImage` and outer linked images (`[![alt](img)](url)`).
4. **Markdown Post-Processing**: Filters any residual ad blocks, sponsored labels, video ad playlists, or ad-domain links before media collection and file output.

## User Input Tools

When this skill prompts the user, follow this tool-selection rule (priority order):

1. **Prefer built-in user-input tools** exposed by the current agent runtime — e.g., `AskUserQuestion`, `request_user_input`, `clarify`, `ask_user`, or any equivalent.
2. **Fallback**: if no such tool exists, emit a numbered plain-text message and ask the user to reply with the chosen number/answer for each question.
3. **Batching**: if the tool supports multiple questions per call, combine all applicable questions into a single call; if only single-question, ask them one at a time in priority order.

Concrete `AskUserQuestion` references below are examples — substitute the local equivalent in other runtimes.

## CLI Setup

**Important**: The CLI source is vendored in `{baseDir}/scripts/lib`. `scripts/package.json` installs only third-party runtime dependencies.

**Agent Execution Instructions**:
1. Determine this SKILL.md file's directory path as `{baseDir}`
2. Resolve `${BUN}` runtime: if `bun` installed → `bun`; else suggest installing Bun
3. If `{baseDir}/scripts/node_modules` does not exist, run `${BUN} install --cwd {baseDir}/scripts`
4. `${READER}` = `{baseDir}/scripts/fetch`
5. Replace all `${READER}` in this document with the resolved value

## Preferences (EXTEND.md)

Check EXTEND.md in priority order — the first one found wins:

| Priority | Path | Scope |
|----------|------|-------|
| 1 | `.config/skills/clip/EXTEND.md` | Project |
| 2 | `${XDG_CONFIG_HOME:-$HOME/.config}/skills/clip/EXTEND.md` | User home |
| 3 | `.config/skills/url-to-obsidian/EXTEND.md` | Project legacy fallback |
| 4 | `${XDG_CONFIG_HOME:-$HOME/.config}/skills/url-to-obsidian/EXTEND.md` | User home legacy fallback |
| 5 | `.config/skills/url-to-markdown/EXTEND.md` | Project legacy fallback |
| 6 | `${XDG_CONFIG_HOME:-$HOME/.config}/skills/url-to-markdown/EXTEND.md` | User home legacy fallback |

| Result | Action |
|--------|--------|
| Found | Read, parse, apply settings (CLI natively parses all supported keys) |
| Not found | If the user passed explicit flags (`-g`/`-o`/`--output`/`--header`/`--download-media`/`--localize-media`) or another skill invoked `clip` programmatically, **do NOT block** — proceed immediately with safe defaults and add a brief optional note about saving `EXTEND.md`. Only run first-time setup when the user interactively invokes bare `/clip <url>` or `$clip <url>` with no `EXTEND.md` |

**EXTEND.md supports**: download media by default, default Markdown flavor, default output directory, optional folder prefix, remote fallback opt-in, default header style.

### First-Time Setup (Interactive Bare Invocation Only)

When EXTEND.md is not found **and** the user ran a bare interactive `/clip <url>` (no explicit flags / non-programmatic), use `AskUserQuestion` to gather preferences before creating EXTEND.md. Offer a quick-accept recommended option or batch all questions into a single call:

- **Q1 — Media** (header "Media"): "How to handle images and videos in pages?"
  - "Ask each time (Recommended)" — Prompt after each save, then run `--localize-media` offline if confirmed
  - "Always download" — Download to local `imgs/` and `videos/`
  - "Never download" — Keep remote URLs
- **Q2 — Flavor** (header "Flavor"): "Default Markdown flavor when no `-g` or `-o` flag is passed?"
  - "Auto-detect (Recommended)" — `ofm` inside `.obsidian/` vaults, `gfm` elsewhere
  - "GFM (`gfm`)" — Always default to GitHub Flavored Markdown
  - "OFM (`ofm`)" — Always default to Obsidian Flavored Markdown
- **Q3 — Output** (header "Output"): "Default output directory?"
  - "clip (Recommended)" — Save to `./clip/{domain}/{slug}/{slug}.md`
  - "Current directory" — Save to `./{domain}/{slug}/{slug}.md`
  - User may pick "Other" and type a custom path
- **Q4 — Save** (header "Save"): "Where to save preferences?"
  - "User (Recommended)" — `$HOME/.config/skills/clip/EXTEND.md` (all projects)
  - "Project" — `.config/skills/clip/EXTEND.md` (this project only)

After answers, write EXTEND.md, confirm "Preferences saved to [path]", then continue.

Full template: [references/config/first-time-setup.md](references/config/first-time-setup.md).

### Supported Keys

| Key | Default | Values | Description |
|-----|---------|--------|-------------|
| `download_media` | `ask` | `ask` / `1` / `0` | `ask` = prompt each time, `1` = always (when saving to file), `0` = never |
| `default_flavor` | `auto` | `auto` / `gfm` / `ofm` | `auto` = `ofm` when `.obsidian/` is detected else `gfm` |
| `default_output_dir` | empty | path or empty | Default output directory used by `--auto-output` (empty = `./clip/`) |
| `folder_prefix` | empty | string or empty | Custom folder name prefix (e.g., `learncpp-chapter-0-getting-started-`). Omits `{domain}/` and names the folder `{folder_prefix}{section}-{slug}` when title starts with `X.Y — ...` |
| `remote_fallback` | `0` | `0` / `1` | Allow falling back to `defuddle.md` for public, non-sensitive URLs when local extraction is weak |
| `x_fast_path` | `1` | `1` / `0` | Try `api.fxtwitter.com` fast path for public X/Twitter posts, threads, and X Articles before launching Chrome (auto-falls back to Chrome CDP when unavailable or incomplete) |
| `default_header` | `frontmatter` | `frontmatter` / `card` / `both` / `none` | Default document header style (`frontmatter` = YAML, `card` = readable blockquote metadata card) |

**EXTEND.md → CLI mapping**:

The CLI natively reads all 7 keys from `EXTEND.md`. Explicit CLI flags always override `EXTEND.md`:

| EXTEND.md key | CLI override | Notes |
|---------------|--------------|-------|
| `download_media: 1 \| 0` | `--download-media` / `--no-download-media` | Ignored in stdout-only mode; applies automatically when saving to a file |
| `default_flavor: gfm \| ofm` | `-g` / `-o` / `--flavor` | `auto` falls back to `.obsidian/` vault detection else `gfm` |
| `default_output_dir: ./posts/` | `--auto-output` / `--output-dir` / `--output` | Pass `--auto-output` to let CLI resolve the path and handle conflicts |
| `folder_prefix: ...` | `--folder-prefix` | Handled natively by CLI after page title is known (no manual `mv` needed) |
| `remote_fallback: 1 \| 0` | `--remote-fallback` / `--no-remote-fallback` | Default `0`; private/localhost/sensitive URLs are always blocked |
| `x_fast_path: 1 \| 0` | `--x-fast-path` / `--no-x-fast-path` | Default `1`; bypassed when `--wait-for interaction|force`, `--cdp-url`, or `--no-headless` is passed |
| `default_header: ...` | `--header <frontmatter\|card\|both\|none>` | Default `frontmatter` |

**Value priority**: CLI arguments → EXTEND.md → vault auto-detection → skill defaults.

## Usage

```bash
# Default: headless capture with ad removal, auto-detects .obsidian/ (ofm) else gfm, markdown to stdout
${READER} <url>

# Auto-generate path from EXTEND.md (default ./clip/{domain}/{slug}/{slug}.md) with conflict renaming
${READER} <url> --auto-output --download-media

# Force GitHub Flavored Markdown or Obsidian Flavored Markdown
${READER} <url> -g --output article.md
${READER} <url> -o --output note.md --download-media

# Readable GitHub metadata card header (with word count & reading time)
${READER} <url> --auto-output --header card --download-media

# Offline media localization on an already-saved Markdown file (no Chrome launch)
${READER} --localize-media ./clip/example.com/article/article.md

# Wait for interaction (login/CAPTCHA) — auto-detect and continue
${READER} <url> --wait-for interaction --auto-output

# Wait for interaction — manual control (Enter to continue)
${READER} <url> --wait-for force --auto-output

# Strict quality gate (exit code 2 if programmatic quality check fails)
${READER} <url> --auto-output --strict

# JSON output
${READER} <url> --format json --output article.json

# Force specific adapter
${READER} <url> --adapter youtube --auto-output
```

## Options

| Option | Description |
|--------|-------------|
| `<url>` | URL to fetch |
| `-g`, `--gfm` | Output GitHub Flavored Markdown (`gfm`) |
| `-o`, `--ofm` | Output Obsidian Flavored Markdown (`ofm`) |
| `--flavor <type>` | Markdown flavor: `gfm` or `ofm` (overrides `EXTEND.md` and `.obsidian/` detection) |
| `--header <style>` | Header style: `frontmatter` (default), `card`, `both`, or `none` |
| `--output <path>` | Output file path (prints compact summary JSON to stdout unless `--print-content` or `--quiet`) |
| `--output-dir <dir>` | Base output directory when auto-generating output path |
| `--auto-output` | Auto-generate output path from `EXTEND.md` `default_output_dir` (default `./clip`) and `folder_prefix` |
| `--folder-prefix <str>` | Custom folder name prefix (omits domain folder and auto-inserts lesson number if title starts with `X.Y`) |
| `--on-conflict <mode>` | Existing file conflict mode: `overwrite`, `rename`, or `fail` (default: `overwrite` for `--output`, `rename` for `--auto-output`/`--output-dir`) |
| `--format <type>` | Output format: `markdown` (default) or `json` |
| `--json` | Shorthand for `--format json` |
| `--adapter <name>` | Force adapter: `x`, `youtube`, `hn`, or `generic` (default: auto-detect) |
| `--download-media` | Download images/videos concurrently into `imgs/` and `videos/` with per-file timeout, then rewrite links |
| `--no-download-media` | Skip media download even if `EXTEND.md` sets `download_media: 1` |
| `--localize-media <file>` | Offline mode: download remote media in an existing Markdown file and rewrite links without launching Chrome |
| `--media-dir <dir>` | Base directory for downloaded media (default: same as output file directory) |
| `--remote-fallback` | Opt in to `defuddle.md` fallback on public, non-sensitive URLs when local extraction is weak |
| `--no-remote-fallback` | Disable `defuddle.md` remote fallback (default) |
| `--x-fast-path` | Enable `api.fxtwitter.com` fast path for X/Twitter URLs before launching Chrome (default) |
| `--no-x-fast-path` | Disable `api.fxtwitter.com` fast path and always use Chrome CDP for X/Twitter (alias: `--no-fast-path`) |
| `--strict` | Exit with code `2` when programmatic quality gate reports `status: "fail"` |
| `-q`, `--quiet` | Suppress stdout output |
| `--print-content` | Print full Markdown/JSON to stdout even when saving to a file |
| `--headless` | Launch headless Chrome (default when `--wait-for` is not set) |
| `--no-headless` | Launch regular non-headless Chrome with `--no-startup-window` |
| `--wait-for <mode>` | Interaction wait mode: `none` (default), `interaction`, or `force` |
| `--wait-for-interaction` | Alias for `--wait-for interaction` |
| `--wait-for-login` | Alias for `--wait-for interaction` |
| `--timeout <ms>` | Page load or media download timeout (default: 30000) |
| `--interaction-timeout <ms>` | Login/CAPTCHA wait timeout (default: 600000 = 10 min) |
| `--interaction-poll-interval <ms>` | Poll interval for interaction checks (default: 1500) |
| `--cdp-url <url>` | Reuse existing Chrome DevTools Protocol endpoint |
| `--browser-path <path>` | Custom Chrome/Chromium binary path |
| `--chrome-profile-dir <path>` | Chrome user data directory (default: `CHROME_PROFILE_DIR` env or OS app data dir: macOS `~/Library/Application Support/skills/chrome-profile`, Linux `~/.local/share/skills/chrome-profile`, Windows `%APPDATA%\skills\chrome-profile`) |
| `--debug-dir <dir>` | Write debug artifacts (document.json, markdown.md, page.html, network.json) |

## Agent Quality Gate

Every run includes a programmatic `quality` report (`status: "pass" | "warn" | "fail"`, `score`, `issues`, `needsReview`) and `stats` (`wordCount`, `readingTimeMinutes`, `detectedLanguage`) in the compact summary JSON printed to stdout when saving to a file.

Inspect the saved markdown whenever `quality.needsReview` is `true` (or pass `--strict` to exit with code `2` on `"fail"`). See [references/quality-gate.md](references/quality-gate.md) for the full checklist, recovery workflow, and capture-mode table.

## Output Path Generation

Pass `--auto-output` (optionally with `--output-dir`, `--folder-prefix`, or `--on-conflict`) so the CLI resolves the output path automatically after extracting the page title:

1. Uses `--output-dir` → `EXTEND.md` `default_output_dir` → `./clip`
2. Derives a clean kebab-case slug from the URL path or title (skipping generic segments like `watch`/`item`/`index` and supporting CJK titles)
3. If `folder_prefix` is unset: writes `{base_dir}/{domain}/{slug}/{slug}.md`
4. If `folder_prefix` is set: omits `{domain}/`, extracts `Y` from `X.Y — Title` when present, and writes `{base_dir}/{folder_prefix}[{Y}-]{slug}/{slug}.md`
5. Conflict handling (`--on-conflict rename`, default for auto-generated paths): appends `-YYYYMMDD-HHMMSS` to folder and filename automatically before downloading media
6. Prints compact summary JSON containing the final `outputPath` to stdout (so the full article is not dumped into tool output)

## Adapters & Media

See [references/adapters.md](references/adapters.md) for the adapter catalog (X, YouTube, Hacker News, generic), per-adapter notes, the media download flow (`ask` / always / never), and the JSON output schema. Read it before answering adapter-specific questions or handling media prompts.

## Environment Variables

| Variable | Description |
|----------|-------------|
| `CHROME_PROFILE_DIR` | Chrome user data directory (can also use `--chrome-profile-dir`) |

**Troubleshooting**: Chrome not found → use `--browser-path`. Timeout → increase `--timeout`. Login/CAPTCHA → `--wait-for interaction`. Debug → `--debug-dir` to inspect captured HTML and network logs.

## Extension Support

Custom configurations via EXTEND.md. See **Preferences** section above for paths and supported keys.
