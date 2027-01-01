import { useState } from "react";
import { Link } from "react-router-dom";
import { Eraser, Save, Share2 } from "lucide-react";
import { Button, buttonClass } from "../ui/button";
import EstimatedLapTime from "./EstimatedLapTime";
import ShareTrack from "./ShareTrack";
import { obstacleCount, withoutGrid } from "./coursePlan";
import { choosingAt } from "./trackAddress";

// How long a lap is on the ground, once the track has a real size.
const lapWords = ({ line, size, aspect }) => line.outline && size && `about ${Math.round((line.outline.total * size.width) / aspect)} m a lap`;

function savedWords({ isChanged, stored }) {
  if (!stored) return "Not saved yet";
  return isChanged ? "Changes not saved yet" : "Saved";
}

// Whether the overlays have this track, for one opened from somewhere other than the active event.
function onAirWords(event, { stored }) {
  if (event?.isActive) return null;
  const active = stored?.events.find(({ isActive, usesIt }) => isActive && usesIt);
  if (active) return `${active.name}, the active event, uses this track.`;
  return event && "This isn't the active event, so the overlays show another track.";
}

// Which track it is, over the panel that edits it, and the event whose track this is, if it was opened for one. Once
// `track` (useTrackEditor's) has loaded, how many obstacles stand on it, how long a lap is and whether it is saved, then
// what is done to the whole track. `onSave` asks how to save it.
export default function TrackHeading({ event, track, onSave, onChanged, toast }) {
  const { course, obstacles, loneTimingPoints } = track.plan;
  const [sharing, setSharing] = useState(false);
  const isLoaded = track.loadState === "loaded";
  const name = track.stored?.name ?? "New track";
  const facts = [event && `${event.name}'s track`, ...(isLoaded ? [obstacleCount(withoutGrid({ obstacles }).length), lapWords(track), savedWords(track)] : [])];
  const onAir = isLoaded && onAirWords(event, track);
  // Clears the whole course, after asking; Undo brings it back.
  const clear = () => {
    if (window.confirm("Clear the whole course, with its timing points?")) track.change({ course: [], obstacles: [], loneTimingPoints: [] });
  };
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pb-2">
      <h1 className="font-cond text-[26px] leading-tight font-bold">{isLoaded ? name : "Track"}</h1>
      <p className="text-sm text-muted-foreground">{facts.filter(Boolean).join(" · ")}</p>
      {onAir && <p className="text-sm text-muted-foreground">{onAir}</p>}
      <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
        {event && <EstimatedLapTime event={event} onSaved={onChanged} toast={toast} />}
        {/* The menu in the navigation does this for the active event. */}
        {event && !event.isActive && (
          <Link to={choosingAt(event.id)} className={buttonClass()}>
            Use another track
          </Link>
        )}
        <Button tone={track.isChanged ? "primary" : "plain"} onClick={onSave} disabled={!track.isChanged}>
          <Save size={14} aria-hidden="true" />
          Save
        </Button>
        <Button onClick={() => setSharing(true)} disabled={!track.line.outline}>
          <Share2 size={14} aria-hidden="true" />
          Share
        </Button>
        <Button tone="danger" onClick={clear} disabled={!course.length && !loneTimingPoints.length}>
          <Eraser size={14} aria-hidden="true" />
          Clear
        </Button>
      </div>
      {sharing && <ShareTrack name={name} track={track} toast={toast} onClose={() => setSharing(false)} />}
    </header>
  );
}
