const test = require("node:test");
const assert = require("node:assert");
const { parseDshowDevices } = require("../services/ffmpegDevices");

// Real `ffmpeg -list_devices true -f dshow -i dummy` output, ffmpeg 9.0.1 (Gyan.FFmpeg
// build), captured against a real NDI-to-webcam bridge (11 Sep 2026). This version dropped
// the "DirectShow video devices" / "DirectShow audio devices" section headers older ffmpeg
// printed -- every device line is now tagged inline instead, e.g. `"X" (video)`. The parser
// used to rely entirely on those headers to know which devices were video, so against this
// real output it silently returned none, even though ffmpeg itself saw the devices fine.
const FFMPEG_9_OUTPUT = `
[in#0 @ 00000292b05b0580] "ASUS FHD webcam" (video)
[in#0 @ 00000292b05b0580]   Alternative name "@device_pnp_\\\\?\\usb#vid_13d3&pid_52b8&mi_00#6&2070fbc0&0&0000#{65e8773d-8f56-11d0-a3b9-00a0c9223196}\\global"
[in#0 @ 00000292b05b0580] "NDI Webcam Video 1" (video)
[in#0 @ 00000292b05b0580]   Alternative name "@device_pnp_\\\\?\\root#media#0001#{65e8773d-8f56-11d0-a3b9-00a0c9223196}\\vidsource0"
[in#0 @ 00000292b05b0580] "NDI Webcam Video 2" (video)
[in#0 @ 00000292b05b0580]   Alternative name "@device_pnp_\\\\?\\root#media#0001#{65e8773d-8f56-11d0-a3b9-00a0c9223196}\\vidsource1"
[in#0 @ 00000292b05b0580] "Microphone Array (Intel® Smart Sound Technology for Digital Microphones)" (audio)
[in#0 @ 00000292b05b0580]   Alternative name "@device_cm_{33D9A762-90C8-11D0-BD43-00A0C911CE86}\\wave_{17323C45-D880-4FD8-A20A-0CF1D1B86A79}"
[in#0 @ 00000292b05b0580] "Webcam 1 (NDI Webcam Audio)" (audio)
[in#0 @ 00000292b05b0580]   Alternative name "@device_cm_{33D9A762-90C8-11D0-BD43-00A0C911CE86}\\wave_{4ECC2552-146B-4CC9-A464-184F9F50D019}"
`;

// Older ffmpeg's grouped-header shape, for backward compatibility.
const LEGACY_OUTPUT = `
[dshow @ 000001] DirectShow video devices (some may be both video and audio devices)
[dshow @ 000001]  "USB2.0 Camera"
[dshow @ 000001]    Alternative name "@device_pnp_\\\\?\\usb#vid_0000&pid_0000\\global"
[dshow @ 000001] DirectShow audio devices
[dshow @ 000001]  "Microphone"
`;

test("parseDshowDevices reads ffmpeg 9.x's inline (video)/(audio) tagged output", () => {
  const devices = parseDshowDevices(FFMPEG_9_OUTPUT);
  assert.deepStrictEqual(
    devices.map((d) => d.label),
    ["ASUS FHD webcam", "NDI Webcam Video 1", "NDI Webcam Video 2"],
    "only video-tagged devices should be returned, in order, audio devices excluded"
  );
  const ndi1 = devices.find((d) => d.label === "NDI Webcam Video 1");
  assert.strictEqual(ndi1.format, "dshow");
  assert.strictEqual(ndi1.input, "video=NDI Webcam Video 1");
  assert.ok(ndi1.id.includes("vidsource0"), "id should resolve to the alternative name");
});

test("parseDshowDevices still reads the older header-grouped output", () => {
  const devices = parseDshowDevices(LEGACY_OUTPUT);
  assert.deepStrictEqual(devices.map((d) => d.label), ["USB2.0 Camera"]);
});

test("parseDshowDevices returns nothing usable for blank output", () => {
  assert.deepStrictEqual(parseDshowDevices(""), []);
});
