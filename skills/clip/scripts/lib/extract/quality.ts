import type { ExtractedDocument } from "./document";

export interface DocumentStats {
  wordCount: number;
  cjkChars: number;
  latinWords: number;
  readingTimeMinutes: number;
  detectedLanguage: "zh" | "en" | "mixed" | "other";
}

export type QualitySeverity = "info" | "warn" | "error";

export type QualityIssueCode =
  | "empty_content"
  | "very_short_content"
  | "error_page_shell"
  | "login_or_paywall_shell"
  | "generic_or_missing_title"
  | "framework_payload"
  | "html_extraction_ratio_low";

export interface QualityIssue {
  code: QualityIssueCode;
  severity: QualitySeverity;
  message: string;
}

export interface QualityReport {
  status: "pass" | "warn" | "fail";
  score: number;
  issues: QualityIssue[];
  needsReview: boolean;
}

export class QualityGateError extends Error {
  readonly exitCode = 2;
  readonly quality: QualityReport;

  constructor(quality: QualityReport, message?: string) {
    const summary = quality.issues.map((issue) => `${issue.code}: ${issue.message}`).join("; ");
    super(
      message ??
        `Strict quality gate failed (score ${quality.score}/100): ${summary || "low quality content"}. Re-run with --wait-for interaction or --wait-for force if the page requires login/verification.`,
    );
    this.name = "QualityGateError";
    this.quality = quality;
  }
}

const ERROR_SHELL_PATTERNS: RegExp[] = [
  /\bApplication error:\s*a client-side exception\b/i,
  /\bThis page could not be found\b/i,
  /\b404\s*(?:Not Found|Error)\b/i,
  /\bAccess Denied\b/i,
  /\bEnable JavaScript and cookies to continue\b/i,
  /\bJust a moment\.\.\./i,
  /\bChecking your browser\b/i,
];

const LOGIN_OR_PAYWALL_PATTERNS: RegExp[] = [
  /\bSign in to continue\b/i,
  /\bLog in to continue\b/i,
  /\bCreate a free account\b/i,
  /\bSubscribe to continue reading\b/i,
  /\bMembers-only story\b/i,
  /\bAlready a subscriber\b/i,
  /\bUnlock this article\b/i,
  /\bPlease sign in\b/i,
];

const GENERIC_TITLE_RE = /^(?:Home|Index|Login|Sign In|404|Error|Just a moment|Untitled)$/i;

export function stripFrontmatter(markdown: string): string {
  return markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
}

export function computeDocumentStats(
  markdown: string,
  declaredLanguage?: string,
): DocumentStats {
  const body = stripFrontmatter(markdown);
  const countable = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ");

  const cjkChars = (
    countable.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g) || []
  ).length;
  const latinWords = (countable.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
  const wordCount = cjkChars + latinWords;
  const readingTimeMinutes =
    wordCount === 0 ? 0 : Math.max(1, Math.round(latinWords / 200 + cjkChars / 350));

  let detectedLanguage: DocumentStats["detectedLanguage"] = "other";
  if (wordCount > 0) {
    const cjkRatio = cjkChars / wordCount;
    if (cjkChars >= 20 && cjkRatio >= 0.4) {
      detectedLanguage = "zh";
    } else if (latinWords > cjkChars * 2 && latinWords >= 10) {
      detectedLanguage = "en";
    } else if (cjkChars > 0 && latinWords > 0) {
      detectedLanguage = "mixed";
    } else if (declaredLanguage && /^zh/i.test(declaredLanguage)) {
      detectedLanguage = "zh";
    } else if (declaredLanguage && /^en/i.test(declaredLanguage)) {
      detectedLanguage = "en";
    }
  }

  return {
    wordCount,
    cjkChars,
    latinWords,
    readingTimeMinutes,
    detectedLanguage,
  };
}

