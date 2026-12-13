import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { RaceFrameFileSettings, RaceFrameUrlSettings } from "./RaceFrameSourceSettings";
import MockSourceSettings from "./MockSourceSettings";
import SourceHeading, { sourceState } from "./SourceHeading";
import { LineIcon } from "./TimingSteps";
import { ARRIVALS } from "./arrivals";

// The settings of the way its races arrive (`settings.source`), locked while it runs or is paused,
// as the server locks them. `status` is the server's /api/status, read for a file not found.
function ArrivalSettings({ settings, edit, save, status }) {
  const { source } = settings;
  const fields = { settings, edit, save, locked: sourceState(settings) !== "stopped" };
  return (
    <Card className="mb-2">
      <CardHeader>
        <CardTitle>Settings</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {fields.locked && <p className="text-muted-foreground">Stop it to change these.</p>}
        {source === "mock" && <MockSourceSettings {...fields} />}
        {(source === "race-frame-file" || source === "race-frame-replay") && <RaceFrameFileSettings source={source} status={status} {...fields} />}
        {source === "race-frame-url" && <RaceFrameUrlSettings {...fields} />}
      </CardContent>
    </Card>
  );
}

// The Timing page under another timing system (docs/ideas/timing-page.md, 23): no strip, as it is
// one source with nothing to add. A heading naming the path and where its races arrive from, with
// Change how races arrive (`onChange`) once stopped, its state and buttons; then its settings.
export default function OtherSystemView({ settings, edit, save, status, onChange }) {
  const arrival = ARRIVALS.find((way) => way.source === settings.source);
  const locked = sourceState(settings) !== "stopped";
  const icon = (
    <span className="flex size-[52px] flex-none items-center justify-center rounded-[10px] bg-muted text-link">
      <LineIcon d={arrival.icon} />
    </span>
  );
  return (
    <>
      <SourceHeading icon={icon} title="Another timing system" tag="It runs the races, and Lapstream follows" settings={settings} save={save}>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
          Its races arrive as {arrival.arrive}
          <span aria-hidden="true">·</span>
          {locked ? (
            <span className="text-faint-foreground">Change how races arrive: stop it first</span>
          ) : (
            <button type="button" onClick={onChange} className="text-link underline-offset-2 hover:underline">
              Change how races arrive
            </button>
          )}
        </p>
      </SourceHeading>
      <ArrivalSettings settings={settings} edit={edit} save={save} status={status} />
    </>
  );
}
