const SAVE_WORDS = { saved: "Saved", saving: "Saving…", unsaved: "Not saved yet", failed: "Save failed" };

// Whose track it is, over the panel that edits it: the event, and once `track` (useTrackEditor's) has
// loaded, how many points it has and whether they are saved. Says when the overlays aren't showing it.
export default function TrackHeading({ event, track }) {
  const count = track.trace.points.length;
  return (
    <header className="flex flex-wrap items-baseline gap-x-3 px-1 pt-1 pb-2.5">
      <h1 className="font-cond text-[26px] leading-tight font-bold">{event.name}</h1>
      <p className="text-sm text-muted-foreground">
        {track.loadState === "loaded" && `${count} ${count === 1 ? "point" : "points"} · ${SAVE_WORDS[track.saveState]}`}
      </p>
      {!event.isActive && (
        <p className="text-sm text-muted-foreground sm:ml-auto">This isn&apos;t the active event, so the overlays show another track.</p>
      )}
    </header>
  );
}
