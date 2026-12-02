import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Copy, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { api } from "@/lib/api";

// The chosen event, at the head of the Events page's right-hand column, with what is done to it as
// a whole: making it the active event, duplicating it and deleting it. Calls `onChanged` after a
// change, so the page reloads its list.
export default function EventHeader({ event, onChanged, toast }) {
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();

  // Runs one action against the server, then reloads the list and says `done`, or what went
  // wrong. Answers with what the server sent, or null when it failed.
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

  const activate = () => act(() => api.post(`/api/events/${event.id}/activate`), "Active event updated");

  // The copy opens on its Details, to be renamed.
  const duplicate = async () => {
    const copy = await act(() => api.post(`/api/events/${event.id}/duplicate`), (made) => `Made ${made.name}`);
    if (copy) navigate(`/events/${copy.id}`);
  };

  const remove = async () => {
    if (!window.confirm(`Delete ${event.name}? This removes its sessions and races.`)) return;
    if (await act(() => api.del(`/api/events/${event.id}`), "Event deleted")) navigate("/events");
  };

  const active = Boolean(event.isActive);
  return (
    <header className="space-y-2 pb-4 shadow-[inset_0_-1px_0_var(--secondary)]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Eyebrow>Event #{event.id}</Eyebrow>
          <h1 className="font-cond text-xl font-semibold">{event.name}</h1>
        </div>
        {active && (
          <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-ok/10 px-2.5 py-1 text-sm text-ok">
            <CheckCircle2 size={14} aria-hidden="true" />
            Active
          </span>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        {active
          ? "Races and results attach to its active session, and the overlays show it."
          : "Not active: the overlays show the active event, not this one, until you make it active."}
      </p>
      <div className="flex flex-wrap gap-2">
        {!active && (
          <Button tone="primary" size="sm" onClick={activate} disabled={saving}>
            Make active
          </Button>
        )}
        <Button size="sm" onClick={duplicate} disabled={saving} title="A new event set up like this one: its details, format, penalties, track map and branding, with no races">
          <Copy size={14} aria-hidden="true" />
          Duplicate
        </Button>
        <Button
          tone="danger"
          size="sm"
          onClick={remove}
          disabled={active || saving}
          title={active ? "Make another event active before deleting this one" : undefined}
        >
          <Trash2 size={14} aria-hidden="true" />
          Delete
        </Button>
      </div>
    </header>
  );
}
