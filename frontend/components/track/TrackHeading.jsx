import { useState } from "react";
import { Eraser, FolderOpen, Share2 } from "lucide-react";
import { Button } from "../ui/button";
import EstimatedLapTime from "./EstimatedLapTime";
import SavedTracks from "./SavedTracks";
import ShareTrack from "./ShareTrack";
import { obstacleCount, withoutGrid } from "./coursePlan";

const SAVE_WORDS = { saved: "Saved", saving: "Saving…", unsaved: "Not saved yet", failed: "Save failed" };

// How long a lap is on the ground, once the track has a real size.
const lapWords = ({ line, size, aspect }) => (line.outline && size ? ` · about ${Math.round((line.outline.total * size.width) / aspect)} m a lap` : "");

// Whose track it is, over the panel that edits it: the event, and once `track` (useTrackEditor's) has
// loaded, how many obstacles stand on it, how long a lap is and whether it is saved, then what is set for the whole track. Says when
// the overlays aren't showing it.
export default function TrackHeading({ event, track, onChanged, toast }) {
  const { course, obstacles, loneTimingPoints } = track.plan;
  const [open, setOpen] = useState(null);
  const close = () => setOpen(null);
  // Clears the whole course, after asking; Undo brings it back.
  const clear = () => {
    if (window.confirm("Clear the whole course, with its timing points?")) track.change({ course: [], obstacles: [], loneTimingPoints: [] });
  };
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pb-2">
      <h1 className="font-cond text-[26px] leading-tight font-bold">{event.name}</h1>
      {track.loadState === "loaded" && <p className="text-sm text-muted-foreground">{`${obstacleCount(withoutGrid({ obstacles }).length)}${lapWords(track)} · ${SAVE_WORDS[track.saveState]}`}</p>}
      {!event.isActive && <p className="text-sm text-muted-foreground">This isn&apos;t the active event, so the overlays show another track.</p>}
      <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
        <EstimatedLapTime event={event} onSaved={onChanged} toast={toast} />
        <Button onClick={() => setOpen("saved")} disabled={track.loadState !== "loaded"}>
          <FolderOpen size={14} aria-hidden="true" />
          Saved tracks
        </Button>
        <Button onClick={() => setOpen("share")} disabled={!track.line.outline}>
          <Share2 size={14} aria-hidden="true" />
          Share
        </Button>
        <Button tone="danger" onClick={clear} disabled={!course.length && !loneTimingPoints.length}>
          <Eraser size={14} aria-hidden="true" />
          Clear
        </Button>
      </div>
      {open === "saved" && <SavedTracks event={event} track={track} toast={toast} onClose={close} />}
      {open === "share" && <ShareTrack event={event} track={track} toast={toast} onClose={close} />}
    </header>
  );
}
