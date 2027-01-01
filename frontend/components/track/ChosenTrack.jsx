import { useState } from "react";
import { Link } from "react-router-dom";
import { dayOf, isAt, racedAt, titleOf } from "@/lib/findByEvent";
import ChosenPanel, { AskDelete, NameButtons } from "../ChosenPanel";
import SaveAs from "../SaveAs";
import { Button, buttonClass } from "../ui/button";
import { inputClass } from "../ui/input";
import TrackPicture from "./TrackPicture";
import UseTrack from "./UseTrack";
import { obstacleCount } from "./coursePlan";

const WIDE = "h-10 w-full whitespace-normal leading-tight";

// Its name, which for a saved one can be changed, and deleting it. Both are asked for in place.
function Name({ track, list, onRemove }) {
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
        <h2 className="min-w-0 flex-1 font-cond text-[21px] font-semibold leading-tight wrap-anywhere">{titleOf(track)}</h2>
        {track.name && (
          <NameButtons
            change="Rename"
            onChange={() => {
              setDraft(track.name);
              setAsking("name");
            }}
            onDelete={() => setAsking("delete")}
          />
        )}
      </div>
      {asking === "delete" && (
        <AskDelete busy={list.busy} onDelete={onRemove} onKeep={close}>
          Delete {track.name}? The events that have it keep their own copy.
        </AskDelete>
      )}
    </>
  );
}

// Events with the track, each leading to its own copy.
const EventList = ({ heading, events }) => (
  <div>
    <h3 className="font-cond text-[15px] font-semibold">{heading}</h3>
    <ul className="-mx-1.5">
      {events.map(({ id, name, location, lastRaceAt, changed }) => (
        <li key={id}>
          <Link to={`/track/${id}`} title="Open this event's track" className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 rounded px-1.5 py-1 text-sm hover:bg-muted">
            <span>{name}</span>
            {lastRaceAt && <span className="text-[13px] text-muted-foreground">{dayOf(lastRaceAt)}</span>}
            {(location || changed) && <span className="col-span-full text-[13px] text-muted-foreground">{[location, changed && "changed there since"].filter(Boolean).join(" · ")}</span>}
          </Link>
        </li>
      ))}
    </ul>
  </div>
);

// What can be done with the track for `event`: use it, or open it where the event has it already.
function ForEvent({ event, track, shared, busy, toast }) {
  const here = track.events.find(({ id }) => id === event.id);
  const use = { event, track, shared, disabled: busy, toast };
  if (!here) {
    return (
      <UseTrack tone="primary" {...use}>
        Use at {event.name}
      </UseTrack>
    );
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">{here.changed ? `${event.name} has this track now, but it has been changed there.` : `${event.name} has this track now.`}</p>
      <Link to={`/track/${event.id}`} className={buttonClass({ tone: "primary", size: "lg", className: WIDE })}>
        Open this track
      </Link>
      {here.changed && <UseTrack {...use}>Go back to {track.name} as it was saved</UseTrack>}
    </>
  );
}

// The track chosen on the All tracks page, large: what it is, using it at `event` (null when there are no events), and
// the events that have flown it. At the foot of a small screen there is no room for the picture. `list` is useTracks',
// and `onSave(name)` and `onRemove()` keep it chosen through the change.
export default function ChosenTrack({ track, event, shared, list, toast, onSave, onRemove }) {
  const flown = racedAt(track);
  const others = track.events.filter((other) => !flown.includes(other) && other.id !== event?.id);
  const { size, lapMetres } = track;
  // A line drawn with control points alone has none.
  const facts = [track.obstacles.length > 0 && obstacleCount(track.obstacles.length), lapMetres && `about ${lapMetres} m a lap`, size && `${size.width} × ${size.height} m`];
  return (
    <ChosenPanel label="The track chosen" className="gap-3">
      <div className="hidden rounded-md bg-field roomy:block">
        <TrackPicture large track={track} label={`The track ${titleOf(track)}`} />
      </div>
      <Name track={track} list={list} onRemove={onRemove} />
      <p className="text-sm text-muted-foreground">{facts.filter(Boolean).join(" · ")}</p>
      {event && <ForEvent event={event} track={track} shared={shared} busy={list.busy} toast={toast} />}
      {!track.name && (
        <div className="grid gap-1.5">
          <p className="text-sm text-muted-foreground">Nobody has saved this track by name. It&apos;s kept with the event it was drawn for.</p>
          <SaveAs label="Name to save it under" placeholder="A name for it" tone="plain" disabled={list.busy} onSave={onSave} />
        </div>
      )}
      {flown.length > 0 && <EventList heading={`Flown at ${flown.length} ${flown.length === 1 ? "event" : "events"}`} events={flown} />}
      {flown.length === 0 && !(event && isAt(track, event.id)) && <p className="text-sm text-muted-foreground">No event has flown this track yet.</p>}
      {others.length > 0 && <EventList heading="Also drawn at" events={others} />}
    </ChosenPanel>
  );
}
