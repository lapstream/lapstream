import { useMemo } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { isAt } from "@/lib/findByEvent";
import { cn } from "@/lib/utils";
import useLooking from "../../hooks/useLooking";
import FindPage, { FindBox, PAGE_TITLE } from "../FindPage";
import { Button, buttonClass } from "../ui/button";
import { inputClass } from "../ui/input";
import ChosenTrack from "./ChosenTrack";
import TrackTiles from "./TrackTiles";
import { SORTS, findTracks, keyOf } from "./findTracks";
import useTracks from "./useTracks";

const LOOKING = { find: "", show: "all", sort: "flown", track: "" };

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
  const saved = tracks.filter(({ name }) => name).length;
  const shows = [
    ["all", "Every track"],
    ["saved", `Saved by name (${saved})`],
    ["event", `Only kept with an event (${tracks.length - saved})`],
  ];
  return (
    <>
      <FindBox what="track" placeholder="Find a track by name, event, place or month" value={looking.find} onChange={(find) => onLook({ find })} className="max-w-[460px] flex-[1_1_260px]" />
      <Choice label="Show" options={shows} value={looking.show} onChange={(show) => onLook({ show })} />
      <Choice label="Sort by" options={SORTS} value={looking.sort} onChange={(sort) => onLook({ sort })} />
    </>
  );
}

// The track chosen: the one clicked, while the search still finds it, or else the event's own, or the first.
const chosenOf = (items, { track, find }, eventId) =>
  items.find((item) => keyOf(item.track) === track) ?? (find ? null : items.find((item) => isAt(item.track, eventId))) ?? items[0];

// With no track anywhere, there is nothing to find, only one to draw.
const NoTracks = ({ event }) => (
  <>
    <h1 className={cn(PAGE_TITLE, "px-1 pb-2")}>All tracks</h1>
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
  const [looking, look] = useLooking(LOOKING);
  const eventId = event?.id ?? null;
  const items = useMemo(() => findTracks(tracks, { ...looking, eventId }), [tracks, looking, eventId]);
  const chosen = chosenOf(items, looking, eventId)?.track;
  const choosing = event && !current;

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
    <FindPage
      title={choosing ? `Choose a track for ${event.name}` : "All tracks"}
      what="track"
      found={items.length}
      all={tracks.length}
      columns="roomy:grid-cols-[minmax(0,1fr)_380px]"
      tools={<Finder tracks={tracks} looking={looking} onLook={look} />}
      chosen={chosen && <ChosenTrack key={keyOf(chosen)} track={chosen} event={event} shared={current?.events.length > 1} list={list} toast={toast} onSave={save} onRemove={remove} />}
      listClass="p-3 pb-4"
    >
      {chosen ? (
        <TrackTiles items={items} picked={keyOf(chosen)} sort={looking.sort} eventId={eventId} drawNew={choosing && !looking.find ? `/track/${eventId}` : null} onPick={(track) => look({ track })} />
      ) : (
        <div className="grid justify-items-center gap-3 px-3 py-10 text-muted-foreground">
          <p>No track matches that.</p>
          <Button onClick={() => look({ find: "", show: "all" })}>Show every track</Button>
        </div>
      )}
    </FindPage>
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
