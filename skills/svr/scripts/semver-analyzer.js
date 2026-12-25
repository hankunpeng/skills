#!/usr/bin/env node

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const usage = "Usage: semver-analyzer.js [--staged | --working | --commits A..B | --timestamp-only] [--file PATH] [--current VERSION] [-t | --timestamp] [--tz ZONE] [--at ISO8601] [--no-timestamp] [--json]";

const TIMESTAMP_CONFLICT_MSG = "--no-timestamp cannot be combined with -t, --timestamp, --tz, --timezone, --at, or --timestamp-only.";

function parseArgs(args) {
  const options = { mode: "all", json: false, timestampFlag: null };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const eqIndex = arg.indexOf("=");
    const flag = eqIndex === -1 ? arg : arg.slice(0, eqIndex);
    const inlineValue = eqIndex === -1 ? undefined : arg.slice(eqIndex + 1);

    if (["--json", "-t", "--timestamp", "--no-timestamp", "--staged", "--working", "--timestamp-only"].includes(flag)) {
      if (inlineValue !== undefined) throw new Error(`${flag} does not accept a value.`);
      if (flag === "--json") {
        options.json = true;
        continue;
      }
      if (flag === "-t" || flag === "--timestamp") {
        if (options.timestampFlag === false) throw new Error(TIMESTAMP_CONFLICT_MSG);
        options.timestampFlag = true;
        continue;
      }
      if (flag === "--no-timestamp") {
        if (options.timestampFlag === true) throw new Error(TIMESTAMP_CONFLICT_MSG);
        options.timestampFlag = false;
        continue;
      }
      if (options.mode !== "all") throw new Error("Select just one analysis mode.");
      options.mode = flag.slice(2);
      continue;
    }

    if (flag === "--commits") {
      if (options.mode !== "all") throw new Error("Select just one analysis mode.");
      options.mode = "commits";
    } else if (!["--file", "--current", "--tz", "--timezone", "--at"].includes(flag)) {
      throw new Error(`Unknown option ${flag}. ${usage}`);
    }

    const value = inlineValue !== undefined ? inlineValue : args[++i];
    if (!value || (inlineValue === undefined && value.startsWith("--"))) {
      throw new Error(`${flag} requires a value.`);
    }
    const key = flag === "--commits" ? "range" : flag === "--timezone" ? "tz" : flag.slice(2);
    options[key] = value;
  }

  if (options.timestampFlag === false && (options.tz !== undefined || options.at !== undefined || options.mode === "timestamp-only")) {
    throw new Error(TIMESTAMP_CONFLICT_MSG);
  }
  if (options.mode === "timestamp-only" && (options.file !== undefined || options.current !== undefined)) {
    throw new Error("--timestamp-only cannot be combined with --file or --current.");
  }
  return options;
}

function loadExtendPreferences(cwd, repoRoot) {
  const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  const candidates = [];
  const addCandidate = candidate => {
    const resolved = path.resolve(candidate);
    if (!candidates.includes(resolved)) candidates.push(resolved);
  };
  addCandidate(path.join(cwd, ".config/skills/svr/EXTEND.md"));
  if (repoRoot) {
    addCandidate(path.join(repoRoot, ".config/skills/svr/EXTEND.md"));
  }
  addCandidate(path.join(xdgConfig, "skills/svr/EXTEND.md"));

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const content = fs.readFileSync(candidate, "utf8");
    const prefs = { defaultTimestamp: undefined, defaultTimezone: undefined, source: candidate };
    for (const line of content.split(/\r?\n/)) {
      const match = /^\s*([a-zA-Z0-9_]+)\s*:\s*(.*?)\s*$/.exec(line);
      if (!match) continue;
      const [, key, rawValue] = match;
      let value = rawValue;
      if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
        value = value.slice(1, -1).trim();
      } else {
        value = value.replace(/\s+#.*$/, "").trim();
      }
      if (!value) continue;
      if (key === "default_timestamp") {
        const normalized = value.toLowerCase();
        if (["1", "true", "yes"].includes(normalized)) prefs.defaultTimestamp = true;
        else if (["0", "false", "no"].includes(normalized)) prefs.defaultTimestamp = false;
        else throw new Error(`Invalid default_timestamp "${value}" in ${candidate}. Use 1/0 or true/false.`);
      } else if (key === "default_timezone") {
        prefs.defaultTimezone = value;
      }
    }
    return prefs;
  }
  return { defaultTimestamp: undefined, defaultTimezone: undefined, source: null };
}

