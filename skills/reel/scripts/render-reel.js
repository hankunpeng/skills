#!/usr/bin/env node

const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");
const { spawn, execFileSync } = require("child_process");

const usage = "Usage: render-reel.js --html SCENE.html --out OUTPUT.mp4 [--audio AUDIO] [--timeline TIMELINE.json] [--duration SEC] [--fps 30] [--ratio 16:9|9:16|1:1] [--width PX] [--height PX] [--chrome PATH] [--qc-dir DIR] [--qc-frames N] [--json]";

const RATIO_PRESETS = {
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
};

function parsePositiveInt(flag, raw) {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error(`${flag} must be a positive integer, got "${raw}".`);
  }
  return num;
}

function parseArgs(args) {
  const options = {
    json: false,
    fps: 30,
    ratio: "16:9",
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

    const valueFlags = [
      "--html",
      "--out",
      "--audio",
      "--timeline",
      "--duration",
      "--fps",
      "--ratio",
      "--width",
      "--height",
      "--chrome",
      "--qc-dir",
      "--qc-frames",
    ];
    if (!valueFlags.includes(flag)) {
      throw new Error(`Unknown option ${flag}. ${usage}`);
    }

    const value = inlineValue !== undefined ? inlineValue : args[++i];
    if (value === undefined || (inlineValue === undefined && value.startsWith("--"))) {
      throw new Error(`${flag} requires a value.`);
    }

    switch (flag) {
      case "--html": options.html = value; break;
      case "--out": options.out = value; break;
      case "--audio": options.audio = value; break;
      case "--timeline": options.timeline = value; break;
      case "--duration": {
        const sec = Number(value);
        if (!Number.isFinite(sec) || sec <= 0) {
          throw new Error(`--duration must be a positive number of seconds, got "${value}".`);
        }
        options.durationSec = sec;
        break;
      }
      case "--fps": {
        const fps = parsePositiveInt("--fps", value);
        if (fps > 60) throw new Error(`--fps must be between 1 and 60, got "${value}".`);
        options.fps = fps;
        break;
      }
      case "--ratio": {
        if (!RATIO_PRESETS[value]) {
          throw new Error(`Unsupported --ratio "${value}". Use 16:9, 9:16, or 1:1.`);
        }
        options.ratio = value;
        break;
      }
      case "--width": options.width = parsePositiveInt("--width", value); break;
      case "--height": options.height = parsePositiveInt("--height", value); break;
      case "--chrome": options.chrome = value; break;
      case "--qc-dir": options.qcDir = value; break;
      case "--qc-frames": options.qcFrames = parsePositiveInt("--qc-frames", value); break;
    }
  }

  if (!options.html) throw new Error(`--html is required. ${usage}`);
  if (!options.out) throw new Error(`--out is required. ${usage}`);

  const preset = RATIO_PRESETS[options.ratio];
  options.width = options.width ?? preset.width;
  options.height = options.height ?? preset.height;
  if (options.width % 2 !== 0 || options.height % 2 !== 0) {
    throw new Error(`Dimensions must be even integers for H.264 yuv420p, got ${options.width}x${options.height}.`);
  }

  return options;
}

function findCommand(name) {
  const lookup = process.platform === "win32" ? "where" : "which";
  try {
    const out = execFileSync(lookup, [name], { encoding: "utf8", stdio: "pipe" });
    return out.split(/\r?\n/).map(line => line.trim()).find(Boolean) || null;
  } catch {
    return null;
  }
}

