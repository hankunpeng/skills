---
name: first-time-setup
description: First-time setup flow for clip preferences
---

# First-Time Setup

## Overview

When no EXTEND.md is found, guide user through preference setup **only for bare interactive invocations** (e.g., `/clip <url>` with no explicit options).

**Bypass rule (Non-blocking)**: Do **NOT** block or run this setup when:
- The user already passed explicit intent/flags (such as `-g`, `-o`, `--output`, `--header`, `--download-media`, or `--localize-media`)
- `clip` is invoked programmatically by another skill or script (e.g., `save-article`)

In those cases, proceed immediately with safe defaults (`auto` flavor, `./clip/` output dir, `frontmatter` header, `remote_fallback: 0`) and optionally add a brief one-line tip at the end showing how to save `EXTEND.md`.

For bare interactive invocations with no `EXTEND.md`, batch the questions into a single `AskUserQuestion` call (or offer a quick-accept recommended preset), write `EXTEND.md`, then continue.

## Setup Flow

```
No EXTEND.md found
        |
        v
+---------------------+
| AskUserQuestion     |
| (all questions)     |
+---------------------+
        |
        v
+---------------------+
| Create EXTEND.md    |
+---------------------+
        |
        v
    Continue conversion
```

## Questions

**Language**: Use user's input language or saved language preference.

Use AskUserQuestion with ALL questions in ONE call:

### Question 1: Download Media

```yaml
header: "Media"
question: "How to handle images and videos in pages?"
options:
  - label: "Ask each time (Recommended)"
    description: "After saving markdown, ask whether to download media"
  - label: "Always download"
    description: "Always download media to local imgs/ and videos/ directories"
  - label: "Never download"
    description: "Keep original remote URLs in markdown"
```

### Question 2: Default Markdown Flavor

```yaml
header: "Flavor"
question: "Default Markdown flavor when no -g or -o flag is passed?"
options:
  - label: "Auto-detect (Recommended)"
    description: "Use OFM inside .obsidian/ vaults, GFM elsewhere"
  - label: "GFM (gfm)"
    description: "Always default to GitHub Flavored Markdown"
  - label: "OFM (ofm)"
    description: "Always default to Obsidian Flavored Markdown"
```

### Question 3: Default Output Directory

```yaml
header: "Output"
question: "Default output directory?"
options:
  - label: "clip (Recommended)"
    description: "Save to ./clip/{domain}/{slug}/{slug}.md"
  - label: "Current directory"
    description: "Save to ./{domain}/{slug}/{slug}.md"
```

Note: User may also choose "Other" to type a custom path.

### Question 4: Save Location

```yaml
header: "Save"
question: "Where to save preferences?"
options:
  - label: "User (Recommended)"
    description: "$HOME/.config/skills/clip/EXTEND.md (all projects)"
  - label: "Project"
    description: ".config/skills/clip/EXTEND.md (this project only)"
```

## Save Locations

| Choice | Path | Scope |
|--------|------|-------|
| User | `$HOME/.config/skills/clip/EXTEND.md` | All projects |
| Project | `.config/skills/clip/EXTEND.md` | Current project |

## After Setup

1. Create directory if needed
2. Write EXTEND.md
3. Confirm: "Preferences saved to [path]"
4. Continue with conversion using saved preferences

## EXTEND.md Template

```md
download_media: [ask/1/0]
default_flavor: [auto/gfm/ofm]
default_output_dir: [path or empty]
folder_prefix: [optional folder prefix or empty]
remote_fallback: [0/1]
x_fast_path: [1/0]
default_header: [frontmatter/card/both/none]
```

## Modifying Preferences Later

Users can edit EXTEND.md directly or delete it to trigger setup again.
