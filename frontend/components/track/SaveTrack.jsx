import SaveAs from "../SaveAs";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import saveTrackAs from "./saveTrackAs";

// What saving does for a track that is still like the saved one it is kept as, is no longer, or was never saved.
function whatItDoes(savedAs) {
  if (!savedAs) return "You can then find it by its name and use it at other events. If you change this event's track later, the saved one stays as it was.";
  return savedAs.changed
    ? `This event's track is no longer the same as ${savedAs.name}. You can save the changes to ${savedAs.name}, or save the track under another name.`
    : `This event's track is the same as ${savedAs.name}. You can save another copy under a different name.`;
}

// Saves the event's track by name, over the Track page, for any event to use. `track` is useTrackEditor's.
export default function SaveTrack({ event, track, toast, onClose }) {
  const { saveState, savedAs } = track;
  const save = async (name, { sure } = {}) => {
    if (!(await saveTrackAs({ eventId: event.id, name, sure, toast }))) return;
    await track.readSavedAs();
    onClose();
  };
  // The server saves the track it has, so one with a change still on its way there waits for it.
  const unready = saveState !== "saved";
  return (
    <Dialog title="Save this track by name" onClose={onClose}>
      <div className="grid gap-3 pb-1">
        <p className="text-sm text-muted-foreground">{whatItDoes(savedAs)}</p>
        {savedAs?.changed && (
          <Button tone="primary" className="justify-self-start" disabled={unready} onClick={() => save(savedAs.name, { sure: true })}>
            Save the changes to {savedAs.name}
          </Button>
        )}
        <SaveAs label="Name to save it under" placeholder="A name for it" suggested={savedAs ? "" : event.name} tone={savedAs?.changed ? "plain" : "primary"} disabled={unready} onSave={save} />
      </div>
    </Dialog>
  );
}
