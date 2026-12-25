---
name: reel
description: Create a crisp, narrated short explainer video (MP4, ~15s by default) using zero-framework HTML/SVG rendered deterministically via system Google Chrome CDP and muxed with FFmpeg. Prefers the model's native TTS when available and falls back to edge-tts. Supports optional leading ISO 639-1 language flags (-zh, -en, etc.) and aspect ratios (16:9, 9:16, 1:1). Use when invoking $reel or /reel, or when asked to make a short narrated explainer video of a repository's architecture or any concept.
---

# Short Explainer Video (`reel`)

Use `$reel` in Codex and `/reel` in agents that expose skills as slash commands. Produce a polished, narrated `.mp4` explainer built **audio-first** with **zero extra frameworks** — self-contained HTML/CSS/SVG captured frame-by-frame through the system's installed Google Chrome (CDP) and muxed with FFmpeg. Never download bundled browsers.

## 1. Invocation & Flag Parsing

1. **Optional leading language flag**: Check whether the first token immediately after `$reel` or `/reel` is `-<code>` (a lowercase two-letter ISO 639-1 code such as `-zh`, `-en`, `-ja`, `-ko`). Default `-zh` to Simplified Chinese (`zh-CN`) and `-en` to American English (`en-US`). Strip only that leading flag before inspecting the rest of the message.
2. **Target topic**:
   - Explicit prompt/path/concept (e.g., `$reel -zh Raft 共识算法` or `$reel explain ./src/router`): explain that target using relevant workspace files and conversation context.
   - Bare `$reel` / `/reel` / `$reel -zh`: explain the architecture of the current workspace repository (or the most recent technical topic in the conversation if not inside a repo).
3. **Output defaults** (override when the user asks):
   - **Target duration**: ~15 seconds (e.g., "30s" or `--duration 30` to override).
   - **Aspect ratio**: `16:9` (`1920x1080`). Supports `9:16` (`1080x1920`) and `1:1` (`1080x1080`). Pass `--width 1280 --height 720` when faster 720p rendering is desired.
   - **Output path**: `./<concise-english-slug>-reel.mp4` in the current working directory.
   - **Temp files**: create a working directory with `mktemp -d` for `beats.json`, narration audio, `timeline.json`, `scene.html`, and `qc/`. Clean it up after visual QC unless the user explicitly asks to keep the source files.

Common chat invocations:

```text
$reel                                       # Current repo architecture (~15s, 16:9)
$reel -zh Raft 共识算法                      # Simplified Chinese concept explainer (~15s, 16:9)
$reel -zh 9:16 30s 讲解 KV Cache            # Vertical 30s Simplified Chinese concept explainer (1080x1920)
$reel explain ./src/router                  # Specific module or directory
/reel 9:16 30s explain HTTP caching         # Vertical 30s English explainer
```

## 2. Narrative & Pacing Craft

Assume the viewer has **zero context** and will only watch **once, quickly**:

- **Hook (0–3s)**: Open with one concrete problem or promise, never a greeting or repo directory tour.
- **2–3 Core Ideas**: Pick the 2–3 mechanisms that actually make the thing tick. Drop secondary details.
- **Talk Like a Friend**: Short, spoken sentences. Save punchy lines for 1–2 big moments (typically the hook or closing takeaway).
- **Ban AI-Slop Filler**: Never write `"At its core"`, `"Let's dive in"`, `"It's not just X, it's Y"`, `"从本质上讲"`, `"简而言之"`, or `"它不仅仅是 X，更是 Y"`.
- **Hard Script Budget** (scale proportionally for other durations):
  - **English (`en`)**: ~**32–42 words** across 3–4 beats for ~15s (~2.5 words/sec).
  - **Chinese (`zh`)**: ~**55–75 characters** across 3–4 beats for ~15s (~4.5 chars/sec).
- **Complete Localization**: Match narration, on-screen titles, SVG labels, and captions to the target language. Keep code identifiers, file paths, and CLI commands exact.

## 3. Audio-First 5-Step Workflow

### Step 1 — Gather evidence (read-only)

Inspect the target repository/files (entry points, core modules, README) or conversation context. Distill the **2–3** most important ideas and draw a simple mental data-flow map before writing a single line of script.

### Step 2 — Draft `beats.json`

Write 3–4 short spoken beats to `<tmp>/beats.json` within the script budget:

```json
[
  { "id": "hook", "text": "Need to turn a repo into a 15-second video? Here is the trick." },
  { "id": "audio", "text": "First, generate the voiceover so every real pause sets the clock.", "pauseMs": 220 },
  { "id": "render", "text": "Next, Chrome snaps each SVG frame at the exact millisecond — no jitter." },
  { "id": "punchline", "text": "FFmpeg packs it into MP4. Zero frameworks required." }
]
```

### Step 3 — Generate narration audio FIRST

Always measure real audio timing before designing animation durations.

