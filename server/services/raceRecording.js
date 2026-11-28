const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const ENCODER_PRIORITY = ["h264_nvenc", "h264_qsv", "h264_amf", "h264_videotoolbox", "libx264"];

// Create the race recording service: one continuous ffmpeg capture per race (started on
// the staging flag, stopped ~10s after the checkered flag -- see the lifecycle controller
// in server/index.js), replacing the old rolling-buffer + per-incident-clip pipeline.
//
// Recording is for judging, so it only happens at an event with judging on: until then
// nothing here runs ffmpeg, not even the encoder probe, whatever the settings say.
module.exports = function createRaceRecordingService({ raceStore, mediaRoot, onRecordingUpdate } = {}) {
  const state = {
    settings: null,
    // Whether the active event has judging on; see setJudgingEvent().
    judgingEvent: false,
    encoder: null,
    probeError: null,
    detectedEncoders: [],
    proc: null,
    recordingId: null,
    lastError: null,
  };

  // Resolve the base media directory alongside the database, unless the caller supplied one
  // (tests inject a temp dir).
  function resolveMediaRoot() {
    if (mediaRoot) return mediaRoot;
    const dbPath = process.env.DB_PATH;
    return dbPath ? path.dirname(dbPath) : path.resolve(__dirname, "../../data");
  }

  function ensureDir(dir) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  // Split a whitespace-delimited argument string, handling basic quotes. Ported unchanged
  // from the old clip service -- input-arg parsing has nothing to do with buffering.
  function splitArgs(value) {
    if (!value) return [];
    const args = [];
    let current = "";
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < value.length; i += 1) {
      const char = value[i];
      if (char === "'" && !inDouble) {
        inSingle = !inSingle;
        continue;
      }
      if (char === '"' && !inSingle) {
        inDouble = !inDouble;
        continue;
      }
      if (char === " " && !inSingle && !inDouble) {
        if (current) args.push(current);
        current = "";
        continue;
      }
      current += char;
    }
    if (current) args.push(current);
    return args;
  }

  function createLogBuffer(limit = 6000) {
    let buffer = "";
    return {
      append(chunk) {
        buffer += chunk.toString();
        if (buffer.length > limit) {
          buffer = buffer.slice(buffer.length - limit);
        }
      },
      snapshot() {
        return buffer;
      },
    };
  }

  // Run an ffmpeg command and capture combined output; rejects on non-zero exit. Used only
  // for the startup probe (hwaccels/encoders), never for the recording itself.
  function runFfmpeg(ffmpegPath, args, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const proc = spawn(ffmpegPath, args, { windowsHide: true });
      let output = "";
      let finished = false;
      const timer = timeoutMs
        ? setTimeout(() => {
            if (finished) return;
            finished = true;
            proc.kill("SIGKILL");
            reject(new Error(`ffmpeg timed out after ${timeoutMs}ms`));
          }, timeoutMs)
        : null;

      proc.stdout.on("data", (chunk) => {
        output += chunk.toString();
      });
      proc.stderr.on("data", (chunk) => {
        output += chunk.toString();
      });
      proc.on("error", (err) => {
        if (finished) return;
        finished = true;
        if (timer) clearTimeout(timer);
        reject(err);
      });
      proc.on("close", (code) => {
        if (finished) return;
        finished = true;
        if (timer) clearTimeout(timer);
        if (code !== 0) {
          const err = new Error(`ffmpeg exited with code ${code}`);
          err.output = output;
          reject(err);
          return;
        }
        resolve(output);
      });
    });
  }

  function parseEncoders(output) {
    const encoders = new Set();
    output.split(/\r?\n/).forEach((line) => {
      const match = line.trim().match(/^[A-Z\.]{6}\s+([a-z0-9_]+)\s/);
      if (match) encoders.add(match[1]);
    });
    return encoders;
  }

  function selectEncoder(encoders, requested) {
    const normalized = String(requested || "auto").trim().toLowerCase();
    if (normalized && normalized !== "auto") {
      if (!encoders.has(normalized)) {
        throw new Error(`Encoder "${normalized}" is not available on this machine`);
      }
      return normalized;
    }
    const fallback = ENCODER_PRIORITY.find((name) => encoders.has(name));
    if (!fallback) {
      throw new Error(
        "No supported H.264 encoder found (need h264_nvenc, h264_qsv, h264_amf, h264_videotoolbox, or libx264)."
      );
    }
    return fallback;
  }

  function parseHwaccels(output) {
    return output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("Hardware acceleration methods"));
  }

  async function probeFfmpeg(ffmpegPath) {
    const hwaccelOutput = await runFfmpeg(ffmpegPath, ["-hide_banner", "-hwaccels"]);
    const encoderOutput = await runFfmpeg(ffmpegPath, ["-hide_banner", "-encoders"]);
    const encoders = parseEncoders(encoderOutput);
    return {
      hwaccels: parseHwaccels(hwaccelOutput),
      encoders,
      encoderList: Array.from(encoders),
    };
  }

  // Build a filesystem-safe, still-readable filename fragment from free text (event name,
  // round/heat labels) -- same intent as the /media/overlayCss key sanitizer
  // (server/routes/media.js), but keeps case and collapses whitespace to "-" instead of
  // lowercasing, since these fragments are meant to be read by a human browsing a backup
  // folder, not just matched by a route.
  function sanitizeFilenameFragment(value, fallback) {
    const cleaned = String(value || "")
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^A-Za-z0-9_-]+/g, "")
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "");
    return cleaned || fallback;
  }

  function buildFileName({ startedAtMs, eventName, roundLabel, heatLabel }) {
    const d = new Date(startedAtMs);
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(
      d.getHours()
    )}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const eventPart = sanitizeFilenameFragment(eventName, "event");
    const heatPart = sanitizeFilenameFragment(
      heatLabel || roundLabel,
      "heat"
    );
    return `${stamp}_${eventPart}-${heatPart}.mp4`;
  }

  // Update recording metadata for a race and emit feed updates (so the dashboard status
  // indicator and any open recordings list stay live).
  function updateRecording(id, payload) {
    const updated = raceStore.updateRecording(id, payload);
    if (updated?.id && typeof onRecordingUpdate === "function") {
      onRecordingUpdate(updated);
    }
    return updated;
  }

  // Extra input-side ffmpeg options, inserted before the user's own `-i`. Both were added
  // after reproducing real problems against an actual NDI-to-webcam capture (11 Sep 2026):
  //   - dshow's default rtbufsize (~2.9MB) can't hold a single uncompressed 1080p frame
  //     (~4.1MB), so any momentary hiccup overflows it and drops the frame outright --
  //     seen as continuous "real-time buffer ... too full" warnings. A bigger buffer
  //     eliminated them completely.
  //   - dshow timestamps can arrive slightly non-monotonic ("Application provided invalid,
  //     non monotonically increasing dts"); harmless against a throwaway null output but a
  //     real muxer can misorder or drop frames over it, so timestamps are regenerated from
  //     the wall clock instead of trusted from the device.
  // rtbufsize is dshow-specific -- ffmpeg errors on unknown options for other demuxers --
  // so it's only added when the input args actually select `-f dshow`.
  function buildInputOptions(inputArgs) {
    const isDshow = inputArgs.some((token, idx) => token === "-f" && inputArgs[idx + 1] === "dshow");
    const options = [];
    if (isDshow) options.push("-rtbufsize", "200M");
    options.push("-use_wallclock_as_timestamps", "1");
    return options;
  }

  // Build ffmpeg args for one continuous per-race capture. Fragmented MP4 (`-movflags
  // frag_keyframe+empty_moov+...`) instead of a plain MP4 mux: a plain MP4 writes its index
  // (moov atom) only at the end, so a process that's killed abruptly -- a crash, the device
  // dropping, or this service cutting a race short because the next heat already staged --
  // leaves an unplayable file. Fragmented MP4 flushes self-contained fragments as it goes,
  // stays natively playable in a <video> tag (unlike Matroska, which has patchy browser
  // support), and survives a hard kill with whatever was captured before it died.
  function buildRecordingArgs(settings, encoder, outputPath) {
    const inputArgs = splitArgs(settings.recordingInputArgs || "");
    const iIndex = inputArgs.indexOf("-i");
    if (!inputArgs.length || iIndex === -1) {
      throw new Error("recordingInputArgs must include -i and at least one input source");
    }
    const augmentedInputArgs = [
      ...inputArgs.slice(0, iIndex),
      ...buildInputOptions(inputArgs),
      ...inputArgs.slice(iIndex),
    ];
    const isX264 = String(encoder || "").startsWith("libx264");
    const gopArgs = isX264 ? ["-keyint_min", "60", "-sc_threshold", "0"] : [];
    return [
      "-hide_banner",
      "-loglevel",
      "error",
      ...augmentedInputArgs,
      "-an",
      "-c:v",
      encoder,
      "-g",
      "60",
      ...gopArgs,
      "-movflags",
      "frag_keyframe+empty_moov+default_base_moof+omit_tfhd_offset",
      outputPath,
    ];
  }

  // How long to wait for ffmpeg to exit gracefully before giving up and hard-killing it.
  const GRACEFUL_STOP_TIMEOUT_MS = 5000;

  // Stop whatever is currently recording. Safe to call with nothing running. Resolves once
  // the process has actually exited (or the timeout fallback fired), so a caller that needs
  // the device free again -- see startRecording()'s cut-short path -- can wait on it.
  //
  // Asks nicely first (writes "q" to stdin, the same as pressing it in an interactive
  // ffmpeg session) rather than killing outright: Node's child_process.kill() on Windows has
  // no real SIGTERM equivalent, it maps to TerminateProcess, which cuts ffmpeg off with no
  // chance to close its DirectShow graph. That's not just about the fragmented-MP4 file
  // still being playable (it is, either way) -- reproduced against a real NDI-to-webcam
  // capture (11 Sep 2026) that a couple of hard kills in a row left the *virtual device
  // itself* wedged, hanging the next process that tried to open it for up to 90+ seconds.
  // A graceful "q" avoided that entirely in the same test. The timeout fallback below still
  // hard-kills if ffmpeg doesn't respond -- e.g. it's already wedged from something else --
  // so this can never hang the caller indefinitely.
  function stopRecording(reason) {
    if (!state.proc) return Promise.resolve();
    const proc = state.proc;
    const recordingId = state.recordingId;
    state.proc = null;
    state.recordingId = null;

    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch (_) {
          // Ignore; process may have exited between the timeout firing and this call.
        }
      }, GRACEFUL_STOP_TIMEOUT_MS);
      proc.once("exit", finish);
      proc.once("error", finish);
      try {
        proc.stdin.write("q");
      } catch (_) {
        // stdin may already be closed (process crashed, etc.) -- the timeout above still
        // covers it with a hard kill.
      }
    }).then(() => {
      if (recordingId) {
        updateRecording(recordingId, {
          endedAtMs: Date.now(),
          status: "complete",
          errorMessage: reason && reason !== "finished" && reason !== "cut-short-next-heat" ? reason : undefined,
        });
      }
    });
  }

  // Mark the currently in-progress recording as having had an abort (green -> purple
  // without a checkered in between), without touching the ffmpeg process -- the same
  // continuous file keeps recording through the restart, per the "kept but flagged" design.
  function markAborted() {
    if (!state.recordingId) return;
    updateRecording(state.recordingId, { hadAbort: true });
  }

  // Serializes start/stop calls through one queue: startRecording must finish waiting for a
  // cut-short stop (device released) before spawning the next process, and two calls that
  // land close together (e.g. a rapid double staging edge) must not both try to open the
  // capture device at once. Each call chains onto whatever is already pending rather than
  // running concurrently with it.
  let opQueue = Promise.resolve();
  function serialize(fn) {
    const result = opQueue.then(fn, fn);
    opQueue = result.then(
      () => {},
      () => {}
    );
    return result;
  }

  // Start a new recording for a race. Stops anything already running first (single
  // camera/ffmpeg input -- the caller is expected to have already decided this is the right
  // moment, i.e. the staging edge-trigger in server/index.js) and waits for it to actually
  // release the device before opening it again -- see stopRecording()'s comment for why
  // that wait matters on Windows/dshow specifically.
  function startRecording(context) {
    return serialize(() => startRecordingNow(context));
  }

  async function startRecordingNow({ eventId, sessionId, eventName, roundLabel, heatLabel }) {
    if (!isArmed()) return null;
    if (!state.encoder || state.probeError) {
      state.lastError = state.probeError || "Recording pipeline not ready";
      return null;
    }
    if (state.proc) await stopRecording("cut-short-next-heat");

    const startedAtMs = Date.now();
    const fileName = buildFileName({ startedAtMs, eventName, roundLabel, heatLabel });
    const dir = path.join(resolveMediaRoot(), "race-recordings", String(eventId));
    ensureDir(dir);
    const outputPath = path.join(dir, fileName);

    let record;
    try {
      record = raceStore.createRecording({
        eventId,
        sessionId,
        roundLabel,
        heatLabel,
        startedAtMs,
        fileName,
        filePath: path.relative(resolveMediaRoot(), outputPath),
        status: "recording",
      });
    } catch (error) {
      state.lastError = error.message || "Failed to create recording row";
      return null;
    }

    let args;
    try {
      args = buildRecordingArgs(state.settings, state.encoder, outputPath);
    } catch (error) {
      updateRecording(record.id, { status: "failed", errorMessage: error.message, endedAtMs: Date.now() });
      state.lastError = error.message;
      return null;
    }

    const proc = spawn(state.settings.recordingFfmpegPath, args, { windowsHide: true });
    const logBuffer = createLogBuffer();
    state.proc = proc;
    state.recordingId = record.id;
    state.lastError = null;
    proc.stdout.on("data", (chunk) => logBuffer.append(chunk));
    proc.stderr.on("data", (chunk) => logBuffer.append(chunk));
    proc.on("error", (err) => {
      if (state.proc !== proc) return;
      state.proc = null;
      state.recordingId = null;
      state.lastError = err.message || "ffmpeg recording failed to start";
      updateRecording(record.id, { status: "failed", errorMessage: state.lastError, endedAtMs: Date.now() });
    });
    proc.on("close", (code) => {
      if (state.proc !== proc) return; // already stopped deliberately via stopRecording()
      state.proc = null;
      state.recordingId = null;
      const output = logBuffer.snapshot();
      const tail = output
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .slice(-4)
        .join(" | ");
      state.lastError = tail ? `ffmpeg exited (${code}): ${tail}` : `ffmpeg exited unexpectedly (${code})`;
      updateRecording(record.id, { status: "failed", errorMessage: state.lastError, endedAtMs: Date.now() });
    });

    return record;
  }

  // Whether races are recorded now: recording is on, and the active event has judging.
  function isArmed() {
    return Boolean(state.settings?.recordingEnabled) && state.judgingEvent;
  }

  // Probe ffmpeg for an encoder while armed, and forget it while not. `prev` is the settings
  // before a change, so a new ffmpeg path or encoder probes again.
  async function refreshEncoder(prev) {
    const settings = state.settings;
    if (!isArmed()) {
      state.encoder = null;
      state.probeError = null;
      state.detectedEncoders = [];
      return;
    }
    if (!settings.recordingFfmpegPath || !settings.recordingInputArgs) {
      state.encoder = null;
      state.probeError = "Recording settings are missing ffmpeg path or input args";
      state.detectedEncoders = [];
      return;
    }
    const needsReprobe =
      !prev ||
      prev.recordingFfmpegPath !== settings.recordingFfmpegPath ||
      prev.recordingEncoder !== settings.recordingEncoder;
    if (!state.encoder || needsReprobe) {
      try {
        const probe = await probeFfmpeg(settings.recordingFfmpegPath);
        state.detectedEncoders = probe.encoderList;
        state.encoder = selectEncoder(probe.encoders, settings.recordingEncoder);
        state.probeError = null;
      } catch (error) {
        state.encoder = null;
        state.probeError = error.message || "ffmpeg probe failed";
        state.detectedEncoders = [];
      }
    }
  }

  // Apply recording settings, probing ffmpeg for an encoder if armed. Never starts a
  // recording by itself -- that only happens from the flag-state lifecycle controller.
  async function applySettings(nextSettings = {}) {
    const prev = state.settings;
    state.settings = {
      recordingEnabled: Boolean(nextSettings.recordingEnabled),
      recordingFfmpegPath: String(nextSettings.recordingFfmpegPath || "ffmpeg").trim(),
      recordingInputArgs: String(nextSettings.recordingInputArgs || "").trim(),
      recordingEncoder: String(nextSettings.recordingEncoder || "libx264").trim() || "libx264",
      recordingPostRollSeconds: Number(nextSettings.recordingPostRollSeconds) || 10,
    };
    await refreshEncoder(prev);
  }

  // Tell the service whether the active event has judging on, probing or forgetting the
  // encoder to match. A recording already running is left to finish with its race.
  async function setJudgingEvent(judging) {
    if (Boolean(judging) === state.judgingEvent) return;
    state.judgingEvent = Boolean(judging);
    await refreshEncoder();
  }

  // The recorder's state, for the header and Judging's setup to show as it is:
  //   "recording" -- a race is being recorded (checked first: a race that started before
  //                  recording was switched off, or judging, still runs to its finish);
  //   "no-judging" -- the active event has judging off, so nothing is recorded, whatever
  //                   the settings say; "off" -- recording is switched off;
  //   "error" -- see `error`; "idle" -- waiting for the next race.
  function recorderState() {
    const failed = Boolean(state.probeError || state.lastError);
    if (state.proc) return failed ? "error" : "recording";
    if (!state.judgingEvent) return "no-judging";
    if (!state.settings?.recordingEnabled) return "off";
    return failed ? "error" : "idle";
  }

  // Report recording status for the header indicator and the recording card on Judging's setup.
  // `judgingEvent` is the guard for anything else that would run ffmpeg, like device detection.
  function getStatus() {
    return {
      state: recorderState(),
      judgingEvent: state.judgingEvent,
      currentRecordingId: state.recordingId,
      encoder: state.encoder,
      detectedEncoders: state.detectedEncoders,
      error: state.probeError || state.lastError || null,
    };
  }

  return {
    applySettings,
    setJudgingEvent,
    startRecording,
    stopRecording,
    markAborted,
    getStatus,
  };
};
