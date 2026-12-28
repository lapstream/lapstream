import { Link, Navigate, useParams } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import TrackMapView from "../../components/track/TrackMapView";
import useEvents from "../../hooks/useEvents";

// The Track page: the course an event flies (docs/design/track-page.md). Any event's, at /track/<id>, as a
// track is often drawn before its event is active; the bare /track opens the active event's.
function TrackPageContent() {
  const { id } = useParams();
  const toast = useToast();
  const { events, opening, loadEvents } = useEvents(toast);

  if (events === null) return <AdminLayout active="track" />;
  const event = events.find((e) => e.id === Number(id));
  if (!event && opening) return <Navigate to={`/track/${opening.id}`} replace />;

  return (
    <AdminLayout active="track" fill>
      {event ? (
        <TrackMapView key={event.id} event={event} onChanged={loadEvents} toast={toast} />
      ) : (
        <p className="rounded-lg bg-card p-4 text-muted-foreground">
          Each event has a track of its own, and there are no events yet.{" "}
          <Link to="/events" className="text-link hover:underline">
            Make one on the Events page
          </Link>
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
