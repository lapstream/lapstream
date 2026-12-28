import { useState } from "react";
import CourseList from "./CourseList";
import CourseMap from "./CourseMap";
import MapTools from "./MapTools";
import TrackHeading from "./TrackHeading";
import TrackPreview from "./TrackPreview";
import useCourseEditing from "./useCourseEditing";
import useTrackEditor from "./useTrackEditor";

// The course on its map, to edit or as the overlay will draw it, with the side column beside it. `track` is
// useTrackEditor's, loaded.
function TrackEditor({ track }) {
  const [mode, setMode] = useState("edit");
  const [fade, setFade] = useState(0.5);
  const [run, setRun] = useState(0);
  const editing = useCourseEditing(track);

  return (
    <section aria-label="Course" className="grid overflow-hidden rounded-lg bg-card roomy:min-h-0 roomy:flex-1 roomy:grid-cols-[minmax(0,1fr)_380px] roomy:grid-rows-[minmax(0,1fr)]">
      <div className="relative h-[62vh] bg-field roomy:h-auto">
        {mode === "edit" ? <CourseMap track={track} editing={editing} fade={fade} /> : <TrackPreview line={track.line} run={run} />}
        <MapTools track={track} editing={editing} mode={mode} onMode={setMode} onRun={() => setRun((n) => n + 1)} fade={fade} onFade={setFade} />
        {track.plan.course.length > 0 && (
          <p className="pointer-events-none absolute inset-x-3 bottom-2 text-sm text-muted-foreground [text-shadow:0_1px_3px_#000]">
            {mode === "edit" ? "Drag anything to move it. The line follows." : "A dot goes round at a steady rate, as a marker does between crossings."}
          </p>
        )}
      </div>
      <CourseList track={track} editing={editing} />
    </section>
  );
}

// An event's track: its heading, then the course (docs/design/track-page.md).
export default function TrackMapView({ event, onChanged, toast }) {
  const track = useTrackEditor(event.id, toast);

  return (
    <div className="roomy:flex roomy:min-h-0 roomy:flex-1 roomy:flex-col">
      <TrackHeading event={event} track={track} onChanged={onChanged} toast={toast} />
      {track.loadState === "loaded" ? (
        <TrackEditor key={track.version} track={track} />
      ) : (
        <p className="rounded-lg bg-card p-4 text-sm text-muted-foreground">{track.loadState === "failed" ? "The track could not be loaded. Reload the page to try again." : "Loading…"}</p>
      )}
    </div>
  );
}
