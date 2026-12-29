import { useState } from "react";
import { Link } from "react-router-dom";
import { Lock } from "lucide-react";
import { Button } from "../ui/button";
import { ResultsEditor } from "../HeatResultsPanel";
import { CHECK_LOOK } from "../format/ChecksPanel";
import { MOVABLE, slotLook } from "../format/SlotChip";
import { seconds } from "../format/words";
import Block from "./Block";
import useHeatResults from "./useHeatResults";

// The side panel's blocks for the slot the strip has lit (docs/design/race-control.md, "The
// strip of races"): its races and which one counts, moving it up to run next, the checks about it,
// the counting race's finishing order when another race is shown, and every run of a line-up that
// races more than once. What can be done is sent through `actions` (format/slotActions.js, the
// slot's actions and the running ones).

const raceLink = (heatId) => `/race-control?heat=${heatId}`;

// The slot's races, the counting one first and the rest newest first, as the server lists them:
// each opens its own results, the one shown is marked, and each counts or, unless `locked`, has
// Count this.
function Races({ slot, races, shownHeatId, pilotName, actions, busy, locked }) {
  if (!races.length) return <p className="text-[13px] text-muted-foreground">No race yet.</p>;
  return (
    <ul className="flex flex-col gap-1.5 text-[13px]">
      {races.map((race) => (
        <li key={race.heatId} className="flex items-center gap-2">
          <span className="min-w-0 flex-1">
            <Link to={raceLink(race.heatId)} aria-current={race.heatId === shownHeatId ? "page" : undefined} className="text-link hover:underline aria-[current=page]:font-semibold aria-[current=page]:text-foreground">
              {race.name}
            </Link>
            <span className="text-muted-foreground">
              {" "}
              · {race.typedIn ? "typed in" : "timed"}
              {race.winner ? ` · won by ${pilotName(race.winner)}` : ""}
            </span>
          </span>
          {race.counts ? (
            <span className="text-ok">{race.countsByHand ? "Counts · Picked by hand" : "Counts"}</span>
          ) : (
            !locked && (
              <Button size="sm" disabled={busy} onClick={() => actions.count(slot.id, race.heatId)}>
                Count this
              </Button>
            )
          )}
        </li>
      ))}
    </ul>
  );
}

// What can be done to the race open under the strip, one of the slot's: Move… puts it in another
// slot (`onMove` opens the dialog), Take out makes it a leftover, and Not a race takes it out of
// everything, which can't be done to the race on the timing. Gone with no race of the slot's open.
function RaceActions({ slot, race, live, actions, busy, onMove }) {
  if (!race) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
      <span className="text-muted-foreground">{race.name}:</span>
      <Button size="sm" disabled={busy} onClick={() => onMove({ heatId: race.heatId, name: race.name, from: slot.name })} title="Put it in another slot, if it counted in the wrong one">
        Move…
      </Button>
      <Button size="sm" disabled={busy} onClick={() => actions.takeOut(race.heatId)} title="It stops counting here and counts nowhere, with its corrections, until it is put somewhere">
        Take out
      </Button>
      <Button size="sm" disabled={busy || live} onClick={() => actions.notARace(race.heatId)} title={live ? "Not while it is being run" : "Test laps and the like: kept on record, and nothing lists, scores or learns from it"}>
        Not a race
      </Button>
    </div>
  );
}

// Enter results by hand: a typed-in race in the slot, from a blank sheet with its line-up. For a
// slot whose pilots are all known and that will run, or has.
function EnterResults({ slot, lineup, actions, busy }) {
  const [entering, setEntering] = useState(false);
  const seated = lineup.seats.length > 0 && lineup.seats.every((s) => s.pilotId);
  if (!seated || slot.state === "unused" || slot.state === "not-needed") return null;
  if (!entering) {
    return (
      <Button disabled={busy} onClick={() => setEntering(true)}>
        Enter results by hand
      </Button>
    );
  }
  return (
    <ResultsEditor
      blankFor={lineup.seats.map((s) => s.pilotId)}
      onSave={(body) => actions.enterResults(slot.id, body)}
      note={`Saving makes a typed-in race in ${slot.name}. As the newest race it counts, unless a race is picked by hand.`}
      saveLabel="Save typed-in race"
      onCancel={() => setEntering(false)}
      onSaved={() => setEntering(false)}
    />
  );
}

