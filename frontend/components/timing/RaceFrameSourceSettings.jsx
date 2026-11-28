import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import normalizePath from "@/lib/normalizePath";

// The race-frame sources read from a local file: a race frame, the JSON another timing system (or
// a bridge written for one) keeps up to date, re-read on an interval; and a replay, an NDJSON file
// of them played a line at a time. The frame's shape is in docs/normalized-schema.md, "Sources and
// the race frame".
const FILE_SOURCES = {
  "race-frame-file": {
    pathKey: "raceFramePath",
    pathLabel: "Race frame file",
    placeholder: "e.g. C:/timing/race-frame.json",
    pollKey: "raceFramePollMs",
    pollLabel: "Refresh interval (ms)",
    pollHelp: "How often the file is read for changes.",
    missing: "Give the race frame file's path.",
  },
  "race-frame-replay": {
    pathKey: "replayPath",
    pathLabel: "Replay file (NDJSON)",
    placeholder: "e.g. C:/timing/club-night.ndjson",
    pollKey: "replayPollMs",
    pollLabel: "Replay interval (ms)",
    pollHelp: "How often the next line is played.",
    missing: "Give the replay file's path.",
  },
};

// A race-frame source read from a local file (`source` is a key of FILE_SOURCES): the file's path
// and how often it is read. `status` is the server's /api/status, read for a file-not-found error.
export function RaceFrameFileSettings({ source, settings, edit, save, locked, status }) {
  const { pathKey, pathLabel, placeholder, pollKey, pollLabel, pollHelp, missing } = FILE_SOURCES[source];
  const path = settings[pathKey];
  const pollMs = settings[pollKey];
  return (
    <div className="space-y-1">
      <label htmlFor="race-frame-path" className="font-medium">{pathLabel}</label>
      <input
        id="race-frame-path"
        type="text"
        value={path}
        onChange={(e) => edit(pathKey, e.target.value)}
        onBlur={() => {
          const cleaned = normalizePath(path);
          if (cleaned !== path) edit(pathKey, cleaned);
          save({ [pathKey]: cleaned });
        }}
        placeholder={placeholder}
        disabled={locked}
        className={inputClass}
      />
      <p className="text-xs text-faint-foreground">
        Tip: in Explorer, Shift+Right-click the file and choose "Copy as path".
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
        <div className="space-y-1">
          <label htmlFor="race-frame-poll" className="font-medium">{pollLabel}</label>
          <input
            id="race-frame-poll"
            type="number"
            min={250}
            max={10000}
            step={50}
            value={pollMs}
            onChange={(e) => edit(pollKey, Number(e.target.value) || 0)}
            onBlur={() => save({ [pollKey]: pollMs })}
            disabled={locked}
            className={inputClass}
          />
          <p className="text-xs text-faint-foreground">{pollHelp}</p>
        </div>
      </div>
      {!path && <p className="text-xs text-destructive">{missing}</p>}
      {status?.adapter?.status?.lastError?.includes("ENOENT") && (
        <p className="text-xs text-destructive">File not found. Update the path and try again.</p>
      )}
    </div>
  );
}

// A race frame served over HTTP: the URL, saved by its own button, and how often it is polled.
export function RaceFrameUrlSettings({ settings, edit, save, locked }) {
  const { raceFrameUrl, raceFrameUrlPollMs } = settings;
  return (
    <div className="space-y-1">
      <label htmlFor="race-frame-url" className="font-medium">Race frame URL</label>
      <div className="flex gap-2">
        <input
          id="race-frame-url"
          type="text"
          value={raceFrameUrl}
          onChange={(e) => edit("raceFrameUrl", e.target.value)}
          placeholder="e.g. http://192.168.1.20:8080/race-frame.json"
          disabled={locked}
          className={`${inputClass} flex-1`}
        />
        <Button onClick={() => save({ raceFrameUrl })} disabled={locked}>
          Save
        </Button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
        <div className="space-y-1">
          <label htmlFor="race-frame-url-poll" className="font-medium">Refresh interval (ms)</label>
          <input
            id="race-frame-url-poll"
            type="number"
            min={250}
            max={10000}
            step={50}
            value={raceFrameUrlPollMs}
            onChange={(e) => edit("raceFrameUrlPollMs", Number(e.target.value) || 0)}
            onBlur={() => save({ raceFrameUrlPollMs })}
            disabled={locked}
            className={inputClass}
          />
          <p className="text-xs text-faint-foreground">How often the URL is polled for changes.</p>
        </div>
      </div>
      {!raceFrameUrl && <p className="text-xs text-destructive">Give the race frame&apos;s URL.</p>}
    </div>
  );
}
