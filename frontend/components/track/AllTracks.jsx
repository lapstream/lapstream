import { useEffect, useId, useMemo, useState } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, buttonClass } from "../ui/button";
import { inputClass } from "../ui/input";
import ChosenTrack from "./ChosenTrack";
import TrackTiles from "./TrackTiles";
import { SORTS, findTracks, isAt, keyOf } from "./findTracks";
import useTracks from "./useTracks";

const TITLE = "font-cond text-[26px] font-bold leading-tight";
const LOOKING = { find: "", show: "all", sort: "flown", track: "" };

// What the page is showing, kept in its address, so that Back from a track comes back to the same place in the list.
function useLooking() {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const [looking, setLooking] = useState(() => Object.fromEntries(Object.entries(LOOKING).map(([key, usual]) => [key, params.get(key) ?? usual])));
  useEffect(() => {
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        Object.entries(looking).forEach(([key, value]) => (value === LOOKING[key] ? next.delete(key) : next.set(key, value)));
        return next;
      },
      { replace: true, state }
    );
    // Only `looking`, as setParams is a new function at every change of address, which this makes.
  }, [looking]);
  return [looking, (changes) => setLooking((now) => ({ ...now, ...changes }))];
}

function Choice({ label, options, value, onChange }) {
  return (
    <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputClass, "w-auto")}>
        {options.map(([key, words]) => (
          <option key={key} value={key}>
            {words}
          </option>
        ))}
      </select>
    </label>
  );
}

// The search, and what to show and in what order.
function Finder({ tracks, looking, onLook }) {
  const id = useId();
  const saved = tracks.filter(({ name }) => name).length;
  const shows = [
    ["all", "Every track"],
    ["saved", `Saved by name (${saved})`],
    ["event", `Only kept with an event (${tracks.length - saved})`],
  ];
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 shadow-[inset_0_-1px_0_var(--secondary)]">
      <div className="relative max-w-[460px] flex-[1_1_260px]">
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-2 text-faint-foreground" />
        <input
          id={id}
          aria-label="Find a track"
          placeholder="Find a track by name, event, place or month"
          autoComplete="off"
          value={looking.find}
          onChange={(e) => onLook({ find: e.target.value })}
          className={cn(inputClass, "px-8")}
        />
        {looking.find && (
          <button
            type="button"
            aria-label="Clear the search"
            title="Clear the search"
            className="absolute right-1 top-1 grid size-6 place-items-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
            onClick={() => {
              onLook({ find: "" });
              document.getElementById(id).focus();
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      <Choice label="Show" options={shows} value={looking.show} onChange={(show) => onLook({ show })} />
      <Choice label="Sort by" options={SORTS} value={looking.sort} onChange={(sort) => onLook({ sort })} />
    </div>
  );
}

// The track chosen: the one clicked, while the search still finds it, or else the event's own, or the first.
const chosenOf = (items, { track, find }, eventId) =>
  items.find((item) => keyOf(item.track) === track) ?? (find ? null : items.find((item) => isAt(item.track, eventId))) ?? items[0];

// With no track anywhere, there is nothing to find, only one to draw.
const NoTracks = ({ event }) => (
  <>
    <h1 className={cn(TITLE, "px-1 pb-2")}>All tracks</h1>
    <div className="grid justify-items-center gap-3 rounded-lg bg-card px-3 py-10 text-center text-muted-foreground">
      <p>There are no tracks yet. Each one you draw for an event is listed here, to use again at others.</p>
      {event && (
        <Link to={`/track/${event.id}`} state={{ draw: true }} className={buttonClass({ tone: "primary" })}>
          Draw a track for {event.name}
        </Link>
      )}
    </div>
  </>
);

// The list of tracks with the chosen one beside it. `current` is the event's own track, one of them, or undefined while it
// has none, when drawing one leads the list.
function FindTrack({ list, event, current, toast }) {
  const { tracks } = list;
  const [looking, look] = useLooking();
  const eventId = event?.id ?? null;
  const items = useMemo(() => findTracks(tracks, { ...looking, eventId }), [tracks, looking, eventId]);
  const chosen = chosenOf(items, looking, eventId)?.track;
  const choosing = event && !current;
  const count = `${tracks.length} ${tracks.length === 1 ? "track" : "tracks"}`;

  const save = async (name) => {
    const id = await list.save(chosen.events[0].id, name);
    // It is no longer one of those only kept with an event, so that list would drop it.
    if (id) look({ track: `saved-${id}`, show: looking.show === "event" ? "all" : looking.show });
  };
  const remove = async () => {
    const { events } = chosen;
    if ((await list.remove(chosen)) && events.length) look({ track: keyOf({ events }) });
  };

  return (
    <>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pb-2">
        <h1 className={TITLE}>{choosing ? `Choose a track for ${event.name}` : "All tracks"}</h1>
        <p className="text-sm text-muted-foreground">{items.length === tracks.length ? count : `${items.length} of ${count}`}</p>
      </header>
      <section aria-label="Tracks" className="grid rounded-lg bg-card roomy:min-h-0 roomy:flex-1 roomy:grid-cols-[minmax(0,1fr)_380px] roomy:grid-rows-[auto_minmax(0,1fr)] roomy:overflow-hidden">
        <Finder tracks={tracks} looking={looking} onLook={look} />
        <div className="overscroll-contain p-3 pb-4 roomy:overflow-y-auto">
          {chosen ? (
            <TrackTiles items={items} picked={keyOf(chosen)} sort={looking.sort} eventId={eventId} drawNew={choosing && !looking.find ? `/track/${eventId}` : null} onPick={(track) => look({ track })} />
          ) : (
            <div className="grid justify-items-center gap-3 px-3 py-10 text-muted-foreground">
              <p>No track matches that.</p>
              <Button onClick={() => look({ find: "", show: "all" })}>Show every track</Button>
            </div>
          )}
        </div>
        {chosen && <ChosenTrack key={keyOf(chosen)} track={chosen} event={event} shared={current?.events.length > 1} list={list} toast={toast} onSave={save} onRemove={remove} />}
      </section>
    </>
  );
}

// Every track there is, to find one and use it at `event`, which is null when there are no events
// (docs/design/track-page.md, 10). For an event with no track, it is where to choose one or start drawing.
export default function AllTracks({ event, toast }) {
  const list = useTracks(toast);
  const { state } = useLocation();
  if (list.tracks === null) return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  if (list.tracks.length) return <FindTrack list={list} event={event} current={list.tracks.find((track) => isAt(track, event?.id))} toast={toast} />;
  // Somebody who opened the event's own track has nothing here to choose from.
  if (event && state?.opening) return <Navigate to={`/track/${event.id}`} state={{ draw: true }} replace />;
  return <NoTracks event={event} />;
}