function findChrome(explicitPath) {
  const envCandidates = [
    explicitPath,
    process.env.CHROME_BIN,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    process.env.PLAYWRIGHT_MCP_EXECUTABLE_PATH,
  ].filter(Boolean);

  for (const candidate of envCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  if (explicitPath) {
    throw new Error(`Chrome executable not found at --chrome "${explicitPath}".`);
  }

  if (process.platform === "darwin") {
    const paths = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ];
    for (const candidate of paths) {
      if (fs.existsSync(candidate)) return candidate;
    }
  } else if (process.platform === "win32") {
    const roots = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean);
    const suffixes = [
      "Google\\Chrome\\Application\\chrome.exe",
      "Microsoft\\Edge\\Application\\msedge.exe",
    ];
    for (const root of roots) {
      for (const suffix of suffixes) {
        const candidate = path.join(root, suffix);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  } else {
    for (const bin of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"]) {
      const found = findCommand(bin);
      if (found) return found;
    }
  }

  throw new Error(
    "System Google Chrome / Chromium / Edge not found. Install Google Chrome or pass --chrome PATH (or set CHROME_BIN). Do not download bundled browsers."
  );
}

function probeDurationMs(ffprobe, audioPath) {
  const out = execFileSync(
    ffprobe,
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", audioPath],
    { encoding: "utf8", stdio: "pipe" }
  ).trim();
  const sec = Number(out);
  if (!Number.isFinite(sec) || sec <= 0) {
    throw new Error(`Invalid audio duration "${out}" for ${audioPath}.`);
  }
  return Math.round(sec * 1000);
}

function createPipeTransport(proc) {
  const writeStream = proc.stdio[3];
  const readStream = proc.stdio[4];
  let buffer = Buffer.alloc(0);
  let onMessage = () => {};
  let onClose = () => {};

  readStream.on("data", chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    let zeroIdx;
    while ((zeroIdx = buffer.indexOf(0)) !== -1) {
      const frame = buffer.subarray(0, zeroIdx);
      buffer = buffer.subarray(zeroIdx + 1);
      if (frame.length === 0) continue;
      try {
        onMessage(JSON.parse(frame.toString("utf8")));
      } catch (err) {
        onClose(new Error(`Failed to parse CDP message: ${err.message}`));
      }
    }
  });

  readStream.on("end", () => onClose(new Error("CDP pipe closed.")));
  readStream.on("error", err => onClose(err));
  writeStream.on("error", err => onClose(err));

  return {
    send(payload) {
      writeStream.write(JSON.stringify(payload) + "\0");
    },
    setHandlers(msgHandler, closeHandler) {
      onMessage = msgHandler;
      onClose = closeHandler;
    },
    close() {
      try { writeStream.end(); } catch {}
    },
  };
}

function createWebSocketTransport(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let onMessage = () => {};
    let onClose = () => {};
    let opened = false;

    ws.addEventListener("open", () => {
      opened = true;
      resolve({
        send(payload) {
          ws.send(JSON.stringify(payload));
        },
        setHandlers(msgHandler, closeHandler) {
          onMessage = msgHandler;
          onClose = closeHandler;
        },
        close() {
          try { ws.close(); } catch {}
        },
      });
    });

    ws.addEventListener("message", event => {
      try {
        onMessage(JSON.parse(String(event.data)));
      } catch (err) {
        onClose(new Error(`Failed to parse CDP WebSocket message: ${err.message}`));
      }
    });

    ws.addEventListener("close", () => {
      if (!opened) reject(new Error("CDP WebSocket closed before opening."));
      else onClose(new Error("CDP WebSocket closed."));
    });

    ws.addEventListener("error", () => {
      if (!opened) reject(new Error("CDP WebSocket connection error."));
      else onClose(new Error("CDP WebSocket error."));
    });
  });
}

class CdpClient {
  constructor(transport) {
    this.transport = transport;
    this.nextId = 1;
    this.pending = new Map();
    this.eventListeners = new Map();
    this.closed = false;

    this.transport.setHandlers(
      msg => this._handleMessage(msg),
      err => this._handleClose(err)
    );
  }

  _handleMessage(msg) {
    if (typeof msg.id === "number") {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.error) {
        entry.reject(new Error(`${entry.method} failed: ${msg.error.message || JSON.stringify(msg.error)}`));
      } else {
        entry.resolve(msg.result || {});
      }
      return;
    }
    if (msg.method) {
      const list = this.eventListeners.get(msg.method);
      if (list) {
        for (const handler of [...list]) {
          handler(msg.params || {}, msg.sessionId);
        }
      }
    }
  }

  _handleClose(err) {
    if (this.closed) return;
    this.closed = true;
    for (const [, entry] of this.pending) {
      entry.reject(err);
    }
    this.pending.clear();
  }

  on(method, handler) {
    if (!this.eventListeners.has(method)) this.eventListeners.set(method, []);
    this.eventListeners.get(method).push(handler);
  }

  off(method, handler) {
    const list = this.eventListeners.get(method);
    if (!list) return;
    const idx = list.indexOf(handler);
    if (idx !== -1) list.splice(idx, 1);
  }

  once(method, sessionId, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.off(method, handler);
        reject(new Error(`Timed out waiting for CDP event ${method}.`));
      }, timeoutMs);
      const handler = (params, evtSessionId) => {
        if (sessionId && evtSessionId !== sessionId) return;
        clearTimeout(timer);
        this.off(method, handler);
        resolve(params);
      };
      this.on(method, handler);
    });
  }

  send(method, params = {}, sessionId = undefined) {
    if (this.closed) return Promise.reject(new Error(`CDP client already closed before calling ${method}.`));
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.transport.send(payload);
    });
  }

  close() {
    this.closed = true;
    this.transport.close();
  }
}

