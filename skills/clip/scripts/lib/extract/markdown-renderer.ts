import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { normalizeMarkdownMediaLinks } from "../media/markdown-media";
import { normalizeMediaUrl } from "../media/media-utils";
import { normalizeCalloutsForFlavor, type MarkdownFlavor } from "./ad-blocker";
import type { ContentBlock, ExtractedDocument } from "./document";
import { computeDocumentStats, type DocumentStats } from "./quality";

export type HeaderStyle = "frontmatter" | "card" | "both" | "none";

export interface RenderMarkdownOptions {
  flavor?: MarkdownFlavor;
  header?: HeaderStyle;
  stats?: DocumentStats;
}

const turndownService = new TurndownService({
  codeBlockStyle: "fenced",
  headingStyle: "atx",
  bulletListMarker: "-",
});

turndownService.use(gfm);

function renderBlock(block: ContentBlock): string {
  switch (block.type) {
    case "paragraph":
      return block.text.trim();
    case "heading":
      return `${"#".repeat(Math.min(Math.max(block.depth, 1), 6))} ${block.text.trim()}`;
    case "list":
      return block.items
        .map((item, index) => (block.ordered ? `${index + 1}. ${item.trim()}` : `- ${item.trim()}`))
        .join("\n");
    case "quote":
      return block.text
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n");
    case "code":
      return `\`\`\`${block.language ?? ""}\n${block.code.trimEnd()}\n\`\`\``;
    case "image":
      return `![${block.alt ?? ""}](${block.url})`;
    case "html":
      return turndownService.turndown(block.html).trim();
    case "markdown":
      return block.markdown.trim();
  }
}

function isDefinedValue(value: unknown): boolean {
  return value !== undefined && value !== null && value !== "";
}

