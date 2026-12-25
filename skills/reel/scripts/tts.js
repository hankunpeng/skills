#!/usr/bin/env node

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const usage = `Usage:
  tts.js --beats BEATS.json --out AUDIO.m4a [--timeline TIMELINE.json] [--lang en] [--voice VOICE] [--rate +0%] [--lead-in-ms 250] [--gap-ms 180] [--tail-pad-ms 450] [--proxy URL] [--json]
  tts.js --text "TEXT" | --text-file FILE --out AUDIO.m4a [--timeline TIMELINE.json] [--lang en] [--voice VOICE] [--rate +0%] [--lead-in-ms 250] [--tail-pad-ms 450] [--proxy URL] [--json]
  tts.js --concat CLIP1 CLIP2 ... --out AUDIO.m4a [--beats BEATS.json] [--timeline TIMELINE.json] [--lead-in-ms 250] [--gap-ms 180] [--tail-pad-ms 450] [--json]
  tts.js --probe AUDIO [--json]`;

const DEFAULT_VOICES = {
  en: "en-US-AndrewMultilingualNeural",
  zh: "zh-CN-XiaoxiaoNeural",
  ja: "ja-JP-NanamiNeural",
  ko: "ko-KR-SunHiNeural",
  es: "es-ES-ElviraNeural",
  fr: "fr-FR-DeniseNeural",
  de: "de-DE-KatjaNeural",
};

function parseNonNegInt(flag, raw) {
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0) {
    throw new Error(`${flag} must be a non-negative integer, got "${raw}".`);
  }
  return num;
}

function parseArgs(args) {
  const options = {
    json: false,
    lang: "en",
    rate: "+0%",
    leadInMs: 250,
    gapMs: 180,
    tailPadMs: 450,
    concat: null,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const eqIndex = arg.indexOf("=");
    const flag = eqIndex === -1 ? arg : arg.slice(0, eqIndex);
    const inlineValue = eqIndex === -1 ? undefined : arg.slice(eqIndex + 1);

    if (flag === "--json") {
      if (inlineValue !== undefined) throw new Error("--json does not accept a value.");
      options.json = true;
      continue;
    }

    if (flag === "--concat") {
      if (inlineValue !== undefined) throw new Error("--concat expects one or more clip paths after the flag.");
      const clips = [];
      while (i + 1 < args.length && !args[i + 1].startsWith("--")) {
        clips.push(args[++i]);
      }
      if (!clips.length) throw new Error("--concat requires at least one audio clip path.");
      options.concat = clips;
      continue;
    }

    const valueFlags = [
      "--beats",
      "--text",
      "--text-file",
      "--out",
      "--timeline",
      "--lang",
      "--voice",
      "--rate",
      "--lead-in-ms",
      "--gap-ms",
      "--tail-pad-ms",
      "--proxy",
      "--probe",
    ];
    if (!valueFlags.includes(flag)) {
      throw new Error(`Unknown option ${flag}.\n${usage}`);
    }

    const value = inlineValue !== undefined ? inlineValue : args[++i];
    if (value === undefined || (inlineValue === undefined && value.startsWith("--"))) {
      throw new Error(`${flag} requires a value.`);
    }

    switch (flag) {
      case "--beats": options.beats = value; break;
      case "--text": options.text = value; break;
      case "--text-file": options.textFile = value; break;
      case "--out": options.out = value; break;
      case "--timeline": options.timeline = value; break;
      case "--lang": options.lang = value; break;
      case "--voice": options.voice = value; break;
      case "--rate": options.rate = value; break;
      case "--lead-in-ms": options.leadInMs = parseNonNegInt(flag, value); break;
      case "--gap-ms": options.gapMs = parseNonNegInt(flag, value); break;
      case "--tail-pad-ms": options.tailPadMs = parseNonNegInt(flag, value); break;
      case "--proxy": options.proxy = value; break;
      case "--probe": options.probe = value; break;
    }
  }

  return options;
}

