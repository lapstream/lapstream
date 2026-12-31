import { FlaskConical } from "lucide-react";
import { Button } from "../ui/button";
import { NumberInput } from "./fields";

// A race the bar names, as a link that opens it in the side panel: its name, and its session
// when that isn't the race's name already.
function RaceLink({ slot, sessionName, onShow }) {
  const session = sessionName(slot.frame);
  return (
    <button type="button" className="text-link hover:underline" onClick={() => onShow(slot.id)}>
      {slot.name}
      {session && session !== slot.name ? ` in ${session}` : ""}
    </button>
  );
}

// How far the dry run has got: how many races it has played, the last of them and the next.
function Progress({ dryRun, slots, next, sessionName, onShowRace }) {
  const last = dryRun.lastRace && slots.find((s) => s.id === dryRun.lastRace);
  const upNext = next && slots.find((s) => s.id === next);
  return (
    <p className="text-muted-foreground">
      {dryRun.races} race{dryRun.races === 1 ? "" : "s"} played.
      {last && (
        <>
          {" "}Last: <RaceLink slot={last} sessionName={sessionName} onShow={onShowRace} />.
        </>
      )}
      {upNext ? (
        <>
          {" "}Next: <RaceLink slot={upNext} sessionName={sessionName} onShow={onShowRace} />.
        </>
      ) : (
        " Nothing is left to run."
      )}
    </p>
  );
}

// The controls of a dry run, shown in place of the live controls while one is on: what it is
// playing from and how far it has got, then play the next race, the rest of its round, or
// everything; start again; how many rounds open sessions run; how many made-up pilots, in place
// of an event's entrants (`inEvent`); and end it. The server plays it and names the round; this only asks and
// shows.
export default function DryRunBar({ inEvent, dryRun, slots, next, sessionName, onShowRace, onNext, onRound, onEnd, onRestart, onRounds, onField, onLeave }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-[rgba(75,121,189,0.12)] px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <FlaskConical size={16} className="shrink-0 text-link" aria-hidden="true" />
        <p className="min-w-0">
          <span className="font-semibold">Dry run.</span>{" "}
          {dryRun.field
            ? `Made-up results for ${dryRun.field} made-up pilots, from the start. Nothing is saved.`
            : "Made-up results, played on from where the event really is. Nothing is saved."}
        </p>
        <Button className="ml-auto" onClick={onLeave} title="Go back to the real format">
          End dry run
        </Button>
      </div>
      <Progress dryRun={dryRun} slots={slots} next={next} sessionName={sessionName} onShowRace={onShowRace} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex flex-wrap gap-2">
          <Button tone="primary" disabled={dryRun.done} onClick={onNext} title="Plays the next race in the running order">
            Next race
          </Button>
          <Button disabled={dryRun.done} onClick={onRound} title="Plays the rest of the round the next race is in">
            {dryRun.nextRound ? `Finish ${dryRun.nextRound}` : "Finish the round"}
          </Button>
          <Button disabled={dryRun.done} onClick={onEnd} title="Plays every race that is left">
            Play to the end
          </Button>
        </div>
        <Button
          disabled={dryRun.races === 0}
          onClick={onRestart}
          title={dryRun.field ? "Back to the start" : "Back to where the event really is"}
        >
          Start again
        </Button>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label
            className="flex items-center gap-1.5 text-muted-foreground"
            title="Nobody is there to stop open rounds in a dry run, so sessions that haven't been stopped stop after this many"
          >
            Open rounds stop after
            <span className="w-14">
              <NumberInput label="Open rounds" value={dryRun.rounds} max={50} onCommit={(rounds) => onRounds(rounds || 1)} />
            </span>
          </label>
          <label
            className="flex items-center gap-1.5 text-muted-foreground"
            title={inEvent ? "Made-up pilots in place of the entrants, for trying the format at a field size. Empty uses the entrants." : "How many made-up pilots fly in it. Empty goes back to 12."}
          >
            Field size
            <span className="w-24">
              <NumberInput label="Field size" value={dryRun.field} max={256} blank={inEvent ? "entrants" : "12"} onCommit={onField} />
            </span>
          </label>
        </div>
      </div>
    </div>
  );
}