function looksLikeFrameworkPayload(body: string): boolean {
  if (/__NEXT_DATA__|window\.__INITIAL_STATE__|__NUXT__/.test(body)) {
    return true;
  }
  if (body.length > 500) {
    const jsonLikeChars = (body.match(/[\{\}\[\]":,]/g) || []).length;
    const trimmed = body.trim();
    if (
      (trimmed.startsWith("{") || trimmed.startsWith("[")) &&
      jsonLikeChars / body.length > 0.15
    ) {
      return true;
    }
    const jsonBlobMatches = body.match(/\{[^{}\n]{120,}\}/g) || [];
    const blobLength = jsonBlobMatches.reduce((sum, match) => sum + match.length, 0);
    if (blobLength > body.length * 0.5) {
      return true;
    }
  }
  return false;
}

export function evaluateDocumentQuality(input: {
  document: ExtractedDocument;
  markdown: string;
  rawHtmlTextLength?: number;
}): { stats: DocumentStats; quality: QualityReport } {
  const declaredLanguage =
    typeof input.document.metadata?.language === "string"
      ? input.document.metadata.language
      : undefined;
  const body = stripFrontmatter(input.markdown).trim();
  const stats = computeDocumentStats(body, declaredLanguage);
  const issues: QualityIssue[] = [];

  if (!body || stats.wordCount === 0) {
    issues.push({
      code: "empty_content",
      severity: "error",
      message: "Extracted markdown body is empty.",
    });
  }

  if (stats.wordCount > 0 && stats.wordCount < 200) {
    const matchedError = ERROR_SHELL_PATTERNS.find((pattern) => pattern.test(body));
    if (matchedError) {
      issues.push({
        code: "error_page_shell",
        severity: "error",
        message: "Content appears to be an error, 404, or browser verification shell.",
      });
    }
  }

  if (stats.wordCount > 0 && stats.wordCount < 250) {
    const matchedLogin = LOGIN_OR_PAYWALL_PATTERNS.find((pattern) => pattern.test(body));
    if (matchedLogin) {
      issues.push({
        code: "login_or_paywall_shell",
        severity: stats.wordCount < 80 ? "error" : "warn",
        message: "Content appears to be behind a login or paywall prompt.",
      });
    }
  }

  if (body && looksLikeFrameworkPayload(body)) {
    issues.push({
      code: "framework_payload",
      severity: "error",
      message: "Content contains raw framework hydration or JSON payload data.",
    });
  }

  const adapter = input.document.adapter ?? "generic";
  if (adapter === "generic" && stats.wordCount > 0 && stats.wordCount < 60) {
    issues.push({
      code: "very_short_content",
      severity: "warn",
      message: `Extracted content is very short (${stats.wordCount} words).`,
    });
  }

  if (
    typeof input.rawHtmlTextLength === "number" &&
    input.rawHtmlTextLength > 2_000 &&
    body.length < input.rawHtmlTextLength * 0.05 &&
    stats.wordCount < 150
  ) {
    issues.push({
      code: "html_extraction_ratio_low",
      severity: "warn",
      message: `Extracted body (${body.length} chars) is much smaller than page text (${input.rawHtmlTextLength} chars).`,
    });
  }

  const title = input.document.title?.trim() ?? "";
  if (!title || GENERIC_TITLE_RE.test(title)) {
    issues.push({
      code: "generic_or_missing_title",
      severity: "warn",
      message: title ? `Page title looks generic: "${title}".` : "Page title is missing.",
    });
  }

  const errorCount = issues.filter((issue) => issue.severity === "error").length;
  const warnCount = issues.filter((issue) => issue.severity === "warn").length;
  const score = Math.max(0, 100 - errorCount * 50 - warnCount * 20);
  const status: QualityReport["status"] =
    errorCount > 0 ? "fail" : warnCount > 0 ? "warn" : "pass";

  return {
    stats,
    quality: {
      status,
      score,
      issues,
      needsReview: status !== "pass",
    },
  };
}
