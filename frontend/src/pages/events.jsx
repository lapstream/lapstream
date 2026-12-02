import { useCallback, useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import { ViewSwitch } from "../../components/ui/view-switch";
import EventBranding from "../../components/events/EventBranding";
import EventDetails from "../../components/events/EventDetails";
import EventHeader from "../../components/events/EventHeader";
import EventList from "../../components/events/EventList";
import TrackMapView from "../../components/track/TrackMapView";
import { api } from "@/lib/api";

// Each view of an event by its address after /events/<id>/; the bare address is Details.
const VIEW_CONTENT = { "": EventDetails, branding: EventBranding, track: TrackMapView };

// The Events page: the list of events down the right, and the chosen one's settings on the left,
// in views (/events/<id>, /events/<id>/branding, /events/<id>/track). Everything that belongs to
// one event is set here, for any event, not only the active one; settings that are tied to a
// task stay where it is done (the pads check on Timing, the penalty list on Judging's setup).
// The bare /events opens the active event.
function EventsPageContent() {
  const { id, view = "" } = useParams();
  const [events, setEvents] = useState(null);
  const toast = useToast();

  const loadEvents = useCallback(async () => {
    try {
      setEvents((await api.get("/api/events")) || []);
    } catch (err) {
      toast(err.message, "error");
    }
  }, [toast]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  if (events === null) return <AdminLayout active="events" />;
  const event = events.find((e) => e.id === Number(id));
  if (!event) {
    const opening = events.find((e) => e.isActive) || events[0];
    if (opening) return <Navigate to={`/events/${opening.id}`} replace />;
  } else if (!Object.hasOwn(VIEW_CONTENT, view)) {
    return <Navigate to={`/events/${event.id}`} replace />;
  }

  const Content = VIEW_CONTENT[view];
  return (
    <AdminLayout active="events">
      <div className="grid grid-cols-1 items-start gap-2 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          {event ? (
            <>
              <EventHeader event={event} onChanged={loadEvents} toast={toast} />
              <ViewSwitch
                label="Event settings"
                views={[
                  [`/events/${event.id}`, "Details"],
                  [`/events/${event.id}/branding`, "Branding"],
                  [`/events/${event.id}/track`, "Track map"],
                ]}
              />
              <Content key={event.id} event={event} onChanged={loadEvents} toast={toast} />
            </>
          ) : (
            <p className="rounded-lg bg-card p-4 text-muted-foreground">No events yet. Create one to start.</p>
          )}
        </div>
        <EventList events={events} selectedId={event?.id} view={view} onCreated={loadEvents} toast={toast} />
      </div>
    </AdminLayout>
  );
}

export default function EventsPage() {
  return (
    <ToastProvider>
      <EventsPageContent />
    </ToastProvider>
  );
}
