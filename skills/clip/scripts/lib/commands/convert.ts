import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { connectChrome, type ChromeConnection } from "../browser/chrome-launcher";
import { CdpClient } from "../browser/cdp-client";
import { detectInteractionGate } from "../browser/interaction-gates";
import { NetworkJournal } from "../browser/network-journal";
import { BrowserSession } from "../browser/session";
import { genericAdapter, resolveAdapter } from "../adapters";
import { isXSessionReady } from "../adapters/x/session";
import type { MarkdownFlavor } from "../extract/ad-blocker";
import type { ExtractedDocument } from "../extract/document";
import { renderMarkdown, type HeaderStyle } from "../extract/markdown-renderer";
import {
  evaluateDocumentQuality,
  QualityGateError,
  type DocumentStats,
  type QualityReport,
} from "../extract/quality";
import { downloadMediaAssets } from "../media/default-downloader";
import { rewriteMarkdownMediaLinks } from "../media/markdown-media";
import { createLogger } from "../utils/logger";
import { normalizeUrl } from "../utils/url";
import type {
  Adapter,
  AdapterContext,
  AdapterLoginInfo,
  AdapterProcessResult,
  LoginState,
  MediaAsset,
  WaitForInteractionRequest,
} from "../adapters/types";

export type WaitMode = "none" | "interaction" | "force";
export type OutputFormat = "markdown" | "json";
export type ConflictMode = "overwrite" | "rename" | "fail";
export type DownloadMediaPreference = "ask" | "always" | "never";

export interface ConvertCommandOptions {
  url?: string;
  output?: string;
  outputDir?: string;
  folderPrefix?: string;
  autoOutput?: boolean;
  onConflict?: ConflictMode;
  format: OutputFormat;
  flavor?: MarkdownFlavor;
  header?: HeaderStyle;
  adapter?: string;
  debugDir?: string;
  cdpUrl?: string;
  browserPath?: string;
  chromeProfileDir?: string;
  headless: boolean;
  downloadMedia?: boolean;
  mediaDir?: string;
  remoteFallback?: boolean;
  xFastPath?: boolean;
  strict?: boolean;
  quiet?: boolean;
  printContent?: boolean;
  waitMode: WaitMode;
  interactionTimeoutMs: number;
  interactionPollIntervalMs: number;
  timeoutMs: number;
}

interface RuntimeResources {
  chrome: ChromeConnection;
  cdp: CdpClient;
  browser: BrowserSession;
  network: NetworkJournal;
  interactive: boolean;
}

interface ForceWaitSnapshot {
  url: string;
  hasGate: boolean;
  loginState: LoginState | "unavailable";
  sessionReady: boolean;
}

interface SuccessfulConvertOutput {
  adapter: string;
  status: "ok";
  outputPath?: string;
  flavor: MarkdownFlavor;
  header: HeaderStyle;
  login?: AdapterLoginInfo;
  stats: DocumentStats;
  quality: QualityReport;
  media: MediaAsset[];
  downloads: Awaited<ReturnType<typeof downloadMediaAssets>> | null;
  document: ExtractedDocument;
  markdown: string;
}

export interface ConvertSummaryOutput {
  status: "ok";
  outputPath: string;
  adapter: string;
  source?: string;
  flavor: MarkdownFlavor;
  header: HeaderStyle;
  title?: string;
  url: string;
  stats: DocumentStats;
  media: {
    found: number;
    downloadedImages: number;
    downloadedVideos: number;
    failed: number;
  };
  quality: QualityReport;
}

