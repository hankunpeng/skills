import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "../lib/cli";
import {
  deriveSlug,
  loadExtendPreferences,
  resolveConflictPath,
  resolveOutputFilePath,
} from "../lib/commands/convert";

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "clip-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("loadExtendPreferences", () => {
  test("parses all 6 supported EXTEND.md keys", () => {
    const dir = createTempDir();
    const cfgDir = join(dir, ".config/skills/clip");
    mkdirSync(cfgDir, { recursive: true });
    writeFileSync(
      join(cfgDir, "EXTEND.md"),
      [
        "download_media: 1",
        "default_flavor: ofm",
        "default_output_dir: ./notes",
        "folder_prefix: course-ch1-",
        "remote_fallback: 1",
        "default_header: card",
      ].join("\n"),
      "utf8",
    );

    const prefs = loadExtendPreferences(dir);
    expect(prefs.downloadMedia).toBe("always");
    expect(prefs.defaultFlavor).toBe("ofm");
    expect(prefs.defaultOutputDir).toBe("./notes");
    expect(prefs.folderPrefix).toBe("course-ch1-");
    expect(prefs.remoteFallback).toBe(true);
    expect(prefs.defaultHeader).toBe("card");
  });
});

describe("deriveSlug & resolveOutputFilePath & resolveConflictPath", () => {
  test("skips generic URL segments and falls back to title (including CJK)", () => {
    expect(deriveSlug(new URL("https://news.ycombinator.com/item?id=12345"), "Show HN: Fast SQLite")).toBe(
      "show-hn-fast-sqlite",
    );
    expect(deriveSlug(new URL("https://www.youtube.com/watch?v=abc"), "深入理解编译原理")).toBe(
      "深入理解编译原理",
    );
    expect(deriveSlug(new URL("https://example.com/blog/my-post.html"), "Ignored Title")).toBe("my-post");
  });

  test("resolves --auto-output using EXTEND.md default_output_dir and folder_prefix with X.Y section", () => {
    const spec = resolveOutputFilePath(
      { autoOutput: true, format: "markdown" },
      new URL("https://www.learncpp.com/cpp-tutorial/introduction-to-cpp/"),
      { title: "0.4 — Introduction to C++ development" },
      { defaultOutputDir: "./notes", folderPrefix: "learncpp-ch0-" },
    );
    expect(spec).toEqual({
      path: join("./notes", "learncpp-ch0-4-introduction-to-cpp", "introduction-to-cpp.md"),
      isAutoDir: true,
    });

    const plainAuto = resolveOutputFilePath(
      { autoOutput: true, format: "markdown" },
      new URL("https://www.example.com/blog/hello"),
      { title: "Hello" },
      { defaultOutputDir: "./docs" },
    );
    expect(plainAuto).toEqual({
      path: join("./docs", "example.com", "hello", "hello.md"),
      isAutoDir: true,
    });

    const stdoutOnly = resolveOutputFilePath(
      { format: "markdown" },
      new URL("https://example.com/blog/hello"),
      { title: "Hello" },
      { defaultOutputDir: "./docs" },
    );
    expect(stdoutOnly).toBeUndefined();
  });

  test("handles conflict modes overwrite, rename, and fail", () => {
    const dir = createTempDir();
    const articleDir = join(dir, "example.com", "hello");
    mkdirSync(articleDir, { recursive: true });
    const filePath = join(articleDir, "hello.md");
    writeFileSync(filePath, "existing", "utf8");

    const fixedDate = new Date(2026, 8, 15, 14, 30, 5);
    expect(resolveConflictPath(filePath, "overwrite", true, fixedDate)).toBe(filePath);
    expect(() => resolveConflictPath(filePath, "fail", true, fixedDate)).toThrow(/already exists/);
    expect(resolveConflictPath(filePath, "rename", true, fixedDate)).toBe(
      join(dir, "example.com", "hello-20260915-143005", "hello-20260915-143005.md"),
    );
    expect(resolveConflictPath(filePath, "rename", false, fixedDate)).toBe(
      join(articleDir, "hello-20260915-143005.md"),
    );
  });
});

describe("parseArgs", () => {
  test("defaults headless to true and parses all new P0+P1 flags", () => {
    const defaults = parseArgs(["bun", "cli.ts", "https://example.com"]);
    expect(defaults.headless).toBe(true);
    expect(defaults.downloadMedia).toBeUndefined();
    expect(defaults.remoteFallback).toBeUndefined();

    const parsed = parseArgs([
      "bun",
      "cli.ts",
      "https://example.com",
      "--auto-output",
      "--on-conflict",
      "fail",
      "--header",
      "card",
      "--no-download-media",
      "--no-headless",
      "--remote-fallback",
      "--strict",
      "--quiet",
      "--print-content",
    ]);
    expect(parsed.autoOutput).toBe(true);
    expect(parsed.onConflict).toBe("fail");
    expect(parsed.header).toBe("card");
    expect(parsed.downloadMedia).toBe(false);
    expect(parsed.headless).toBe(false);
    expect(parsed.remoteFallback).toBe(true);
    expect(parsed.strict).toBe(true);
    expect(parsed.quiet).toBe(true);
    expect(parsed.printContent).toBe(true);
  });

  test("parses --localize-media without requiring a URL and rejects missing option values", () => {
    const loc = parseArgs(["bun", "cli.ts", "--localize-media", "./article.md", "-o"]);
    expect(loc.localizeMedia).toBe("./article.md");
    expect(loc.flavor).toBe("ofm");
    expect(loc.url).toBeUndefined();

    expect(() => parseArgs(["bun", "cli.ts", "--localize-media"])).toThrow(/requires a value/);
    expect(() => parseArgs(["bun", "cli.ts", "--header", "invalid"])).toThrow(/Invalid header style/);
    expect(() => parseArgs(["bun", "cli.ts", "--on-conflict", "nope"])).toThrow(/Invalid conflict mode/);
  });
});
