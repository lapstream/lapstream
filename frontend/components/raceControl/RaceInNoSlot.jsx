import { Link } from "react-router-dom";
import { Button } from "../ui/button";
import { seconds } from "../format/words";
import Block from "./Block";
import { Lineup, PlaceSummary, movedNote, usePlaces } from "./MoveRace";

// The races in no slot on the Race control page (docs/design/slot-races.md): the side panel's
// list of those that count nowhere, and of those marked Not a race; and the block for one open
// under the strip with no item lit: a leftover, with its best guesses, or a race marked Not a
// race, kept on record, whose Undo makes it a leftover again.

// When a race ran, as the race director would say it: the time of day, and the date when it
// wasn't today.
function ranAt(iso) {
  if (!iso) return null;
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString() ? time : `${at.toLocaleDateString()} ${time}`;
}

// When a race in no slot ran, for the lists: a typed-in race's times say nothing about when it
// flew.
const whenRan = (race) => (race.typedIn ? "typed in" : ranAt(race.finishedAt || race.startedAt) || "timed");

// The races that count nowhere, while there are any, each by when it ran and who won it, opening
// it; then, folded, those marked Not a race, each with Undo. Both lists are the format view's.
export function RacesInNoSlot({ view, shownHeatId, pilotName, actions, busy }) {
  const { leftovers, notRaces } = view;
  return (
    <>
      {leftovers.length > 0 && (
        <Block title="Races that count nowhere" aside={<span className="text-[13px] text-warn">{leftovers.length}</span>}>
          <ul className="flex flex-col gap-1 text-[13px]">
            {leftovers.map((race) => (
              <li key={race.heatId}>
                <Link to={`/race-control?heat=${race.heatId}`} aria-current={race.heatId === shownHeatId ? "page" : undefined} className="text-link hover:underline aria-[current=page]:font-semibold aria-[current=page]:text-foreground">
                  {race.name}
                </Link>
                <span className="text-muted-foreground">
                  {" "}
                  · {whenRan(race)}
                  {race.winner ? ` · won by ${pilotName(race.winner)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {notRaces.length > 0 && (
        <details className="rounded-md bg-muted p-2.5 text-[13px]">
          <summary className="cursor-pointer font-cond text-[15px] font-semibold tracking-[0.06em] uppercase">Not races ({notRaces.length})</summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {notRaces.map((race) => (
              <li key={race.heatId} className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <Link to={`/race-control?heat=${race.heatId}`} className="text-link hover:underline">
                    {race.name}
                  </Link>
                  <span className="text-muted-foreground"> · {whenRan(race)}</span>
                </span>
                <Button size="sm" disabled={busy} onClick={() => actions.undoNotARace(race.heatId)} title="It becomes a race again, counting nowhere until it is put in its slot">
                  Undo
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

// How near a place is to where the race flew, by the races flown either side of it; nothing for
// a race with no such races, or a typed-in one.
function nearness(distance) {
  if (distance == null) return null;
  return distance === 0 ? "Where it flew in the running order." : `${distance} race${distance === 1 ? "" : "s"} from where it flew in the running order.`;
}

// One side of a place in the comparison: pilot, laps and time, each marked where the server
// found the two races differ.
function Finish({ entry, same, pilotName }) {
  if (!entry) return <td className="py-0.5 pr-1.5 text-faint-foreground">-</td>;
  const look = (alike) => (alike ? "" : "text-warn");
  return (
    <td className="py-0.5 pr-1.5">
      <span className={look(same.samePilot)}>{pilotName(entry.pilotId)}</span> <span className={look(same.sameLaps)}>{entry.laps === 1 ? "1 lap" : `${entry.laps} laps`}</span>{" "}
      <span className={`font-mono ${look(same.sameTime)}`}>{seconds(entry.timeMs)}</span>
    </td>
  );
}

// The typed-in race already in a place beside this one, place by place, as the server compared
// them (its tolerance for a time, not the page's): the race director typed in this very flight
// during an outage when they agree.
function TypedInBeside({ typed, pilotName }) {
  return (
    <div className="flex flex-col gap-1">
      <span className={typed.agrees ? "text-ok" : "text-muted-foreground"}>{typed.agrees ? "Agrees with the race typed in there." : "Differs from the race typed in there."}</span>
      <table className="w-full text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-faint-foreground">
            <th className="pr-1.5 font-normal">#</th>
            <th className="pr-1.5 font-normal">This race</th>
            <th className="font-normal">Typed in</th>
          </tr>
        </thead>
        <tbody>
          {typed.places.map((place, i) => (
            <tr key={i}>
              <td className="py-0.5 pr-1.5 font-mono">{i + 1}</td>
              <Finish entry={place.timed} same={place} pilotName={pilotName} />
              <Finish entry={place.typedIn} same={place} pilotName={pilotName} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// A leftover's best guesses: the first three of its places, as the server ranks them for Move…
// too, so the two never disagree; each with its evidence, and Match, which puts the race there in
// one click, with the Moved block's Undo (`onMoved`).
function BestGuesses({ race, pilotName, actions, busy, onMoved }) {
  const places = usePlaces(race.heatId);
  if (!places) return <p className="text-[13px] text-muted-foreground">Finding where it can go...</p>;
  if (places.error) return <p className="text-[13px] text-warn">{places.error}</p>;
  const guesses = places.value.slice(0, 3);
  if (!guesses.length) return <p className="text-[13px] text-muted-foreground">No slot can take it yet: a slot needs all its pilots known.</p>;
  const match = async (place) => {
    const data = await actions.move(race.heatId, { slotKey: place.slotKey, bringAfter: false });
    if (data) onMoved({ heatId: race.heatId, text: movedNote(race, place.name, data.undo.placements), placements: data.undo.placements });
  };
  return (
    <ul aria-label="Best guesses" className="flex flex-col gap-3 text-[13px]">
      {guesses.map((place) => (
        <li key={place.slotKey} className="flex flex-col gap-1">
          <span className="flex items-start gap-2">
            <span className="min-w-0 flex-1">
              <PlaceSummary place={place} />
            </span>
            <Button size="sm" disabled={busy} onClick={() => match(place)} title={`Put it in ${place.name}`}>
              Match
            </Button>
          </span>
          <Lineup place={place} pilotName={pilotName} />
          {nearness(place.distance) && <span className="text-muted-foreground">{nearness(place.distance)}</span>}
          {place.typedInRace && <TypedInBeside typed={place.typedInRace} pilotName={pilotName} />}
        </li>
      ))}
    </ul>
  );
}

// Where and when it ran, and who won it, from the format view's listing of it.
function RanLine({ race, pilotName }) {
  const at = ranAt(race.finishedAt || race.startedAt);
  const parts = [race.session && `in ${race.session}`, at && `at ${at}`, race.typedIn ? "typed in" : "timed", race.winner && `won by ${pilotName(race.winner)}`];
  return <p className="text-[13px] text-muted-foreground">Ran {parts.filter(Boolean).join(", ")}.</p>;
}

// The block for a race in no slot (lib/raceStrip.js, raceInNoSlot): `race` as the format view
// lists it, and `notRace` for one marked Not a race, which must be undone before it can move.
// `onMove` opens Move… for it, and `onMoved` takes a best guess matched.
export default function RaceInNoSlot({ race, notRace, live, pilotName, actions, busy, onMove, onMoved }) {
  const { heatId } = race;
  if (!notRace) {
    return (
      <Block title={race.name} aside={<span className="text-[13px] text-warn">Counts nowhere</span>}>
        <RanLine race={race} pilotName={pilotName} />
        <p className="text-[13px]">It is in no slot, so nothing scores it until it is put in the race it was. The likeliest:</p>
        <BestGuesses race={race} pilotName={pilotName} actions={actions} busy={busy} onMoved={onMoved} />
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