function findCommand(name) {
  const lookup = process.platform === "win32" ? "where" : "which";
  try {
    const out = execFileSync(lookup, [name], { encoding: "utf8", stdio: "pipe" });
    const first = out.split(/\r?\n/).map(line => line.trim()).find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

function requireBinary(name, hint) {
  const found = findCommand(name);
  if (!found) {
    throw new Error(`${name} not found in PATH.${hint ? ` ${hint}` : ""}`);
  }
  return found;
}

function resolveEdgeTtsRunner() {
  const direct = findCommand("edge-tts");
  if (direct) return { cmd: direct, prefixArgs: [] };
  const uvx = findCommand("uvx");
  if (uvx) return { cmd: uvx, prefixArgs: ["edge-tts"] };
  throw new Error(
    "edge-tts not found. Install edge-tts (e.g., brew install edge-tts, pipx install edge-tts, or uv tool install edge-tts)."
  );
}

function resolveVoice(lang, explicitVoice) {
  if (explicitVoice) return explicitVoice;
  const code = String(lang || "en").trim().toLowerCase().split(/[-_]/)[0];
  return DEFAULT_VOICES[code] || DEFAULT_VOICES.en;
}

function probeDurationMs(ffprobe, audioPath) {
  const resolved = path.resolve(audioPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Audio file not found: ${resolved}`);
  }
  const out = execFileSync(
    ffprobe,
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", resolved],
    { encoding: "utf8", stdio: "pipe" }
  ).trim();
  const seconds = Number(out);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`Could not determine a positive duration for ${resolved} (ffprobe returned "${out}").`);
  }
  return Math.round(seconds * 1000);
}

function loadBeatsFile(beatsPath) {
  const raw = JSON.parse(fs.readFileSync(path.resolve(beatsPath), "utf8"));
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`Beats file ${beatsPath} must contain a non-empty JSON array.`);
  }
  return raw.map((item, idx) => {
    if (typeof item === "string") {
      const text = item.trim();
      if (!text) throw new Error(`Beat ${idx + 1} in ${beatsPath} has empty text.`);
      return { id: `beat-${idx + 1}`, text, pauseMs: undefined };
    }
    if (!item || typeof item !== "object" || typeof item.text !== "string") {
      throw new Error(`Beat ${idx + 1} in ${beatsPath} must be a string or an object with a "text" field.`);
    }
    const text = item.text.trim();
    if (!text) throw new Error(`Beat ${idx + 1} in ${beatsPath} has empty text.`);
    let pauseMs;
    if (item.pauseMs !== undefined) {
      pauseMs = parseNonNegInt(`beat[${idx}].pauseMs`, item.pauseMs);
    }
    return {
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : `beat-${idx + 1}`,
      text,
      pauseMs,
    };
  });
}

function audioCodecArgs(outPath) {
  const ext = path.extname(outPath).toLowerCase();
  if (ext === ".mp3") return ["-c:a", "libmp3lame", "-b:a", "192k"];
  if (ext === ".wav") return ["-c:a", "pcm_s16le"];
  return ["-c:a", "aac", "-b:a", "192k"];
}

function concatClipsWithPadding(ffmpeg, ffprobe, clips, beatMeta, outPath, { leadInMs, gapMs, tailPadMs }) {
  const resolvedOut = path.resolve(outPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });

  const durations = clips.map(clip => probeDurationMs(ffprobe, clip));
  const inputArgs = [];
  for (const clip of clips) {
    inputArgs.push("-i", path.resolve(clip));
  }

  const filters = [];
  const concatLabels = [];
  let silIdx = 0;
  const addSilence = ms => {
    const label = `sil${silIdx++}`;
    filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${(ms / 1000).toFixed(3)},asetpts=PTS-STARTPTS[${label}]`);
    concatLabels.push(`[${label}]`);
  };

  if (leadInMs > 0) addSilence(leadInMs);

  const beats = [];
  let cursor = leadInMs;
  for (let i = 0; i < clips.length; i++) {
    const meta = beatMeta[i] || { id: `beat-${i + 1}`, text: "", pauseMs: undefined };
    const durMs = durations[i];
    const label = `a${i}`;
    filters.push(`[${i}:a]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[${label}]`);
    concatLabels.push(`[${label}]`);

    const startMs = cursor;
    const endMs = startMs + durMs;
    beats.push({
      id: meta.id,
      text: meta.text,
      startMs,
      endMs,
      durationMs: durMs,
    });
    cursor = endMs;

    if (i < clips.length - 1) {
      const pause = meta.pauseMs !== undefined ? meta.pauseMs : gapMs;
      if (pause > 0) {
        addSilence(pause);
        cursor += pause;
      }
    }
  }

  if (tailPadMs > 0) addSilence(tailPadMs);

  filters.push(`${concatLabels.join("")}concat=n=${concatLabels.length}:v=0:a=1[out]`);

  execFileSync(
    ffmpeg,
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      ...inputArgs,
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[out]",
      ...audioCodecArgs(resolvedOut),
      resolvedOut,
    ],
    { stdio: "pipe" }
  );

  const probedTotalMs = probeDurationMs(ffprobe, resolvedOut);
  const totalMs = Math.max(probedTotalMs, cursor + tailPadMs);

  return {
    audioPath: resolvedOut,
    totalMs,
    durationSec: Number((totalMs / 1000).toFixed(3)),
    leadInMs,
    tailPadMs,
    beats,
  };
}

