import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import AllTracks from "../../components/track/AllTracks";
import useEventAsked from "../../hooks/useEventAsked";

// The All tracks page, one level above an event's own track (docs/design/track-page.md, 10).
function AllTracksContent() {
  const toast = useToast();
  const event = useEventAsked(toast);

  if (event === undefined) return <AdminLayout active="track" />;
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
