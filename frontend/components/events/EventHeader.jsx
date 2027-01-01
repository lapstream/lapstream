import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Copy, Route, Trash2, Workflow } from "lucide-react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { api } from "@/lib/api";
import useRaceData from "../../hooks/useRaceData";
import { eventTrackAt } from "../track/trackAddress";

// The chosen event, at the head of the Events page's right-hand column, with what is done to it as
// a whole: making it the active event, opening its format or its track, duplicating it and deleting it. Calls `onChanged` after a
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

  const active = Boolean(event.isActive);
  // The server refuses to change which event is active, or delete it, while a timing source runs
  // or is paused, and the feed names the source until it stops.
  const timing = Boolean(useRaceData().data?.normalized?.source?.type);
  const remove = async () => {
    const asked = `Delete ${event.name}? This removes its sessions and races.`;
    if (!window.confirm(active ? `${asked} It's the active event, so no event will be active until you make one active.` : asked)) return;
    if (await act(() => api.del(`/api/events/${event.id}`), "Event deleted")) navigate("/events");
  };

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
      <div className="flex flex-wrap gap-1.5">
        {!active && (
          <Button tone="primary" size="sm" onClick={activate} disabled={timing || saving} title={timing ? "Stop the timing before making another event active" : undefined}>
            Make active
          </Button>
        )}
        <Button size="sm" onClick={() => navigate(active ? "/format" : `/format/canvas?event=${event.id}`)} title="Set out what this event is meant to run">
          <Workflow size={14} aria-hidden="true" />
          Format
        </Button>
        <Button size="sm" onClick={() => navigate(eventTrackAt(event))} title="Choose or draw the track this event flies">
          <Route size={14} aria-hidden="true" />
          Track
        </Button>
        <Button size="sm" onClick={duplicate} disabled={saving} title="A new event set up like this one: its details, format, penalties, timers, track map, lights and branding, with no races">
          <Copy size={14} aria-hidden="true" />
          Duplicate
        </Button>
        <Button
          tone="danger"
          size="sm"
          onClick={remove}
          disabled={(active && timing) || saving}
          title={active && timing ? "Stop the timing before deleting the active event" : undefined}
        >
          <Trash2 size={14} aria-hidden="true" />
          Delete
        </Button>
      </div>
    </header>
  );
}
