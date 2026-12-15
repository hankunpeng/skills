import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { MarkdownFlavor } from "../extract/ad-blocker";
import { downloadMediaAssets } from "../media/default-downloader";
import { collectMediaFromMarkdown, rewriteMarkdownMediaLinks } from "../media/markdown-media";
import { createLogger } from "../utils/logger";
import {
  loadExtendPreferences,
  resolveMarkdownFlavor,
  type OutputFormat,
} from "./convert";

export interface LocalizeMediaCommandOptions {
  localizeMedia: string;
  flavor?: MarkdownFlavor;
  mediaDir?: string;
  format: OutputFormat;
  quiet?: boolean;
  timeoutMs: number;
  debugDir?: string;
}

export interface LocalizeMediaSummary {
  status: "ok";
  mode: "localize-media";
  outputPath: string;
  flavor: MarkdownFlavor;
  media: {
    found: number;
    downloadedImages: number;
    downloadedVideos: number;
    failed: number;
  };
  rewritten: boolean;
}

function printStdout(content: string): void {
  process.stdout.write(content);
  if (!content.endsWith("\n")) {
    process.stdout.write("\n");
  }
}

export async function runLocalizeMediaCommand(
  options: LocalizeMediaCommandOptions,
): Promise<LocalizeMediaSummary> {
  const markdownPath = resolve(options.localizeMedia);
  if (!existsSync(markdownPath)) {
    throw new Error(`Markdown file not found: ${markdownPath}`);
  }

  const logger = createLogger(Boolean(options.debugDir));
  const prefs = loadExtendPreferences();
  const flavor = resolveMarkdownFlavor(
    { flavor: options.flavor, output: markdownPath },
    prefs,
  );
  const originalMarkdown = await readFile(markdownPath, "utf8");
  const media = collectMediaFromMarkdown(originalMarkdown);

  let downloadedImages = 0;
  let downloadedVideos = 0;
  let failed = 0;
  let rewritten = false;

  if (media.length === 0) {
    logger.info(`No remote media found in ${markdownPath}`);
  } else {
    const downloads = await downloadMediaAssets({
      media,
      outputPath: markdownPath,
      mediaDir: options.mediaDir,
      log: logger,
      timeoutMs: options.timeoutMs,
    });
    downloadedImages = downloads.downloadedImages;
    downloadedVideos = downloads.downloadedVideos;
    failed = downloads.failedCount ?? 0;

    const updatedMarkdown = rewriteMarkdownMediaLinks(
      originalMarkdown,
      downloads.replacements,
      { flavor },
    );

    if (updatedMarkdown !== originalMarkdown) {
      await writeFile(markdownPath, updatedMarkdown, "utf8");
      rewritten = true;
    }

    logger.info(
      `Localized ${downloadedImages} images and ${downloadedVideos} videos in ${markdownPath}`,
    );
  }

  const summary: LocalizeMediaSummary = {
    status: "ok",
    mode: "localize-media",
    outputPath: markdownPath,
    flavor,
    media: {
      found: media.length,
      downloadedImages,
      downloadedVideos,
      failed,
    },
    rewritten,
  };

  if (!options.quiet) {
    printStdout(JSON.stringify(summary, null, 2));
  }

  return summary;
}
