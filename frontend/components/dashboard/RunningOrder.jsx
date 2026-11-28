import { cn } from "@/lib/utils";
import DashCard from "./DashCard";
import { SESSION_COLOURS } from "./colours";
import { PageLink } from "./Readiness";

// How each state the server gives a race is drawn, and named for a screen reader and the key. A run
// race is filled with its session's colour (SESSION_COLOURS); the key shows it in the first's.
const RACE_LOOKS = {
  run: { look: "", word: "Run" },
  next: { look: "bg-selected", word: "Next" },
  todo: { look: "bg-secondary", word: "To come" },
  maybe: { look: "bg-transparent ring-1 ring-inset ring-accent", word: "Only if needed" },
  skipped: { look: "bg-transparent ring-1 ring-inset ring-warn", word: "Passed over" },
};

// The words a session's state carries beside its name.
const SESSION_WORDS = { done: "Done", now: "On now", todo: null };

// One session: its name by a dot of its `colour`, how it runs, the races run, and a cluster of
// squares per round, named when pointed at. Clusters wrap, so a long qualifying stays a few lines.
function Session({ session, colour }) {
  const word = SESSION_WORDS[session.state];
  return (
    <li className="space-y-2.5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="inline-block h-3 w-3 self-center rounded-full" style={{ backgroundColor: colour }} aria-hidden="true" />
        <span className="font-cond text-lg font-semibold">{session.name}</span>
        {word && <span className={cn("text-sm", session.state === "now" ? "text-selected" : "text-ok")}>{word}</span>}
        <span className="text-sm text-muted-foreground">{session.shape}</span>
        {session.run > 0 && <span className="ml-auto text-sm tabular-nums text-muted-foreground">{session.run} run</span>}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {session.rows.map((row) => (
          <div key={row.label} className="flex gap-1.5" title={row.label} aria-label={`${row.label}: ${row.races.map((race) => `${race.code} ${RACE_LOOKS[race.state].word.toLowerCase()}`).join(", ")}`} role="img">
            {row.races.map((race) => (
              <span key={race.code} className={cn("h-[22px] w-[22px] rounded", RACE_LOOKS[race.state].look)} style={race.state === "run" ? { backgroundColor: colour } : undefined} />
            ))}
          </div>
        ))}
      </div>
    </li>
  );
}

// The event's running order (GET /api/event-progress), a session at a time, with a key to the
// squares. Before the first race it shows the day's shape; once racing, how far it has got. An open
// session has only its rounds so far, and says it runs until stopped: nothing here totals the day.
export default function RunningOrder({ sessions, title }) {
  const shown = Object.entries(RACE_LOOKS).filter(([state]) => sessions.some((s) => s.rows.some((row) => row.races.some((race) => race.state === state))));
  return (
    <DashCard title={title} aside={<PageLink page="format" className="ml-auto" />}>
      {sessions.length ? (
        <>
          <ul className="space-y-5">
            {sessions.map((session, idx) => (
              <Session key={session.name} session={session} colour={SESSION_COLOURS[idx % SESSION_COLOURS.length]} />
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {shown.map(([state, { look, word }]) => (
              <span key={state} className="inline-flex items-center gap-1.5">
                <span className={cn("h-3.5 w-3.5 rounded-[3px]", look)} style={state === "run" ? { backgroundColor: SESSION_COLOURS[0] } : undefined} aria-hidden="true" />
                {word}
              </span>
            ))}
          </div>
        </>
      ) : (
        <p className="text-muted-foreground">No format yet, so there is no running order.</p>
      )}
    </DashCard>
  );
}
