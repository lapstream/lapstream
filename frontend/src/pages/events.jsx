import { Navigate, useParams } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import { ViewSwitch } from "../../components/ui/view-switch";
import EventDetails from "../../components/events/EventDetails";
import EventHeading from "../../components/events/EventHeading";
import EventImagesPanel from "../../components/events/EventImagesPanel";
import EntrantsView from "../../components/events/EntrantsView";
import OverlayCssOverride from "../../components/events/OverlayCssOverride";
import ThemeValuesPanel from "../../components/events/ThemeValuesPanel";
import useEvents from "../../hooks/useEvents";

// Each view of an event: its address after /events/<id>/ (the bare address is Details), its tab's
// name, and what it shows.
const VIEWS = [
  ["", "Details", EventDetails],
  ["entrants", "Entrants", EntrantsView],
  ["images", "Images", EventImagesPanel],
  ["colours", "Colours", ThemeValuesPanel],
  ["overlay-css", "Overlay CSS", OverlayCssOverride],
];

// An event's own page: which event it is, over its views under their tabs. Everything that belongs to one event is set
// here, for any event, not only the active one; settings tied to a task stay where it is done (its track on Track, the
// pads check on Timing, the penalty list on Judging's setup). The bare /events opens the active event, and All events
// where none is active.
function EventsPageContent() {
  const { id, view = "" } = useParams();
  const toast = useToast();
  const list = useEvents(toast);
  const { events, loadEvents } = list;

  if (events === null) return <AdminLayout active="events" />;
  const event = events.find((each) => (id ? each.id === Number(id) : each.isActive));
  if (!event) return <Navigate to="/events/all" replace />;
  const shown = VIEWS.find(([key]) => key === view);
  if (!id || !shown) return <Navigate to={`/events/${event.id}`} replace />;

  const [, , Content] = shown;
  return (
    <AdminLayout active="events">
      <EventHeading event={event} list={list} />
      <section aria-label="The event's settings" className="rounded-lg bg-card">
        <ViewSwitch look="attached" label="Event settings" views={VIEWS.map(([key, label]) => [`/events/${event.id}${key ? `/${key}` : ""}`, label])} />
        <div className="p-4">
          <Content key={event.id} event={event} onChanged={loadEvents} toast={toast} />
        </div>
      </section>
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
