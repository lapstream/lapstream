import { useState } from "react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";

// The event's fields as typed, for the form and for telling whether it has changed.
const fieldsOf = (event) => ({
  name: event.name,
  organiser: event.organiser || "",
  location: event.location || "",
  spokenName: event.spokenName || "",
  spokenOrganiser: event.spokenOrganiser || "",
  spokenLocation: event.spokenLocation || "",
  scoringLaps: Number.isFinite(event.scoringLaps) ? String(event.scoringLaps) : "",
});

// One labelled text box of the form.
function Field({ id, label, value, onChange, disabled, ...input }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm text-muted-foreground">
        {label}
      </label>
      <input id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} {...input} />
    </div>
  );
}

// The Events page's Details view: the event's name, where and by whom, how the commentary voice
// says them, and the laps it scores on. Saved with its button, unlike the Branding view's
// pickers: a half-typed name would otherwise reach the overlays. Calls `onChanged` after a save,
// so the page reloads its list.
export default function EventDetails({ event, onChanged, toast }) {
  const [fields, setFields] = useState(() => fieldsOf(event));
  const [saving, setSaving] = useState(false);
  const set = (name) => (value) => setFields((prev) => ({ ...prev, [name]: value }));
  const changed = Object.entries(fieldsOf(event)).some(([name, value]) => fields[name] !== value);

  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.put(`/api/events/${event.id}`, {
        ...fields,
        // Blank falls back to the club standard of 3 rather than clearing it: there is
        // no "no scoring window" state, so the chain always ends in a usable number.
        scoringLaps: fields.scoringLaps.trim() === "" ? null : Number(fields.scoringLaps),
      });
      // As the server stored them (trimmed), so the form doesn't read as changed.
      setFields(fieldsOf(saved));
      await onChanged();
      toast("Event updated", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="space-y-6 rounded-lg bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <section className="space-y-3">
        <Eyebrow>The event</Eyebrow>
        <Field id="event-name" label="Event name" value={fields.name} onChange={set("name")} disabled={saving} />
        <div className="grid grid-cols-2 gap-3">
          <Field id="event-organiser" label="Organiser" value={fields.organiser} onChange={set("organiser")} disabled={saving} placeholder="e.g. BDRA" />
          <Field id="event-location" label="Location" value={fields.location} onChange={set("location")} disabled={saving} placeholder="e.g. Buckminster" />
        </div>
        <p className="text-xs text-faint-foreground">
          Shown together above the event name in the pilot grid&apos;s title block, as &quot;Organiser - Location&quot;. Leave either blank to omit it.
        </p>
        <div className="grid grid-cols-3 gap-3">
          <Field id="event-spoken-name" label="Say the name as" value={fields.spokenName} onChange={set("spokenName")} disabled={saving} />
          <Field id="event-spoken-organiser" label="Say the organiser as" value={fields.spokenOrganiser} onChange={set("spokenOrganiser")} disabled={saving} placeholder="e.g. B D R A" />
          <Field id="event-spoken-location" label="Say the location as" value={fields.spokenLocation} onChange={set("spokenLocation")} disabled={saving} />
        </div>
        <p className="text-xs text-faint-foreground">
          How the commentary voice says each, spelled as it sounds, when it welcomes everyone to the event. Leave empty to say it as written.
        </p>
      </section>
      <section className="space-y-3">
        <Eyebrow>Scoring</Eyebrow>
        <div className="max-w-40">
          <Field id="event-scoring-laps" label="Laps counted" type="number" min="1" value={fields.scoringLaps} onChange={set("scoringLaps")} disabled={saving} placeholder="3" />
        </div>
        <p className="text-xs text-faint-foreground">
          How many laps this event scores and compares on &mdash; the yardstick every pilot&apos;s personal best is measured at, so it rarely changes
          within an event. A ranking group uses this unless it sets its own. Not the same thing as the race distance, also set on the ranking group: a
          race can score best-3-consecutive while letting pilots fly five or six.
        </p>
      </section>
      <div className="flex items-center gap-3">
        <Button type="submit" tone="primary" disabled={saving || !changed}>
          {saving ? "Saving..." : "Save"}
        </Button>
        {changed && !saving && <span className="text-sm text-warn">Not saved yet</span>}
      </div>
    </form>
  );
}
