import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import AllFormats from "../../components/format/AllFormats";
import useEventAsked from "../../hooks/useEventAsked";

// The one of the event's disciplines that `key` names, `{ key, name }`: undefined while it loads, and null where there
// is none.
function useDiscipline(eventId, key, toast) {
  const [disciplines, setDisciplines] = useState(null);
  useEffect(() => {
    if (!key || !eventId) return;
    api.get(`/api/events/${eventId}/entrants`).then(
      (entered) => setDisciplines(entered.disciplines),
      (error) => toast(error.message, "error")
    );
  }, [eventId, key, toast]);
  if (!key || !eventId) return null;
  return disciplines ? (disciplines.find((one) => one.key === key) ?? null) : undefined;
}

// The All formats page, one level above an event's own format (docs/design/format-graph.md, "All formats").
// `?discipline=` is for choosing the format that one of the event's disciplines starts from.
function AllFormatsContent() {
  const [params] = useSearchParams();
  const toast = useToast();
  const event = useEventAsked(toast);
  const discipline = useDiscipline(event?.id, params.get("discipline"), toast);

  if (event === undefined || discipline === undefined) return <AdminLayout active="format" />;
  return (
    <AdminLayout active="format" event={event} fill>
      <AllFormats key={`${event?.id}:${discipline?.key}`} event={event} discipline={discipline} toast={toast} />
    </AdminLayout>
  );
}

export default function AllFormatsPage() {
  return (
    <ToastProvider>
      <AllFormatsContent />
    </ToastProvider>
  );
}