- **Priority 1 — Model's native TTS**: If the active model/runtime exposes a native TTS tool or API, synthesize each beat (or one full clip) with it, then build the padded master track and exact `timeline.json`:
  ```bash
  node "<skill_dir>/scripts/tts.js" --concat beat1.wav beat2.wav beat3.wav beat4.wav \
    --beats "<tmp>/beats.json" --out "<tmp>/narration.m4a" --timeline "<tmp>/timeline.json" --json
  ```
  (If you generated a single combined audio file with native TTS, run `node "<skill_dir>/scripts/tts.js" --probe narration.wav --json` and map beat timestamps directly.)
- **Priority 2 — `edge-tts` fallback**: When no native TTS is available, run:
  ```bash
  node "<skill_dir>/scripts/tts.js" --beats "<tmp>/beats.json" --lang en \
    --out "<tmp>/narration.m4a" --timeline "<tmp>/timeline.json" --json
  # Simplified Chinese (e.g., 30s concept explainer): use --lang zh
  ```
  Default voices cover `en` (`en-US-AndrewMultilingualNeural`), `zh` (`zh-CN-XiaoxiaoNeural`), `ja`, `ko`, `es`, `fr`, and `de`. Override with `--voice <NAME>`, adjust pace with `--rate +8%`, or pass `--proxy <URL>` if needed. (The script uses `edge-tts` from `PATH`, falling back to `uvx edge-tts`.)
- **Duration gate**: For a ~15s target, aim for `timeline.totalMs` in **12,000–19,000 ms**. If it runs noticeably over or under, tighten or adjust `beats.json` (or slightly tune `--rate`) and re-run TTS **before** rendering video.

### Step 4 — Build self-contained `<tmp>/scene.html`

Start from `<skill_dir>/references/scene-template.html` and tailor the architecture diagram, visual metaphors, labels, and motion choreography to the topic:

- **Required contract**: Define `window.renderAt(timeMs, totalMs, frame, fps)`. Read beat timings and captions from `window.__REEL_TIMELINE__` (keeping a fallback `DEFAULT_TIMELINE` for manual browser preview). Hide interactive preview controls when `window.__REEL_HEADLESS__ === true`.
- **Deterministic frames only**: Compute every position, opacity, scale, and `stroke-dashoffset` purely from `timeMs`. Never use `setTimeout`, `setInterval`, `requestAnimationFrame` loops during headless rendering, CSS `@keyframes` animations, or `Math.random()`.
- **Clean visual bar**:
  - Self-contained HTML/CSS/SVG only — **zero external CDN links, fonts, or `<img>` URLs**.
  - **Zero emoji** as UI icons or bullets — use numbered badges (`01`, `02`, `03`), geometric shapes, and minimal SVG diagrams.
  - Paper-clean background, crisp high-contrast ink (`>= 4.5:1`), 1–2 semantic accent colors, generous safe margins (`>= 48–64px`), and responsive layout that reads cleanly at both `16:9` and `9:16`.
  - Keep captions concise, legible, and high-contrast, synced to the active beat.

### Step 5 — Render MP4 & Visual QC

Render deterministically via system Google Chrome CDP piped into FFmpeg:

```bash
node "<skill_dir>/scripts/render-reel.js" \
  --html "<tmp>/scene.html" \
  --timeline "<tmp>/timeline.json" \
  --out "./<slug>-reel.mp4" \
  --ratio 16:9 \
  --qc-dir "<tmp>/qc" \
  --json
# Vertical 9:16 (1080x1920): replace --ratio 16:9 with --ratio 9:16
# Faster 720p option: add --width 1280 --height 720
```

- **Visual QC is mandatory**: Inspect **every** PNG frame saved in `<tmp>/qc/` using your image/file viewer tool. Verify:
  - Text is sharp, readable, and unclipped inside SVG `viewBox` and cards.
  - Zero overlapping nodes, arrows, or captions.
  - Strong contrast across active and inactive states.
  - Each beat shows clear visual progression (not static or blank frames).
- If any frame fails QC, fix `scene.html`, re-render, and re-inspect the updated QC frames.
- Once verified, remove `<tmp>` (unless the user asked to keep `scene.html` / `beats.json`) and report:
  - Output `.mp4` path and file size
  - Duration, resolution, and frame rate
  - TTS provider/voice used (`native` vs `edge-tts`)
  - Final beat-by-beat narration script

## 4. Bundled Scripts

| Script | Purpose |
| --- | --- |
| `scripts/tts.js` | Synthesize narration via `edge-tts` (`--beats`, `--text`, `--text-file`), stitch native-TTS clips (`--concat`), or probe duration (`--probe`), outputting padded audio + `timeline.json`. |
| `scripts/render-reel.js` | Discover system Google Chrome/Chromium/Edge, run `window.renderAt(timeMs, totalMs, frame, fps)` deterministically over CDP, pipe PNG frames + audio into FFmpeg (`libx264` `yuv420p` + `aac`), and extract QC keyframes. |
| `references/scene-template.html` | Self-contained responsive HTML/SVG starter with deterministic easing helpers, beat-synced diagram animations, and an auto-hidden human preview scrubber. |
