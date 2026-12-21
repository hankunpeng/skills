#!/usr/bin/env bun

import {
  runConvertCommand,
  type ConflictMode,
  type ConvertCommandOptions,
  type OutputFormat,
  type WaitMode,
} from "./commands/convert";
import { runLocalizeMediaCommand } from "./commands/localize";
import type { MarkdownFlavor } from "./extract/ad-blocker";
import type { HeaderStyle } from "./extract/markdown-renderer";

export const HELP_TEXT = `
fetch - Read a URL into clean, ad-free Markdown (GFM or OFM) or JSON with Chrome CDP

Usage:
  fetch <url> [options]
  fetch --localize-media <markdown-file> [options]

Options:
  --output <file>       Save output to file (prints compact summary JSON to stdout unless --print-content or --quiet)
  --output-dir <dir>    Base output directory when auto-generating output path
  --auto-output         Auto-generate output path using EXTEND.md default_output_dir (default: ./clip) and folder_prefix
  --folder-prefix <str> Custom folder name prefix (omits domain folder and auto-inserts lesson number if title starts with X.Y)
  --on-conflict <mode>  Conflict handling: overwrite | rename | fail (default: overwrite for --output, rename for --auto-output/--output-dir)
  --format <type>       Output format: markdown | json
  --json                Alias for --format json
  -g, --gfm             Output GitHub Flavored Markdown (default outside Obsidian vaults)
  -o, --ofm             Output Obsidian Flavored Markdown (auto-enabled inside .obsidian/ vaults)
  --flavor <type>       Markdown flavor: gfm | ofm (overrides EXTEND.md & vault auto-detection)
  --header <style>      Document header style: frontmatter | card | both | none (default: frontmatter)
  --adapter <name>      Force an adapter (e.g. x, youtube, hn, generic)
  --download-media      Download adapter-reported media into ./imgs and ./videos, then rewrite markdown links
  --no-download-media   Skip media download even if EXTEND.md sets download_media: 1
  --localize-media <file>
                        Download remote media referenced by an existing Markdown file and rewrite links offline (no Chrome)
  --media-dir <dir>     Base directory for downloaded media. Defaults to the output directory
  --remote-fallback     Allow falling back to defuddle.md on public, non-sensitive URLs when local extraction is weak
  --no-remote-fallback  Disable defuddle.md remote fallback (default)
  --x-fast-path         Use api.fxtwitter.com fast path for X/Twitter URLs before launching Chrome (default)
  --no-x-fast-path      Disable api.fxtwitter.com fast path and always use Chrome CDP for X/Twitter (alias: --no-fast-path)
  --strict              Exit with code 2 when programmatic quality gate reports status "fail"
  -q, --quiet           Suppress stdout output
  --print-content       Print full Markdown/JSON to stdout even when saving to a file
  --debug-dir <dir>     Write debug artifacts
  --cdp-url <url>       Reuse an existing Chrome DevTools endpoint
  --browser-path <path> Explicit Chrome binary path
  --chrome-profile-dir <path>
                        Chrome user data dir. Defaults to CHROME_PROFILE_DIR or OS app data dir
                        (macOS: ~/Library/Application Support/skills/chrome-profile,
                         Linux: ~/.local/share/skills/chrome-profile, Windows: %APPDATA%\\skills\\chrome-profile).
  --headless            Launch Chrome in headless mode (default when --wait-for is not set)
  --no-headless         Launch regular non-headless Chrome with --no-startup-window
  --wait-for <mode>     Wait mode: interaction | force
                        interaction: start visible Chrome and auto-wait only when login or verification is required
                        force: start visible Chrome, then auto-continue after it detects login/challenge progress
                               or continue immediately when you press Enter
  --wait-for-interaction
                        Alias for --wait-for interaction
  --wait-for-login      Alias for --wait-for interaction
  --interaction-timeout <ms>
                        How long to wait for manual interaction before failing (default: 600000)
  --interaction-poll-interval <ms>
                        How often to poll interaction state while waiting (default: 1500)
  --login-timeout <ms>  Alias for --interaction-timeout
  --login-poll-interval <ms>
                        Alias for --interaction-poll-interval
  --timeout <ms>        Page or media download timeout in milliseconds (default: 30000)
  -h, --help            Show help

Examples:
  fetch https://example.com
  fetch https://example.com --auto-output --download-media
  fetch https://example.com --output article.md --header card --download-media
  fetch --localize-media ./clip/example.com/article/article.md
  fetch https://example.com --format json --output article.json
  fetch https://x.com/lennysan/status/2036483059407810640 --wait-for interaction
`.trim();

