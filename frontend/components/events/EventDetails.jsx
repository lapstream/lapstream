import { useState } from "react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { inputClass } from "../ui/input";
import { ToggleSetInput } from "../format/fields";
import useScoreAgain from "../raceControl/ScoreAgain";
import { choices, COUNTDOWN_TIP, COUNTDOWNS } from "../format/words";
import { RACE_CHANNEL_OPTIONS } from "../../lib/frequencyCatalog";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

// The event's fields as typed, for the form and for telling whether it has changed.
const fieldsOf = (event) => ({
  name: event.name,
  organiser: event.organiser || "",
  location: event.location || "",
  spokenName: event.spokenName || "",
  spokenOrganiser: event.spokenOrganiser || "",
  spokenLocation: event.spokenLocation || "",
  scoringLaps: Number.isFinite(event.scoringLaps) ? String(event.scoringLaps) : "",
  channelsMhz: event.channelsMhz || [],
  minLapSeconds: String(event.minLapSeconds ?? ""),
  countdown: event.countdown || "random",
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

// How race control runs the event's races, unless a ranking group or bracket has settings of its
// own (format/RaceControlSection.jsx). No channels picked is the standard set for each race.
function RaceControlFields({ fields, set, disabled }) {
  return (
    <section aria-label="Race control" className="space-y-3">
      <Eyebrow>Race control</Eyebrow>
      <p className="text-xs text-faint-foreground">
        Used when Lapstream does the timing. A ranking group or bracket uses these unless you give it its own on the Format page.
      </p>
      <div>
        <p className="mb-1 text-sm text-muted-foreground">Channels</p>
        <div className="max-w-80">
          <ToggleSetInput
            label="Channels"
            value={fields.channelsMhz}
            options={RACE_CHANNEL_OPTIONS}
            disabled={disabled}
            onCommit={set("channelsMhz")}
          />
        </div>
        <p className="mt-1 text-xs text-faint-foreground">
          {fields.channelsMhz.length
            ? "Pilots keep the channel they last flew on if they can. If two flew on the same one, the better qualifier keeps it."
            : "None picked, so each race uses the channels that keep its number of pilots furthest apart."}
        </p>
      </div>
      <div>
        <div className="max-w-40">
          <Field id="event-min-lap" label="Minimum lap (seconds)" type="number" min="0" max="600" step="any" value={fields.minLapSeconds} onChange={set("minLapSeconds")} disabled={disabled} placeholder="3" />
        </div>
        <p className="mt-1 text-xs text-faint-foreground">A pass sooner than this after a pilot&apos;s last one doesn&apos;t count.</p>
      </div>
      <div>
        <label htmlFor="event-countdown" className="mb-1 block text-sm text-muted-foreground">
          Countdown
        </label>
        <select id="event-countdown" className={cn(inputClass, "max-w-52")} value={fields.countdown} onChange={(e) => set("countdown")(e.target.value)} disabled={disabled}>
          {choices(COUNTDOWNS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-faint-foreground">{COUNTDOWN_TIP}</p>
      </div>
    </section>
  );
}

// The Events page's Details view: the event's name, where and by whom, how the commentary voice
// says them, the laps it scores on, and how race control runs its races. Saved with its button, unlike the branding views'
// pickers: a half-typed name would otherwise reach the overlays. Calls `onChanged` after a save,
// so the page reloads its list.
export default function EventDetails({ event, onChanged, toast }) {
  const [fields, setFields] = useState(() => fieldsOf(event));
  const [saving, setSaving] = useState(false);
  const scoreAgain = useScoreAgain(event.id);
  const set = (name) => (value) => setFields((prev) => ({ ...prev, [name]: value }));
  const changed = Object.entries(fieldsOf(event)).some(([name, value]) => String(fields[name]) !== String(value));

  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.put(`/api/events/${event.id}`, {
        ...fields,
        // Blank falls back to the club standard of 3 rather than clearing it: there is
        // no "no scoring window" state, so the chain always ends in a usable number.
        scoringLaps: fields.scoringLaps.trim() === "" ? null : Number(fields.scoringLaps),
        channelsMhz: fields.channelsMhz.length ? fields.channelsMhz : null,
        minLapSeconds: fields.minLapSeconds.trim() === "" ? null : Number(fields.minLapSeconds),
      });
      // As the server stored them (trimmed), so the form doesn't read as changed.
      setFields(fieldsOf(saved));
      await onChanged();
      toast("Event updated", "success");
      scoreAgain.ask(saved.rulesChanged);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <form
        className="max-w-6xl space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="grid items-start gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          {/* Each field beside how the voice says it, a row each, so the pair reads as one. */}
          <section aria-label="The event" className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Eyebrow>On screen</Eyebrow>
            <Eyebrow>Said by the commentary voice</Eyebrow>
            <Field id="event-name" label="Event name" value={fields.name} onChange={set("name")} disabled={saving} />
            <Field id="event-spoken-name" label="Say the name as" value={fields.spokenName} onChange={set("spokenName")} disabled={saving} />
            <Field id="event-organiser" label="Organiser" value={fields.organiser} onChange={set("organiser")} disabled={saving} placeholder="e.g. BDRA" />
            <Field id="event-spoken-organiser" label="Say the organiser as" value={fields.spokenOrganiser} onChange={set("spokenOrganiser")} disabled={saving} placeholder="e.g. B D R A" />
            <Field id="event-location" label="Location" value={fields.location} onChange={set("location")} disabled={saving} placeholder="e.g. Buckminster" />
            <Field id="event-spoken-location" label="Say the location as" value={fields.spokenLocation} onChange={set("spokenLocation")} disabled={saving} />
            <p className="text-xs text-faint-foreground">
              The organiser and location are shown together above the event name in the pilot grid&apos;s title block, as &quot;Organiser -
              Location&quot;. Leave either blank to omit it.
            </p>
            <p className="text-xs text-faint-foreground">
              Spelled as it sounds, for when the voice welcomes everyone to the event. Leave empty to say it as written.
            </p>
          </section>
          <div className="space-y-6">
            <section className="space-y-3">
              <Eyebrow>Scoring</Eyebrow>
              <div className="max-w-40">
                <Field id="event-scoring-laps" label="Laps counted" type="number" min="1" value={fields.scoringLaps} onChange={set("scoringLaps")} disabled={saving} placeholder="3" />
              </div>
              <p className="text-xs text-faint-foreground">
                How many laps this event scores and compares on &mdash; the yardstick every pilot&apos;s personal best is measured at, so it rarely changes
                within an event. A ranking group uses this unless it sets its own. Not the same thing as the race distance, also set on the ranking group:
                a race can score best-3-consecutive while letting pilots fly five or six.
              </p>
            </section>
            <RaceControlFields fields={fields} set={set} disabled={saving} />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" tone="primary" disabled={saving || !changed}>
            {saving ? "Saving..." : "Save"}
          </Button>
          {changed && !saving && <span className="text-sm text-warn">Not saved yet</span>}
        </div>
      </form>
      {scoreAgain.dialog}
    </>
  );
}