async function launchChrome(chromePath, tmpProfile, width, height) {
  const usePipe = process.platform !== "win32";
  const args = [
    "--headless=new",
    "--no-first-run",
    "--no-default-browser-check",
    "--hide-scrollbars",
    "--mute-audio",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--force-color-profile=srgb",
    "--autoplay-policy=no-user-gesture-required",
    `--window-size=${width},${height}`,
    `--user-data-dir=${tmpProfile}`,
    usePipe ? "--remote-debugging-pipe" : "--remote-debugging-port=0",
    "about:blank",
  ];

  const proc = spawn(chromePath, args, {
    stdio: usePipe ? ["ignore", "pipe", "pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe"],
  });

  let stderr = "";
  proc.stderr.on("data", chunk => {
    stderr += chunk.toString("utf8");
  });

  const transport = usePipe
    ? createPipeTransport(proc)
    : await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for Chrome DevTools endpoint.\n${stderr}`)), 10000);
        const onData = chunk => {
          const text = chunk.toString("utf8");
          const match = /DevTools listening on (ws:\/\/\S+)/.exec(stderr + text);
          if (match) {
            clearTimeout(timer);
            proc.stderr.off("data", onData);
            createWebSocketTransport(match[1]).then(resolve, reject);
          }
        };
        proc.stderr.on("data", onData);
        proc.once("exit", code => {
          clearTimeout(timer);
          reject(new Error(`Chrome exited early (code ${code}).\n${stderr}`));
        });
      });

  return { proc, cdp: new CdpClient(transport) };
}

async function closeChrome(proc, cdp, tmpProfile) {
  if (proc.exitCode === null && !proc.killed) {
    const exitPromise = new Promise(resolve => proc.once("exit", resolve));
    try {
      await Promise.race([
        cdp.send("Browser.close"),
        new Promise(resolve => setTimeout(resolve, 1500)),
      ]);
    } catch {}
    cdp.close();
    const exited = await Promise.race([
      exitPromise.then(() => true),
      new Promise(resolve => setTimeout(() => resolve(false), 3000)),
    ]);
    if (!exited) {
      try { proc.kill("SIGKILL"); } catch {}
      await Promise.race([exitPromise, new Promise(resolve => setTimeout(resolve, 1000))]);
    }
  } else {
    cdp.close();
  }
  fs.rmSync(tmpProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

function chooseQcTargets(timeline, totalFrames, fps, explicitCount) {
  const targets = new Map();
  const addTarget = (frame, label) => {
    const clamped = Math.max(0, Math.min(totalFrames - 1, frame));
    if (!targets.has(clamped)) {
      const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || `frame-${clamped}`;
      targets.set(clamped, safeLabel);
    }
  };

  if (timeline && Array.isArray(timeline.beats) && timeline.beats.length > 0 && !explicitCount) {
    for (let i = 0; i < timeline.beats.length; i++) {
      const beat = timeline.beats[i];
      const midMs = (beat.startMs + beat.endMs) / 2;
      const frame = Math.round((midMs / 1000) * fps);
      addTarget(frame, beat.id || `beat-${i + 1}`);
    }
    return targets;
  }

  const count = explicitCount || 4;
  if (count === 4) {
    [0.1, 0.35, 0.65, 0.9].forEach((p, idx) => {
      addTarget(Math.round(p * (totalFrames - 1)), `p${idx + 1}`);
    });
  } else {
    for (let k = 0; k < count; k++) {
      const p = count === 1 ? 0.5 : (k + 0.5) / count;
      addTarget(Math.round(p * (totalFrames - 1)), `k${k + 1}`);
    }
  }
  return targets;
}

function writeBuffer(stream, buffer) {
  return new Promise((resolve, reject) => {
    if (stream.destroyed) {
      reject(new Error("FFmpeg stdin stream is already destroyed."));
      return;
    }
    const ok = stream.write(buffer, err => {
      if (err) reject(err);
    });
    if (ok) resolve();
    else stream.once("drain", resolve);
  });
}

async function run() {
  const args = process.argv.slice(2);
  if (args.length === 0 || (args.length === 1 && ["--help", "-h"].includes(args[0]))) {
    console.log(usage);
    return;
  }

  const options = parseArgs(args);
  const absHtml = path.resolve(options.html);
  if (!fs.existsSync(absHtml)) throw new Error(`HTML scene file not found: ${absHtml}`);

  const absOut = path.resolve(options.out);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });

  const ffmpeg = findCommand("ffmpeg");
  const ffprobe = findCommand("ffprobe");
  if (!ffmpeg) throw new Error("ffmpeg not found in PATH. Install ffmpeg (e.g., brew install ffmpeg).");
  if (!ffprobe) throw new Error("ffprobe not found in PATH. Install ffmpeg (which includes ffprobe).");

  let timeline = null;
  if (options.timeline) {
    const absTimeline = path.resolve(options.timeline);
    if (!fs.existsSync(absTimeline)) throw new Error(`Timeline file not found: ${absTimeline}`);
    timeline = JSON.parse(fs.readFileSync(absTimeline, "utf8"));
  }

  let audioPath = options.audio ? path.resolve(options.audio) : null;
  if (!audioPath && timeline && timeline.audioPath && fs.existsSync(timeline.audioPath)) {
    audioPath = path.resolve(timeline.audioPath);
  }
  if (audioPath && !fs.existsSync(audioPath)) {
    throw new Error(`Audio file not found: ${audioPath}`);
  }

  let totalMs;
  if (options.durationSec !== undefined) {
    totalMs = Math.round(options.durationSec * 1000);
  } else if (timeline && Number.isFinite(timeline.totalMs) && timeline.totalMs > 0) {
    totalMs = Math.round(timeline.totalMs);
  } else if (audioPath) {
    totalMs = probeDurationMs(ffprobe, audioPath);
  } else {
    throw new Error("Provide --timeline, --audio, or --duration to determine video length.");
  }

  const fps = options.fps;
  const totalFrames = Math.max(1, Math.ceil((totalMs / 1000) * fps));
  const chromePath = findChrome(options.chrome);
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), "reel-chrome-"));

  let qcDir = null;
  let qcTargets = new Map();
  if (options.qcDir) {
    qcDir = path.resolve(options.qcDir);
    fs.mkdirSync(qcDir, { recursive: true });
    qcTargets = chooseQcTargets(timeline, totalFrames, fps, options.qcFrames);
  }

  const { proc, cdp } = await launchChrome(chromePath, tmpProfile, options.width, options.height);
  let ffmpegProc = null;

  try {
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });

    let pageException = null;
    cdp.on("Runtime.exceptionThrown", (params, evtSessionId) => {
      if (evtSessionId !== sessionId) return;
      const details = params.exceptionDetails || {};
      pageException = details.exception?.description || details.text || "Uncaught page exception.";
    });

    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: options.width,
      height: options.height,
      deviceScaleFactor: 1,
      mobile: false,
    }, sessionId);

    const bootstrapLines = ["window.__REEL_HEADLESS__ = true;"];
    if (timeline !== null) {
      bootstrapLines.push(`window.__REEL_TIMELINE__ = ${JSON.stringify(timeline)};`);
    }
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: bootstrapLines.join("\n") }, sessionId);

    const loadPromise = cdp.once("Page.loadEventFired", sessionId, 20000);
    await cdp.send("Page.navigate", { url: pathToFileURL(absHtml).href }, sessionId);
    await loadPromise;

    await cdp.send("Runtime.evaluate", {
      expression: "(document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => true)",
      awaitPromise: true,
      returnByValue: true,
    }, sessionId);

    if (pageException) {
      throw new Error(`Scene threw an error during load: ${pageException}`);
    }

    const renderCheck = await cdp.send("Runtime.evaluate", {
      expression: "typeof window.renderAt === 'function'",
      returnByValue: true,
    }, sessionId);
    if (!renderCheck.result?.value) {
      throw new Error("Scene HTML must define window.renderAt(timeMs, totalMs, frame, fps).");
    }

    const ffArgs = [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "image2pipe",
      "-vcodec",
      "png",
      "-framerate",
      String(fps),
      "-i",
      "pipe:0",
    ];
    if (audioPath) {
      ffArgs.push("-i", audioPath);
    }
    ffArgs.push("-map", "0:v:0");
    if (audioPath) {
      ffArgs.push("-map", "1:a:0", "-c:a", "aac", "-b:a", "192k");
    }
    ffArgs.push(
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-r",
      String(fps),
      "-movflags",
      "+faststart",
      absOut
    );

    ffmpegProc = spawn(ffmpeg, ffArgs, { stdio: ["pipe", "ignore", "pipe"] });
    let ffmpegStderr = "";
    let ffmpegStdinError = null;
    ffmpegProc.stderr.on("data", chunk => {
      ffmpegStderr += chunk.toString("utf8");
    });
    ffmpegProc.stdin.on("error", err => {
      ffmpegStdinError = err;
    });
    const ffmpegExit = new Promise((resolve, reject) => {
      ffmpegProc.once("error", reject);
      ffmpegProc.once("close", code => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited with code ${code}: ${ffmpegStderr.trim()}`));
      });
    });

    const qcFrames = [];
    let qcCounter = 1;

    for (let frame = 0; frame < totalFrames; frame++) {
      if (ffmpegStdinError) {
        throw new Error(`ffmpeg stdin error: ${ffmpegStdinError.message}\n${ffmpegStderr.trim()}`);
      }
      const timeMs = Math.min(totalMs, Math.round((frame / fps) * 1000));
      const evalRes = await cdp.send("Runtime.evaluate", {
        expression: `window.renderAt(${timeMs}, ${totalMs}, ${frame}, ${fps})`,
        awaitPromise: true,
        returnByValue: true,
      }, sessionId);
      if (evalRes.exceptionDetails) {
        const desc = evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text;
        throw new Error(`window.renderAt(${timeMs}) failed at frame ${frame}: ${desc}`);
      }
      if (pageException) {
        throw new Error(`Scene threw an uncaught exception at frame ${frame}: ${pageException}`);
      }

      const shot = await cdp.send("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
      }, sessionId);
      const pngBuffer = Buffer.from(shot.data, "base64");
      await writeBuffer(ffmpegProc.stdin, pngBuffer);

      if (qcDir && qcTargets.has(frame)) {
        const label = qcTargets.get(frame);
        const qcPath = path.join(qcDir, `qc-${String(qcCounter++).padStart(2, "0")}-${label}.png`);
        fs.writeFileSync(qcPath, pngBuffer);
        qcFrames.push(qcPath);
      }
    }

    ffmpegProc.stdin.end();
    await ffmpegExit;
    ffmpegProc = null;

    const probeRaw = execFileSync(
      ffprobe,
      ["-v", "error", "-show_format", "-show_streams", "-of", "json", absOut],
      { encoding: "utf8", stdio: "pipe" }
    );
    const probe = JSON.parse(probeRaw);
    const videoStream = (probe.streams || []).find(s => s.codec_type === "video");
    const audioStream = (probe.streams || []).find(s => s.codec_type === "audio");
    const stat = fs.statSync(absOut);
    const result = {
      outputPath: absOut,
      width: videoStream?.width ?? options.width,
      height: videoStream?.height ?? options.height,
      fps,
      totalFrames,
      durationSec: Number(Number(probe.format?.duration || totalMs / 1000).toFixed(3)),
      videoCodec: videoStream?.codec_name ?? null,
      pixFmt: videoStream?.pix_fmt ?? null,
      hasAudio: Boolean(audioStream),
      audioCodec: audioStream?.codec_name ?? null,
      fileSizeBytes: stat.size,
      chromePath,
      qcFrames,
    };

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Rendered: ${result.outputPath}`);
      console.log(`Spec: ${result.width}x${result.height} @ ${result.fps}fps, ${result.durationSec}s, ${result.videoCodec}/${result.pixFmt}${result.hasAudio ? ` + ${result.audioCodec}` : " (no audio)"}`);
      console.log(`Size: ${result.fileSizeBytes} bytes, frames: ${result.totalFrames}`);
      if (qcFrames.length) console.log(`QC frames: ${qcFrames.length} saved to ${qcDir}`);
    }
  } finally {
    if (ffmpegProc && ffmpegProc.exitCode === null) {
      try { ffmpegProc.kill("SIGKILL"); } catch {}
    }
    await closeChrome(proc, cdp, tmpProfile);
  }
}

run().catch(error => {
  const detail = error.stderr?.toString("utf8").trim() || error.message;
  console.error(`render-reel: ${detail}`);
  process.exitCode = 1;
});
