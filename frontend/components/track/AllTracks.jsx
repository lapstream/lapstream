import { useMemo } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import useLooking from "../../hooks/useLooking";
import FindPage, { FindBox, PAGE_TITLE } from "../FindPage";
import { Button, buttonClass } from "../ui/button";
import { inputClass } from "../ui/input";
import ChosenTrack from "./ChosenTrack";
import TrackTiles from "./TrackTiles";
import { SORTS, findTracks, isUsedAt } from "./findTracks";
import { drawingAt } from "./trackAddress";
import useTracks from "./useTracks";

const LOOKING = { find: "", sort: "flown", track: "" };

// The search, and what order the tracks are in.
function Finder({ looking, onLook }) {
  return (
    <>
      <FindBox what="track" placeholder="Find a track by name, event, place or month" value={looking.find} onChange={(find) => onLook({ find })} className="max-w-[460px] flex-[1_1_260px]" />
      <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
        Sort by
        <select value={looking.sort} onChange={(e) => onLook({ sort: e.target.value })} className={cn(inputClass, "w-auto")}>
          {SORTS.map(([key, words]) => (
            <option key={key} value={key}>
              {words}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

// The track chosen: the one clicked, while the search still finds it, or else the one the event uses, or the first.
const chosenOf = (items, { track, find }, eventId) =>
  items.find((item) => String(item.track.id) === track) ?? (find ? null : items.find((item) => isUsedAt(item.track, eventId))) ?? items[0];

// With no track anywhere, there is nothing to find, only one to draw.
const NoTracks = ({ event }) => (
  <>
    <h1 className={cn(PAGE_TITLE, "px-1 pb-2")}>All tracks</h1>
    <div className="grid justify-items-center gap-3 rounded-lg bg-card px-3 py-10 text-center text-muted-foreground">
      <p>There are no tracks yet. Each one you draw is listed here, to use at any event.</p>
      <Link to={drawingAt(event?.id)} className={buttonClass({ tone: "primary" })}>
        {event ? `Draw a track for ${event.name}` : "Draw a track"}
      </Link>
    </div>
  </>
);

// The list of tracks with the chosen one beside it. It is for choosing the event's where that has none yet, or is being got
// ready for later, and then a new one drawn from here is for that event too.
function FindTrack({ list, event, toast }) {
  const { tracks } = list;
  const [looking, look] = useLooking(LOOKING);
  const eventId = event?.id ?? null;
  const items = useMemo(() => findTracks(tracks, { ...looking, eventId }), [tracks, looking, eventId]);
  const chosen = chosenOf(items, looking, eventId)?.track;
  const isChoosing = event && (!event.isActive || !tracks.some((track) => isUsedAt(track, eventId)));

  return (
    <FindPage
      title={isChoosing ? `Choose a track for ${event.name}` : "All tracks"}
      what="track"
      found={items.length}
      all={tracks.length}
      columns="roomy:grid-cols-[minmax(0,1fr)_380px]"
      tools={<Finder looking={looking} onLook={look} />}
      chosen={chosen && <ChosenTrack key={chosen.id} track={chosen} event={event} list={list} toast={toast} />}
      listClass="p-3 pb-4"
    >
      {chosen ? (
        <TrackTiles items={items} picked={String(chosen.id)} sort={looking.sort} eventId={eventId} drawNew={looking.find ? null : drawingAt(isChoosing ? eventId : null)} onPick={(track) => look({ track })} />
      ) : (
        <div className="grid justify-items-center gap-3 px-3 py-10 text-muted-foreground">
          <p>No track matches that.</p>
          <Button onClick={() => look({ find: "" })}>Show every track</Button>
        </div>
      )}
    </FindPage>
  );
}

// Every track there is, to find one, open it, or use it at `event`, which is null when none is active
// (docs/design/track-page.md, 10). For an event with no track, it is where to choose one or start drawing.
export default function AllTracks({ event, toast }) {
  const list = useTracks(toast);
  const { state } = useLocation();
  if (list.tracks === null) return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  if (list.tracks.length) return <FindTrack list={list} event={event} toast={toast} />;
  // Somebody who opened the event's own track has nothing here to choose from.
  if (event && state?.opening) return <Navigate to={drawingAt(event.id)} replace />;
  return <NoTracks event={event} />;
}
