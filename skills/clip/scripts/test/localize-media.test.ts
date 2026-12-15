import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runLocalizeMediaCommand } from "../lib/commands/localize";
import { downloadMediaAssets } from "../lib/media/default-downloader";
import { createLogger } from "../lib/utils/logger";

const tempDirs: string[] = [];
const servers: Array<ReturnType<typeof Bun.serve>> = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "clip-localize-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (servers.length > 0) {
    servers.pop()?.stop(true);
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

// Minimal 1x1 PNG bytes
const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

describe("downloadMediaAssets concurrency & timeout", () => {
  test("preserves deterministic img-001/img-002 ordering under staggered concurrent responses and aborts slow requests", async () => {
    const server = Bun.serve({
      port: 0,
      async fetch(req) {
        const pathname = new URL(req.url).pathname;
        if (pathname === "/first.png") {
          await Bun.sleep(120);
          return new Response(PNG_BYTES, { headers: { "content-type": "image/png" } });
        }
        if (pathname === "/second.png") {
          await Bun.sleep(10);
          return new Response(PNG_BYTES, { headers: { "content-type": "image/png" } });
        }
        if (pathname === "/hang.png") {
          await Bun.sleep(2_000);
          return new Response(PNG_BYTES, { headers: { "content-type": "image/png" } });
        }
        return new Response("not found", { status: 404 });
      },
    });
    servers.push(server);

    const dir = createTempDir();
    const outPath = join(dir, "article.md");
    const result = await downloadMediaAssets({
      media: [
        { url: `${server.url}first.png`, kind: "image" },
        { url: `${server.url}second.png`, kind: "image" },
        { url: `${server.url}hang.png`, kind: "image" },
      ],
      outputPath: outPath,
      log: createLogger(false),
      concurrency: 3,
      timeoutMs: 300,
    });

    expect(result.downloadedImages).toBe(2);
    expect(result.failedCount).toBe(1);
    expect(result.replacements[0]?.localPath).toBe("imgs/img-001-first.png");
    expect(result.replacements[1]?.localPath).toBe("imgs/img-002-second.png");
    expect(existsSync(join(dir, "imgs/img-001-first.png"))).toBe(true);
    expect(existsSync(join(dir, "imgs/img-002-second.png"))).toBe(true);
  });
});

describe("runLocalizeMediaCommand offline localization", () => {
  test("downloads remote images and rewrites links in GFM and OFM flavors without Chrome", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const pathname = new URL(req.url).pathname;
        if (pathname === "/cover.png" || pathname === "/diagram.png") {
          return new Response(PNG_BYTES, { headers: { "content-type": "image/png" } });
        }
        return new Response("missing", { status: 404 });
      },
    });
    servers.push(server);

    const dir = createTempDir();
    const gfmPath = join(dir, "gfm.md");
    writeFileSync(
      gfmPath,
      `---\ntitle: "Test"\ncoverImage: "${server.url}cover.png"\n---\n\n# Test\n\n![Diagram](${server.url}diagram.png)\n`,
      "utf8",
    );

    const gfmSummary = await runLocalizeMediaCommand({
      localizeMedia: gfmPath,
      flavor: "gfm",
      format: "markdown",
      quiet: true,
      timeoutMs: 5_000,
    });

    expect(gfmSummary.status).toBe("ok");
    expect(gfmSummary.rewritten).toBe(true);
    expect(gfmSummary.media.downloadedImages).toBe(2);
    const updatedGfm = readFileSync(gfmPath, "utf8");
    expect(updatedGfm).toContain('coverImage: "imgs/img-001-cover.png"');
    expect(updatedGfm).toContain("![Diagram](imgs/img-002-diagram.png)");

    const ofmDir = createTempDir();
    const ofmPath = join(ofmDir, "ofm.md");
    writeFileSync(
      ofmPath,
      `---\ntitle: "Test"\ncoverImage: "${server.url}cover.png"\n---\n\n# Test\n\n![Diagram](${server.url}diagram.png)\n`,
      "utf8",
    );

    const ofmSummary = await runLocalizeMediaCommand({
      localizeMedia: ofmPath,
      flavor: "ofm",
      format: "markdown",
      quiet: true,
      timeoutMs: 5_000,
    });

    expect(ofmSummary.flavor).toBe("ofm");
    expect(ofmSummary.rewritten).toBe(true);
    const updatedOfm = readFileSync(ofmPath, "utf8");
    expect(updatedOfm).toContain('coverImage: "imgs/img-001-cover.png"');
    expect(updatedOfm).toContain("![[imgs/img-002-diagram.png|Diagram]]");
  });
});