export interface CliOptions extends ConvertCommandOptions {
  url?: string;
  localizeMedia?: string;
  help: boolean;
}

function requireOptionValue(args: string[], index: number, flag: string): string {
  const next = args[index + 1];
  if (!next || next.startsWith("-")) {
    throw new Error(`${flag} requires a value`);
  }
  return next;
}

function normalizeWaitMode(raw: string): WaitMode {
  const value = raw.toLowerCase();
  if (value === "interaction" || value === "auto") {
    return "interaction";
  }
  if (value === "force" || value === "manual" || value === "always") {
    return "force";
  }
  throw new Error(`Invalid wait mode: ${raw}. Expected interaction or force.`);
}

function normalizeOutputFormat(raw: string): OutputFormat {
  const value = raw.toLowerCase();
  if (value === "markdown" || value === "json") {
    return value;
  }

  throw new Error(`Invalid output format: ${raw}. Expected markdown or json.`);
}

function normalizeMarkdownFlavor(raw: string): MarkdownFlavor {
  const value = raw.toLowerCase();
  if (value === "gfm" || value === "github") {
    return "gfm";
  }
  if (value === "ofm" || value === "obsidian") {
    return "ofm";
  }

  throw new Error(`Invalid markdown flavor: ${raw}. Expected gfm or ofm.`);
}

function normalizeConflictMode(raw: string): ConflictMode {
  const value = raw.toLowerCase();
  if (value === "overwrite" || value === "rename" || value === "fail") {
    return value;
  }

  throw new Error(`Invalid conflict mode: ${raw}. Expected overwrite, rename, or fail.`);
}