// Run this next on a race still to run in the active session, so it runs before the running
// order's next; Put it back in order on the race moved up.
function RunNext({ slot, session, actions, busy }) {
  if (session?.pinned === slot.id) {
    return (
      <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
        It was moved up to run next.
        <Button size="sm" disabled={busy} onClick={() => actions.unpin()}>
          Put it back in order
        </Button>
      </p>
    );
  }
  if (!MOVABLE.has(slot.state)) return null;
  if (!session?.active) return <p className="text-[13px] text-muted-foreground">Only races in the active session can be moved up.</p>;
  if (!slot.runnable) return null;
  return (
    <Button tone="primary" disabled={busy} onClick={() => actions.pin(slot.id)}>
      Run this next
    </Button>
  );
}

// A locked line-up whose arriving pilots changed, settled at its race still to run: who is now
// in and out, and Use the new line-up, while no race has run with it, or Keep this one.
function LineupChange({ slot, lineup, pilotName, actions, busy }) {
  const { added, removed } = lineup.conflict;
  return (
    <span className="flex flex-col gap-1.5 pl-6">
      {added.length > 0 && <span>Now in: {added.map(pilotName).join(", ")}.</span>}
      {removed.length > 0 && <span>Now out: {removed.map(pilotName).join(", ")}.</span>}
      {lineup.raced && <span className="text-muted-foreground">Races have run with it, so it stays as it is.</span>}
      <span className="flex flex-wrap gap-1.5">
        {!lineup.raced && (
          <Button size="sm" disabled={busy} onClick={() => actions.useNewLineup(slot)}>
            Use the new line-up
          </Button>
        )}
        <Button size="sm" disabled={busy} onClick={() => actions.keepLineup(slot)}>
          Keep this one
        </Button>
      </span>
    </span>
  );
}

