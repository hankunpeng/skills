import { describe, expect, test } from "bun:test";
import {
  fetchXDocumentViaFxTwitter,
  parseFxTwitterResponse,
} from "../lib/adapters/x/fxtwitter";
import { collectMediaFromDocument } from "../lib/media/markdown-media";

describe("parseFxTwitterResponse", () => {
  test("parses single public tweet with photo, video, facet URL expansion, and quote", () => {
    const payload = {
      code: 200,
      status: {
        type: "status",
        id: "1001",
        url: "https://x.com/alice/status/1001",
        text: "Check out https://t.co/abc123\n\n\nSecond paragraph",
        raw_text: {
          text: "Check out https://t.co/abc123\n\n\nSecond paragraph",
          facets: [
            {
              type: "url",
              original: "https://t.co/abc123",
              replacement: "https://example.com/guide",
            },
          ],
        },
        author: {
          screen_name: "alice",
          name: "Alice",
        },
        likes: 42,
        reposts: 7,
        replies: 3,
        created_at: "Mon Jan 05 12:00:00 +0000 2026",
        replying_to: null,
        media: {
          all: [
            {
              type: "photo",
              url: "https://pbs.twimg.com/media/IMG1.jpg",
              altText: "Diagram",
            },
            {
              type: "video",
              url: "https://video.twimg.com/ext_tw_video/1/pu/vid/low.mp4",
              variants: [
                {
                  content_type: "video/mp4",
                  bitrate: 832000,
                  url: "https://video.twimg.com/ext_tw_video/1/pu/vid/720.mp4",
                },
                {
                  content_type: "video/mp4",
                  bitrate: 256000,
                  url: "https://video.twimg.com/ext_tw_video/1/pu/vid/360.mp4",
                },
              ],
            },
          ],
        },
        quote: {
          id: "999",
          url: "https://x.com/bob/status/999",
          text: "Original insight",
          author: {
            screen_name: "bob",
            name: "Bob",
          },
          media: {
            photos: [
              {
                type: "photo",
                url: "https://pbs.twimg.com/media/QUOTE1.png",
              },
            ],
          },
        },
      },
      thread: [],
    };

    const res = parseFxTwitterResponse(payload, "https://x.com/alice/status/1001", "1001");
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const doc = res.document;
    expect(doc.adapter).toBe("x");
    expect(doc.metadata?.kind).toBe("x/post");
    expect(doc.metadata?.source).toBe("fxtwitter");
    expect(doc.metadata?.favoriteCount).toBe(42);
    expect(doc.metadata?.retweetCount).toBe(7);
    expect(doc.metadata?.replyCount).toBe(3);

    const media = collectMediaFromDocument(doc);
    expect(media.some((m) => m.kind === "image" && m.url.includes("pbs.twimg.com/media/IMG1") && m.url.includes("name=4096x4096"))).toBe(true);
    expect(media.some((m) => m.kind === "video" && m.url.endsWith("720.mp4"))).toBe(true);

    const contentText = JSON.stringify(doc.content);
    expect(contentText).toContain("https://example.com/guide");
    expect(contentText).toContain("Quoted Tweet");
    expect(contentText).toContain("Original insight");
  });

  test("parses multi-tweet thread", () => {
    const payload = {
      code: 200,
      status: {
        id: "2001",
        url: "https://x.com/lennysan/status/2001",
        text: "Opening tweet of thread",
        author: { screen_name: "lennysan", name: "Lenny" },
        likes: 100,
        reposts: 20,
        replies: 5,
        created_at: "Tue Mar 24 16:39:32 +0000 2026",
        replying_to: null,
      },
      thread: [
        {
          id: "2001",
          url: "https://x.com/lennysan/status/2001",
          text: "Opening tweet of thread",
          author: { screen_name: "lennysan", name: "Lenny" },
          likes: 100,
          reposts: 20,
          replies: 5,
          created_at: "Tue Mar 24 16:39:32 +0000 2026",
          replying_to: null,
        },
        {
          id: "2002",
          url: "https://x.com/lennysan/status/2002",
          text: "Second tweet with details",
          author: { screen_name: "lennysan", name: "Lenny" },
          likes: 50,
          reposts: 5,
          replies: 1,
          created_at: "Tue Mar 24 16:40:00 +0000 2026",
          replying_to: { screen_name: "lennysan", status: "2001" },
        },
        // Duplicate entry should be deduped
        {
          id: "2002",
          url: "https://x.com/lennysan/status/2002",
          text: "Second tweet with details",
          author: { screen_name: "lennysan", name: "Lenny" },
          likes: 50,
          reposts: 5,
          replies: 1,
          created_at: "Tue Mar 24 16:40:00 +0000 2026",
          replying_to: { screen_name: "lennysan", status: "2001" },
        },
      ],
    };

    const res = parseFxTwitterResponse(payload, "https://x.com/lennysan/status/2001", "2001");
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.document.metadata?.kind).toBe("x/thread");
    expect(res.document.metadata?.tweetCount).toBe(2);
    expect(res.document.metadata?.source).toBe("fxtwitter");
    const block = res.document.content[0];
    expect(block?.type).toBe("markdown");
    if (block?.type === "markdown") {
      expect(block.markdown).toContain("## 1. Lenny @lennysan");
      expect(block.markdown).toContain("## 2. Lenny @lennysan");
      expect(block.markdown).toContain("Second tweet with details");
    }
  });

  test("parses X Article with content.blocks, entityMap, media_entities, and cover_media", () => {
    const payload = {
      code: 200,
      status: {
        id: "3001",
        url: "https://x.com/x/status/3001",
        text: "https://x.com/i/article/3000",
        author: { screen_name: "x", name: "X" },
        created_at: "Fri Jan 02 18:00:00 +0000 2026",
        article: {
          id: "3000",
          title: "Deep Dive on X Articles",
          cover_media: {
            media_id: "cover1",
            media_info: {
              original_img_url: "https://pbs.twimg.com/media/COVER.jpg",
            },
          },
          media_entities: [
            {
              media_id: "m1",
              media_info: {
                original_img_url: "https://pbs.twimg.com/media/BODY1.png",
              },
            },
          ],
          content: {
            blocks: [
              { type: "header-two", text: "Intro", entityRanges: [] },
              {
                type: "unstyled",
                text: "Read docs here.",
                entityRanges: [{ key: 0, offset: 5, length: 4 }],
              },
              { type: "atomic", text: " ", entityRanges: [{ key: 1, offset: 0, length: 1 }] },
              { type: "atomic", text: " ", entityRanges: [{ key: 2, offset: 0, length: 1 }] },
              { type: "atomic", text: " ", entityRanges: [{ key: 3, offset: 0, length: 1 }] },
            ],
            entityMap: [
              {
                key: "0",
                value: {
                  type: "LINK",
                  data: { url: "https://docs.example.com" },
                },
              },
              {
                key: "1",
                value: {
                  type: "MARKDOWN",
                  data: { markdown: "```ts\nconst x = 1;\n```" },
                },
              },
              {
                key: "2",
                value: {
                  type: "MEDIA",
                  data: { mediaItems: [{ mediaId: "m1" }] },
                },
              },
              {
                key: "3",
                value: {
                  type: "TWEET",
                  data: { tweetId: "987654321" },
                },
              },
            ],
          },
        },
      },
      thread: [],
    };

    const res = parseFxTwitterResponse(payload, "https://x.com/x/status/3001", "3001");
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.document.metadata?.kind).toBe("x/article");
    expect(res.document.metadata?.source).toBe("fxtwitter");
    expect(res.document.title).toBe("Deep Dive on X Articles");
    expect(String(res.document.metadata?.coverImage)).toContain("pbs.twimg.com/media/COVER");
    expect(String(res.document.metadata?.coverImage)).toContain("name=4096x4096");

    const block = res.document.content[0];
    expect(block?.type).toBe("markdown");
    if (block?.type === "markdown") {
      expect(block.markdown).toContain("## Intro");
      expect(block.markdown).toContain("https://docs.example.com");
      expect(block.markdown).toContain("const x = 1;");
      expect(block.markdown).toContain("pbs.twimg.com/media/BODY1");
      expect(block.markdown).toContain("https://x.com/i/status/987654321");
    }
  });

  test("degrades gracefully on incomplete article, truncated thread, empty tweet, and unresolved article stub", () => {
    const incompleteArticle = parseFxTwitterResponse(
      {
        code: 200,
        status: {
          id: "4001",
          text: "teaser",
          author: { screen_name: "a", name: "A" },
          article: {
            title: "Preview Only",
            preview_text: "Just a preview...",
            content: { blocks: [], entityMap: [] },
          },
        },
      },
      "https://x.com/a/status/4001",
      "4001",
    );
    expect(incompleteArticle).toEqual({ ok: false, reason: "incomplete_article_payload" });

    const truncatedThread = parseFxTwitterResponse(
      {
        code: 200,
        status: {
          id: "5002",
          text: "part 2",
          author: { screen_name: "writer", name: "Writer" },
          replying_to: { screen_name: "writer", status: "5001" },
        },
        thread: [
          {
            id: "5002",
            text: "part 2",
            author: { screen_name: "writer", name: "Writer" },
            replying_to: { screen_name: "writer", status: "5001" },
          },
        ],
      },
      "https://x.com/writer/status/5002",
      "5002",
    );
    expect(truncatedThread).toEqual({ ok: false, reason: "truncated_thread_ancestors" });

    const emptyTweet = parseFxTwitterResponse(
      {
        code: 200,
        status: {
          id: "6001",
          text: "",
          author: { screen_name: "priv", name: "Priv" },
        },
        thread: [],
      },
      "https://x.com/priv/status/6001",
      "6001",
    );
    expect(emptyTweet).toEqual({ ok: false, reason: "empty_or_restricted_tweet" });

    const unresolvedStub = parseFxTwitterResponse(
      {
        code: 200,
        status: {
          id: "7001",
          text: "https://x.com/i/article/7000",
          author: { screen_name: "auth", name: "Auth" },
        },
        thread: [],
      },
      "https://x.com/auth/status/7001",
      "7001",
    );
    expect(unresolvedStub).toEqual({ ok: false, reason: "unresolved_article_link" });
  });
});

describe("fetchXDocumentViaFxTwitter", () => {
  test("returns ok:false on non-status URL, HTTP 404, and network errors", async () => {
    const noId = await fetchXDocumentViaFxTwitter({
      url: new URL("https://x.com/home"),
      fetchImpl: async () => {
        throw new Error("should not be called");
      },
    });
    expect(noId).toEqual({ ok: false, reason: "no_status_id" });

    const notFound = await fetchXDocumentViaFxTwitter({
      url: new URL("https://x.com/user/status/999"),
      fetchImpl: async () => new Response("Not Found", { status: 404 }),
    });
    expect(notFound).toEqual({ ok: false, reason: "http_404" });

    const netErr = await fetchXDocumentViaFxTwitter({
      url: new URL("https://x.com/user/status/999"),
      fetchImpl: async () => {
        throw new Error("ECONNRESET");
      },
    });
    expect(netErr.ok).toBe(false);
    if (!netErr.ok) {
      expect(netErr.reason).toContain("network_error");
    }
  });
});
