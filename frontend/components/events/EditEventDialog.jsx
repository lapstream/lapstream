import { useState } from "react";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Eyebrow } from "../ui/eyebrow";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";

// The built-in overlay themes, as [key, label]: the keys raceStore/events.js accepts, each but the
// default a sheet in styles/overlays/themes/.
const OVERLAY_THEMES = [
  ["default", "Default (navy)"],
  ["green-and-gold", "Green and gold"],
  ["light", "Light"],
];

// The Events page's "Edit event" dialog, in two columns as the screen allows: the event itself on
// the left, its laps counted and overlay theme on the right. The event's other settings are
// edited where they are used, for the active event: the pads check on Timing, the estimated lap
// time on its Track map, the penalty list on Judging's setup, and the overlay CSS on Overlays.
// Calls `onSaved` after the settings save, so the page reloads its list, then `onClose`.
export default function EditEventDialog({ event, onClose, onSaved, toast }) {
  const [name, setName] = useState(event.name);
  const [organiser, setOrganiser] = useState(event.organiser || "");
  const [location, setLocation] = useState(event.location || "");
  const [spokenName, setSpokenName] = useState(event.spokenName || "");
  const [spokenOrganiser, setSpokenOrganiser] = useState(event.spokenOrganiser || "");
  const [spokenLocation, setSpokenLocation] = useState(event.spokenLocation || "");
  const [scoringLaps, setScoringLaps] = useState(Number.isFinite(event.scoringLaps) ? String(event.scoringLaps) : "");
  const [overlayTheme, setOverlayTheme] = useState(event.overlayTheme || "default");
  const [saving, setSaving] = useState(false);

  // Save the event's settings.
  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/api/events/${event.id}`, {
        name,
        organiser,
        location,
        spokenName,
        spokenOrganiser,
        spokenLocation,
        // Blank falls back to the club standard of 3 rather than clearing it: there is
        // no "no scoring window" state, so the chain always ends in a usable number.
        scoringLaps: scoringLaps.trim() === "" ? null : Number(scoringLaps),
        overlayTheme,
      });
      await onSaved();
      toast("Event updated", "success");
      onClose();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      title="Edit event"
      subtitle={`#${event.id}`}
      onClose={onClose}
      className="max-w-6xl"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="primary" onClick={save} disabled={saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </>
      }
    >
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        <div className="space-y-6">
          <section className="space-y-3">
            <Eyebrow>The event</Eyebrow>
            <div>
              <label htmlFor="event-name" className="mb-1 block text-sm text-muted-foreground">Event name</label>
              <input id="event-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} disabled={saving} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="event-organiser" className="mb-1 block text-sm text-muted-foreground">Organiser</label>
                <input
                  id="event-organiser"
                  className={inputClass}
                  value={organiser}
                  onChange={(e) => setOrganiser(e.target.value)}
                  placeholder="e.g. BDRA"
                  disabled={saving}
                />
              </div>
              <div>
                <label htmlFor="event-location" className="mb-1 block text-sm text-muted-foreground">Location</label>
                <input
                  id="event-location"
                  className={inputClass}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Buckminster"
                  disabled={saving}
                />
              </div>
            </div>
            <p className="text-xs text-faint-foreground">
              Shown together above the event name in the pilot grid&apos;s title block, as
              &quot;Organiser - Location&quot;. Leave either blank to omit it.
            </p>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="event-spoken-name" className="mb-1 block text-sm text-muted-foreground">Say the name as</label>
                <input id="event-spoken-name" className={inputClass} value={spokenName} onChange={(e) => setSpokenName(e.target.value)} disabled={saving} />
              </div>
              <div>
                <label htmlFor="event-spoken-organiser" className="mb-1 block text-sm text-muted-foreground">Say the organiser as</label>
                <input id="event-spoken-organiser" className={inputClass} value={spokenOrganiser} onChange={(e) => setSpokenOrganiser(e.target.value)} disabled={saving} placeholder="e.g. B D R A" />
              </div>
              <div>
                <label htmlFor="event-spoken-location" className="mb-1 block text-sm text-muted-foreground">Say the location as</label>
                <input id="event-spoken-location" className={inputClass} value={spokenLocation} onChange={(e) => setSpokenLocation(e.target.value)} disabled={saving} />
              </div>
            </div>
            <p className="text-xs text-faint-foreground">
              How the commentary voice says each, spelled as it sounds, when it welcomes everyone to
              the event. Leave empty to say it as written.
            </p>
          </section>
        </div>
        <div className="space-y-6">
          <section className="space-y-3">
            <Eyebrow>Scoring</Eyebrow>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="event-scoring-laps" className="mb-1 block text-sm text-muted-foreground">Laps counted</label>
                <input
                  id="event-scoring-laps"
                  className={inputClass}
                  type="number"
                  min="1"
                  value={scoringLaps}
                  onChange={(e) => setScoringLaps(e.target.value)}
                  placeholder="3"
                  disabled={saving}
                />
                <p className="mt-1 text-xs text-faint-foreground">
                  How many laps this event scores and compares on &mdash; the yardstick every
                  pilot&apos;s personal best is measured at, so it rarely changes within an
                  event. A ranking group uses this unless it sets its own. Not the same thing
                  as the race distance, also set on the ranking group: a race can score
                  best-3-consecutive while letting pilots fly five or six.
                </p>
              </div>
            </div>
          </section>
          <section className="space-y-3">
            <Eyebrow>Overlays</Eyebrow>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="event-overlay-theme" className="mb-1 block text-sm text-muted-foreground">Theme</label>
                <select
                  id="event-overlay-theme"
                  className={inputClass}
                  value={overlayTheme}
                  onChange={(e) => setOverlayTheme(e.target.value)}
                  disabled={saving}
                >
                  {OVERLAY_THEMES.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-xs text-faint-foreground">
              The colours and shapes every overlay draws in. Overlay CSS uploaded on the Overlays
              page goes on top, for anything the event changes.
            </p>
          </section>
        </div>
      </div>
    </Dialog>
  );
}
