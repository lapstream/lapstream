import { useState } from "react";
import { useParams } from "react-router-dom";
import { Play } from "lucide-react";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import { Button } from "../../components/ui/button";
import EstimatedLapTime from "../../components/track/EstimatedLapTime";
import TraceCanvas from "../../components/track/TraceCanvas";
import TraceToolbar from "../../components/track/TraceToolbar";
import TrackHeader from "../../components/track/TrackHeader";
import TrackPreview from "../../components/track/TrackPreview";
import useTrackEditor from "../../components/track/useTrackEditor";

const POINT_HELP =
  "Click to add the next point, in race order: point 1 is the start/finish. Drag a point to move it, click the line to add one there, and select one and press Delete to remove it. Ctrl+Z undoes.";
const TIMER_HELP =
  "Click the line to put a sector timer there, where the timing system's sector timer is. Drag one along the line to move it, and select one and press Delete to remove it. Ctrl+Z undoes.";
const LOOP_HELP = " Three points make a loop; the overlay draws nothing until then.";

// The Track map page, opened from an event's card: trace the event's track over its layout
// image (Edit), see it as the overlay will draw it (Preview), and the estimated lap time the
// markers move at before a lap is flown. See docs/track-map-calculations.md, "The graphics".
function TrackPageContent() {
  const eventId = Number(useParams().id);
  const toast = useToast();
  const track = useTrackEditor(eventId, toast);
  const [mode, setMode] = useState("edit");
  const [tool, setTool] = useState("points");
  const [fade, setFade] = useState(0.5);
  const [run, setRun] = useState(0);
  const count = track.trace.points.length;

  return (
    <AdminLayout active="events">
      <TrackHeader event={track.event} count={count} saveState={track.saveState} mode={mode} onMode={setMode} />
      <section className="mt-2 flex flex-col gap-2 rounded-lg bg-card p-3">
        {mode === "edit" ? (
          <>
            <TraceToolbar track={track} tool={tool} onTool={setTool} fade={fade} onFade={setFade} />
            <TraceCanvas
              trace={track.trace}
              aspect={track.aspect}
              layoutUrl={track.layoutUrl}
              fade={fade}
              tool={tool}
              edit={track.edit}
              remember={track.remember}
              undo={track.undo}
            />
            <p className="text-sm text-muted-foreground">{tool === "timers" ? TIMER_HELP : POINT_HELP}{count < 3 && LOOP_HELP}</p>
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
            <TrackPreview points={track.trace.points} sectorTimers={track.trace.sectorTimers} aspect={track.aspect} run={run} />
          </>
        )}
      </section>
      {track.event && (
        <section className="mt-2 rounded-lg bg-card p-3">
          <EstimatedLapTime key={track.event.id} event={track.event} toast={toast} />
        </section>
      )}
    </AdminLayout>
  );
}

export default function TrackPage() {
  return (
    <ToastProvider>
      <TrackPageContent />
    </ToastProvider>
  );
}
