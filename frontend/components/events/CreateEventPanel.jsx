import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";
import { useSharedRaceData } from "../raceDataContext";

// The new event form at the head of the Events page's list: a name and whether it becomes the
// active event. Calls `onCreated` once the event exists, so the page reloads its list, then opens
// the new event's Details.
export default function CreateEventPanel({ onCreated, toast }) {
  const [name, setName] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();
  // The active event can't change while a timing source runs or is paused, so neither can this be it.
  const timing = Boolean(useSharedRaceData()?.data?.normalized?.source?.type);

  const createEvent = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      toast("Enter a name for the new event", "warning");
      return;
    }
    setSaving(true);
    try {
      const made = await api.post("/api/events", { name, isActive: isActive && !timing });
      setName("");
      setIsActive(false);
      await onCreated();
      toast("Event created", "success");
      navigate(`/events/${made.id}`);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={createEvent} className="space-y-2">
      <label htmlFor="new-event-name" className="block text-sm text-muted-foreground">
        New event
      </label>
      <div className="flex gap-2">
        <input id="new-event-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Winter Nationals" />
        <Button type="submit" tone="primary" disabled={saving}>
          <Plus size={14} aria-hidden="true" />
          Add
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm text-muted-foreground" title={timing ? "Stop the timing before making another event active" : undefined}>
        <input type="checkbox" checked={isActive && !timing} disabled={timing} onChange={(e) => setIsActive(e.target.checked)} className="h-4 w-4 accent-primary" />
        <span>Make it the active event</span>
      </label>
    </form>
  );
}
