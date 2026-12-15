import { describe, expect, test } from "bun:test";
import type { ExtractedDocument } from "../lib/extract/document";
import { renderMarkdown } from "../lib/extract/markdown-renderer";

function sampleDocument(overrides: Partial<ExtractedDocument> = {}): ExtractedDocument {
  return {
    url: "https://example.com/posts/deep-dive",
    canonicalUrl: "https://example.com/posts/deep-dive",
    title: "Deep Dive into Bun",
    author: "Jane Doe",
    siteName: "Example Engineering",
    publishedAt: "2026-09-10T12:34:56Z",
    adapter: "generic",
    metadata: {
      coverImage: "https://cdn.example.com/hero.jpg",
      language: "en",
    },
    content: [
      {
        type: "markdown",
        markdown: "# Deep Dive into Bun\n\nBun is a fast all-in-one JavaScript runtime designed for speed and simplicity.",
      },
    ],
    ...overrides,
  };
}

describe("renderMarkdown header styles", () => {
  test("frontmatter (default) includes YAML frontmatter with wordCount and readingTimeMinutes", () => {
    const md = renderMarkdown(sampleDocument());
    expect(md.startsWith("---\n")).toBe(true);
    expect(md).toContain('title: "Deep Dive into Bun"');
    expect(md).toContain("wordCount: ");
    expect(md).toContain("readingTimeMinutes: 1");
    expect(md).not.toContain("> **Reading Time:**");
  });

  test("card renders metadata blockquote card, YYYY-MM-DD date, deduplicated H1, and cover image", () => {
    const md = renderMarkdown(sampleDocument(), { header: "card" });
    expect(md.startsWith("# Deep Dive into Bun\n")).toBe(true);
    expect(md).not.toContain("\ntitle: ");
    expect(md).toContain("> **Author:** Jane Doe  ");
    expect(md).toContain("> **Site:** Example Engineering  ");
    expect(md).toContain("> **Source:** [example.com](https://example.com/posts/deep-dive)  ");
    expect(md).toContain("> **Published:** 2026-09-10  ");
    expect(md).toContain("> **Reading Time:** ~1 min read");
    expect(md).toContain("![Cover](https://cdn.example.com/hero.jpg)");
    // Title heading should not be duplicated
    expect(md.match(/^# Deep Dive into Bun$/gm)?.length).toBe(1);
  });

  test("card does not duplicate cover image if body already includes it", () => {
    const doc = sampleDocument({
      content: [
        {
          type: "markdown",
          markdown: "![Hero](https://cdn.example.com/hero.jpg)\n\nBody paragraph here.",
        },
      ],
    });
    const md = renderMarkdown(doc, { header: "card" });
    expect(md.match(/https:\/\/cdn\.example\.com\/hero\.jpg/g)?.length).toBe(1);
  });

  test("both includes YAML frontmatter and metadata card", () => {
    const md = renderMarkdown(sampleDocument(), { header: "both" });
    expect(md.startsWith("---\n")).toBe(true);
    expect(md).toContain("> **Author:** Jane Doe  ");
    expect(md).toContain("![Cover](https://cdn.example.com/hero.jpg)");
  });

  test("none omits both frontmatter and metadata card", () => {
    const md = renderMarkdown(sampleDocument(), { header: "none" });
    expect(md.startsWith("# Deep Dive into Bun\n")).toBe(true);
    expect(md).not.toContain("---\ntitle:");
    expect(md).not.toContain("> **Author:**");
  });
});