function parseSrtTimeToMs(timeStr) {
  const match = /^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/.exec(timeStr.trim());
  if (!match) return null;
  const [, hh, mm, ss, ms] = match;
  return ((Number(hh) * 60 + Number(mm)) * 60 + Number(ss)) * 1000 + Number(ms);
}

function parseSrtCues(srtContent, offsetMs) {
  const blocks = srtContent.trim().split(/\r?\n\r?\n/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const timeIdx = lines.findIndex(line => line.includes("-->"));
    if (timeIdx === -1) continue;
    const [startRaw, endRaw] = lines[timeIdx].split("-->").map(s => s.trim());
    const startMs = parseSrtTimeToMs(startRaw);
    const endMs = parseSrtTimeToMs(endRaw);
    if (startMs === null || endMs === null || endMs <= startMs) continue;
    const text = lines.slice(timeIdx + 1).join(" ").trim();
    if (!text) continue;
    cues.push({
      id: `beat-${cues.length + 1}`,
      text,
      startMs: startMs + offsetMs,
      endMs: endMs + offsetMs,
      durationMs: endMs - startMs,
    });
  }
  return cues;
}

function runEdgeTts(runner, textFile, voice, rate, mediaPath, subtitlesPath, proxy) {
  const args = [
    ...runner.prefixArgs,
    "-f",
    textFile,
    "-v",
    voice,
    "--rate",
    rate,
    "--no-progress",
    "--write-media",
    mediaPath,
  ];
  if (subtitlesPath) {
    args.push("--write-subtitles", subtitlesPath);
  }
  if (proxy) {
    args.push("--proxy", proxy);
  }
  execFileSync(runner.cmd, args, { stdio: "pipe" });
}

function emitOutput(options, result) {
  if (options.timeline) {
    const resolvedTimeline = path.resolve(options.timeline);
    fs.mkdirSync(path.dirname(resolvedTimeline), { recursive: true });
    fs.writeFileSync(resolvedTimeline, JSON.stringify(result, null, 2) + "\n", "utf8");
  }
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (options.probe) {
    console.log(`Audio: ${result.audioPath} (${result.durationSec}s / ${result.totalMs}ms)`);
    return;
  }
  console.log(`Audio: ${result.audioPath}`);
  console.log(`Provider: ${result.provider}${result.voice ? ` (${result.voice})` : ""}`);
  console.log(`Duration: ${result.durationSec}s (${result.totalMs}ms), beats: ${result.beats.length}`);
  if (options.timeline) console.log(`Timeline: ${path.resolve(options.timeline)}`);
}

