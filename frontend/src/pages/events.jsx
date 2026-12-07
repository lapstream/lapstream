import { useCallback, useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import { ViewSwitch } from "../../components/ui/view-switch";
import EventDetails from "../../components/events/EventDetails";
import EventHeader from "../../components/events/EventHeader";
import EventImagesPanel from "../../components/events/EventImagesPanel";
import EventList from "../../components/events/EventList";
import OverlayCssOverride from "../../components/events/OverlayCssOverride";
import ThemeValuesPanel from "../../components/events/ThemeValuesPanel";
import TrackMapView from "../../components/track/TrackMapView";
import { api } from "@/lib/api";

// Each view of an event: its address after /events/<id>/ (the bare address is Details), its tab's
// name, and what it shows.
const VIEWS = [
  ["", "Details", EventDetails],
  ["images", "Images", EventImagesPanel],
  ["colours", "Colours", ThemeValuesPanel],
  ["overlay-css", "Overlay CSS", OverlayCssOverride],
  ["track", "Track map", TrackMapView],
];

// The Events page, split as the Format page is: the chosen event's views on the left, under their
// tabs, and down the right the event itself (Make active, Duplicate, Delete) over the list of
// events. Everything that belongs to one event is set here, for any event, not only the active
// one; settings tied to a task stay where it is done (the pads check on Timing, the penalty list
// on Judging's setup). The bare /events opens the active event.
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
  const shown = VIEWS.find(([key]) => key === view);
  if (!event) {
    const opening = events.find((e) => e.isActive) || events[0];
    if (opening) return <Navigate to={`/events/${opening.id}`} replace />;
  } else if (!shown) {
    return <Navigate to={`/events/${event.id}`} replace />;
  }

  const Content = shown?.[2];
  return (
    <AdminLayout active="events">
      <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0 self-start rounded-lg bg-card">
          {event ? (
            <>
              <ViewSwitch
                look="attached"
                label="Event settings"
                views={VIEWS.map(([key, label]) => [`/events/${event.id}${key ? `/${key}` : ""}`, label])}
              />
              <div className="p-4">
                <Content key={event.id} event={event} onChanged={loadEvents} toast={toast} />
              </div>
            </>
          ) : (
            <p className="p-4 text-muted-foreground">No events yet. Create one to start.</p>
          )}
        </section>
        <aside className="flex flex-col gap-4 self-start rounded-lg bg-card p-3">
          {event && <EventHeader event={event} onChanged={loadEvents} toast={toast} />}
          <EventList events={events} selectedId={event?.id} view={view} onCreated={loadEvents} toast={toast} />
        </aside>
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