function normalizeHeaderStyle(raw: string): HeaderStyle {
  const value = raw.toLowerCase();
  if (value === "frontmatter" || value === "card" || value === "both" || value === "none") {
    return value;
  }

  throw new Error(`Invalid header style: ${raw}. Expected frontmatter, card, both, or none.`);
}

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    format: "markdown",
    headless: true,
    waitMode: "none",
    interactionTimeoutMs: 600_000,
    interactionPollIntervalMs: 1_500,
    timeoutMs: 30_000,
    help: false,
  };

  const args = argv.slice(2);
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index]!;

    if (value === "--help" || value === "-h") {
      options.help = true;
      continue;
    }
    if (value === "--format") {
      options.format = normalizeOutputFormat(requireOptionValue(args, index, value));
      index += 1;
      continue;
    }
    if (value === "--json") {
      options.format = "json";
      continue;
    }
    if (value === "-g" || value === "--gfm") {
      options.flavor = "gfm";
      continue;
    }
    if (value === "-o" || value === "--ofm") {
      options.flavor = "ofm";
      continue;
    }
    if (value === "--flavor") {
      options.flavor = normalizeMarkdownFlavor(requireOptionValue(args, index, value));
      index += 1;
      continue;
    }
    if (value === "--header") {
      options.header = normalizeHeaderStyle(requireOptionValue(args, index, value));
      index += 1;
      continue;
    }
    if (value === "--auto-output") {
      options.autoOutput = true;
      continue;
    }
    if (value === "--on-conflict") {
      options.onConflict = normalizeConflictMode(requireOptionValue(args, index, value));
      index += 1;
      continue;
    }
    if (value === "--download-media") {
      options.downloadMedia = true;
      continue;
    }
    if (value === "--no-download-media") {
      options.downloadMedia = false;
      continue;
    }
    if (value === "--localize-media") {
      options.localizeMedia = requireOptionValue(args, index, value);
      index += 1;
      continue;
    }
    if (value === "--remote-fallback") {
      options.remoteFallback = true;
      continue;
    }
    if (value === "--no-remote-fallback") {
      options.remoteFallback = false;
      continue;
    }
    if (value === "--x-fast-path") {
      options.xFastPath = true;
      continue;
    }
    if (value === "--no-x-fast-path" || value === "--no-fast-path") {
      options.xFastPath = false;
      continue;
    }
    if (value === "--strict") {
      options.strict = true;
      continue;
    }
    if (value === "-q" || value === "--quiet") {
      options.quiet = true;
      continue;
    }
    if (value === "--print-content") {
      options.printContent = true;
      continue;
    }
    if (value === "--headless") {
      options.headless = true;
      continue;
    }
    if (value === "--no-headless") {
      options.headless = false;
      continue;
    }
    if (value === "--wait-for") {
      options.waitMode = normalizeWaitMode(requireOptionValue(args, index, value));
      index += 1;
      continue;
    }
    if (value === "--wait-for-interaction" || value === "--wait-for-login") {
      options.waitMode = "interaction";
      continue;
    }
    if (value === "--output") {
      options.output = requireOptionValue(args, index, value);
      index += 1;
      continue;
    }
    if (value === "--output-dir") {
      options.outputDir = requireOptionValue(args, index, value);
      index += 1;
      continue;
    }
    if (value === "--folder-prefix") {
      options.folderPrefix = requireOptionValue(args, index, value);
      index += 1;
      continue;
    }
    if (value === "--adapter") {
      options.adapter = requireOptionValue(args, index, value);
      index += 1;
      continue;
    }
    if (value === "--debug-dir") {
      options.debugDir = requireOptionValue(args, index, value);
      index += 1;
      continue;
    }
    if (value === "--media-dir") {
      options.mediaDir = requireOptionValue(args, index, value);
      index += 1;
      continue;
    }
    if (value === "--cdp-url") {
      options.cdpUrl = requireOptionValue(args, index, value);
      index += 1;
      continue;
    }
    if (value === "--browser-path") {
      options.browserPath = requireOptionValue(args, index, value);
      index += 1;
      continue;
    }
    if (value === "--chrome-profile-dir") {
      options.chromeProfileDir = requireOptionValue(args, index, value);
      index += 1;
      continue;
    }
    if (value === "--timeout") {
      const raw = requireOptionValue(args, index, value);
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid timeout: ${raw}`);
      }
      options.timeoutMs = parsed;
      index += 1;
      continue;
    }
    if (value === "--interaction-timeout" || value === "--login-timeout") {
      const raw = requireOptionValue(args, index, value);
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid interaction timeout: ${raw}`);
      }
      options.interactionTimeoutMs = parsed;
      index += 1;
      continue;
    }
    if (value === "--interaction-poll-interval" || value === "--login-poll-interval") {
      const raw = requireOptionValue(args, index, value);
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid interaction poll interval: ${raw}`);
      }
      options.interactionPollIntervalMs = parsed;
      index += 1;
      continue;
    }
    if (value.startsWith("-")) {
      throw new Error(`Unknown option: ${value}`);
    }
    if (!options.url) {
      options.url = value;
      continue;
    }
    throw new Error(`Unexpected argument: ${value}`);
  }

  return options;
}

async function main(): Promise<void> {
  try {
    const options = parseArgs(process.argv);
    if (options.help || (!options.url && !options.localizeMedia)) {
      console.log(HELP_TEXT);
      return;
    }

    if (options.localizeMedia) {
      await runLocalizeMediaCommand({
        localizeMedia: options.localizeMedia,
        flavor: options.flavor,
        mediaDir: options.mediaDir,
        format: options.format,
        quiet: options.quiet,
        timeoutMs: options.timeoutMs,
        debugDir: options.debugDir,
      });
      return;
    }

    await runConvertCommand(options);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    if (
      error &&
      typeof error === "object" &&
      "exitCode" in error &&
      typeof (error as { exitCode?: unknown }).exitCode === "number"
    ) {
      process.exitCode = (error as { exitCode: number }).exitCode;
    } else {
      process.exitCode = 1;
    }
  }
}

if (import.meta.main) {
  void main();
}
