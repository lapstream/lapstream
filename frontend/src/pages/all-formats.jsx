import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import AllFormats from "../../components/format/AllFormats";
import useEventAsked from "../../hooks/useEventAsked";

// Who is entered in the event, as GET /api/events/:id/entrants answers: undefined while it loads, and null where there
// is no event or it can't be read.
function useEntered(eventId, toast) {
  const [entered, setEntered] = useState(undefined);
  useEffect(() => {
    if (!eventId) return;
    api.get(`/api/events/${eventId}/entrants`).then(setEntered, (error) => {
      toast(error.message, "error");
      setEntered(null);
    });
  }, [eventId, toast]);
  return eventId ? entered : null;
}

// The All formats page, one level above an event's own format (docs/design/format-graph.md, "All formats").
// `?discipline=` is for choosing the format that one of the event's disciplines starts from.
function AllFormatsContent() {
  const [params] = useSearchParams();
  const toast = useToast();
  const event = useEventAsked(toast);
  const entered = useEntered(event?.id, toast);
  const key = params.get("discipline");

  // Without the disciplines it would offer to change the whole event's format, and not the one asked for.
  const isUnread = Boolean(key && event) && entered === null;
  if (event === undefined || entered === undefined || isUnread) return <AdminLayout active="format" />;
  const discipline = entered?.disciplines.find((one) => one.key === key) ?? null;
  const flying = entered?.entrants.filter(({ disciplines }) => !discipline || disciplines.includes(discipline.key)) ?? [];
  return (
    <AdminLayout active="format" event={event} fill>
      <AllFormats key={`${event?.id}:${discipline?.key}`} event={event} discipline={discipline} entered={flying.length} toast={toast} />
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
