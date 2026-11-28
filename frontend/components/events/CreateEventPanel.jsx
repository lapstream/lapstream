import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";

// The Events page's "Create event" card: a name and whether it becomes the active event. Calls `onCreated` once the
// event exists, so the page reloads its list.
export default function CreateEventPanel({ onCreated, toast }) {
  const [newEvent, setNewEvent] = useState({ name: "", isActive: true });
  const [saving, setSaving] = useState(false);

  // Create a new event with optional active flag.
  const createEvent = async () => {
    if (!newEvent.name.trim()) {
      toast("Enter a name for the new event", "warning");
      return;
    }
    setSaving(true);
    try {
      await api.post("/api/events", newEvent);
      setNewEvent({ name: "", isActive: false });
      await onCreated();
      toast("Event created", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg bg-card p-4">
      <div className="mb-3 flex items-center gap-2">
        <Plus size={18} aria-hidden="true" />
        <div className="font-cond text-lg font-semibold">Create event</div>
      </div>
      <div className="space-y-3">
        <div>
          <label htmlFor="new-event-name" className="mb-1 block text-sm text-muted-foreground">Event name</label>
          <input
            id="new-event-name"
            className={inputClass}
            value={newEvent.name}
            onChange={(e) => setNewEvent((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="Winter Nationals"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={newEvent.isActive}
            onChange={(e) => setNewEvent((prev) => ({ ...prev, isActive: e.target.checked }))}
            className="h-4 w-4 accent-primary"
          />
          <span>Set as active after creating</span>
        </label>
        <Button tone="primary" className="w-full" onClick={createEvent} disabled={saving}>
          {saving ? "Saving..." : "Add Event"}
        </Button>
      </div>
    </div>
  );
}
