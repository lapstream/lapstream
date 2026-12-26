import { useState } from "react";
import { Play } from "lucide-react";
import { Button } from "../ui/button";
import EstimatedLapTime from "./EstimatedLapTime";
import TraceCanvas from "./TraceCanvas";
import TraceToolbar from "./TraceToolbar";
import TrackHeader from "./TrackHeader";
import TrackPreview from "./TrackPreview";
import useTraceSelection from "./useTraceSelection";
import useTrackEditor from "./useTrackEditor";

const POINT_HELP =
  "Click round the track to add points, in the direction the pilots fly. Point 1 is the start/finish. To add a point between two others, click the line. To move a point, drag it. To remove one, click it, then click Remove point.";
const TIMING_POINT_HELP =
  "A timing point is a place on the course where a timer can stand, part of the way round the lap. Click the line to add one. To move one, drag it along the line. To remove one, click it, then click Remove timing point.";
const LOOP_HELP = " The overlay shows the track once it has at least three points.";

// Traces the event's track over its layout image (Edit), and shows it as the overlay will draw it
// (Preview). `track` is useTrackEditor's, loaded.
function TrackEditor({ track }) {
  const [mode, setMode] = useState("edit");
  const [tool, setTool] = useState("point");
  const [fade, setFade] = useState(0.5);
  const [run, setRun] = useState(0);
  const selection = useTraceSelection(track, tool);
  const count = track.trace.points.length;

  return (
    <>
      <TrackHeader count={count} saveState={track.saveState} mode={mode} onMode={setMode} />
      <section className="mt-3 flex flex-col gap-2">
        {mode === "edit" ? (
          <>
            <TraceToolbar track={track} selection={selection} tool={tool} onTool={setTool} fade={fade} onFade={setFade} />
            <TraceCanvas
              trace={track.trace}
              timedPoints={track.timedPoints}
              aspect={track.aspect}
              layoutUrl={track.layoutUrl}
              fade={fade}
              tool={tool}
              edit={track.edit}
              remember={track.remember}
              selection={selection}
            />
            <p className="text-sm text-muted-foreground">{tool === "timingPoint" ? TIMING_POINT_HELP : POINT_HELP}{count < 3 && LOOP_HELP}</p>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Button onClick={() => setRun((n) => n + 1)} disabled={count < 3}>
                <Play size={14} aria-hidden="true" />
                Run a lap
              </Button>
              <span className="text-sm text-muted-foreground">A dot goes round at a steady rate, as a marker does between crossings.</span>
            </div>
            <TrackPreview points={track.trace.points} timingPoints={track.trace.timingPoints} aspect={track.aspect} run={run} />
          </>
        )}
      </section>
    </>
  );
}

// The Events page's Track map view: the event's track, and the estimated lap time the markers move
// at before a lap is flown. See docs/track-map-calculations.md, "The graphics".
export default function TrackMapView({ event, onChanged, toast }) {
  const track = useTrackEditor(event.id, toast);

  return (
    <>
      {track.loadState === "loaded" ? (
        <TrackEditor track={track} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {track.loadState === "failed" ? "The track map could not be loaded. Reload the page to try again." : "Loading…"}
        </p>
      )}
      <section className="mt-6">
        <EstimatedLapTime event={event} onSaved={onChanged} toast={toast} />
      </section>
    </>
  );
}
