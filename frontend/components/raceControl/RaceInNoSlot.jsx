import { Button } from "../ui/button";
import Block from "./Block";

// The side panel's block for a race in no slot, open under the strip with no item lit: a
// leftover, which counts for nothing until it is put in its slot, or a race marked Not a race,
// kept on record, whose Undo makes it a leftover again (docs/design/slot-races.md).

// When a race ran, as the race director would say it: the time of day, and the date when it
// wasn't today.
function ranAt(iso) {
  if (!iso) return null;
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString() ? time : `${at.toLocaleDateString()} ${time}`;
}

// Where and when it ran, and who won it, from the format view's listing of it.
function RanLine({ race, pilotName }) {
  const at = ranAt(race.finishedAt || race.startedAt);
  const parts = [race.session && `in ${race.session}`, at && `at ${at}`, race.typedIn ? "typed in" : "timed", race.winner && `won by ${pilotName(race.winner)}`];
  return <p className="text-[13px] text-muted-foreground">Ran {parts.filter(Boolean).join(", ")}.</p>;
}

// The block for a race in no slot (lib/raceStrip.js, raceInNoSlot): `race` as the format view
// lists it, and `notRace` for one marked Not a race, which must be undone before it can move.
// `onMove` opens Move… for it.
export default function RaceInNoSlot({ race, notRace, live, pilotName, actions, busy, onMove }) {
  const { heatId } = race;
  if (!notRace) {
    return (
      <Block title={race.name} aside={<span className="text-[13px] text-warn">Counts nowhere</span>}>
        <RanLine race={race} pilotName={pilotName} />
        <p className="text-[13px]">It is in no slot, so nothing scores it until it is put in the race it was.</p>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" disabled={busy} onClick={() => onMove({ heatId, name: race.name, from: null })} title="Put it in the slot of the race it was">
            Move…
          </Button>
          <Button size="sm" disabled={busy || live} onClick={() => actions.notARace(heatId)} title="Test laps and the like: kept on record, and nothing lists, scores or learns from it">
            Not a race
          </Button>
        </div>
      </Block>
    );
  }
  return (
    <Block title={race.name} aside={<span className="text-[13px] text-faint-foreground">Not a race</span>}>
      <RanLine race={race} pilotName={pilotName} />
      <p className="text-[13px]">Kept on record: nothing lists, scores or learns from it.</p>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" disabled={busy} onClick={() => actions.undoNotARace(heatId)} title="It becomes a race again, counting nowhere until it is put in its slot">
          Undo
        </Button>
      </div>
    </Block>
  );
}
