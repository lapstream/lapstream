import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, Edit3, Route, Star, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { api } from "@/lib/api";

// One event in the Events page's list: making it the active event, duplicating it, deleting it,
// opening its settings (`onEdit`) and its Track map page. Calls `onChanged` after a change, so
// the page reloads its list.
export default function EventCard({ evt, onEdit, onChanged, toast }) {
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();

  // Runs one of the card's actions (`call`, to the server), then reloads the list and says
  // `done`, or what went wrong. Answers with what the server sent, or null when it failed.
  const act = async (call, done) => {
    setSaving(true);
    try {
      const data = await call();
      await onChanged();
      toast(typeof done === "function" ? done(data) : done, "success");
      return data;
    } catch (err) {
      toast(err.message, "error");
      return null;
    } finally {
      setSaving(false);
    }
  };

  // Mark this event as active.
  const activateEvent = () => act(() => api.post(`/api/events/${evt.id}/activate`), "Active event updated");

  // Copies this event's setup into a new event, then opens the copy's settings to rename it.
  const duplicateEvent = async () => {
    const copy = await act(() => api.post(`/api/events/${evt.id}/duplicate`), (made) => `Made ${made.name}`);
    if (copy) onEdit(copy);
  };

  // Delete this event if it is not active.
  const deleteEvent = () => {
    if (evt.isActive) {
      toast("Switch to another active event before deleting this one", "warning");
      return;
    }
    if (!window.confirm("Delete this event? This will remove its sessions and races.")) return;
    act(() => api.del(`/api/events/${evt.id}`), "Event deleted");
  };

  return (
    <div className="rounded-lg bg-card flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="font-cond text-lg font-semibold">{evt.name}</div>
            {Boolean(evt.isActive) && (
              <span className="flex items-center gap-1 rounded-full bg-ok/10 px-2 py-0.5 text-xs text-ok">
                <Star size={14} />
                Active
              </span>
            )}
          </div>
          <div className="text-xs text-faint-foreground">
            Created {evt.createdAt ? new Date(evt.createdAt).toLocaleString() : "—"}
          </div>
          <div className="text-xs text-faint-foreground">
            Judging: {evt.judgingEnabled ? "On" : "Off"}
          </div>
          <div className="text-xs text-faint-foreground">
            Track map: {evt.trackPoints ? `${evt.trackPoints} points` : "not traced"}
          </div>
        </div>
        <Button tone="quiet" size="sm" onClick={() => onEdit(evt)} title="Edit" aria-label={`Edit ${evt.name}`}>
          <Edit3 size={16} aria-hidden="true" />
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <Button onClick={activateEvent} disabled={evt.isActive || saving}>
          {evt.isActive ? "Current" : "Set Active"}
        </Button>
        <Button onClick={() => navigate(`/events/${evt.id}/track`)}>
          <Route size={14} aria-hidden="true" />
          Track map
        </Button>
        <Button onClick={duplicateEvent} disabled={saving} title="A new event set up like this one: settings, format, penalties, track map and overlay CSS, with no races">
          <Copy size={14} aria-hidden="true" />
          Duplicate
        </Button>
        <Button tone="danger" onClick={deleteEvent} disabled={evt.isActive || saving}>
          <Trash2 size={14} aria-hidden="true" />
          Delete
        </Button>
      </div>
    </div>
  );
}