function renderFrontmatterValue(value: unknown): string {
  if (Array.isArray(value)) {
    const items = value.filter(isDefinedValue);
    if (items.length === 0) {
      return "[]";
    }
    return `\n${items.map((item) => `  - ${JSON.stringify(String(item))}`).join("\n")}`;
  }
  if (typeof value === "string") {
    if (value.includes("\n")) {
      return `|-\n${value
        .replace(/\r\n/g, "\n")
        .split("\n")
        .map((line) => `  ${line}`)
        .join("\n")}`;
    }
    return JSON.stringify(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

function renderFrontmatter(document: ExtractedDocument, stats?: DocumentStats): string {
  const fields = new Map<string, unknown>();
  const preferredOrder = [
    "title",
    "url",
    "requestedUrl",
    "author",
    "authorName",
    "authorUsername",
    "authorUrl",
    "coverImage",
    "siteName",
    "publishedAt",
    "summary",
    "wordCount",
    "readingTimeMinutes",
    "adapter",
  ];

  fields.set("title", document.title);
  fields.set("url", document.canonicalUrl ?? document.url);
  fields.set("requestedUrl", document.requestedUrl ?? document.url);
  fields.set("author", document.author);
  fields.set("siteName", document.siteName);
  fields.set("publishedAt", document.publishedAt);
  fields.set("summary", document.summary);
  fields.set("adapter", document.adapter);

  for (const [key, value] of Object.entries(document.metadata ?? {})) {
    if (!fields.has(key)) {
      fields.set(key, value);
    }
  }

  if (stats && stats.wordCount > 0) {
    if (!fields.has("wordCount")) {
      fields.set("wordCount", stats.wordCount);
    }
    if (!fields.has("readingTimeMinutes")) {
      fields.set("readingTimeMinutes", stats.readingTimeMinutes);
    }
  }

  const orderedKeys = [
    ...preferredOrder.filter((key) => fields.has(key)),
    ...Array.from(fields.keys()).filter((key) => !preferredOrder.includes(key)).sort(),
  ];

  const lines = orderedKeys
    .map((key) => [key, fields.get(key)] as const)
    .filter(([, value]) => isDefinedValue(value))
    .map(([key, value]) => `${key}: ${renderFrontmatterValue(value)}`);

  if (lines.length === 0) {
    return "";
  }

  return `---\n${lines.join("\n")}\n---`;
}

function formatCardDate(raw?: string): string | undefined {
  if (!raw?.trim()) {
    return undefined;
  }
  const trimmed = raw.trim();
  const isoDateMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s].*)?$/);
  if (isoDateMatch?.[1]) {
    return isoDateMatch[1];
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return trimmed;
}

function formatCardAuthor(document: ExtractedDocument): string | undefined {
  const meta = document.metadata ?? {};
  const authorName =
    (typeof meta.authorName === "string" && meta.authorName.trim()) ||
    document.author?.trim() ||
    "";
  const authorUsername =
    typeof meta.authorUsername === "string" ? meta.authorUsername.trim().replace(/^@/, "") : "";
  const authorUrl = typeof meta.authorUrl === "string" ? meta.authorUrl.trim() : "";

  if (!authorName && !authorUsername) {
    return undefined;
  }
  if (authorUsername && authorUrl) {
    const label = `@${authorUsername}`;
    if (authorName && !authorName.includes(label)) {
      return `${authorName} ([${label}](${authorUrl}))`;
    }
    return `[${authorName || label}](${authorUrl})`;
  }
  if (authorName && authorUrl) {
    return `[${authorName}](${authorUrl})`;
  }
  return authorName || `@${authorUsername}`;
}

function renderMetadataCard(
  document: ExtractedDocument,
  stats: DocumentStats,
  body: string,
): string {
  const lines: string[] = [];
  const authorDisplay = formatCardAuthor(document);
  if (authorDisplay) {
    lines.push(`> **Author:** ${authorDisplay}  `);
  }
  if (document.siteName?.trim()) {
    lines.push(`> **Site:** ${document.siteName.trim()}  `);
  }
  const sourceUrl = (document.canonicalUrl ?? document.url)?.trim();
  if (sourceUrl) {
    let linkLabel = "Original Link";
    try {
      linkLabel = new URL(sourceUrl).hostname.replace(/^www\./, "") || linkLabel;
    } catch {
      // Keep default label.
    }
    lines.push(`> **Source:** [${linkLabel}](${sourceUrl})  `);
  }
  const published = formatCardDate(document.publishedAt);
  if (published) {
    lines.push(`> **Published:** ${published}  `);
  }
  if (stats.wordCount > 0) {
    lines.push(
      `> **Reading Time:** ~${stats.readingTimeMinutes} min read (~${stats.wordCount.toLocaleString("en-US")} words)  `,
    );
  }

  const parts: string[] = [];
  if (lines.length > 0) {
    parts.push(lines.join("\n"));
  }

  const coverImage =
    typeof document.metadata?.coverImage === "string" ? document.metadata.coverImage.trim() : "";
  if (coverImage) {
    const normalizedCover = normalizeMediaUrl(coverImage);
    const alreadyInBody =
      body.includes(coverImage) || (normalizedCover !== coverImage && body.includes(normalizedCover));
    if (!alreadyInBody) {
      parts.push(`![Cover](${coverImage})`);
    }
  }

  parts.push("---");
  return parts.join("\n\n");
}

function stripLeadingTitleHeading(body: string, title?: string): string {
  if (!title || !bodyStartsWithTitle(body, title)) {
    return body;
  }
  return body.replace(/^\s*#\s+[^\n]+(?:\n+|$)/, "").trimStart();
}

function cleanMarkdown(markdown: string): string {
  return normalizeMarkdownMediaLinks(markdown.replace(/\n{3,}/g, "\n\n").trim());
}

function normalizeComparableTitle(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^>\s*/, "")
    .replace(/^#+\s+/, "")
    .replace(/(?:\.{3}|…)\s*$/, "");
}

function bodyStartsWithTitle(body: string, title: string): boolean {
  const firstMeaningfulLine = body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line && !/^!?\[[^\]]*\]\([^)]+\)$/.test(line));

  if (!firstMeaningfulLine) {
    return false;
  }

  const comparableTitle = normalizeComparableTitle(title);
  const comparableFirstLine = normalizeComparableTitle(firstMeaningfulLine);
  if (!comparableTitle || !comparableFirstLine) {
    return false;
  }

  return (
    comparableFirstLine === comparableTitle ||
    comparableFirstLine.startsWith(comparableTitle) ||
    comparableTitle.startsWith(comparableFirstLine)
  );
}

export function renderMarkdown(
  document: ExtractedDocument,
  options: RenderMarkdownOptions = {},
): string {
  const flavor = options.flavor ?? "gfm";
  const header = options.header ?? "frontmatter";
  const sections: string[] = [];

  const rawBody = document.content
    .map((block) => renderBlock(block))
    .filter(Boolean)
    .join("\n\n");
  const body = normalizeCalloutsForFlavor(rawBody, flavor);
  const declaredLanguage =
    typeof document.metadata?.language === "string" ? document.metadata.language : undefined;
  const stats = options.stats ?? computeDocumentStats(body, declaredLanguage);

  if (header === "frontmatter" || header === "both") {
    const frontmatter = renderFrontmatter(document, stats);
    if (frontmatter) {
      sections.push(frontmatter);
    }
  }

  if (header === "card" || header === "both") {
    const bodyWithoutTitle = stripLeadingTitleHeading(body, document.title);
    if (document.title) {
      sections.push(`# ${document.title}`);
    }
    const card = renderMetadataCard(document, stats, bodyWithoutTitle);
    if (card) {
      sections.push(card);
    }
    if (bodyWithoutTitle) {
      sections.push(bodyWithoutTitle);
    }
  } else {
    if (document.title && !bodyStartsWithTitle(body, document.title)) {
      sections.push(`# ${document.title}`);
    }
    if (body) {
      sections.push(body);
    }
  }

  return cleanMarkdown(sections.join("\n\n"));
}
