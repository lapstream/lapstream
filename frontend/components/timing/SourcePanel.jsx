import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { RaceFrameFileSettings, RaceFrameUrlSettings } from "./RaceFrameSourceSettings";
import MockSourceSettings from "./MockSourceSettings";
import RaceControlSourceSettings from "./RaceControlSourceSettings";

// The timing source: which one, its settings, and Start, Pause and Stop. A running or paused
// source locks its settings, as the server does. "none", a fresh install's, is nothing chosen
// and can't start. `status` is the server's /api/status.
export default function SourcePanel({ settings, edit, save, status }) {
  const { source, sourceEnabled, sourcePaused } = settings;
  const locked = sourceEnabled || sourcePaused;
  const fields = { settings, edit, save, locked };

  return (
    <Card className="mb-2">
      <CardHeader>
        <CardTitle>Source</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="space-y-1">
          <label htmlFor="timing-source" className="font-medium">Source</label>
          <select
            id="timing-source"
            value={source}
            onChange={(e) => {
              const next = e.target.value;
              edit("source", next);
              save({ source: next });
            }}
            disabled={locked}
            className={inputClass}
          >
            <option value="none" disabled>Not chosen yet</option>
            <option value="race-control">Race control (our own timing)</option>
            <option value="race-frame-file">Race frames from a file (another timing system)</option>
            <option value="race-frame-url">Race frames from a URL (another timing system)</option>
            <option value="race-frame-replay">Replay a recorded event (NDJSON)</option>
            <option value="rotorhazard" disabled>RotorHazard (coming later)</option>
            <option value="mock">Mock race (demo data)</option>
          </select>
          <p className="text-xs text-faint-foreground">
            {source === "none"
              ? "Choose how the races are timed, then start it."
              : "Select which timing source to use. Start to enable ingest, pause to hold updates, stop to disable."}
          </p>
        </div>

        {source === "mock" && <MockSourceSettings {...fields} />}
        {source === "race-frame-file" && <RaceFrameFileSettings source={source} status={status} {...fields} />}
        {source === "race-frame-url" && <RaceFrameUrlSettings {...fields} />}
        {source === "race-frame-replay" && <RaceFrameFileSettings source={source} status={status} {...fields} />}
        {source === "race-control" && <RaceControlSourceSettings {...fields} />}

        <SourceButtons settings={settings} save={save} />
      </CardContent>
    </Card>
  );
}

// Start while stopped, which waits for a source to be chosen, and race control for its timer; Pause
// or Resume and Stop once started.
function SourceButtons({ settings, save }) {
  const { source, sourceEnabled, sourcePaused } = settings;
  const unchosen = source === "none" || (source === "race-control" && !settings.raceControlTimers.length);
  return (
    <div className="pt-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {!sourceEnabled && (
          <Button
            tone="primary"
            size="lg"
            className="w-full"
            disabled={unchosen}
            onClick={() => save({ sourceEnabled: true, sourcePaused: false })}
          >
            Start Source
          </Button>
        )}
        {sourceEnabled && (
          <>
            {/* Pausing stops race control, losing a race staged or under way. */}
            {(source !== "race-control" || sourcePaused) && (
              <Button
                tone={sourcePaused ? "primary" : "plain"}
                size="lg"
                className="w-full"
                onClick={() => save({ sourcePaused: !sourcePaused, sourceEnabled: true })}
              >
                {sourcePaused ? "Resume Source" : "Pause Source"}
              </Button>
            )}
            <Button
              tone="danger"
              size="lg"
              className="w-full"
              onClick={() => save({ sourceEnabled: false, sourcePaused: false })}
            >
              Stop Source
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