function main(args) {
  if (args.length === 0 || (args.length === 1 && ["--help", "-h"].includes(args[0]))) {
    console.log(usage);
    return;
  }

  const options = parseArgs(args);
  const ffprobe = requireBinary("ffprobe", "Install ffmpeg (which includes ffprobe).");

  if (options.probe) {
    if (options.out || options.beats || options.text || options.textFile || options.concat) {
      throw new Error("--probe cannot be combined with synthesis or --concat flags.");
    }
    const totalMs = probeDurationMs(ffprobe, options.probe);
    emitOutput(options, {
      audioPath: path.resolve(options.probe),
      totalMs,
      durationSec: Number((totalMs / 1000).toFixed(3)),
    });
    return;
  }

  const modes = [
    options.concat ? "concat" : null,
    options.beats && !options.concat ? "beats" : null,
    options.text !== undefined ? "text" : null,
    options.textFile !== undefined ? "text-file" : null,
  ].filter(Boolean);

  if (modes.length !== 1) {
    throw new Error("Select exactly one mode: --beats, --text, --text-file, --concat, or --probe.");
  }
  if (!options.out) {
    throw new Error("--out AUDIO_PATH is required.");
  }

  const ffmpeg = requireBinary("ffmpeg", "Install ffmpeg (e.g., brew install ffmpeg).");
  const mode = modes[0];

  if (mode === "concat") {
    let beatMeta;
    if (options.beats) {
      beatMeta = loadBeatsFile(options.beats);
      if (beatMeta.length !== options.concat.length) {
        throw new Error(`--beats has ${beatMeta.length} entries but --concat received ${options.concat.length} clips.`);
      }
    } else {
      beatMeta = options.concat.map((_, idx) => ({ id: `beat-${idx + 1}`, text: "", pauseMs: undefined }));
    }
    const timeline = concatClipsWithPadding(ffmpeg, ffprobe, options.concat, beatMeta, options.out, {
      leadInMs: options.leadInMs,
      gapMs: options.gapMs,
      tailPadMs: options.tailPadMs,
    });
    emitOutput(options, { provider: "external", voice: options.voice || null, ...timeline });
    return;
  }

  const runner = resolveEdgeTtsRunner();
  const voice = resolveVoice(options.lang, options.voice);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "reel-tts-"));

  try {
    if (mode === "beats") {
      const beats = loadBeatsFile(options.beats);
      const clips = [];
      for (let i = 0; i < beats.length; i++) {
        const textFile = path.join(tmpDir, `beat-${i}.txt`);
        const clipPath = path.join(tmpDir, `beat-${i}.mp3`);
        fs.writeFileSync(textFile, beats[i].text, "utf8");
        runEdgeTts(runner, textFile, voice, options.rate, clipPath, null, options.proxy);
        clips.push(clipPath);
      }
      const timeline = concatClipsWithPadding(ffmpeg, ffprobe, clips, beats, options.out, {
        leadInMs: options.leadInMs,
        gapMs: options.gapMs,
        tailPadMs: options.tailPadMs,
      });
      emitOutput(options, { provider: "edge-tts", voice, ...timeline });
      return;
    }

    const rawText = mode === "text-file"
      ? fs.readFileSync(path.resolve(options.textFile), "utf8").trim()
      : options.text.trim();
    if (!rawText) throw new Error("Narration text must not be empty.");

    const textFile = path.join(tmpDir, "narration.txt");
    const rawClip = path.join(tmpDir, "raw.mp3");
    const rawSrt = path.join(tmpDir, "raw.srt");
    fs.writeFileSync(textFile, rawText, "utf8");
    runEdgeTts(runner, textFile, voice, options.rate, rawClip, rawSrt, options.proxy);

    const rawDurMs = probeDurationMs(ffprobe, rawClip);
    const timeline = concatClipsWithPadding(
      ffmpeg,
      ffprobe,
      [rawClip],
      [{ id: "beat-1", text: rawText, pauseMs: undefined }],
      options.out,
      { leadInMs: options.leadInMs, gapMs: 0, tailPadMs: options.tailPadMs }
    );

    if (fs.existsSync(rawSrt)) {
      const srtCues = parseSrtCues(fs.readFileSync(rawSrt, "utf8"), options.leadInMs);
      if (srtCues.length > 0) {
        timeline.beats = srtCues;
      }
    }
    if (timeline.beats.length === 1 && !timeline.beats[0].durationMs) {
      timeline.beats[0].endMs = options.leadInMs + rawDurMs;
      timeline.beats[0].durationMs = rawDurMs;
    }

    emitOutput(options, { provider: "edge-tts", voice, ...timeline });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  const detail = error.stderr?.toString("utf8").trim() || error.message;
  console.error(`reel-tts: ${detail}`);
  process.exitCode = 1;
}
