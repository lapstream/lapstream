const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const DEVICE_TIMEOUT_MS = 10000;

// Run ffmpeg and capture combined output, even when the command exits non-zero.
function runFfmpegCapture(ffmpegPath, args, timeoutMs = DEVICE_TIMEOUT_MS) {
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
      resolve({ output, code });
    });
  });
}

// Wrap an input value with quotes when it contains whitespace.
function quoteIfNeeded(value) {
  if (!value) return value;
  if (!/\s/.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

// Build a standard device entry with input args for UI defaults.
function buildDeviceEntry({ id, label, format, input }) {
  return {
    id,
    label,
    format,
    input,
    inputArgs: `-f ${format} -i ${quoteIfNeeded(input)}`,
  };
}

// Parse DirectShow output into a list of video devices. Handles two output shapes:
//   - older ffmpeg: devices grouped under "DirectShow video devices" / "...audio devices"
//     section headers, with no per-line marker.
//   - ffmpeg 7+ (confirmed against 9.0.1, 11 Sep 2026): headers are gone entirely; every
//     device line is tagged inline instead, e.g. `"NDI Webcam Video 1" (video)`. Without
//     handling this, `inVideo` never turns on and every device -- NDI-bridged or
//     otherwise -- silently disappears from the list, which is exactly what happened
//     testing this against a real NDI-to-webcam capture: ffmpeg itself saw the device
//     fine (`-list_devices`), but this parser returned none.
function parseDshowDevices(output) {
  const devices = [];
  let inVideo = false;
  let current = null;
  output.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed.includes("DirectShow video devices")) {
      inVideo = true;
      current = null;
      return;
    }
    if (trimmed.includes("DirectShow audio devices")) {
      inVideo = false;
      current = null;
      return;
    }

    const altMatch = trimmed.match(/Alternative name\s+"([^"]+)"/);
    if (altMatch && current) {
      current.alt = altMatch[1];
      return;
    }

    const taggedMatch = trimmed.match(/"([^"]+)"\s+\((video|audio)\)/);
    if (taggedMatch) {
      inVideo = taggedMatch[2] === "video";
      current = { label: taggedMatch[1], alt: null };
      if (inVideo) devices.push(current);
      return;
    }

    if (!inVideo) return;
    const nameMatch = trimmed.match(/"([^"]+)"/);
    if (nameMatch) {
      current = { label: nameMatch[1], alt: null };
      devices.push(current);
    }
  });

  const seen = new Set();
  return devices
    .map((device) => {
      const entryId = device.alt || device.label;
      return buildDeviceEntry({
        id: entryId,
        label: device.label,
        format: "dshow",
        input: `video=${device.label}`,
      });
    })
    .filter((entry) => {
      if (seen.has(entry.id)) return false;
      seen.add(entry.id);
      return true;
    });
}

// Parse AVFoundation output into a list of video devices.
function parseAvfoundationDevices(output) {
  const devices = [];
  let inVideo = false;
  output.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed.includes("AVFoundation video devices")) {
      inVideo = true;
      return;
    }
    if (trimmed.includes("AVFoundation audio devices")) {
      inVideo = false;
      return;
    }
    if (!inVideo) return;

    const match = trimmed.match(/\[(\d+)\]\s+(.+)$/);
    if (!match) return;
    const id = match[1];
    const label = match[2].trim();
    devices.push(
      buildDeviceEntry({
        id,
        label,
        format: "avfoundation",
        input: `${id}:none`,
      })
    );
  });
  return devices;
}

// Enumerate V4L2 devices from /dev and /sys on Linux.
function listV4l2Devices() {
  const devRoot = "/dev";
  if (!fs.existsSync(devRoot)) return [];
  const names = fs.readdirSync(devRoot).filter((name) => name.startsWith("video"));
  return names.map((name) => {
    const devPath = path.join(devRoot, name);
    let label = name;
    const sysName = path.join("/sys/class/video4linux", name, "name");
    try {
      if (fs.existsSync(sysName)) {
        const raw = fs.readFileSync(sysName, "utf8").trim();
        if (raw) label = raw;
      }
    } catch (_) {
      // Ignore sysfs read failures; fallback to the device node name.
    }
    return buildDeviceEntry({ id: devPath, label, format: "v4l2", input: devPath });
  });
}

// Detect video capture devices via ffmpeg or OS-specific paths.
async function detectFfmpegDevices(ffmpegPath) {
  const platform = process.platform;
  const resolvedPath = String(ffmpegPath || "ffmpeg").trim() || "ffmpeg";
  if (platform === "win32") {
    const { output } = await runFfmpegCapture(resolvedPath, [
      "-hide_banner",
      "-list_devices",
      "true",
      "-f",
      "dshow",
      "-i",
      "dummy",
    ]);
    const devices = parseDshowDevices(output);
    return {
      platform,
      devices,
      warning: devices.length ? null : "No DirectShow video devices detected.",
    };
  }
  if (platform === "darwin") {
    const { output } = await runFfmpegCapture(resolvedPath, [
      "-hide_banner",
      "-f",
      "avfoundation",
      "-list_devices",
      "true",
      "-i",
      "",
    ]);
    const devices = parseAvfoundationDevices(output);
    return {
      platform,
      devices,
      warning: devices.length ? null : "No AVFoundation video devices detected.",
    };
  }
  if (platform === "linux") {
    const devices = listV4l2Devices();
    return {
      platform,
      devices,
      warning: devices.length ? null : "No V4L2 devices found under /dev/video*.",
    };
  }
  return {
    platform,
    devices: [],
    warning: `Video device detection is not supported on ${platform}.`,
  };
}

module.exports = {
  detectFfmpegDevices,
  parseDshowDevices,
};
