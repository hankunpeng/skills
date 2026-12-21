# Adapters & Media

Read when choosing an adapter, handling media, or answering adapter-specific questions.

## Built-in Adapters

| Adapter | URLs | Key Features |
|---------|------|-------------|
| `x` | x.com, twitter.com | Tweets, threads, X Articles, media, login detection |
| `youtube` | youtube.com, youtu.be | Transcript/captions, chapters, cover image, metadata |
| `hn` | news.ycombinator.com | Threaded comments, story metadata, nested replies |
| `generic` | Any URL (fallback) | Defuddle extraction, Readability fallback, auto-scroll, network idle detection |

Adapter is auto-selected based on URL. Override with `--adapter <name>`.

### YouTube

- Extracts transcripts/captions when available
- Transcript format: `[MM:SS] Text segment` with chapter headings
- Availability depends on YouTube exposing a caption track; videos with captions disabled or restricted playback may produce description-only output
- Use `--wait-for force` if the page needs time to finish loading player metadata

### X/Twitter

- Extracts single tweets, threads, and X Articles
- **Fast path (default on)**: tries `api.fxtwitter.com/2/thread/{id}` before launching Chrome for public `/status/{id}` posts, threads, and X Articles (records `source: "fxtwitter"` in metadata and summary JSON). Skipped when `--no-x-fast-path` (`--no-fast-path`), `x_fast_path: 0`, `--wait-for interaction|force`, `--cdp-url`, or `--no-headless` is specified.
- **Strict degradation**: automatically falls back to Chrome CDP if the API fails, times out, returns an incomplete X Article (missing structured `content.blocks`), returns an unresolved `/i/article/` stub, appears to have truncated self-thread ancestors, or returns an empty/restricted post.
- **Logged-out fallback**: when Chrome CDP runs and X reports `logged_out` (with `x_fast_path` enabled and not already attempted), tries `api.fxtwitter.com` once before returning `"status": "needs_interaction"`.
- Use `--wait-for interaction` for login-protected or restricted content

### Hacker News

- Parses threaded comments with proper nesting and reply hierarchy
- Includes story metadata (title, URL, author, score, comment count)
- Shows comment deletion/dead status

## Media Download Workflow

Driven by `download_media` in EXTEND.md:

| Setting | Behavior |
|---------|----------|
| `1` (always) | Run CLI with `--download-media --output <path>` |
| `0` (never) | Run CLI with `--output <path>` (no media download) |
| `ask` (default) | Follow the ask-each-time flow below |

### Ask-Each-Time Flow

1. Run the CLI **without** `--download-media` (using `--auto-output` or `--output <path>`) → markdown saved, compact summary JSON printed to stdout with `outputPath` and `media.found`
2. Check `media.found` in the summary JSON (or inspect the saved markdown for remote `https://` media URLs)
3. **If no remote media found** → done, no prompt needed
4. **If remote media found** → ask via `AskUserQuestion`:
   - header: "Media", question: "Download N images/videos to local files?"
   - "Yes" — Download to local directories
   - "No" — Keep remote URLs
5. If the user confirms → run the CLI in **offline localization mode** (no Chrome relaunch):
   ```bash
   ${READER} --localize-media <saved-path>
   ```
   This downloads remote media concurrently with timeout protection and rewrites links in-place using the resolved flavor (`gfm` or `ofm`).

### Media Layout

When `--download-media` is enabled:

- Images → `imgs/` next to the output file (or `--media-dir`)
- Videos → `videos/` next to the output file (or `--media-dir`)
- In `gfm` mode, markdown media links are rewritten to standard local relative paths (`![alt](imgs/...)`, `[label](videos/...)`)
- In `ofm` mode, standalone body media links are rewritten to Obsidian embeds (`![[imgs/...|alt]]`, `![[videos/...]]`, escaping table pipes with `\|`) while preserving frontmatter `coverImage` and outer linked images (`[![alt](img)](url)`)

## Output Format

- **Stdout-only mode** (no `--output`, `--output-dir`, `--auto-output`, or `--folder-prefix`): prints full Markdown (or full JSON with `--format json`) to stdout.
- **File output mode** (`--output`, `--output-dir`, `--auto-output`, or `--folder-prefix`): writes the Markdown/JSON to disk and prints a **compact summary JSON** to stdout (unless `--quiet` or `--print-content` is passed):
  - `status` — `"ok"`
  - `outputPath` — final resolved file path on disk (after conflict handling)
  - `adapter` — which adapter handled the URL
  - `source` — optional extraction source (e.g. `"fxtwitter"` when served by the X fast path or logged-out fallback)
  - `flavor` — resolved Markdown flavor (`"gfm"` or `"ofm"`)
  - `header` — resolved header style (`"frontmatter"`, `"card"`, `"both"`, or `"none"`)
  - `title` / `url` — extracted title and canonical URL
  - `stats` — `{ wordCount, cjkChars, latinWords, readingTimeMinutes, detectedLanguage }`
  - `media` — `{ found, downloadedImages, downloadedVideos, failed }`
  - `quality` — `{ status, score, issues, needsReview }`

Full JSON output (`--format json` without file output, or written to disk with `--format json --output <file>`) returns:

- `adapter` — which adapter handled the URL
- `status` — `"ok"` or `"needs_interaction"`
- `outputPath` — final file path (when saved to disk)
- `flavor` — resolved Markdown flavor (`"gfm"` or `"ofm"`) on `"ok"` responses
- `header` — resolved header style (`"frontmatter"`, `"card"`, `"both"`, or `"none"`)
- `login` — login state detection (`logged_in`, `logged_out`, `unknown`)
- `interaction` — interaction gate details (kind, provider, prompt)
- `stats` — word count, CJK/Latin counts, reading time, detected language
- `quality` — programmatic quality report (`status`, `score`, `issues`, `needsReview`)
- `document` — structured content (url, title, author, publishedAt, content blocks, metadata)
- `media` — collected media assets with url, kind, role
- `markdown` — converted markdown text
- `downloads` — media download results (when `--download-media` used)