function invalidTimezoneError(input) {
  return new Error(`Invalid timezone "${input}". Use UTC, an IANA timezone like Asia/Singapore, or a fixed offset like UTC+8 or +08:00.`);
}

function parseTimezone(raw) {
  const input = String(raw ?? "UTC").trim();
  if (!input) throw invalidTimezoneError(input);
  if (/^(?:UTC|GMT|Z)$/i.test(input)) {
    return { kind: "offset", offsetMinutes: 0, label: "UTC" };
  }
  const offsetMatch = /^(?:UTC|GMT)?([+-])(?:(\d{1,2})|(\d{1,2}):(\d{2})|(\d{2})(\d{2}))$/i.exec(input);
  if (offsetMatch) {
    const sign = offsetMatch[1] === "-" ? -1 : 1;
    const hours = Number(offsetMatch[2] ?? offsetMatch[3] ?? offsetMatch[5]);
    const minutes = Number(offsetMatch[4] ?? offsetMatch[6] ?? 0);
    const totalMinutes = sign * (hours * 60 + minutes);
    if (minutes >= 60 || totalMinutes < -12 * 60 || totalMinutes > 14 * 60) {
      throw invalidTimezoneError(input);
    }
    if (totalMinutes === 0) {
      return { kind: "offset", offsetMinutes: 0, label: "UTC" };
    }
    const abs = Math.abs(totalMinutes);
    const hh = String(Math.floor(abs / 60)).padStart(2, "0");
    const mm = String(abs % 60).padStart(2, "0");
    return { kind: "offset", offsetMinutes: totalMinutes, label: `UTC${totalMinutes > 0 ? "+" : "-"}${hh}:${mm}` };
  }
  if (/^(?:UTC|GMT)?[+-]/i.test(input)) {
    throw invalidTimezoneError(input);
  }
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: input,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    return { kind: "iana", formatter, label: formatter.resolvedOptions().timeZone };
  } catch {
    throw invalidTimezoneError(input);
  }
}

function parseInstant(raw) {
  if (!raw) return new Date();
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|([+-])(\d{2}):?(\d{2}))$/i.exec(raw.trim());
  if (!match) {
    throw new Error(`Invalid --at timestamp "${raw}". Use ISO-8601 with explicit timezone (e.g., 2026-12-25T01:24:58Z).`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    throw new Error(`Invalid --at timestamp "${raw}". Date or time component is out of range.`);
  }
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (calendarCheck.getUTCFullYear() !== year || calendarCheck.getUTCMonth() + 1 !== month || calendarCheck.getUTCDate() !== day) {
    throw new Error(`Invalid --at timestamp "${raw}". Calendar date does not exist.`);
  }
  let offsetMinutes = 0;
  if (match[9]) {
    const oh = Number(match[10]);
    const om = Number(match[11]);
    if (oh > 23 || om > 59) {
      throw new Error(`Invalid --at timestamp "${raw}". Offset is out of range.`);
    }
    offsetMinutes = (match[9] === "-" ? -1 : 1) * (oh * 60 + om);
  }
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second) - offsetMinutes * 60_000);
}