// The checks about the slot, worst first as the server sends them: Dismiss on one whose cause can
// rightly stand, Count it as on a race numbered like another that has run, and the change to the
// slot's locked line-up (`lineup`) with the ways to settle it.
function SlotChecks({ slot, checks, lineup, pilotName, actions, busy }) {
  if (!checks.length) return null;
  return (
    <Block title="Checks">
      <ul className="flex flex-col gap-1.5 text-[13px]">
        {checks.map((check) => {
          const { icon: Icon, colour } = CHECK_LOOK[check.level] || CHECK_LOOK.info;
          return (
            <li key={`${check.code}-${check.heatId ?? ""}`} className="flex flex-col gap-1.5">
              <span className="flex gap-2">
                <Icon size={15} className={`mt-0.5 shrink-0 ${colour}`} aria-label={check.level} />
                <span>{check.text}</span>
              </span>
              {check.code === "conflict" && lineup.conflict && <LineupChange slot={slot} lineup={lineup} pilotName={pilotName} actions={actions} busy={busy} />}
              {(check.countAs || check.subject) && (
                <span className="flex flex-wrap gap-1.5 pl-6">
                  {check.countAs && (
                    <Button size="sm" disabled={busy} onClick={() => actions.countAs(check.countAs.slot, check.countAs.heatId)}>
                      Count it as {check.countAs.name}
                    </Button>
                  )}
                  {check.subject && (
                    <Button size="sm" disabled={busy} onClick={() => actions.dismiss(check)}>
                      Dismiss
                    </Button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </Block>
  );
}

// The counting race's finishing order, short: place, pilot, laps and time. Shown while another of
// the slot's races is open, so what counts stays in sight.
function CountingOrder({ heatId }) {
  const { data } = useHeatResults(heatId);
  if (!data) return null;
  return (
    <Block title="What counts" aside={<Link to={raceLink(heatId)} className="text-[13px] text-link hover:underline">{data.heat.name}</Link>}>
      <table className="w-full text-[13px] tabular-nums">
        <tbody>
          {(data.results || []).map((row) => (
            <tr key={row.pilotId}>
              <td className="py-0.5 pr-1.5 font-mono">{row.position}</td>
              <td className="py-0.5 pr-1.5">{row.nickname || row.name}</td>
              <td className="py-0.5 pr-1.5 text-right font-mono">{row.laps}</td>
              <td className="py-0.5 text-right font-mono">{seconds(row.totalTimeMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Block>
  );
}

// Every run of the slot's line-up when it races more than once (a final's runs, a heat's rounds),
// in running order: each run's counting race and its winner, and how many other races it holds,
// so a run counted twice, or one missing, shows at a glance.
function Runs({ slot, view, pilotName }) {
  const runs = view.evaluation.runningOrder.slots.filter((other) => other.group === slot.group && other.lineup === slot.lineup);
  if (runs.length < 2) return null;
  return (
    <Block title="Every run">
      <ul className="flex flex-col gap-1 text-[13px]">
        {runs.map((run) => {
          const races = view.slotRaces[run.id] || [];
          const counting = races.find((race) => race.counts);
          return (
            <li key={run.id} className="flex gap-2">
              <Link to={`/race-control?slot=${encodeURIComponent(run.id)}`} aria-current={run.id === slot.id ? "true" : undefined} className="w-24 shrink-0 font-mono text-link hover:underline aria-[current=true]:font-semibold aria-[current=true]:text-foreground">
                {run.name}
              </Link>
              <span className="text-muted-foreground">
                {counting ? (counting.winner ? `won by ${pilotName(counting.winner)}` : "raced") : slotLook(run.state).text}
                {races.length > 1 && ` · ${races.length - 1} other race${races.length === 2 ? "" : "s"}`}
              </span>
            </li>
          );
        })}
      </ul>
    </Block>
  );
}

// The slot's blocks: its name and session, where it stands, its races and what can be done to
// the one open, typing one in, moving it up to run next, its checks, what counts when another race
// is open, and its runs. Nothing to change its races once its session's results are locked.
// `shownHeatId` is the race open under the strip, and `live` says it is the race on the timing:
// race control's (`raceControl`) joins the slot once it is finalised, a feed's as it finishes.
// A race being run has no results to type in. `onMove` opens Move… for a race.
export default function SlotPanel({ slot, view, shownHeatId, live, raceControl, pilotName, actions, busy, onMove }) {
  const races = view.slotRaces[slot.id] || [];
  const counting = races.find((race) => race.counts);
  const session = view.sessions.find((s) => s.frame === slot.frame);
  const lineup = view.evaluation.nodes[slot.group].lineups[slot.lineup];
  const locked = Boolean(session?.resultsLocked);
  return (
    <>
      <Block title={slot.name} aside={<span className="text-[13px] text-faint-foreground">{session?.name}</span>}>
        <p className="text-[13px] text-muted-foreground">{live ? `Being run now: the race joins this slot ${raceControl ? "once it is finalised" : "as it finishes"}.` : slotLook(slot.state).text}</p>
        <Races slot={slot} races={races} shownHeatId={shownHeatId} pilotName={pilotName} actions={actions} busy={busy} locked={locked} />
        {locked ? (
          <p className="flex gap-1.5 text-[13px] text-muted-foreground">
            <Lock size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            {session.name}'s results are locked. To change a race, click {session.name} above the races and unlock them.
          </p>
        ) : (
          <>
            <RaceActions slot={slot} race={races.find((race) => race.heatId === shownHeatId)} live={live} actions={actions} busy={busy} onMove={onMove} />
            {!live && <EnterResults key={slot.id} slot={slot} lineup={lineup} actions={actions} busy={busy} />}
            <RunNext slot={slot} session={session} actions={actions} busy={busy} />
          </>
        )}
      </Block>
      <SlotChecks slot={slot} checks={view.evaluation.checks.filter((check) => check.slot === slot.id)} lineup={lineup} pilotName={pilotName} actions={actions} busy={busy} />
      {counting && counting.heatId !== shownHeatId && <CountingOrder heatId={counting.heatId} />}
      <Runs slot={slot} view={view} pilotName={pilotName} />
    </>
  );
}
