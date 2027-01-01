import { lazy, Suspense, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import useAskBeforeLeaving from "../../hooks/useAskBeforeLeaving";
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
import SaveTrack from "./SaveTrack";
import TrackHeading from "./TrackHeading";
import TrackPreview from "./TrackPreview";
import { choosingAt, eventTrackAt, trackAt } from "./trackAddress";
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
// column beside it. `track` is useTrackEditor's, loaded, and `event` the one it is open for, if any.
function TrackEditor({ event, track }) {
  const lit = useLitGates(event?.id);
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

// The Layout and Lights tabs of an event's track share what is on the map. Any other address is another page.
const isLeaving = (now, next) => now.search !== next.search || ![now, next].every(({ pathname }) => ["/track", "/track/lights"].includes(pathname));

// Asking how to save `track` (useTrackEditor's): `ask()` does when Save is pressed, and leaving the page with changes does by
// itself. `question` is what to draw meanwhile, or null. `event` and `isNew` are TrackMapView's.
function useSaving({ track, event, isNew, toast }) {
  const navigate = useNavigate();
  const blocker = useAskBeforeLeaving(track.unsaved, isLeaving);
  const [isAsking, setIsAsking] = useState(false);
  const isBlocked = blocker.state === "blocked";

  const onSaved = ({ id }, usedAt) => {
    setIsAsking(false);
    if (isBlocked) return blocker.proceed();
    if (!isNew && id === track.stored.id) return undefined;
    // The page goes with the track just made: as the event's, where that was changed to it, or else by itself.
    return navigate(event && usedAt.includes(event.id) ? eventTrackAt(event) : trackAt(id), { replace: true, state: { isKept: true } });
  };
  const onClose = () => {
    setIsAsking(false);
    if (isBlocked) blocker.reset();
  };
  const question = (isAsking || isBlocked) && <SaveTrack event={event} track={track} toast={toast} onLeave={isBlocked ? () => blocker.proceed() : null} onSaved={onSaved} onClose={onClose} />;
  return { ask: () => setIsAsking(true), question };
}

// The track's course or its lights, `view` being the tab, "" for Layout.
function Tab({ event, track, view, toast }) {
  const look = useLook(event?.id, toast);
  if (track.loadState !== "loaded") return <p className="p-4 text-sm text-muted-foreground">{track.loadState === "failed" ? "The track could not be loaded. Reload the page to try again." : "Loading…"}</p>;
  if (!view) return <TrackEditor event={event} track={track} />;
  return look.look && <LightsView event={event} track={track} editing={look} toast={toast} />;
}

// A track: its heading, then its course, and for one opened as the track of an `event`, the lights there, each under a tab
// (docs/design/track-page.md). It is the one that event uses, or the one whose id is `trackId`, or with `isNew` one to
// draw, for `event` if given. `view` is the tab. An event with no track yet goes to All tracks to choose one.
export default function TrackMapView({ event, trackId, isNew, view, onChanged, toast }) {
  const { state } = useLocation();
  const path = trackId ? `/api/tracks/${trackId}` : `/api/events/${event?.id}/track`;
  const track = useTrackEditor(isNew ? null : path, { isKept: Boolean(state?.isKept), toast });
  const saving = useSaving({ track, event, isNew, toast });

  // The Lights tab has things to set up before there is a track.
  const isMissing = track.loadState === "loaded" && !track.stored && !isNew;
  if (isMissing && !view) return <Navigate to={choosingAt(event.id)} state={{ opening: true }} replace />;
  const views = [
    ["", "Layout"],
    ["lights", "Lights"],
  ];
  return (
    <div className="roomy:flex roomy:min-h-0 roomy:flex-1 roomy:flex-col">
      <TrackHeading event={event} track={track} onSave={saving.ask} onChanged={onChanged} toast={toast} />
      <section aria-label="Course" className="flex flex-col overflow-hidden rounded-lg bg-card roomy:min-h-0 roomy:flex-1">
        {event && !isNew && <ViewSwitch look="attached" label="Track" views={views.map(([key, label]) => [eventTrackAt(event, key), label])} />}
        <Tab event={event} track={track} view={view} toast={toast} />
      </section>
      {saving.question}
    </div>
  );
}
