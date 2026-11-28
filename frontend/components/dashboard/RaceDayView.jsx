import { boardLabel, buildDrivers, buildFastestLap, buildFastestLaps } from "../overlays/eventBoardData";
import DashCard from "./DashCard";
import PilotAvatar from "./PilotAvatar";
import { NeedsAttention, PageLink, ReadyStrip } from "./Readiness";
import RunningOrder from "./RunningOrder";
import { pilotDisplayName } from "@/lib/pilotName";
import { formatClock } from "@/lib/timeUtils";

// How many of the board's pilots, and of the latest commentary lines, the Dashboard shows.
const STANDINGS_SHOWN = 6;
const LINES_SHOWN = 3;

// The first three places' colours on a board: gold, silver and bronze.
const PODIUM = { 1: "text-selected", 2: "text-silver", 3: "text-bronze" };

// A callsign, falling back to the full name, as the overlays' nickname mode shows it.
const callsign = (pilot) => pilotDisplayName(pilot, "nickname");

// One figure of the day: its label, the figure large, and a line under it.
function Figure({ label, children, under, tone = "" }) {
  return (
    <div className="rounded-lg bg-card px-6 py-5">
      <div className="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</div>
      <div className={`mt-2 font-cond text-5xl font-bold leading-none tabular-nums ${tone}`}>{children}</div>
      <div className="mt-2.5 min-h-6 text-base text-muted-foreground">{under}</div>
    </div>
  );
}

// Where the running order goes next, as "Next: Qualifying, Round 3", or that every race has run.
function nextInOrder(sessions) {
  for (const session of sessions) {
    const row = session.rows.find((r) => r.races.some((race) => race.state === "next"));
    if (row) return `Next: ${session.name}, ${row.label}`;
  }
  return sessions.every((s) => s.state === "done") ? "Every race has run" : "";
}

// The day's figures: races run, the event's fastest lap and best window with who set them, and
// laps flown. The records are the feed's, named as the overlays name them.
function Figures({ progress, normalized }) {
  const lap = buildFastestLap(normalized);
  const window = buildFastestLaps(normalized);
  return (
    <div className="mb-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2">
      <Figure label="Races run" under={nextInOrder(progress.sessions)}>
        {progress.racesRun}
      </Figure>
      <Figure label="Fastest lap" tone="font-mono text-fastest" under={lap ? `${callsign(lap)}${lap.lapNumber ? ` · lap ${lap.lapNumber}` : ""}` : "No lap timed yet"}>
        {lap ? lap.display : "–"}
      </Figure>
      <Figure label={window ? `Best ${window.count} consecutive` : "Best consecutive"} tone="font-mono" under={window ? callsign(window) : "No window flown yet"}>
        {window ? window.display : "–"}
      </Figure>
      <Figure label="Laps flown" under="Every pilot, every race">
        {progress.lapsFlown}
      </Figure>
    </div>
  );
}

// The board the race in progress counts towards, its top pilots with their figure and gap to the
// leader; nothing while no race counts towards one.
function Standings({ normalized }) {
  const board = normalized?.derived?.liveBoard;
  const rows = board ? buildDrivers(board, normalized).slice(0, STANDINGS_SHOWN) : [];
  if (!rows.length) return null;
  return (
    <DashCard title={board.title || "Standings"}>
      <table className="w-full tabular-nums">
        <thead>
          <tr className="text-left text-[13px] text-faint-foreground">
            <th className="w-10 pb-2 font-normal">#</th>
            <th className="pb-2 font-normal">Pilot</th>
            <th className="pb-2 text-right font-normal">{boardLabel(board) || "Figure"}</th>
            <th className="pb-2 text-right font-normal">Behind</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.pilotId}>
              <td className={`py-1.5 font-cond text-2xl font-bold ${PODIUM[row.position] || ""}`}>{row.position}</td>
              <td className="py-1.5">
                <span className="flex items-center gap-3">
                  <PilotAvatar pilot={row} size={34} />
                  <span className="font-medium">{callsign(row)}</span>
                </span>
              </td>
              <td className="py-1.5 text-right font-mono">{row.scoreTimeDisplay}</td>
              <td className="py-1.5 text-right font-mono text-muted-foreground">{row.leaderGapDisplay}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </DashCard>
  );
}

// The race the running order runs next (`derived.nextHeat`) and its pilots; once every session is
// done (`finished`), that the running order is.
function UpNext({ normalized, ownTiming, finished }) {
  const next = normalized?.derived?.nextHeat;
  return (
    <DashCard title={next ? `Up next · ${next.label}` : "Up next"} aside={ownTiming && <PageLink page="race-control" className="ml-auto" />}>
      {next ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2">
          {next.pilots.map((pilot) => (
            <li key={pilot.id} className="flex items-center gap-3 rounded-md bg-muted px-3 py-2.5">
              <PilotAvatar pilot={pilot} size={40} />
              <span className="truncate font-medium">{callsign(pilot)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">{finished ? "Every race in the running order has run." : "Nothing in the running order is ready to race next."}</p>
      )}
    </DashCard>
  );
}

// The commentary's latest lines, newest first, and whether a voice is listening.
function JustSaid({ normalized }) {
  const lines = (normalized?.derived?.commentary?.lines || []).slice(0, LINES_SHOWN);
  const listening = normalized?.derived?.speech?.listening || 0;
  const aside = (
    <>
      <span className={`text-sm ${listening ? "text-ok" : "text-muted-foreground"}`}>{listening ? `${listening} voice${listening === 1 ? "" : "s"} listening` : "No voice listening"}</span>
      <PageLink page="commentary" className="ml-auto" />
    </>
  );
  return (
    <DashCard title="Just said" aside={aside}>
      {lines.length ? (
        <ol className="space-y-2.5">
          {lines.map((line) => (
            <li key={line.id} className="grid grid-cols-[auto_1fr] gap-x-3">
              <span className="pt-0.5 font-mono text-sm text-faint-foreground">{formatClock(line.atMs)}</span>
              <span>{line.text}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-muted-foreground">Nothing said yet at this event.</p>
      )}
    </DashCard>
  );
}

// The Dashboard once a race has run (docs/plans/dashboard-and-navigation.md, "The Dashboard, second
// version"): readiness as one strip, what needs someone, the day's figures, the running order so
// far beside the live board, and the next race beside the latest commentary. `summary` is the
// readiness summary, `progress` the event's progress and `normalized` the feed.
export default function RaceDayView({ summary, progress, normalized, ownTiming }) {
  return (
    <>
      <ReadyStrip summary={summary} />
      <NeedsAttention summary={summary} />
      <Figures progress={progress} normalized={normalized} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,460px),1fr))] gap-x-2">
        <RunningOrder sessions={progress.sessions} title="The day so far" />
        <Standings normalized={normalized} />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,460px),1fr))] gap-x-2">
        <UpNext normalized={normalized} ownTiming={ownTiming} finished={progress.sessions.every((s) => s.state === "done")} />
        <JustSaid normalized={normalized} />
      </div>
    </>
  );
}
