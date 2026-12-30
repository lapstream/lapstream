import { Link } from "react-router-dom";
import { useSharedRaceData } from "../raceDataContext";
import useServerNow from "../../hooks/useServerNow";
import { cn } from "@/lib/utils";
import { RaceFrameFileSettings, RaceFrameUrlSettings } from "./RaceFrameSourceSettings";
import MockSourceSettings from "./MockSourceSettings";
import { Button } from "../ui/button";
import SourceBar, { SURFACE, sourceState } from "./SourceBar";
import { ARRIVALS } from "./arrivals";

// One of the two halves under the bar, titled `title`.
function Half({ title, className, children }) {
  return (
    <section aria-label={title} className={cn("min-w-0 px-4 pt-3 pb-5 text-sm", className)}>
      <h2 className="mb-3 font-cond text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

// The settings of the way its races arrive (`settings.source`), locked while it runs or is paused,
// as the server locks them. `status` is the server's /api/status, read for a file not found.
function ArrivalSettings({ settings, edit, save, status }) {
  const { source } = settings;
  const fields = { settings, edit, save, locked: sourceState(settings) !== "stopped" };
  return (
    <Half title="Settings">
      <div className="space-y-4">
        {fields.locked && <p className="text-muted-foreground">Stop it to change these.</p>}
        {source === "mock" && <MockSourceSettings {...fields} />}
        {(source === "race-frame-file" || source === "race-frame-replay") && <RaceFrameFileSettings source={source} status={status} {...fields} />}
        {source === "race-frame-url" && <RaceFrameUrlSettings {...fields} />}
      </div>
    </Half>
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
// while stopped or paused (`state`, SourceBar.jsx).
function Arriving({ arriving, state }) {
  const race = useSharedRaceData();
  const now = useServerNow(race?.serverNow ?? Date.now, Boolean(arriving), 1000);
  const idle = { stopped: "Nothing is read while it's stopped: start it to see what arrives.", paused: "Nothing is read while it's paused." }[state];
  return (
    <Half title="What's arriving" className="border-t border-secondary lg:border-t-0 lg:border-l">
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
    </Half>
  );
}

// The Timing page under another timing system (docs/design/timing-page.md, 23), one surface: the bar, with where
// its races arrive from and Change how races arrive (`onChange`) once stopped; then, side by side, its settings and
// what's arriving. `status` is the server's /api/status.
export default function OtherSystemView({ settings, edit, save, status, onChange }) {
  const arrival = ARRIVALS.find((way) => way.source === settings.source);
  const state = sourceState(settings);
  return (
    <div className={SURFACE}>
      <SourceBar title="Another timing system" settings={settings} save={save}>
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm text-muted-foreground">
          Its races arrive as {arrival.arrive}
          {state === "stopped" ? (
            <Button size="sm" onClick={onChange}>
              Change how races arrive
            </Button>
          ) : (
            <span className="text-[13px] text-faint-foreground">Stop it to change how races arrive</span>
          )}
        </p>
      </SourceBar>
      <div className="grid lg:grid-cols-2">
        <ArrivalSettings settings={settings} edit={edit} save={save} status={status} />
        <Arriving arriving={status?.adapter?.arriving ?? null} state={state} />
      </div>
    </div>
  );
}
