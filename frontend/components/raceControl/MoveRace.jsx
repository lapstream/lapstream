import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { inputClass } from "../ui/input";
import { slotLook } from "../format/SlotChip";
import Block from "./Block";
import { api } from "@/lib/api";
import { moveLines, placeMatches } from "@/lib/raceMoves";

// Move… on the Race control page (docs/design/slot-races.md, "Moving a race"): a dialog over the
// page listing the slots a race can go in as the server ranks them, the preview of what putting
// it in one changes, and Put here; then a block in the side panel with the move's Undo. A
// leftover's best guesses (Leftovers.jsx) share its places and its Undo.

const HOLDS = { empty: "Empty.", typedIn: "Holds a typed-in race.", timed: "Holds a timed race." };

// An answer to a read asked again as `key` changes: the newest only, so a slow answer to an
// earlier key never shows. `read` answers `{ value }` or throws.
function useAnswer(key, read) {
  const [answer, setAnswer] = useState({ key: null });
  useEffect(() => {
    if (key == null) return undefined;
    let current = true;
    read().then(
      (value) => current && setAnswer({ key, value }),
      (error) => current && setAnswer({ key, error: error.message })
    );
    return () => {
      current = false;
    };
  }, [key]);
  return key != null && answer.key === key ? answer : null;
}

// The slots race `heatId` can go in, best first (GET /api/heats/:id/places): `{ value }`, the
// places, or `{ error }`, and null while asking.
export const usePlaces = (heatId) => useAnswer(heatId, () => api.get(`/api/heats/${heatId}/places`).then((data) => data.places));

// What a move did, for the Moved block: the race, where it went, and how many races after it
// went too (`placements`, the move's Undo, holds the race's and theirs).
export function movedNote(race, to, placements) {
  const after = placements.length - 1;
  return `${race.name} moved to ${to}${after ? `, with ${after} race${after === 1 ? "" : "s"} after it` : ""}.`;
}

// What a place is: its race, where it stands, what it holds, and how many of the race's pilots
// are in its line-up.
export function PlaceSummary({ place }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className="font-mono font-semibold">{place.name}</span>
      <span className="text-muted-foreground">
        {slotLook(place.state).text} {HOLDS[place.holds]}
      </span>
      <span className={place.exact ? "text-ok" : "text-muted-foreground"}>
        {place.exact ? "Same pilots" : `${place.common.length} of ${place.lineup.length} pilots in common`}
      </span>
    </span>
  );
}

// A place's line-up, the race's pilots in it picked out.
export function Lineup({ place, pilotName }) {
  const common = new Set(place.common);
  return (
    <span>
      {place.lineup.map((id, i) => (
        <span key={id}>
          {i > 0 && ", "}
          <span className={common.has(id) ? "font-semibold text-foreground" : "text-faint-foreground"}>{pilotName(id)}</span>
        </span>
      ))}
    </span>
  );
}

// One place in the list: its race, where it stands and what it holds, and its line-up with the
// race's pilots in it picked out.
function PlaceRow({ place, chosen, onChoose, pilotName }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={chosen}
        onClick={() => onChoose(place.slotKey)}
        className="flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-secondary aria-pressed:bg-secondary aria-pressed:ring-1 aria-pressed:ring-primary"
      >
        <PlaceSummary place={place} />
        <Lineup place={place} pilotName={pilotName} />
      </button>
    </li>
  );
}

