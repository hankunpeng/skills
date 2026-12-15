import { describe, expect, test } from "bun:test";
import type { ExtractedDocument } from "../lib/extract/document";
import {
  computeDocumentStats,
  evaluateDocumentQuality,
  QualityGateError,
} from "../lib/extract/quality";

function makeDoc(overrides: Partial<ExtractedDocument> = {}): ExtractedDocument {
  return {
    url: "https://example.com/post",
    title: "Understanding Modern Compilers",
    adapter: "generic",
    content: [],
    ...overrides,
  };
}

describe("computeDocumentStats", () => {
  test("counts English words while stripping frontmatter, code blocks, and URLs", () => {
    const md = `---
title: "Sample"
url: "https://example.com/very/long/url/that/should/not/count"
---

# Sample Heading

This is a sample paragraph with [a link](https://example.com/some/path) and ![an image](https://cdn.example.com/img.png).

\`\`\`ts
const ignoredCode = "should not be counted at all";
console.log(ignoredCode);
\`\`\`

Another sentence with \`inlineCode\` and plain words to verify English detection properly.
`;
    const stats = computeDocumentStats(md);
    expect(stats.detectedLanguage).toBe("en");
    expect(stats.cjkChars).toBe(0);
    expect(stats.latinWords).toBeGreaterThan(20);
    expect(stats.latinWords).toBeLessThan(40);
    expect(stats.readingTimeMinutes).toBe(1);
  });

  test("counts Chinese characters and detects zh language", () => {
    const md = "这是一篇关于现代浏览器架构与网络渲染引擎优化的中文技术文章，涵盖多进程隔离与合成线程。";
    const stats = computeDocumentStats(md);
    expect(stats.detectedLanguage).toBe("zh");
    expect(stats.cjkChars).toBeGreaterThan(30);
    expect(stats.wordCount).toBe(stats.cjkChars + stats.latinWords);
    expect(stats.readingTimeMinutes).toBe(1);
  });

  test("detects mixed CJK and Latin content", () => {
    const md = "使用 TypeScript 和 Bun 构建工具链，支持 GFM 与 OFM。";
    const stats = computeDocumentStats(md);
    expect(stats.detectedLanguage).toBe("mixed");
    expect(stats.cjkChars).toBeGreaterThan(0);
    expect(stats.latinWords).toBeGreaterThan(0);
  });
});

describe("evaluateDocumentQuality", () => {
  test("passes on a healthy long-form article", () => {
    const longBody = Array.from(
      { length: 25 },
      (_, i) => `Paragraph ${i + 1} explains compiler optimization passes including dead code elimination and register allocation.`,
    ).join("\n\n");
    const { quality, stats } = evaluateDocumentQuality({
      document: makeDoc(),
      markdown: `---\ntitle: "Understanding Modern Compilers"\n---\n\n# Understanding Modern Compilers\n\n${longBody}`,
    });
    expect(quality.status).toBe("pass");
    expect(quality.score).toBe(100);
    expect(quality.needsReview).toBe(false);
    expect(stats.wordCount).toBeGreaterThan(200);
  });

  test("fails on empty content and error shells", () => {
    const emptyRes = evaluateDocumentQuality({
      document: makeDoc(),
      markdown: "---\ntitle: \"Empty\"\n---\n",
    });
    expect(emptyRes.quality.status).toBe("fail");
    expect(emptyRes.quality.issues.some((i) => i.code === "empty_content")).toBe(true);

    const errRes = evaluateDocumentQuality({
      document: makeDoc({ title: "404" }),
      markdown: "# 404 Not Found\n\nThis page could not be found.",
    });
    expect(errRes.quality.status).toBe("fail");
    expect(errRes.quality.issues.some((i) => i.code === "error_page_shell")).toBe(true);

    const gateErr = new QualityGateError(errRes.quality);
    expect(gateErr.exitCode).toBe(2);
  });

  test("does not false-trigger error_page_shell on a long article discussing 404", () => {
    const body =
      "Designing a great 404 Not Found page improves user retention. " +
      Array.from(
        { length: 30 },
        () => "Users appreciate clear navigation links and search suggestions when a URL is broken.",
      ).join(" ");
    const { quality } = evaluateDocumentQuality({
      document: makeDoc({ title: "How to Design Better Error Pages" }),
      markdown: body,
    });
    expect(quality.status).toBe("pass");
    expect(quality.issues.some((i) => i.code === "error_page_shell")).toBe(false);
  });

  test("flags login/paywall shells and generic titles", () => {
    const shortPaywall = evaluateDocumentQuality({
      document: makeDoc({ title: "Sign In" }),
      markdown: "Please sign in to continue reading this members-only story.",
    });
    expect(shortPaywall.quality.status).toBe("fail");
    expect(shortPaywall.quality.issues.some((i) => i.code === "login_or_paywall_shell")).toBe(true);
    expect(shortPaywall.quality.issues.some((i) => i.code === "generic_or_missing_title")).toBe(true);
  });

  test("does not warn very_short_content on short X tweets", () => {
    const { quality } = evaluateDocumentQuality({
      document: makeDoc({ adapter: "x", title: "Short Tweet by @alice" }),
      markdown: "Shipping Bun 1.4 today with faster startup times!",
    });
    expect(quality.status).toBe("pass");
    expect(quality.issues.some((i) => i.code === "very_short_content")).toBe(false);
  });
});
