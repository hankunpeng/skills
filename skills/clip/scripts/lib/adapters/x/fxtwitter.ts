import type { ExtractedDocument } from "../../extract/document";
import type { Logger } from "../../utils/logger";
import { buildArticleDocument } from "./article";
import { extractStatusId } from "./match";
import { isRecord, resolveBestXVideoVariantUrl, toHighResXImageUrl } from "./shared";
import { buildSingleTweetDocument } from "./single";
import { buildThreadDocument } from "./thread";
import type { JsonObject, XMedia, XQuotedTweet, XTweet } from "./types";

export const FXTWITTER_API_BASE = "https://api.fxtwitter.com";
export const FXTWITTER_USER_AGENT = "clip-skill/1.0 (https://github.com/hankunpeng/skills)";
export const DEFAULT_FXTWITTER_TIMEOUT_MS = 8_000;

const UNRESOLVED_ARTICLE_LINK_RE = /^https?:\/\/(?:x|twitter)\.com\/i\/article\/\d+\/?$/i;

export type FxTwitterFetchResult =
  | {
      ok: true;
      document: ExtractedDocument;
    }
  | {
      ok: false;
      reason: string;
    };

export interface FetchXViaFxTwitterOptions {
  url: URL;
  timeoutMs?: number;
  log?: Logger;
  fetchImpl?: typeof fetch;
  apiBase?: string;
}

function getString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function getNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function expandFxTwitterText(status: JsonObject): string {
  let text = typeof status.text === "string" ? status.text : "";
  const rawText = isRecord(status.raw_text) ? status.raw_text : null;
  const facets = rawText && Array.isArray(rawText.facets) ? rawText.facets : [];

  for (const facet of facets) {
    if (!isRecord(facet)) {
      continue;
    }
    const facetType = getString(facet.type);
    const original = getString(facet.original);
    const replacement = getString(facet.replacement);
    if (facetType === "url" && original && replacement && text.includes(original)) {
      text = text.replaceAll(original, replacement);
    }
  }

  return text.replace(/\n{3,}/g, "\n\n").trim();
}

function normalizeFxTwitterMedia(status: JsonObject): XMedia[] {
  const mediaContainer = isRecord(status.media) ? status.media : null;
  if (!mediaContainer) {
    return [];
  }

  const rawItems: unknown[] = Array.isArray(mediaContainer.all)
    ? mediaContainer.all
    : [
        ...(Array.isArray(mediaContainer.photos) ? mediaContainer.photos : []),
        ...(Array.isArray(mediaContainer.videos) ? mediaContainer.videos : []),
      ];

  const items: XMedia[] = [];
  for (const entry of rawItems) {
    if (!isRecord(entry)) {
      continue;
    }
    const type = getString(entry.type)?.toLowerCase();
    const rawUrl = getString(entry.url);
    if (!type || !rawUrl) {
      continue;
    }

    if (type === "photo") {
      const alt = getString(entry.altText) ?? getString(entry.alt_text);
      items.push({
        type: "photo",
        url: toHighResXImageUrl(rawUrl),
        ...(alt ? { alt } : {}),
      });
      continue;
    }

    if (type === "video" || type === "gif" || type === "animated_gif") {
      const videoUrl = resolveBestXVideoVariantUrl(entry) ?? rawUrl;
      items.push({
        type: type === "gif" ? "animated_gif" : type,
        url: videoUrl,
      });
    }
  }

  return items;
}

function getReplyingToStatus(status: JsonObject): string | undefined {
  if (isRecord(status.replying_to)) {
    return getString(status.replying_to.status);
  }
  return getString(status.replying_to_status);
}

function getReplyingToScreenName(status: JsonObject): string | undefined {
  if (isRecord(status.replying_to)) {
    return getString(status.replying_to.screen_name);
  }
  if (typeof status.replying_to === "string" && status.replying_to.length > 0) {
    return status.replying_to;
  }
  return undefined;
}

function normalizeFxTwitterQuotedTweet(quote: unknown, fallbackUrl: string): XQuotedTweet | undefined {
  if (!isRecord(quote)) {
    return undefined;
  }

  const authorObj = isRecord(quote.author) ? quote.author : {};
  const id = getString(quote.id) ?? "";
  const author = getString(authorObj.screen_name);
  const authorName = getString(authorObj.name);
  const url =
    getString(quote.url) ??
    (author && id ? `https://x.com/${author}/status/${id}` : fallbackUrl);

  return {
    id,
    author,
    authorName,
    text: expandFxTwitterText(quote),
    url,
    media: normalizeFxTwitterMedia(quote),
  };
}

function normalizeFxTwitterStatus(status: JsonObject, fallbackUrl: string): XTweet {
  const authorObj = isRecord(status.author) ? status.author : {};
  const id = getString(status.id) ?? "";
  const author = getString(authorObj.screen_name);
  const authorName = getString(authorObj.name);
  const url =
    getString(status.url) ??
    (author && id ? `https://x.com/${author}/status/${id}` : fallbackUrl);

  return {
    id,
    author,
    authorName,
    text: expandFxTwitterText(status),
    likes: getNumber(status.likes),
    retweets: getNumber(status.reposts ?? status.retweets),
    replies: getNumber(status.replies),
    createdAt: getString(status.created_at),
    inReplyTo: getReplyingToStatus(status),
    url,
    media: normalizeFxTwitterMedia(status),
    quotedTweet: normalizeFxTwitterQuotedTweet(status.quote, fallbackUrl),
  };
}

