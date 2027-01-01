import { lazy, Suspense, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import LightsView from "../lights/LightsView";
import useLitGates from "../lights/useLitGates";
import useLook from "../lights/useLook";
import { ViewSwitch } from "../ui/view-switch";
import CourseList from "./CourseList";
import CourseMap from "./CourseMap";
import MapTools, { ViewTools, ZoomTools } from "./MapTools";
import { WHOLE_MAP } from "./mapZoom";
import opensIn3D from "./opensIn3D";
import RealSize from "./RealSize";
import TrackHeading from "./TrackHeading";
import TrackPreview from "./TrackPreview";
import useCourseEditing from "./useCourseEditing";
import useTrackEditor from "./useTrackEditor";

// The 3D library is large, so it loads with the first 3D view, and a page showing a track with no size goes without.
const Course3D = lazy(() => import("./Course3D"));

const HINTS = {
  "2d": "Drag anything to move it. The line follows. Scroll to zoom, and drag the map to move round it.",
  "3d": "Drag the ground to turn the view, or drag a gate to move it. Scroll to zoom.",
  preview: "A dot goes round at a steady rate, as a marker does between crossings.",
};

// The Layout tab: the course on its map, to edit from above or in 3D or as the overlay will draw it, with the side
// column beside it. `track` is useTrackEditor's, loaded.
function TrackEditor({ event, track }) {
  const lit = useLitGates(event.id);
  const [mode, setMode] = useState(() => (opensIn3D(track) ? "3d" : "2d"));
  const [look, setLook] = useState(WHOLE_MAP);
  const [fade, setFade] = useState(0.25);
  const [running, setRunning] = useState(false);
  const [day, setDay] = useState(false);
  const [view, setView] = useState({ from: "corner", asked: 0 });
  const [sizing, setSizing] = useState(false);
  const in3D = mode === "3d";
  const editing = useCourseEditing(track);
  const asking = in3D && (sizing || !track.size);
  const changeMode = (next) => {
    setMode(next);
    setRunning(false);
  };
  const giveSize = (size) => {
    track.giveSize(size);
    setSizing(false);
  };

  return (
    <div className="grid roomy:min-h-0 roomy:flex-1 roomy:grid-cols-[minmax(0,1fr)_380px] roomy:grid-rows-[minmax(0,1fr)]">
      <div className="relative h-[62vh] bg-field roomy:h-auto">
        {mode === "2d" && <CourseMap track={track} editing={editing} fade={fade} look={look} onLook={setLook} />}
        {in3D && track.size && (
          <Suspense fallback={<p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Loading 3D…</p>}>
            <Course3D track={track} editing={editing} fade={fade} day={day} view={view} />
          </Suspense>
        )}
        {mode === "preview" && <TrackPreview line={track.line} running={running} onDone={() => setRunning(false)} />}
        <MapTools track={track} editing={editing} mode={mode} onMode={changeMode} running={running} onRun={() => setRunning(!running)} fade={fade} onFade={setFade} onSize={() => setSizing(true)} />
        {asking ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 p-4">
            <RealSize size={track.size} hasLayout={Boolean(track.layoutUrl)} onSave={giveSize} onCancel={() => (track.size ? setSizing(false) : setMode("2d"))} />
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-x-2.5 bottom-2 flex flex-wrap items-end justify-between gap-2">
            <p className={`text-sm ${in3D && day ? "text-black" : "text-muted-foreground [text-shadow:0_1px_3px_#000]"}`}>{track.plan.course.length > 0 && HINTS[mode]}</p>
            {mode === "2d" && <ZoomTools look={look} onLook={setLook} />}
            {in3D && <ViewTools onLook={(from) => setView((now) => ({ from, asked: now.asked + 1 }))} day={day} onDay={setDay} />}
          </div>
        )}
      </div>
      <CourseList track={track} editing={editing} lit={lit} />
    </div>
  );
}

// An event's track: its heading, then the course and its lights, each under a tab (docs/design/track-page.md).
// `view` is the tab, "" for Layout. Opened on an event with nothing drawn, it goes to All tracks to choose one, unless that is where
// somebody has just said to draw a new one.
export default function TrackMapView({ event, view, onChanged, toast }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const choose = () => navigate(`/track/all?event=${event.id}`, { replace: true, state: { opening: true } });
  const track = useTrackEditor(event.id, toast, { onEmpty: view || state?.draw ? null : choose });
  const look = useLook(event.id, toast);

  return (
    <div className="roomy:flex roomy:min-h-0 roomy:flex-1 roomy:flex-col">
      <TrackHeading event={event} track={track} onChanged={onChanged} toast={toast} />
      <section aria-label="Course" className="flex flex-col overflow-hidden rounded-lg bg-card roomy:min-h-0 roomy:flex-1">
        <ViewSwitch
          look="attached"
          label="Track"
          views={[
            [`/track/${event.id}`, "Layout"],
            [`/track/${event.id}/lights`, "Lights"],
          ]}
        />
        {track.loadState !== "loaded" && <p className="p-4 text-sm text-muted-foreground">{track.loadState === "failed" ? "The track could not be loaded. Reload the page to try again." : "Loading…"}</p>}
        {track.loadState === "loaded" && !view && <TrackEditor event={event} track={track} />}
        {track.loadState === "loaded" && view && look.look && <LightsView event={event} track={track} editing={look} toast={toast} />}
      </section>
    </div>
  );
}
