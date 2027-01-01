import { useState } from "react";
import { Link } from "react-router-dom";
import { dayOf, racedAt } from "@/lib/findByEvent";
import ChosenPanel, { AskDelete, NameButtons } from "../ChosenPanel";
import { Button, buttonClass } from "../ui/button";
import { inputClass } from "../ui/input";
import TrackPicture from "./TrackPicture";
import UseTrack from "./UseTrack";
import { obstacleCount } from "./coursePlan";
import { isUsedAt } from "./findTracks";
import { eventTrackAt, trackAt } from "./trackAddress";

const WIDE = "h-auto min-h-10 w-full whitespace-normal py-1.5 leading-tight";

// Its name, which can be changed, and deleting it. Both are asked for in place. One that an event uses or has flown is that
// event's track too, so the server keeps it.
function Name({ track, list }) {
  const [asking, setAsking] = useState(null);
  const [draft, setDraft] = useState("");
  const close = () => setAsking(null);
  const rename = async (e) => {
    e.preventDefault();
    if (draft.trim() === track.name || (await list.rename(track, draft))) close();
  };
  if (asking === "name") {
    return (
      <form onSubmit={rename} onKeyDown={(e) => e.key === "Escape" && close()} className="flex gap-1.5">
        <input aria-label="New name" value={draft} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)} className={inputClass} />
        <Button tone="primary" type="submit" disabled={list.busy || !draft.trim()}>
          Rename
        </Button>
        <Button onClick={close}>Cancel</Button>
      </form>
    );
  }
  return (
    <>
      <div className="flex items-center gap-1.5">
        <h2 className="min-w-0 flex-1 font-cond text-[21px] font-semibold leading-tight wrap-anywhere">{track.name}</h2>
        <NameButtons
          change="Rename"
          onChange={() => {
            setDraft(track.name);
            setAsking("name");
          }}
          onDelete={() => setAsking("delete")}
          keptFor={track.events.length ? "It can't be deleted, as an event uses it or has flown it" : null}
        />
      </div>
      {asking === "delete" && (
        <AskDelete busy={list.busy} onDelete={() => list.remove(track)} onKeep={close}>
          Delete {track.name}?
        </AskDelete>
      )}
    </>
  );
}

// Events with the track, to read: nothing about them is changed from here.
const EventList = ({ heading, events }) => (
  <div>
    <h3 className="font-cond text-[15px] font-semibold">{heading}</h3>
    <ul className="grid gap-2 pt-1 text-sm">
      {events.map(({ id, name, location, lastRaceAt }) => (
        <li key={id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5">
          <span>{name}</span>
          {lastRaceAt && <span className="text-[13px] text-muted-foreground">{dayOf(lastRaceAt)}</span>}
          {location && <span className="col-span-full text-[13px] text-muted-foreground">{location}</span>}
        </li>
      ))}
    </ul>
  </div>
);

// Opening the track, and using it at `event`, where there is one and it uses another.
function Buttons({ event, track, busy, toast }) {
  const isUsed = Boolean(event) && isUsedAt(track, event.id);
  const canUse = Boolean(event) && !isUsed;
  return (
    <div className="grid gap-1.5">
      {isUsed && <p className="text-sm text-muted-foreground">{event.name} uses this track now.</p>}
      {canUse && (
        <UseTrack tone="primary" event={event} track={track} className={WIDE} disabled={busy} toast={toast}>
          Use at {event.name}
        </UseTrack>
      )}
      <Link to={isUsed ? eventTrackAt(event) : trackAt(track.id)} title="Look round it, or change it" className={buttonClass({ tone: canUse ? "plain" : "primary", size: "lg", className: WIDE })}>
        Open
      </Link>
    </div>
  );
}

// The track chosen on the All tracks page, large: what it is, opening it, using it at `event` (null when none is active),
// and the events that have flown it. At the foot of a small screen there is no room for the picture. `list` is useTracks'.
export default function ChosenTrack({ track, event, list, toast }) {
  const flown = racedAt(track);
  const waiting = track.events.filter((other) => !other.lastRaceAt && other.id !== event?.id);
  const { size, lapMetres } = track;
  // A line drawn with control points alone has none.
  const facts = [track.obstacles.length > 0 && obstacleCount(track.obstacles.length), lapMetres && `about ${lapMetres} m a lap`, size && `${size.width} × ${size.height} m`];
  return (
    <ChosenPanel label="The track chosen" className="gap-3">
      <div className="hidden rounded-md bg-field roomy:block">
        <TrackPicture large track={track} label={`The track ${track.name}`} />
      </div>
      <Name track={track} list={list} />
      <p className="text-sm text-muted-foreground">{facts.filter(Boolean).join(" · ")}</p>
      <Buttons event={event} track={track} busy={list.busy} toast={toast} />
      {flown.length > 0 && <EventList heading={`Flown at ${flown.length} ${flown.length === 1 ? "event" : "events"}`} events={flown} />}
      {flown.length === 0 && <p className="text-sm text-muted-foreground">No event has flown this track yet.</p>}
      {waiting.length > 0 && <EventList heading="Also chosen for" events={waiting} />}
    </ChosenPanel>
  );
}