function formatTimestamp(instant, tz) {
  if (tz.kind === "offset") {
    const shifted = new Date(instant.getTime() + tz.offsetMinutes * 60_000);
    const pad = (n, width = 2) => String(n).padStart(width, "0");
    return `${pad(shifted.getUTCFullYear(), 4)}${pad(shifted.getUTCMonth() + 1)}${pad(shifted.getUTCDate())}${pad(shifted.getUTCHours())}${pad(shifted.getUTCMinutes())}${pad(shifted.getUTCSeconds())}`;
  }
  const parts = Object.fromEntries(tz.formatter.formatToParts(instant).map(part => [part.type, part.value]));
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return `${parts.year.padStart(4, "0")}${parts.month}${parts.day}${hour}${parts.minute}${parts.second}`;
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", input: "", stdio: "pipe", maxBuffer: 16 * 1024 * 1024 });
}

function resolveCommit(ref) {
  return git("rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim();
}

function getHead() {
  try {
    return git("rev-parse", "--verify", "--quiet", "HEAD").trim();
  } catch (error) {
    if (error.status === 1) return null;
    throw error;
  }
}

function getChanges(options) {
  const diffArgs = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-relative", "-U3"];
  if (options.mode === "commits") {
    const range = /^(.*?)\.\.(\.?)(.*)$/.exec(options.range);
    if (!range) throw new Error("--commits expects A..B or A...B.");
    const leftRef = range[1] || "HEAD";
    const left = resolveCommit(leftRef);
    const target = resolveCommit(range[3] || "HEAD");
    const base = range[2] ? git("merge-base", left, target).trim() : left;
    const log = git("log", "-z", "--no-show-signature", "--format=%h%x00%s%x00%b", `${base}..${target}`, "--");
    const fields = log.split("\0");
    const commits = [];
    for (let i = 0; i < fields.length - 1; i += 3) {
      commits.push({ hash: fields[i], subject: fields[i + 1], body: fields[i + 2] });
    }
    return { base, target, baseRef: base === left ? leftRef : null, diff: git(...diffArgs, base, target, "--"), commits, untrackedFiles: [] };
  }

  const base = getHead();
  const compare = options.mode === "all" ? [base || git("hash-object", "-t", "tree", "--stdin").trim()] : [];
  if (options.mode === "staged") compare.push("--cached");
  const untrackedFiles = options.mode === "staged" ? [] : git("ls-files", "--others", "--exclude-standard", "--full-name", "-z", "--", ":/").split("\0").filter(Boolean);
  return { base, target: null, diff: git(...diffArgs, ...compare, "--"), commits: [], untrackedFiles };
}

function parseVersion(value) {
  if (typeof value !== "string") return null;
  const match = /^v?((0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?)$/.exec(value.trim());
  if (!match || (match[5] && match[5].split(".").some(part => /^0\d+$/.test(part)))) return null;
  const core = `${match[2]}.${match[3]}.${match[4]}`;
  const precedenceKey = match[5] ? `${core}-${match[5]}` : core;
  return { value: match[1], core, precedenceKey, major: match[2], minor: match[3], patch: match[4], prerelease: match[5], build: match[6] };
}

function getVersion(options, changes) {
  if (options.current) {
    const version = parseVersion(options.current);
    if (!version) throw new Error("--current requires a valid SemVer version.");
    return { version, source: "--current" };
  }
  if (options.file) {
    const content = fs.readFileSync(options.file, "utf8");
    const ext = path.extname(options.file).toLowerCase();
    let value;
    if (ext === ".json") {
      value = JSON.parse(content)?.version;
    } else if ([".html", ".htm"].includes(ext)) {
      const title = content.match(/<title\b[^>]*>([^<]*)<\/title>/i)?.[1].trim();
      const markedVersion = title?.match(/\b(?:v|version\s+)(\d[\w.+-]*)(?=$|[\s)\]])/i)?.[1];
      value = markedVersion || title;
    }
    const version = parseVersion(value);
    if (!version) throw new Error(`No valid SemVer version in ${options.file}. Use --current to supply one.`);
    return { version, source: options.file };
  }

  if (changes.base) {
    const tags = git("tag", "--points-at", changes.base).trim().split("\n").filter(Boolean);
    const namedTag = changes.baseRef?.replace(/^refs\/tags\//, "");
    const candidates = tags.filter(tag => parseVersion(tag));
    if (candidates.includes(namedTag)) return { version: parseVersion(namedTag), source: `tag ${namedTag}` };

    let manifestVersion = null;
    if (git("ls-tree", "--full-tree", "--name-only", changes.base, "--", "package.json").trim() === "package.json") {
      const manifest = git("show", `${changes.base}:package.json`);
      try {
        manifestVersion = parseVersion(JSON.parse(manifest)?.version);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
    const precedenceKeys = new Set(candidates.map(tag => parseVersion(tag).precedenceKey));
    if (manifestVersion) precedenceKeys.add(manifestVersion.precedenceKey);
    if (precedenceKeys.size > 1) return { version: null, source: "conflicting versions at the baseline revision" };
    if (candidates.length) {
      const preferredTag = candidates.find(tag => parseVersion(tag).build) ?? candidates[0];
      return { version: parseVersion(preferredTag), source: `tag ${preferredTag}` };
    }
    if (manifestVersion) {
      const source = options.mode === "commits" ? "package.json at comparison base" : "package.json at HEAD";
      return { version: manifestVersion, source };
    }
  }
  return { version: null, source: null };
}

function hasBreakingFooter(body) {
  const paragraphs = body.trim().split(/\r?\n[ \t]*\r?\n/);
  const footer = paragraphs[paragraphs.length - 1];
  return /^(?:BREAKING CHANGE|[\w-]+)(?:: | #)/.test(footer) && /^BREAKING(?: |-)CHANGE: \S/m.test(footer);
}

function analyze({ diff, commits, untrackedFiles }) {
  const analysis = { breaking: [], features: [], fixes: [], chores: [], untrackedFiles };
  for (const commit of commits) {
    const header = /^([\w-]+)(?:\([^)]+\))?(!)?: \S/i.exec(commit.subject);
    const type = header?.[1].toLowerCase();
    const hint = { source: `commit ${commit.hash}`, desc: commit.subject };
    if (header?.[2] || hasBreakingFooter(commit.body)) analysis.breaking.push(hint);
    else if (type === "feat") analysis.features.push(hint);
    else if (type === "fix") analysis.fixes.push(hint);
    else if (["chore", "refactor", "perf", "style", "docs", "test", "build", "ci"].includes(type)) analysis.chores.push(hint);
  }
  const exported = "(?:export\\s+(?:const|function|class|type|interface|default)|module\\.exports)\\b";
  analysis.stats = {
    diffLines: diff ? diff.trimEnd().split("\n").length : 0,
    deletedExports: (diff.match(new RegExp(`^-\\s*${exported}`, "gm")) || []).length,
    addedExports: (diff.match(new RegExp(`^\\+\\s*${exported}`, "gm")) || []).length,
    commitCount: commits.length,
  };
  return analysis;
}

function getHint(changes, analysis, version, timestampInfo) {
  if (!changes.diff && !changes.untrackedFiles.length) {
    return { status: "no-changes", reason: "The selected scope has no net changes." };
  }
  const type = [["MAJOR", analysis.breaking], ["MINOR", analysis.features], ["PATCH", analysis.fixes]].find(([, hints]) => hints.length)?.[0];
  if (!type) return { status: "needs-review", reason: "Review the net diff and public contract to classify the changes." };
  if (!version) return { status: "needs-review", type, reason: "A comparable release version is required." };
  if (version.major === "0" || version.prerelease) {
    return { status: "needs-review", type, reason: "Use the project's 0.x or prerelease policy to choose a version." };
  }

  const next = {
    MAJOR: `${BigInt(version.major) + 1n}.0.0`,
    MINOR: `${version.major}.${BigInt(version.minor) + 1n}.0`,
    PATCH: `${version.major}.${version.minor}.${BigInt(version.patch) + 1n}`,
  };
  const core = next[type];
  const fullVersion = timestampInfo ? `${core}+${timestampInfo.value}` : core;
  return { status: "preliminary", type, core, version: fullVersion, reason: "Commit message hints require verification against the net diff and public contract." };
}

function main(args) {
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    console.log(usage);
    return;
  }
  const options = parseArgs(args);

  let repoRoot = null;
  if (options.mode === "timestamp-only") {
    try {
      repoRoot = git("rev-parse", "--show-toplevel").trim();
    } catch {
      repoRoot = null;
    }
  } else {
    git("rev-parse", "--git-dir");
    repoRoot = git("rev-parse", "--show-toplevel").trim();
  }

  const prefs = loadExtendPreferences(process.cwd(), repoRoot);
  const timestampEnabled =
    options.mode === "timestamp-only" ||
    options.timestampFlag === true ||
    options.tz !== undefined ||
    (options.timestampFlag !== false && prefs.defaultTimestamp === true);

  if (!timestampEnabled && options.at !== undefined) {
    throw new Error("--at requires timestamp mode (-t/--timestamp, --tz, --timestamp-only, or EXTEND.md default_timestamp: 1).");
  }

  let timestampInfo = null;
  if (timestampEnabled) {
    const usingConfigTz = options.tz === undefined && prefs.defaultTimezone !== undefined;
    const tzInput = options.tz ?? prefs.defaultTimezone ?? "UTC";
    let tz;
    try {
      tz = parseTimezone(tzInput);
    } catch (error) {
      if (usingConfigTz) throw new Error(`In ${prefs.source}: ${error.message}`);
      throw error;
    }
    const instant = parseInstant(options.at);
    timestampInfo = { value: formatTimestamp(instant, tz), timezone: tz.label };
  }

  if (options.mode === "timestamp-only") {
    if (options.json) {
      console.log(JSON.stringify({ timestamp: timestampInfo.value, timezone: timestampInfo.timezone }, null, 2));
    } else {
      console.log(`Timestamp: ${timestampInfo.value} (${timestampInfo.timezone})`);
    }
    return;
  }

  const changes = getChanges(options);
  const { version, source } = getVersion(options, changes);
  const analysis = analyze(changes);
  const hint = getHint(changes, analysis, version, timestampInfo);
  const result = {
    currentVersion: version?.value ?? null,
    versionSource: source,
    configSource: prefs.source,
    timestamp: timestampInfo?.value ?? null,
    timezone: timestampInfo?.timezone ?? null,
    scope: {
      mode: options.mode,
      base: options.mode === "working" ? "index" : changes.base,
      target: changes.target ?? (options.mode === "staged" ? "index" : "worktree"),
    },
    status: hint.status,
    reason: hint.reason,
    recommendedType: hint.type ?? null,
    recommendedVersion: hint.version ? `v${hint.version}` : null,
    rawNextVersion: hint.version ?? null,
    rawNextCoreVersion: hint.core ?? null,
    analysis,
  };

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const stats = analysis.stats;
  console.log(`Current version: ${result.currentVersion ?? "unknown"}${source ? ` (${source})` : ""}`);
  if (result.timestamp) console.log(`Timestamp: ${result.timestamp} (${result.timezone})`);
  console.log(`Status: ${result.status}. ${result.reason}`);
  if (hint.type) console.log(`Commit message hint: ${hint.type}${result.recommendedVersion ? ` -> ${result.recommendedVersion}` : ""}`);
  console.log(`Evidence: ${stats.commitCount} commits, ${stats.diffLines} diff lines, ${stats.deletedExports} removed export lines, ${stats.addedExports} added export lines.`);
  if (changes.untrackedFiles.length) console.log(`Untracked files to inspect: ${JSON.stringify(changes.untrackedFiles)}`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  const detail = error.stderr?.trim() || error.message;
  console.error(`semver-analyzer: ${detail}`);
  process.exitCode = 1;
}
