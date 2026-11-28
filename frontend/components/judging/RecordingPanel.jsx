import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { Button } from "../ui/button";
import { ExperimentalTag } from "../ui/experimental-tag";
import { inputClass, textareaClass } from "../ui/input";
import { applyDeviceToInputArgs, matchClipDeviceId } from "./ffmpegInputArgs";
import normalizePath from "@/lib/normalizePath";
import { api } from "@/lib/api";

const QUIET_BADGE = { tone: "bg-muted text-muted-foreground", dot: "bg-faint-foreground" };

// How each recorder state the server reports is shown.
const BADGES = {
  "no-judging": { ...QUIET_BADGE, label: "No judging" },
  off: { ...QUIET_BADGE, label: "Recording off" },
  error: { tone: "bg-destructive/10 text-destructive", dot: "bg-destructive", label: "Error" },
  recording: { tone: "bg-ok/10 text-ok", dot: "animate-pulse bg-ok", label: "Recording" },
  idle: { ...QUIET_BADGE, label: "Idle" },
};

// Small live indicator for the recording pipeline's actual ffmpeg state -- not just
// whether the setting is turned on -- so a crashed/disconnected capture is obvious without
// digging into logs. Sourced from GET /api/status's `recording` block
// (recordingService.getStatus() in server/services/raceRecording.js).
function RecordingStatusBadge({ status }) {
  const { tone, dot, label } = BADGES[status?.state] || BADGES.off;
  return (
    <span
      title={status?.state === "error" ? status.error : undefined}
      className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs ${tone}`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

// Race recording: whether races are recorded, the capture device and ffmpeg settings, and the
// pipeline's live state from `status` (the server's /api/status).
export default function RecordingPanel({ settings, edit, save, status }) {
  const { recordingEnabled, recordingFfmpegPath, recordingInputArgs, recordingEncoder, recordingPostRollSeconds } =
    settings;
  const recordingStatus = status?.recording || null;
  const detectedClipEncoders = Array.isArray(recordingStatus?.detectedEncoders)
    ? recordingStatus.detectedEncoders
    : [];

  return (
    <Card className="mb-2">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Race Recording</CardTitle>
            <ExperimentalTag />
          </div>
          <RecordingStatusBadge status={recordingStatus} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="space-y-1">
          <label className="flex items-center gap-3 font-medium">
            <input
              type="checkbox"
              checked={recordingEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                edit("recordingEnabled", next);
                save({ recordingEnabled: next });
              }}
              className="h-4 w-4 accent-primary"
            />
            <span>Enable race recording</span>
          </label>
          <p className="text-xs text-faint-foreground">
            Requires ffmpeg and a capture input configured below. Recording starts automatically
            when a race goes to the grid and stops shortly after it finishes -- see the
            post-roll setting below. Races are only recorded at events with judging on.
          </p>
        </div>
        {recordingEnabled && recordingStatus && !recordingStatus.judgingEvent && (
          <p className="text-xs text-warn">
            The active event has judging off, so no races are recorded and ffmpeg is not run.
            Set judging on a race group on the Format page to record.
          </p>
        )}
        {recordingEnabled && (
          <>
            {/* Detecting devices runs ffmpeg, so it is only offered at a judging event. */}
            {recordingStatus?.judgingEvent && (
              <CaptureDevicePicker
                ffmpegPath={recordingFfmpegPath}
                inputArgs={recordingInputArgs}
                edit={edit}
                save={save}
              />
            )}
            <div className="space-y-1">
              <label htmlFor="recording-ffmpeg-path" className="font-medium">ffmpeg path</label>
              <input
                id="recording-ffmpeg-path"
                type="text"
                value={recordingFfmpegPath}
                onChange={(e) => edit("recordingFfmpegPath", e.target.value)}
                onBlur={() => {
                  const cleaned = normalizePath(recordingFfmpegPath);
                  if (cleaned !== recordingFfmpegPath) edit("recordingFfmpegPath", cleaned);
                  save({ recordingFfmpegPath: cleaned });
                }}
                placeholder="ffmpeg or C:/path/to/ffmpeg.exe"
                className={inputClass}
              />
              <p className="text-xs text-faint-foreground">Use a full path or just &quot;ffmpeg&quot; when it is on PATH.</p>
            </div>
            <div className="space-y-1">
              <label htmlFor="recording-input-args" className="font-medium">ffmpeg input args</label>
              <textarea
                id="recording-input-args"
                rows={3}
                value={recordingInputArgs}
                onChange={(e) => edit("recordingInputArgs", e.target.value)}
                onBlur={() => {
                  const cleaned = recordingInputArgs.trim();
                  if (cleaned !== recordingInputArgs) edit("recordingInputArgs", cleaned);
                  save({ recordingInputArgs: cleaned });
                }}
                placeholder="-f dshow -video_size 1920x1080 -framerate 60 -i video=&quot;NDI Webcam Input&quot;"
                className={textareaClass}
              />
              <p className="text-xs text-faint-foreground">Include -i and any capture options needed for your device.</p>
            </div>
            <div className="space-y-1">
              <label htmlFor="recording-encoder" className="font-medium">Video encoder</label>
              <select
                id="recording-encoder"
                value={recordingEncoder}
                onChange={(e) => {
                  const next = e.target.value;
                  edit("recordingEncoder", next);
                  save({ recordingEncoder: next });
                }}
                className={inputClass}
              >
                <option value="libx264">libx264 (software)</option>
                <option value="h264_amf">h264_amf (AMD)</option>
                <option value="h264_nvenc">h264_nvenc (NVIDIA)</option>
                <option value="h264_qsv">h264_qsv (Intel)</option>
                <option value="h264_videotoolbox">h264_videotoolbox (Apple)</option>
                <option value="auto">auto (best available)</option>
              </select>
              <p className="text-xs text-faint-foreground">
                Detected encoders: {detectedClipEncoders.length ? detectedClipEncoders.join(", ") : "none"}
              </p>
            </div>
            <div className="space-y-1 max-w-xs">
              <label htmlFor="recording-post-roll" className="font-medium">Post-roll (seconds)</label>
              <input
                id="recording-post-roll"
                type="number"
                min={0}
                max={60}
                value={recordingPostRollSeconds}
                onChange={(e) => edit("recordingPostRollSeconds", Number(e.target.value) || 0)}
                onBlur={() => save({ recordingPostRollSeconds })}
                className={inputClass}
              />
              <p className="text-xs text-faint-foreground">
                How long to keep recording after the checkered flag. Recording starts as soon as
                a race goes to the grid, so no separate pre-roll setting is needed.
              </p>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// Picks the capture device from those ffmpeg detects, writing it into the input args. Only on
// screen while recording is on, so it detects on appearing and forgets the list on going.
function CaptureDevicePicker({ ffmpegPath, inputArgs, edit, save }) {
  const [clipDevices, setClipDevices] = useState([]);
  const [clipDeviceLoading, setClipDeviceLoading] = useState(false);
  const [clipDeviceError, setClipDeviceError] = useState("");
  const [clipDeviceWarning, setClipDeviceWarning] = useState("");
  const selectedClipDeviceId = useMemo(() => matchClipDeviceId(inputArgs, clipDevices), [inputArgs, clipDevices]);

  // Request ffmpeg device detection for the current recording capture path.
  const fetchClipDevices = async () => {
    const cleanedPath = normalizePath(ffmpegPath);
    setClipDeviceLoading(true);
    setClipDeviceError("");
    setClipDeviceWarning("");
    try {
      const payload = (await api.post("/api/ffmpeg/devices", { ffmpegPath: cleanedPath })) || {};
      const devices = Array.isArray(payload.devices) ? payload.devices : [];
      setClipDevices(devices);
      setClipDeviceWarning(payload.warning || "");
    } catch (err) {
      setClipDevices([]);
      setClipDeviceError(err.message);
    } finally {
      setClipDeviceLoading(false);
    }
  };

  // Once per appearance, guarded by a ref: detection spawns ffmpeg on the server, and StrictMode
  // mounts this twice in development, which would spawn it twice.
  const detected = useRef(false);
  useEffect(() => {
    if (detected.current) return;
    detected.current = true;
    fetchClipDevices();
  }, []);

  return (
    <div className="space-y-1">
      <label htmlFor="recording-video-source" className="font-medium">Video source</label>
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <select
          id="recording-video-source"
          value={selectedClipDeviceId || ""}
          onChange={(e) => {
            const deviceId = e.target.value;
            const device = clipDevices.find((entry) => entry.id === deviceId);
            if (!device) return;
            const nextArgs = applyDeviceToInputArgs(inputArgs, device);
            edit("recordingInputArgs", nextArgs);
            save({ recordingInputArgs: nextArgs });
          }}
          className={inputClass}
        >
          <option value="">Select a video device</option>
          {clipDevices.map((device) => (
            <option key={`${device.id}-${device.label}`} value={device.id}>
              {device.label}
            </option>
          ))}
        </select>
        <Button onClick={fetchClipDevices} disabled={clipDeviceLoading}>
          Refresh
        </Button>
      </div>
      <p className="text-xs text-faint-foreground">
        Choose a detected device to prefill ffmpeg input args, then adjust as needed. For
        an NDI source, point this at the virtual webcam device created by an NDI-to-webcam
        bridge.
      </p>
      {clipDeviceLoading && <p className="text-xs text-faint-foreground">Detecting devices...</p>}
      {clipDeviceError && <p className="text-xs text-destructive">{clipDeviceError}</p>}
      {!clipDeviceLoading && !clipDeviceError && clipDeviceWarning && (
        <p className="text-xs text-faint-foreground">{clipDeviceWarning}</p>
      )}
      {!clipDeviceLoading && !clipDeviceError && !clipDeviceWarning && clipDevices.length === 0 && (
        <p className="text-xs text-faint-foreground">No devices detected. Check ffmpeg path and refresh.</p>
      )}
    </div>
  );
}