interface InteractionRequiredOutput {
  adapter: string;
  status: "needs_interaction";
  login?: AdapterLoginInfo;
  interaction: WaitForInteractionRequest;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isForceWaitSessionReady(snapshot: ForceWaitSnapshot): boolean {
  return snapshot.sessionReady;
}

export function shouldKeepBrowserOpenAfterInteraction(options: {
  launched: boolean;
  interaction: Pick<WaitForInteractionRequest, "kind" | "provider">;
}): boolean {
  return options.launched && options.interaction.kind === "login" && options.interaction.provider === "x";
}

export function shouldAutoContinueForceWait(
  initial: ForceWaitSnapshot,
  current: ForceWaitSnapshot,
): boolean {
  if (initial.hasGate && !current.hasGate) {
    return true;
  }

  if (initial.loginState === "logged_out" && current.loginState !== "logged_out" && isForceWaitSessionReady(current)) {
    return true;
  }

  if (initial.loginState !== "logged_in" && current.loginState === "logged_in" && isForceWaitSessionReady(current)) {
    return true;
  }

  if (
    current.url !== initial.url &&
    !current.hasGate &&
    current.loginState !== "logged_out" &&
    isForceWaitSessionReady(current)
  ) {
    return true;
  }

  return false;
}

async function writeOutput(path: string, content: string): Promise<void> {
  const directory = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  if (directory) {
    await mkdir(directory, { recursive: true });
  }
  await writeFile(path, content, "utf8");
}

async function writeDebugArtifacts(
  debugDir: string,
  document: ExtractedDocument,
  markdown: string,
  browser?: BrowserSession,
  network?: NetworkJournal,
): Promise<void> {
  await mkdir(debugDir, { recursive: true });

  const tasks: Promise<void>[] = [
    writeFile(join(debugDir, "document.json"), JSON.stringify(document, null, 2), "utf8"),
    writeFile(join(debugDir, "markdown.md"), markdown, "utf8"),
  ];

  if (browser) {
    const html = await browser.getHTML().catch(() => "");
    tasks.push(writeFile(join(debugDir, "page.html"), html, "utf8"));
  }

  if (network) {
    const networkDump = await network.toJSON({ includeBodies: true });
    tasks.push(writeFile(join(debugDir, "network.json"), JSON.stringify(networkDump, null, 2), "utf8"));
  }

  await Promise.all(tasks);
}

async function openRuntime(
  options: ConvertCommandOptions,
  interactive: boolean,
  debugEnabled: boolean,
): Promise<RuntimeResources> {
  const logger = createLogger(debugEnabled);
  if (interactive) {
    logger.info("Opening Chrome in interactive mode.");
  }
  const chrome = await connectChrome({
    cdpUrl: options.cdpUrl,
    browserPath: options.browserPath,
    profileDir: options.chromeProfileDir,
    headless: interactive ? false : options.headless,
    logger,
  });

  const cdp = await CdpClient.connect(chrome.browserWsUrl);
  const browser = await BrowserSession.open(cdp, { interactive });
  if (interactive) {
    await browser.bringToFront().catch(() => {});
  }
  const network = new NetworkJournal(browser.targetSession, logger);
  await network.start();

  return {
    chrome,
    cdp,
    browser,
    network,
    interactive,
  };
}

async function closeRuntime(runtime: RuntimeResources | null | undefined): Promise<void> {
  if (!runtime) {
    return;
  }
  runtime.network.stop();
  await runtime.browser.close().catch(() => {});
  await runtime.cdp.close().catch(() => {});
  await runtime.chrome.close().catch(() => {});
}

async function isInteractionSessionReady(
  context: AdapterContext,
  interaction: WaitForInteractionRequest,
): Promise<boolean> {
  if (interaction.provider !== "x") {
    return true;
  }
  return await isXSessionReady(context).catch(() => false);
}

async function reopenInteractiveRuntime(
  runtime: RuntimeResources,
  options: ConvertCommandOptions,
  debugEnabled: boolean,
): Promise<RuntimeResources> {
  if (runtime.interactive) {
    return runtime;
  }

  await closeRuntime(runtime);
  return openRuntime(options, true, debugEnabled);
}

async function captureForceWaitSnapshot(
  adapter: Adapter,
  context: AdapterContext,
): Promise<ForceWaitSnapshot> {
  const [gate, url, login] = await Promise.all([
    detectInteractionGate(context.browser).catch(() => null),
    context.browser.getURL().catch(() => context.input.url.toString()),
    adapter.checkLogin?.(context).catch(() => ({
      provider: adapter.name,
      state: "unknown" as const,
    })),
  ]);

  return {
    url,
    hasGate: Boolean(gate),
    loginState: login?.state ?? "unavailable",
    sessionReady: adapter.name === "x" ? await isXSessionReady(context).catch(() => false) : true,
  };
}

async function waitForForceResume(
  adapter: Adapter,
  context: AdapterContext,
  options: ConvertCommandOptions,
): Promise<void> {
  if (context.interactive) {
    await context.browser.bringToFront().catch(() => {});
  }

  const prompt =
    "Chrome is ready. Complete any manual login or verification. Extraction will continue automatically after it detects progress, or press Enter to continue immediately.";
  context.log.info(prompt);

  const rl = createInterface({
    input: process.stdin,
    output: process.stderr,
  });

  let manualContinue = false;
  let closed = false;
  const closeReadline = (): void => {
    if (!closed) {
      closed = true;
      rl.close();
    }
  };

  rl.once("line", () => {
    manualContinue = true;
    closeReadline();
  });

  const initial = await captureForceWaitSnapshot(adapter, context);
  const startedAt = Date.now();

  try {
    while (Date.now() - startedAt < options.interactionTimeoutMs) {
      if (manualContinue) {
        return;
      }

      const current = await captureForceWaitSnapshot(adapter, context);
      if (shouldAutoContinueForceWait(initial, current)) {
        return;
      }

      await sleep(options.interactionPollIntervalMs);
    }
  } finally {
    closeReadline();
  }

  throw new Error("Timed out waiting for force-mode interaction to complete");
}

async function waitForInteraction(
  adapter: Adapter,
  context: AdapterContext,
  interaction: WaitForInteractionRequest,
  options: ConvertCommandOptions,
): Promise<AdapterLoginInfo> {
  const timeoutMs = interaction.timeoutMs ?? options.interactionTimeoutMs;
  const pollIntervalMs = interaction.pollIntervalMs ?? options.interactionPollIntervalMs;
  if (context.interactive) {
    await context.browser.bringToFront().catch(() => {});
  }
  context.log.info(interaction.prompt);

  const startedAt = Date.now();
  let lastLogin: AdapterLoginInfo | null = null;

  while (Date.now() - startedAt < timeoutMs) {
    if (interaction.kind === "login" && adapter.checkLogin) {
      lastLogin = await adapter.checkLogin(context);
      if (lastLogin.state === "logged_in" && await isInteractionSessionReady(context, interaction)) {
        return lastLogin;
      }
    }

    const gate = await detectInteractionGate(context.browser);
    if (!gate) {
      if (interaction.kind !== "login") {
        return lastLogin ?? {
          provider: interaction.provider,
          state: "unknown",
          reason: `${interaction.provider} challenge cleared`,
        };
      }

      if (!adapter.checkLogin) {
        return {
          provider: interaction.provider,
          state: "unknown",
        };
      }

      lastLogin = await adapter.checkLogin(context);
      if (lastLogin.state !== "logged_out" && await isInteractionSessionReady(context, interaction)) {
        return lastLogin;
      }
    }
    await sleep(pollIntervalMs);
  }

  const reason = lastLogin?.reason ? ` (${lastLogin.reason})` : "";
  throw new Error(`Timed out waiting for ${interaction.provider} interaction${reason}`);
}

export function formatOutputContent(
  format: OutputFormat,
  payload: SuccessfulConvertOutput | InteractionRequiredOutput,
): string {
  if (format === "json") {
    return JSON.stringify(payload, null, 2);
  }

  if (payload.status !== "ok") {
    throw new Error("Markdown output is only available for successful extraction results");
  }

  return payload.markdown;
}

function printOutput(content: string): void {
  process.stdout.write(content);
  if (!content.endsWith("\n")) {
    process.stdout.write("\n");
  }
}

export interface ExtendPreferences {
  downloadMedia?: DownloadMediaPreference;
  defaultFlavor?: MarkdownFlavor | "auto";
  defaultOutputDir?: string;
  folderPrefix?: string;
  remoteFallback?: boolean;
  xFastPath?: boolean;
  defaultHeader?: HeaderStyle;
}

export interface ResolvedOutputSpec {
  path: string;
  isAutoDir: boolean;
}

export function loadExtendPreferences(cwd: string = process.cwd()): ExtendPreferences {
  const xdgConfig = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  const candidatePaths = [
    resolve(cwd, ".config/skills/clip/EXTEND.md"),
    join(xdgConfig, "skills/clip/EXTEND.md"),
    resolve(cwd, ".config/skills/url-to-obsidian/EXTEND.md"),
    join(xdgConfig, "skills/url-to-obsidian/EXTEND.md"),
    resolve(cwd, ".config/skills/url-to-markdown/EXTEND.md"),
    join(xdgConfig, "skills/url-to-markdown/EXTEND.md"),
  ];

  for (const candidate of candidatePaths) {
    if (!existsSync(candidate)) {
      continue;
    }
    try {
      const content = readFileSync(candidate, "utf8");
      const prefs: ExtendPreferences = {};
      for (const line of content.split(/\r?\n/)) {
        const match = line.match(/^\s*([a-zA-Z0-9_]+)\s*:\s*(.*?)\s*$/);
        if (!match) {
          continue;
        }
        const [, key, rawValue] = match;
        const value = rawValue.replace(/^["']|["']$/g, "").trim();
        if (!value) {
          continue;
        }
        const normalized = value.toLowerCase();
        if (key === "default_output_dir") {
          prefs.defaultOutputDir = value;
        } else if (key === "folder_prefix") {
          prefs.folderPrefix = value;
        } else if (key === "default_flavor") {
          if (normalized === "gfm" || normalized === "github") {
            prefs.defaultFlavor = "gfm";
          } else if (normalized === "ofm" || normalized === "obsidian") {
            prefs.defaultFlavor = "ofm";
          } else if (normalized === "auto") {
            prefs.defaultFlavor = "auto";
          }
        } else if (key === "download_media") {
          if (normalized === "1" || normalized === "true" || normalized === "always" || normalized === "yes") {
            prefs.downloadMedia = "always";
          } else if (normalized === "0" || normalized === "false" || normalized === "never" || normalized === "no") {
            prefs.downloadMedia = "never";
          } else if (normalized === "ask") {
            prefs.downloadMedia = "ask";
          }
        } else if (key === "remote_fallback") {
          if (normalized === "1" || normalized === "true" || normalized === "yes") {
            prefs.remoteFallback = true;
          } else if (normalized === "0" || normalized === "false" || normalized === "no") {
            prefs.remoteFallback = false;
          }
        } else if (key === "x_fast_path") {
          if (normalized === "1" || normalized === "true" || normalized === "yes") {
            prefs.xFastPath = true;
          } else if (normalized === "0" || normalized === "false" || normalized === "no") {
            prefs.xFastPath = false;
          }
        } else if (key === "default_header") {
          if (
            normalized === "frontmatter" ||
            normalized === "card" ||
            normalized === "both" ||
            normalized === "none"
          ) {
            prefs.defaultHeader = normalized;
          }
        }
      }
      return prefs;
    } catch {
      // Ignore unreadable preference file.
    }
  }

  return {};
}

export function resolveHeaderStyle(
  options: Pick<ConvertCommandOptions, "header">,
  prefs: ExtendPreferences = loadExtendPreferences(),
): HeaderStyle {
  return options.header ?? prefs.defaultHeader ?? "frontmatter";
}

export function shouldUseFastPath(
  options: Pick<ConvertCommandOptions, "xFastPath" | "waitMode" | "cdpUrl" | "headless">,
  prefs: ExtendPreferences = {},
): boolean {
  const enabled = options.xFastPath ?? prefs.xFastPath ?? true;
  return enabled && options.waitMode === "none" && !options.cdpUrl && options.headless !== false;
}

function hasObsidianAncestor(startDir: string): boolean {
  let current = resolve(startDir);
  while (true) {
    if (existsSync(join(current, ".obsidian"))) {
      return true;
    }
    const parent = dirname(current);
    if (parent === current) {
      return false;
    }
    current = parent;
  }
}

export function isInsideObsidianVault(
  targetPath?: string,
  cwd: string = process.cwd(),
): boolean {
  if (targetPath) {
    const resolvedTarget = resolve(cwd, targetPath);
    const startDir = /\.(?:md|markdown|json)$/i.test(resolvedTarget)
      ? dirname(resolvedTarget)
      : resolvedTarget;
    if (hasObsidianAncestor(startDir)) {
      return true;
    }
  }
  return hasObsidianAncestor(cwd);
}

export function resolveMarkdownFlavor(
  options: Pick<ConvertCommandOptions, "flavor" | "output" | "outputDir">,
  prefs: ExtendPreferences = loadExtendPreferences(),
  cwd: string = process.cwd(),
): MarkdownFlavor {
  if (options.flavor === "gfm" || options.flavor === "ofm") {
    return options.flavor;
  }
  if (prefs.defaultFlavor === "gfm" || prefs.defaultFlavor === "ofm") {
    return prefs.defaultFlavor;
  }
  const pathHint = options.output ?? options.outputDir ?? prefs.defaultOutputDir;
  if (isInsideObsidianVault(pathHint, cwd)) {
    return "ofm";
  }
  return "gfm";
}

const GENERIC_SLUG_SEGMENTS = new Set([
  "index",
  "home",
  "watch",
  "item",
  "article",
  "post",
  "p",
  "view",
  "read",
  "status",
]);

function deriveSlugFromTitle(title?: string): string | undefined {
  if (!title?.trim()) {
    return undefined;
  }

  const withoutPrefix = title.replace(/^\s*\d+(?:\.[0-9a-z]+)?\s*[—–-]\s*/i, "").trim();
  const asciiSlug = withoutPrefix
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .split("-")
    .filter(Boolean)
    .slice(0, 6)
    .join("-");
  if (asciiSlug) {
    return asciiSlug;
  }

  const cjkSlug = withoutPrefix
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return cjkSlug || undefined;
}

export function deriveSlug(url: URL, title?: string): string {
  const titleSlug = deriveSlugFromTitle(title);
  const segments = url.pathname
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean);
  const lastSegment = segments[segments.length - 1];
  if (lastSegment) {
    const cleaned = lastSegment
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const isGenericOrNumeric = GENERIC_SLUG_SEGMENTS.has(cleaned) || /^\d+$/.test(cleaned);
    if (cleaned && (!isGenericOrNumeric || !titleSlug)) {
      return cleaned;
    }
  }

  if (titleSlug) {
    return titleSlug;
  }

  return "article";
}

function extractSectionNumberFromTitle(title?: string): string | undefined {
  if (!title) {
    return undefined;
  }
  const match = title.match(/^\s*\d+\.([0-9a-zA-Z]+)\s*[—–-]/);
  return match?.[1];
}

function formatConflictTimestamp(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function resolveOutputFilePath(
  options: Pick<ConvertCommandOptions, "output" | "outputDir" | "folderPrefix" | "autoOutput" | "format">,
  url: URL,
  document: Pick<ExtractedDocument, "title">,
  prefs: ExtendPreferences = loadExtendPreferences(),
): ResolvedOutputSpec | undefined {
  const folderPrefix = options.folderPrefix ?? prefs.folderPrefix;
  const baseDir = options.outputDir ?? prefs.defaultOutputDir ?? "./clip";
  const ext = options.format === "json" ? "json" : "md";
  const slug = deriveSlug(url, document.title);
  const section = extractSectionNumberFromTitle(document.title);
  const domain = url.hostname.replace(/^www\./, "");
  const autoMode = Boolean(options.autoOutput || options.outputDir || options.folderPrefix);

  const buildPrefixedFolderName = (prefix: string): string =>
    section && !prefix.endsWith(`${section}-`) ? `${prefix}${section}-${slug}` : `${prefix}${slug}`;

  if (options.output && !options.autoOutput) {
    if (
      folderPrefix &&
      (options.outputDir !== undefined ||
        options.folderPrefix !== undefined ||
        options.output.includes(`/${url.hostname}/`) ||
        options.output.includes(`/${domain}/`) ||
        options.output.includes(`/${folderPrefix}${slug}/`))
    ) {
      return {
        path: join(baseDir, buildPrefixedFolderName(folderPrefix), `${slug}.${ext}`),
        isAutoDir: true,
      };
    }

    return {
      path: options.output,
      isAutoDir: false,
    };
  }

  if (autoMode) {
    if (folderPrefix) {
      return {
        path: join(baseDir, buildPrefixedFolderName(folderPrefix), `${slug}.${ext}`),
        isAutoDir: true,
      };
    }

    return {
      path: join(baseDir, domain, slug, `${slug}.${ext}`),
      isAutoDir: true,
    };
  }

  return undefined;
}

export function resolveConflictPath(
  filePath: string,
  conflictMode: ConflictMode,
  isAutoDir: boolean,
  now: Date = new Date(),
): string {
  if (conflictMode === "overwrite" || !existsSync(filePath)) {
    return filePath;
  }

  if (conflictMode === "fail") {
    throw new Error(`Output file already exists: ${filePath}`);
  }

  const ts = formatConflictTimestamp(now);
  const fileExt = extname(filePath);
  const stem = basename(filePath, fileExt);
  const dir = dirname(filePath);

  if (isAutoDir) {
    const folderName = basename(dir);
    const parentDir = dirname(dir);
    let candidate = join(parentDir, `${folderName}-${ts}`, `${stem}-${ts}${fileExt}`);
    let suffix = 2;
    while (existsSync(candidate)) {
      candidate = join(parentDir, `${folderName}-${ts}-${suffix}`, `${stem}-${ts}-${suffix}${fileExt}`);
      suffix += 1;
    }
    return candidate;
  }

  let candidate = join(dir, `${stem}-${ts}${fileExt}`);
  let suffix = 2;
  while (existsSync(candidate)) {
    candidate = join(dir, `${stem}-${ts}-${suffix}${fileExt}`);
    suffix += 1;
  }
  return candidate;
}

export function buildConvertSummary(input: {
  outputPath: string;
  adapter: string;
  flavor: MarkdownFlavor;
  header: HeaderStyle;
  document: ExtractedDocument;
  stats: DocumentStats;
  media: MediaAsset[];
  downloads: Awaited<ReturnType<typeof downloadMediaAssets>> | null;
  quality: QualityReport;
}): ConvertSummaryOutput {
  const source =
    typeof input.document.metadata?.source === "string" && input.document.metadata.source.length > 0
      ? input.document.metadata.source
      : undefined;

  return {
    status: "ok",
    outputPath: input.outputPath,
    adapter: input.adapter,
    ...(source ? { source } : {}),
    flavor: input.flavor,
    header: input.header,
    title: input.document.title,
    url: input.document.canonicalUrl ?? input.document.url,
    stats: input.stats,
    media: {
      found: input.media.length,
      downloadedImages: input.downloads?.downloadedImages ?? 0,
      downloadedVideos: input.downloads?.downloadedVideos ?? 0,
      failed: input.downloads?.failedCount ?? 0,
    },
    quality: input.quality,
  };
}

export async function runConvertCommand(options: ConvertCommandOptions): Promise<void> {
  if (!options.url) {
    throw new Error("URL is required");
  }
  const initialPrefs = loadExtendPreferences();
  if (
    options.downloadMedia === true &&
    !options.output &&
    !options.outputDir &&
    !options.folderPrefix &&
    !options.autoOutput &&
    !initialPrefs.folderPrefix
  ) {
    throw new Error(
      "--download-media requires --output, --output-dir, --auto-output, or --folder-prefix so media paths can be rewritten relative to the saved output file",
    );
  }

  const url = normalizeUrl(options.url);
  const resolvedFlavor = resolveMarkdownFlavor(options, initialPrefs);
  const resolvedHeader = resolveHeaderStyle(options, initialPrefs);
  const remoteFallback = options.remoteFallback ?? initialPrefs.remoteFallback ?? false;
  const xFastPathEnabled = options.xFastPath ?? initialPrefs.xFastPath ?? true;
  const adapterDownloadMedia =
    options.downloadMedia !== false &&
    (options.downloadMedia === true || initialPrefs.downloadMedia === "always");

  const logger = createLogger(Boolean(options.debugDir));
  let runtime: RuntimeResources | null = null;
  let didLogin = false;
  let adapter: Adapter | null = null;
  let context: AdapterContext | null = null;
  let fastPathAttempted = false;

  try {
    adapter = resolveAdapter({ url }, options.adapter);
    let result: AdapterProcessResult | null = null;

    if (adapter.tryFastPath && shouldUseFastPath(options, initialPrefs)) {
      fastPathAttempted = true;
      const fastResult = await adapter.tryFastPath({
        input: { url },
        log: logger,
        outputFormat: options.format,
        flavor: resolvedFlavor,
        timeoutMs: options.timeoutMs,
        downloadMedia: adapterDownloadMedia,
        xFastPath: xFastPathEnabled,
      });
      if (fastResult?.status === "ok") {
        result = fastResult;
      }
    }

    if (!result) {
      runtime = await openRuntime(options, options.waitMode !== "none", Boolean(options.debugDir));
      context = {
        input: { url },
        browser: runtime.browser,
        network: runtime.network,
        cdp: runtime.cdp,
        log: logger,
        outputFormat: options.format,
        flavor: resolvedFlavor,
        timeoutMs: options.timeoutMs,
        interactive: runtime.interactive,
        downloadMedia: adapterDownloadMedia,
        remoteFallback,
        xFastPath: xFastPathEnabled && !fastPathAttempted,
      };

      if (adapter.restoreCookies) {
        const restored = await adapter.restoreCookies(context, runtime.chrome.profileDir).catch(() => false);
        if (restored) logger.info(`Restored ${adapter.name} session cookies from sidecar.`);
      }

      if (options.waitMode === "interaction" && adapter.checkLogin) {
        await context.browser.goto(url.toString(), options.timeoutMs).catch(() => {});
        const preLogin = await adapter.checkLogin(context);
        if (preLogin.state !== "logged_in") {
          didLogin = true;
          await waitForInteraction(adapter, context, {
            type: "wait_for_interaction",
            kind: "login",
            provider: preLogin.provider ?? adapter.name,
            prompt: `Please sign in to ${adapter.name === "x" ? "X" : adapter.name} in the opened Chrome window. Extraction will continue automatically once login is detected.`,
            reason: preLogin.reason ?? `Not logged in to ${adapter.name}`,
            requiresVisibleBrowser: true,
          }, options);
        }
      }

      if (options.waitMode === "force") {
        await context.browser.goto(url.toString(), options.timeoutMs).catch(() => {});
        await waitForForceResume(adapter, context, options);
      }

      result = await adapter.process(context);

      if (result.status === "no_document") {
        const interaction = await detectInteractionGate(context.browser);
        if (interaction) {
          result = {
            status: "needs_interaction",
            interaction,
            login: result.login,
          };
        }
      }

      while (result.status === "needs_interaction") {
        if (options.waitMode === "none") {
          if (options.format === "json") {
            printOutput(
              formatOutputContent(options.format, {
              adapter: adapter.name,
              status: result.status,
              login: result.login,
              interaction: result.interaction,
              }),
            );
            return;
          }

          throw new Error(`${adapter.name} requires manual interaction. Re-run with --wait-for interaction to continue after completing it.`);
        }

        if (result.interaction.requiresVisibleBrowser !== false) {
          runtime = await reopenInteractiveRuntime(runtime, options, Boolean(options.debugDir));
        }

        context = {
          input: { url },
          browser: runtime.browser,
          network: runtime.network,
          cdp: runtime.cdp,
          log: logger,
          outputFormat: options.format,
          flavor: resolvedFlavor,
          timeoutMs: options.timeoutMs,
          interactive: runtime.interactive,
          downloadMedia: adapterDownloadMedia,
          remoteFallback,
          xFastPath: xFastPathEnabled && !fastPathAttempted,
        };

        await context.browser.goto(url.toString(), options.timeoutMs).catch(() => {});
        if (result.interaction.kind === "login") {
          didLogin = true;
        }
        await waitForInteraction(adapter, context, result.interaction, options);
        result = await adapter.process(context);

        if (result.status === "no_document") {
          const interaction = await detectInteractionGate(context.browser);
          if (interaction) {
            result = {
              status: "needs_interaction",
              interaction,
              login: result.login,
            };
          }
        }
      }
    }

    let document: ExtractedDocument | null = result.status === "ok" ? result.document : null;
    let media: MediaAsset[] = result.status === "ok" ? (result.media ?? []) : [];
    let rawHtmlTextLength: number | undefined =
      result.status === "ok" ? result.rawHtmlTextLength : undefined;
    let login = result.login;
    let mediaAdapter = adapter;

    if (!document && context && adapter.name !== genericAdapter.name && result.status === "no_document") {
      logger.info(`Adapter ${adapter.name} returned no structured document; falling back to generic extraction`);
      const fallback = await genericAdapter.process(context);
      if (fallback.status === "ok") {
        document = fallback.document;
        media = fallback.media ?? [];
        rawHtmlTextLength = fallback.rawHtmlTextLength;
        mediaAdapter = genericAdapter;
      }
    }

    if (!document) {
      throw new Error("Failed to extract a document from the target URL");
    }

    document.requestedUrl ??= url.toString();
    const outputSpec = resolveOutputFilePath(options, url, document, initialPrefs);
    const conflictMode: ConflictMode =
      options.onConflict ?? (outputSpec?.isAutoDir ? "rename" : "overwrite");
    const resolvedOutputPath = outputSpec
      ? resolveConflictPath(outputSpec.path, conflictMode, outputSpec.isAutoDir)
      : undefined;

    let markdown = renderMarkdown(document, {
      flavor: resolvedFlavor,
      header: resolvedHeader,
    });
    let downloadResult:
      | Awaited<ReturnType<typeof downloadMediaAssets>>
      | null = null;

    const shouldDownloadMedia =
      Boolean(resolvedOutputPath) &&
      (options.downloadMedia ?? (initialPrefs.downloadMedia === "always"));

    if (shouldDownloadMedia && resolvedOutputPath) {
      downloadResult = mediaAdapter.downloadMedia
        ? await mediaAdapter.downloadMedia({
            media,
            outputPath: resolvedOutputPath,
            mediaDir: options.mediaDir,
            log: logger,
          })
        : await downloadMediaAssets({
            media,
            outputPath: resolvedOutputPath,
            mediaDir: options.mediaDir,
            log: logger,
          });

      markdown = rewriteMarkdownMediaLinks(markdown, downloadResult.replacements, {
        flavor: resolvedFlavor,
      });
      if (downloadResult.downloadedImages > 0 || downloadResult.downloadedVideos > 0) {
        logger.info(
          `Downloaded ${downloadResult.downloadedImages} images and ${downloadResult.downloadedVideos} videos`,
        );
      }
    }

    const { stats, quality } = evaluateDocumentQuality({
      document,
      markdown,
      rawHtmlTextLength,
    });
    for (const issue of quality.issues) {
      if (issue.severity === "error" || issue.severity === "warn") {
        logger.warn(`Quality [${issue.code}]: ${issue.message}`);
      }
    }

    const adapterName = document.adapter ?? adapter.name;
    const payload: SuccessfulConvertOutput = {
      adapter: adapterName,
      status: "ok",
      outputPath: resolvedOutputPath,
      flavor: resolvedFlavor,
      header: resolvedHeader,
      login,
      stats,
      quality,
      media,
      downloads: downloadResult,
      document,
      markdown,
    };

    if (resolvedOutputPath) {
      await writeOutput(
        resolvedOutputPath,
        formatOutputContent(options.format, payload),
      );
      logger.info(`Saved ${options.format} to ${resolvedOutputPath}`);
    }

    if (options.debugDir) {
      await writeDebugArtifacts(options.debugDir, document, markdown, runtime?.browser, runtime?.network);
      logger.info(`Wrote debug artifacts to ${options.debugDir}`);
    }

    if (!options.quiet) {
      if (resolvedOutputPath && !options.printContent) {
        const summary = buildConvertSummary({
          outputPath: resolvedOutputPath,
          adapter: adapterName,
          flavor: resolvedFlavor,
          header: resolvedHeader,
          document,
          stats,
          media,
          downloads: downloadResult,
          quality,
        });
        printOutput(JSON.stringify(summary, null, 2));
      } else if (options.format === "json") {
        printOutput(formatOutputContent(options.format, payload));
      } else {
        printOutput(markdown);
      }
    }

    if (options.strict && quality.status === "fail") {
      throw new QualityGateError(quality);
    }
  } finally {
    if (adapter?.exportCookies && context && runtime) {
      await adapter.exportCookies(context, runtime.chrome.profileDir).catch(() => {});
    }
    await closeRuntime(runtime);
  }
}
