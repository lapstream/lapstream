import { Link } from "react-router-dom";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { useSharedRaceData } from "../raceDataContext";
import useServerNow from "../../hooks/useServerNow";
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
    <Card>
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

// How long `ms` is, in words: "4 s", "12 min", "2 h 5 min".
function agoText(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// The race in the last frame as the timing system names it, and its state.
function raceText(race) {
  if (!race) return "None: the timing system is on no race";
  const name = race.label ?? (race.round !== null ? `Round ${race.round}, heat ${race.heat ?? "?"}` : "A race with no name");
  return `${name}, ${race.state}`;
}

// The race's pilots matched to the roster, and those not, with where to match them.
function PilotsLine({ pilots }) {
  if (!pilots) return "–";
  return (
    <>
      {pilots.matched} of {pilots.count} matched to the roster
      {pilots.unmatched.length > 0 && (
        <span className="block text-warn">
          Not matched: {pilots.unmatched.join(", ")}.{" "}
          <Link to="/roster/aliases" className="text-link underline underline-offset-2 hover:text-foreground">
            Match them on the Aliases page
          </Link>
        </span>
      )}
    </>
  );
}

// What was refused and why, newest first, at `now`.
function RefusedLine({ refused, now }) {
  if (!refused.length) return "Nothing";
  return (
    <ul className="space-y-1">
      {refused.map(({ why, lastAtMs, times }) => (
        <li key={why} className="text-destructive">
          {why}{" "}
          <span className="text-faint-foreground">
            ({times === 1 ? "" : `${times} times, last `}
            {agoText(now - lastAtMs)} ago)
          </span>
        </li>
      ))}
    </ul>
  );
}

// What's arriving from the timing system (docs/design/timing-page.md, 23), as the server's status
// has it (`arriving`, server/services/adapters/arrivals.js): the last frame and how long ago, the
// race in it, its pilots matched to the roster, and what was refused and why. Nothing is read
// while stopped or paused (`state`, SourceHeading.jsx).
function Arriving({ arriving, state }) {
  const race = useSharedRaceData();
  const now = useServerNow(race?.serverNow ?? Date.now, Boolean(arriving), 1000);
  const idle = { stopped: "Nothing is read while it's stopped: start it to see what arrives.", paused: "Nothing is read while it's paused." }[state];
  return (
    <Card>
      <CardHeader>
        <CardTitle>What&apos;s arriving</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {!arriving ? (
          <p className="text-muted-foreground">{idle ?? "Reading…"}</p>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2.5">
            <dt className="text-faint-foreground">Last frame</dt>
            <dd>{arriving.lastFrameAtMs === null ? "None yet" : `${agoText(now - arriving.lastFrameAtMs)} ago`}</dd>
            <dt className="text-faint-foreground">Its race</dt>
            <dd>{raceText(arriving.race)}</dd>
            <dt className="text-faint-foreground">Pilots</dt>
            <dd>
              <PilotsLine pilots={arriving.pilots} />
            </dd>
            <dt className="text-faint-foreground">Refused</dt>
            <dd>
              <RefusedLine refused={arriving.refused} now={now} />
            </dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

// The Timing page under another timing system (docs/design/timing-page.md, 23): no strip, as it is
// one source with nothing to add. A heading naming the path and where its races arrive from, with
// Change how races arrive (`onChange`) once stopped, its state and buttons; then, side by side, its
// settings and what's arriving. `status` is the server's /api/status.
export default function OtherSystemView({ settings, edit, save, status, onChange }) {
  const arrival = ARRIVALS.find((way) => way.source === settings.source);
  const state = sourceState(settings);
  const locked = state !== "stopped";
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
      <div className="mb-2 grid items-start gap-2 lg:grid-cols-2">
        <ArrivalSettings settings={settings} edit={edit} save={save} status={status} />
        <Arriving arriving={status?.adapter?.arriving ?? null} state={state} />
      </div>
    </>
  );
}
