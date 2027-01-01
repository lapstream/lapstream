import { useSearchParams } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import AllTracks from "../../components/track/AllTracks";
import useEvents from "../../hooks/useEvents";

// The All tracks page, one level above an event's own track (docs/design/track-page.md, 10). `?event=` is the event a
// track is being chosen for, as that is often before it is active; the active one without it.
function AllTracksContent() {
  const [params] = useSearchParams();
  const toast = useToast();
  const { events, opening } = useEvents(toast);

  if (events === null) return <AdminLayout active="track" />;
  const event = events.find(({ id }) => id === Number(params.get("event"))) ?? opening ?? null;
  return (
    <AdminLayout active="track" event={event} fill>
      <AllTracks key={event?.id} event={event} toast={toast} />
    </AdminLayout>
  );
}

export default function AllTracksPage() {
  return (
    <ToastProvider>
      <AllTracksContent />
    </ToastProvider>
  );
}
