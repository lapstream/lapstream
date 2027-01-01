import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import TrackMapView from "../../components/track/TrackMapView";
import useEventAsked from "../../hooks/useEventAsked";

const VIEWS = ["", "lights", "new"];

// The Track page: a course to look at and draw, and for an event the lights on it (docs/design/track-page.md). What is
// open is in its address (components/track/trackAddress.js).
function TrackPageContent() {
  const { view = "" } = useParams();
  const [params] = useSearchParams();
  const toast = useToast();
  const { event: asked, loadEvents } = useEventAsked(toast);

  if (asked === undefined) return <AdminLayout active="track" />;
  const isNew = view === "new";
  const trackId = Number(params.get("track")) || null;
  const event = trackId || (isNew && !params.has("event")) ? null : asked;
  if (!VIEWS.includes(view) || (view === "lights" && trackId)) return <Navigate to={`/track?${params}`} replace />;

  return (
    <AdminLayout active="track" fill>
      {event || trackId || isNew ? (
        <TrackMapView event={event} trackId={trackId} isNew={isNew} view={isNew ? "" : view} onChanged={loadEvents} toast={toast} />
      ) : (
        <p className="rounded-lg bg-card p-4 text-muted-foreground">
          There&apos;s no active event. Choose one on the{" "}
          <Link to="/events" className="text-link hover:underline">
            Events page
          </Link>
          , or open any track from{" "}
          <Link to="/track/all" className="text-link hover:underline">
            All tracks
          </Link>
          .
        </p>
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
