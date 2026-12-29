"use strict";

const { splitArgs } = require("../shared/splitArgs.mjs");

// The ffmpeg options that describe the recording's capture device, which an admin types on Judging's setup.
// ffmpeg itself can read, write and overwrite any file, so a web page may only describe a device
// (docs/design/judging-system.md, "What a web page may tell ffmpeg").

const FORMATS = ["dshow", "avfoundation", "v4l2"];
// Each takes one value, and none names a file. `-video_device_load` and its like do, so stay out.
const OPTIONS = ["-f", "-i", "-video_size", "-s", "-framerate", "-r", "-pixel_format", "-input_format", "-vcodec", "-c:v", "-rtbufsize", "-thread_queue_size", "-video_device_number"];

// Throws, saying why, unless `value` only describes a capture device, or is empty. The device comes last:
// ffmpeg takes anything after it as being about what it writes.
function checkCaptureArgs(value) {
  if (typeof value !== "string") throw new Error("The ffmpeg input args must be text");
  const args = splitArgs(value);
  if (!args.length) return;
  const names = args.filter((_, idx) => idx % 2 === 0);
  const unknown = names.find((name) => !OPTIONS.includes(name));
  if (unknown) throw new Error(`The ffmpeg input args can't have "${unknown}" here: only options that describe the capture device`);
  if (args.length % 2) throw new Error(`"${args.at(-1)}" in the ffmpeg input args needs a value`);
  if (names.indexOf("-i") !== names.length - 1) throw new Error("The ffmpeg input args must end with -i and the capture device");
  const formats = args.filter((_, idx) => args[idx - 1] === "-f" && idx % 2);
  if (!formats.length || formats.some((format) => !FORMATS.includes(format))) throw new Error(`The ffmpeg input args need -f with a capture format: ${FORMATS.join(", ")}`);
}

module.exports = { checkCaptureArgs };
