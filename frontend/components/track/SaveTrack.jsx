import { useState } from "react";
import { racedAt } from "@/lib/findByEvent";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { inputClass } from "../ui/input";

// What overwriting a track does to the events that have flown it.
function flownWords(flown) {
  if (flown.length === 1) return `Flown at ${flown[0].name}. If you overwrite it, that event will show the changed track too.`;
  return `Flown at ${flown.length} events. If you overwrite it, they will show the changed track too.`;
}

// The name of a new track, with the button that saves it.
function NameForm({ suggested, tone, label, busy, autoFocus, onSave, children }) {
  const [name, setName] = useState(suggested);
  const submit = (e) => {
    e.preventDefault();
    onSave(name.trim());
  };
  return (
    <form onSubmit={submit} className="grid gap-2.5">
      <div className="flex gap-2">
        <input aria-label="Name for the new track" placeholder="A name for it" value={name} autoFocus={autoFocus} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} className={`${inputClass} flex-1`} />
        <Button tone={tone} type="submit" className="min-w-24" disabled={busy || !name.trim()}>
          {label}
        </Button>
      </div>
      {children}
    </form>
  );
}

// Asks how to save what is on the map: over the track it was opened from, or as another (docs/design/track-page.md, 19).
// One never saved only needs a name, and `event` is the one it is for, if any. `track` is useTrackEditor's. With
// `onLeave` the page is being left, and that goes on without saving. `onSaved(stored, usedAt)` is told what the server
// then has, and the ids of the events that were changed to it.
export default function SaveTrack({ event, track, toast, onLeave, onSaved, onClose }) {
  const { stored } = track;
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState([]);
  const flown = stored ? racedAt(stored) : [];
  // Those somebody may be about to race at: one only got ready for later can be changed from its own page.
  const inUse = stored?.events.filter(({ usesIt, isActive, id }) => usesIt && (isActive || id === event?.id)) ?? [];

  const during = async (work) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast(error.message, "error");
      setBusy(false);
    }
  };
  const save = () =>
    during(async () => {
      const now = await track.save();
      toast(`${now.name} is saved.`, "success");
      onSaved(now, []);
    });
  const saveAs = (name) =>
    during(async () => {
      const usedAt = stored ? changing : [event?.id].filter(Boolean);
      const now = await track.saveAs(name, usedAt);
      const uses = inUse.map((each) => (usedAt.includes(each.id) ? `${each.name} uses it now.` : `${each.name} still uses ${stored.name}.`));
      toast([`Saved as ${now.name}.`, ...uses].join(" "), "success");
      onSaved(now, usedAt);
    });

  const footer = onLeave && (
    <Button tone="danger" onClick={onLeave}>
      Leave without saving
    </Button>
  );
  return (
    <Dialog title={onLeave ? "Save your changes before you go?" : "Save this track"} onClose={onClose} footer={footer}>
      {stored ? (
        <div className="grid gap-5 pb-1 text-sm">
          {flown.length > 0 && <p>{flownWords(flown)}</p>}
          <div className="grid gap-2">
            <p className="text-muted-foreground">Overwrite {stored.name} with what is on the map now.</p>
            <Button tone={flown.length ? "plain" : "primary"} className="min-w-24 justify-self-start" autoFocus={!flown.length} disabled={busy} onClick={save}>
              Save
            </Button>
          </div>
          <div className="grid gap-2">
            <p className="text-muted-foreground">Or keep {stored.name} as it was, and make this a separate track.</p>
            <NameForm suggested={stored.nextName} tone={flown.length ? "primary" : "plain"} label="Save as" busy={busy} autoFocus={flown.length > 0} onSave={saveAs}>
              {inUse.map(({ id, name }) => (
                <label key={id} className="flex items-center gap-2">
                  <input type="checkbox" className="size-4 accent-primary" checked={changing.includes(id)} onChange={(e) => setChanging(e.target.checked ? [...changing, id] : changing.filter((each) => each !== id))} />
                  Use the new track at {name}
                </label>
              ))}
            </NameForm>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 pb-1 text-sm">
          <p className="text-muted-foreground">{event ? `${event.name} will use this track, and you can use it at any other event too.` : "You can then use it at any event, from All tracks."}</p>
          <NameForm suggested={event?.name ?? ""} tone="primary" label="Save" busy={busy} autoFocus onSave={saveAs} />
        </div>
      )}
    </Dialog>
  );
}
