import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import {
  buildFileName,
  isDataUri,
  normalizeContentType,
  normalizeMediaUrl,
  resolveExtensionFromContentType,
  resolveExtensionFromUrl,
  resolveMediaKind,
  resolveOutputExtension,
  toPosixPath,
} from "./media-utils";
import type { MediaAsset, MediaDownloadRequest, MediaDownloadResult, MediaKind } from "./types";

const DOWNLOAD_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

function parseBase64DataUri(rawUrl: string): { contentType: string; bytes: Buffer } | null {
  const match = rawUrl.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match?.[1] || !match[2]) {
    return null;
  }

  const contentType = normalizeContentType(match[1]);
  if (!contentType) {
    return null;
  }

  try {
    const bytes = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
    if (bytes.length === 0) {
      return null;
    }
    return { contentType, bytes };
  } catch {
    return null;
  }
}

function dedupeMedia(media: MediaAsset[]): MediaAsset[] {
  const deduped: MediaAsset[] = [];
  const seen = new Set<string>();
  for (const item of media) {
    const normalizedUrl = normalizeMediaUrl(item.url);
    if (!normalizedUrl || seen.has(normalizedUrl)) {
      continue;
    }
    seen.add(normalizedUrl);
    deduped.push({
      ...item,
      url: normalizedUrl,
    });
  }
  return deduped;
}

function toRelativePath(fromDir: string, absoluteTarget: string): string {
  const relative = path.relative(fromDir, absoluteTarget) || path.basename(absoluteTarget);
  return toPosixPath(relative);
}

const DEFAULT_DOWNLOAD_CONCURRENCY = 4;
const DEFAULT_DOWNLOAD_TIMEOUT_MS = 15_000;

interface FetchedMediaItem {
  asset: MediaAsset;
  sourceUrl: string;
  contentType: string;
  extension: string | undefined;
  kind: MediaKind;
  bytes: Buffer;
}

type FetchOutcome =
  | { status: "ok"; item: FetchedMediaItem }
  | { status: "skipped" }
  | { status: "failed" };

async function fetchSingleMediaAsset(
  asset: MediaAsset,
  timeoutMs: number,
  log: MediaDownloadRequest["log"],
): Promise<FetchOutcome> {
  try {
    let sourceUrl = normalizeMediaUrl(asset.url);
    let contentType = "";
    let extension: string | undefined;
    let kind: MediaKind | undefined;
    let bytes: Buffer | null = null;

    if (isDataUri(asset.url)) {
      const parsed = parseBase64DataUri(asset.url);
      if (!parsed) {
        log.warn(`Skipping unsupported embedded media: ${asset.url.slice(0, 32)}...`);
        return { status: "skipped" };
      }

      contentType = parsed.contentType;
      extension =
        resolveExtensionFromContentType(contentType) ??
        resolveExtensionFromUrl(asset.fileNameHint ?? "");
      kind = resolveMediaKind(sourceUrl, contentType, extension, asset.kind);
      bytes = parsed.bytes;
    } else {
      const response = await fetch(sourceUrl, {
        method: "GET",
        redirect: "follow",
        headers: {
          "user-agent": DOWNLOAD_USER_AGENT,
          ...(asset.headers ?? {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        log.warn(`Skipping media (${response.status}): ${asset.url}`);
        return { status: "failed" };
      }

      sourceUrl = normalizeMediaUrl(response.url || sourceUrl);
      contentType = normalizeContentType(response.headers.get("content-type"));
      extension =
        resolveExtensionFromUrl(sourceUrl) ??
        resolveExtensionFromUrl(asset.url) ??
        resolveExtensionFromUrl(asset.fileNameHint ?? "");
      kind = resolveMediaKind(sourceUrl, contentType, extension, asset.kind);
      bytes = Buffer.from(await response.arrayBuffer());
    }

    if (!kind || !bytes) {
      log.debug(`Skipping media with unresolved kind: ${asset.url}`);
      return { status: "skipped" };
    }

    return {
      status: "ok",
      item: {
        asset,
        sourceUrl,
        contentType,
        extension,
        kind,
        bytes,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.warn(`Failed to download media ${asset.url}: ${message}`);
    return { status: "failed" };
  }
}

export async function downloadMediaAssets(
  request: MediaDownloadRequest,
): Promise<MediaDownloadResult> {
  const dedupedMedia = dedupeMedia(request.media);
  const absoluteOutputPath = path.resolve(request.outputPath);
  const markdownDir = path.dirname(absoluteOutputPath);
  const baseDir = request.mediaDir ? path.resolve(request.mediaDir) : markdownDir;
  const concurrency = Math.max(1, request.concurrency ?? DEFAULT_DOWNLOAD_CONCURRENCY);
  const timeoutMs = Math.max(1, request.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS);

  const outcomes: FetchOutcome[] = new Array(dedupedMedia.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= dedupedMedia.length) {
        return;
      }
      outcomes[index] = await fetchSingleMediaAsset(dedupedMedia[index]!, timeoutMs, request.log);
    }
  }

  const workerCount = Math.min(concurrency, dedupedMedia.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const replacements: MediaDownloadResult["replacements"] = [];
  let downloadedImages = 0;
  let downloadedVideos = 0;
  let failedCount = 0;
  const createdDirs = new Set<string>();

  for (const outcome of outcomes) {
    if (!outcome || outcome.status === "skipped") {
      continue;
    }
    if (outcome.status === "failed") {
      failedCount += 1;
      continue;
    }

    const { asset, sourceUrl, contentType, extension, kind, bytes } = outcome.item;
    const outputExtension = resolveOutputExtension(contentType, extension, kind);
    const nextIndex = kind === "image" ? downloadedImages + 1 : downloadedVideos + 1;
    const dirName = kind === "image" ? "imgs" : "videos";
    const targetDir = path.join(baseDir, dirName);
    if (!createdDirs.has(targetDir)) {
      await mkdir(targetDir, { recursive: true });
      createdDirs.add(targetDir);
    }

    const fileName = buildFileName(kind, nextIndex, sourceUrl, outputExtension, asset.fileNameHint);
    const absolutePath = path.join(targetDir, fileName);
    await writeFile(absolutePath, bytes);

    replacements.push({
      url: asset.url,
      localPath: toRelativePath(markdownDir, absolutePath),
      absolutePath,
      kind,
    });

    if (kind === "image") {
      downloadedImages = nextIndex;
    } else {
      downloadedVideos = nextIndex;
    }
  }

  return {
    replacements,
    downloadedImages,
    downloadedVideos,
    failedCount,
    imageDir: downloadedImages > 0 ? path.join(baseDir, "imgs") : null,
    videoDir: downloadedVideos > 0 ? path.join(baseDir, "videos") : null,
  };
}
