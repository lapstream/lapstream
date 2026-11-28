import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Edit3, Route } from "lucide-react";
import { useNavigate } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import { Button } from "../../components/ui/button";
import { Eyebrow } from "../../components/ui/eyebrow";
import CreateEventPanel from "../../components/events/CreateEventPanel";
import EventCard from "../../components/events/EventCard";
import EditEventDialog from "../../components/events/EditEventDialog";
import { api } from "@/lib/api";

// The Events page: the active event, with its settings and track map a click away, and the list
// of events. Each panel owns its own state (components/events/); the page holds the list they all
// reload.
function EventsPageContent() {
  const [events, setEvents] = useState([]);
  const [editing, setEditing] = useState(null);
  const toast = useToast();
  const navigate = useNavigate();

  const activeEvent = events.find((e) => e.isActive);

  // Fetch the list of events from the backend.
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

  return (
    <AdminLayout active="events">
      <div className="mb-2 grid grid-cols-1 gap-2 lg:grid-cols-3">
        <div className="rounded-lg bg-card p-4 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <Eyebrow>Active event</Eyebrow>
              <div className="font-cond text-xl font-semibold">
                {activeEvent ? activeEvent.name : "No active event yet"}
              </div>
            </div>
            {activeEvent && (
              <div className="flex items-center gap-2 rounded-full bg-ok/10 px-3 py-1 text-sm text-ok">
                <CheckCircle2 size={16} />
                <span>Active</span>
              </div>
            )}
          </div>
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>Only one event can be active at a time. Races and results attach to the active event's active session.</p>
            <p>Use this page to prepare events ahead of time and switch when you start a new race day.</p>
          </div>
          {activeEvent && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={() => setEditing(activeEvent)}>
                <Edit3 size={14} aria-hidden="true" />
                Edit
              </Button>
              <Button onClick={() => navigate(`/events/${activeEvent.id}/track`)}>
                <Route size={14} aria-hidden="true" />
                Track map
              </Button>
            </div>
          )}
        </div>

        <CreateEventPanel onCreated={loadEvents} toast={toast} />
      </div>

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
        {events.map((evt) => (
          <EventCard key={evt.id} evt={evt} onEdit={setEditing} onChanged={loadEvents} toast={toast} />
        ))}
      </div>

      {editing && (
        <EditEventDialog key={editing.id} event={editing} onClose={() => setEditing(null)} onSaved={loadEvents} toast={toast} />
      )}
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
