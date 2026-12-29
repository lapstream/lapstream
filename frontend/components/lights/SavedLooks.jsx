import { MOMENTS } from "@shared/looks.mjs";
import { Dialog } from "../ui/dialog";
import { SaveAs, SavedList } from "../SavedList";

// The looks saved by name: saves the event's `look` as one, and renames and deletes them. `list` is useSavedList's,
// and `ready` whether the server has the look as it is on the page, as that is the one it saves.
export default function SavedLooks({ look, list, ready, onSave, onClose }) {
  return (
    <Dialog title="Saved looks" subtitle="This event keeps its look by itself, as you change it. Here you can save copies to use at other events." onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-semibold">Save a copy for other events</h3>
          <SaveAs label="Name to save it under" suggested={look.name} disabled={list.saving || !ready} onSave={onSave} />
          <p className="text-sm text-muted-foreground">If you change this event&apos;s look later, the copy stays as it was. If you use the name of a saved look, it replaces that one.</p>
        </div>
        <SavedList
          heading="Saved copies"
          what="saved look"
          list={list}
          rowOf={({ moments }) => ({
            detail: (
              <span aria-hidden="true" className="mt-0.5 flex gap-0.5">
                {MOMENTS.map((moment) => (
                  <span key={moment} className="h-2 w-5 rounded-sm" style={{ background: moments[moment].colour }} />
                ))}
              </span>
            ),
          })}
        />
      </div>
    </Dialog>
  );
}