// What the move chosen would change, as the server works it out, or why it can't be made.
function Preview({ preview }) {
  if (!preview) return <p className="text-[13px] text-muted-foreground">Choose where it goes to see what changes.</p>;
  if (preview.error) return <p className="text-[13px] text-warn">{preview.error}</p>;
  return (
    <ul aria-label="What the move changes" className="flex max-h-40 flex-col gap-0.5 overflow-y-auto text-[13px]">
      {moveLines(preview.value).map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

// The dialog for moving `race` (`{ heatId, name, from }`, `from` the name of the slot it is in or
// null): the slots it can go in, best first (GET /api/heats/:id/places), with a search by race or
// pilot; Bring the races after it too, for a session out by a round, refused by the server for a
// race in no slot or into another session; the preview of the move chosen; and Put here, which
// answers `onMoved` with what Undo needs.
export function MoveDialog({ race, pilotName, actions, busy, onMoved, onClose }) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(null);
  const [bringAfter, setBringAfter] = useState(false);
  const places = usePlaces(race.heatId);
  const previewKey = chosen && `${chosen}|${bringAfter}`;
  const preview = useAnswer(previewKey, () => api.put(`/api/heats/${race.heatId}/slot`, { slotKey: chosen, bringAfter, preview: true }));
  const listed = places?.value?.filter((place) => placeMatches(place, query, pilotName)) ?? [];
  const put = async () => {
    const data = await actions.move(race.heatId, { slotKey: chosen, bringAfter });
    if (!data) return;
    const to = places.value.find((place) => place.slotKey === chosen).name;
    onMoved({ heatId: race.heatId, text: movedNote(race, to, data.undo.placements), placements: data.undo.placements });
  };
  const footer = (
    <>
      <div className="min-w-0 flex-1">
        <Preview preview={preview} />
      </div>
      <Button tone="primary" disabled={busy || !preview?.value} onClick={put} className="self-end">
        Put here
      </Button>
    </>
  );
  return (
    <Dialog title={`Move ${race.name}`} subtitle={race.from ? `It is in ${race.from}.` : "It is in no slot, so it counts nowhere."} onClose={onClose} footer={footer} className="max-w-2xl">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <input type="search" aria-label="Search by race or pilot" placeholder="Search by race or pilot" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} max-w-64`} />
          <label className="flex items-center gap-1.5 text-sm" title="For a session out by a round: the timed races after it in its session move the same number of places">
            <input type="checkbox" checked={bringAfter} disabled={!race.from} onChange={(e) => setBringAfter(e.target.checked)} className="h-4 w-4 accent-primary" />
            Bring the races after it too
          </label>
        </div>
        {!places && <p className="text-[13px] text-muted-foreground">Finding where it can go...</p>}
        {places?.error && <p className="text-[13px] text-warn">{places.error}</p>}
        {places?.value && (
          <ul aria-label="Where it can go" className="flex flex-col gap-0.5">
            {listed.map((place) => (
              <PlaceRow key={place.slotKey} place={place} chosen={place.slotKey === chosen} onChoose={setChosen} pilotName={pilotName} />
            ))}
            {!listed.length && <li className="text-[13px] text-muted-foreground">{places.value.length ? "No race or pilot matches." : "No slot can take it: every slot's pilots must be known."}</li>}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

// The last move, in the side panel until it is undone or closed: what moved, and Undo, which
// puts every race back with its pick and where the running order went on.
export function MovedBlock({ moved, actions, busy, onUndone, onClose }) {
  const undo = async () => {
    if (await actions.undoMove(moved.placements)) onUndone(moved);
  };
  return (
    <Block
      title="Moved"
      aside={
        <Button size="icon" aria-label="Close" title="Close" onClick={onClose}>
          <X size={15} aria-hidden="true" />
        </Button>
      }
    >
      <p className="text-[13px]">{moved.text}</p>
      <div>
        <Button size="sm" disabled={busy} onClick={undo}>
          Undo
        </Button>
      </div>
    </Block>
  );
}

// Move…'s state on the page: the race the dialog is open for (`moving`), and the last move, kept
// for its Undo (`moved`).
export function useMoves() {
  const [moving, setMoving] = useState(null);
  const [moved, setMoved] = useState(null);
  return {
    moving,
    moved,
    start: setMoving,
    cancel: () => setMoving(null),
    done: (move) => {
      setMoving(null);
      setMoved(move);
    },
    close: () => setMoved(null),
  };
}