function isTruncatedSelfThread(threadStatuses: JsonObject[]): boolean {
  const first = threadStatuses[0];
  if (!first) {
    return false;
  }

  const parentId = getReplyingToStatus(first);
  if (!parentId) {
    return false;
  }

  const firstAuthor = isRecord(first.author) ? getString(first.author.screen_name) : undefined;
  const parentAuthor = getReplyingToScreenName(first);
  if (!firstAuthor || !parentAuthor || firstAuthor.toLowerCase() !== parentAuthor.toLowerCase()) {
    return false;
  }

  return !threadStatuses.some((item) => getString(item.id) === parentId);
}

export function parseFxTwitterResponse(
  payload: unknown,
  pageUrl: string,
  statusId: string,
): FxTwitterFetchResult {
  if (!isRecord(payload)) {
    return { ok: false, reason: "invalid_payload" };
  }

  if (payload.code !== 200) {
    return { ok: false, reason: `api_code_${String(payload.code ?? "unknown")}` };
  }

  const focalStatus = isRecord(payload.status) ? payload.status : null;
  if (!focalStatus) {
    return { ok: false, reason: "missing_status" };
  }

  const focalTweet = normalizeFxTwitterStatus(focalStatus, pageUrl);
  if (!focalTweet.id) {
    focalTweet.id = statusId;
  }

  if (isRecord(focalStatus.article)) {
    const articleDoc = buildArticleDocument({
      articleResult: focalStatus.article,
      xTweet: focalTweet,
      user: {
        name: focalTweet.authorName,
        screenName: focalTweet.author,
      },
      pageUrl,
      payloads: [],
      source: "fxtwitter",
      requireStructuredBody: true,
    });
    if (!articleDoc) {
      return { ok: false, reason: "incomplete_article_payload" };
    }
    return { ok: true, document: articleDoc };
  }

  if (UNRESOLVED_ARTICLE_LINK_RE.test(focalTweet.text)) {
    return { ok: false, reason: "unresolved_article_link" };
  }

  const rawThread = Array.isArray(payload.thread) ? payload.thread.filter(isRecord) : [];
  const seenIds = new Set<string>();
  const dedupedStatuses: JsonObject[] = [];

  for (const item of rawThread) {
    const id = getString(item.id);
    if (!id) {
      dedupedStatuses.push(item);
      continue;
    }
    if (seenIds.has(id)) {
      continue;
    }
    seenIds.add(id);
    dedupedStatuses.push(item);
  }

  if (dedupedStatuses.length === 0) {
    dedupedStatuses.push(focalStatus);
  }

  if (isTruncatedSelfThread(dedupedStatuses)) {
    return { ok: false, reason: "truncated_thread_ancestors" };
  }

  const threadTweets = dedupedStatuses.map((item) => normalizeFxTwitterStatus(item, pageUrl));

  if (threadTweets.length <= 1 && !focalTweet.text && focalTweet.media.length === 0 && !focalTweet.quotedTweet) {
    return { ok: false, reason: "empty_or_restricted_tweet" };
  }

  if (threadTweets.length > 1) {
    const threadDoc = buildThreadDocument(threadTweets, pageUrl, { source: "fxtwitter" });
    if (threadDoc) {
      return { ok: true, document: threadDoc };
    }
  }

  return {
    ok: true,
    document: buildSingleTweetDocument(focalTweet, pageUrl, { source: "fxtwitter" }),
  };
}

export async function fetchXDocumentViaFxTwitter(
  options: FetchXViaFxTwitterOptions,
): Promise<FxTwitterFetchResult> {
  const statusId = extractStatusId(options.url);
  if (!statusId) {
    return { ok: false, reason: "no_status_id" };
  }

  const apiBase = (options.apiBase ?? FXTWITTER_API_BASE).replace(/\/+$/, "");
  const endpoint = `${apiBase}/2/thread/${statusId}`;
  const fetchImpl = options.fetchImpl ?? fetch;
  const effectiveTimeoutMs = Math.min(
    options.timeoutMs ?? DEFAULT_FXTWITTER_TIMEOUT_MS,
    DEFAULT_FXTWITTER_TIMEOUT_MS,
  );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);

  try {
    options.log?.debug(`Trying fxtwitter API: ${endpoint}`);
    const response = await fetchImpl(endpoint, {
      headers: {
        "User-Agent": FXTWITTER_USER_AGENT,
        Accept: "application/json",
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return { ok: false, reason: `http_${response.status}` };
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { ok: false, reason: "invalid_json" };
    }

    return parseFxTwitterResponse(payload, options.url.toString(), statusId);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { ok: false, reason: "timeout" };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: `network_error: ${detail}` };
  } finally {
    clearTimeout(timer);
  }
}
