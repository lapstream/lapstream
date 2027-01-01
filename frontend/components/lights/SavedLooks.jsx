import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { MOMENTS } from "@shared/looks.mjs";
import SaveAs from "../SaveAs";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { inputClass } from "../ui/input";

// One saved look: its name over its moments' colours, then rename and delete. Renaming turns the name into a
// field; Enter saves it, Escape puts it back.
function SavedRow({ look, list: { saving, rename, remove } }) {
  const [draft, setDraft] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (draft.trim() === look.name || (await rename(look, draft))) setDraft(null);
  };
  return (
    <li className="flex items-center gap-2 px-3 py-1.5 text-sm">
      {draft === null ? (
        <>
          <span className="min-w-0 flex-1">
            <span className="block truncate">{look.name}</span>
            <span aria-hidden="true" className="mt-0.5 flex gap-0.5">
              {MOMENTS.map((moment) => (
                <span key={moment} className="h-2 w-5 rounded-sm" style={{ background: look.moments[moment].colour }} />
              ))}
            </span>
          </span>
          <Button size="icon" aria-label={`Rename the saved look ${look.name}`} title="Rename" disabled={saving} onClick={() => setDraft(look.name)}>
            <Pencil size={14} aria-hidden="true" />
          </Button>
          <Button size="icon" tone="danger" aria-label={`Delete the saved look ${look.name}`} title="Delete" disabled={saving} onClick={() => remove(look)}>
            <Trash2 size={14} aria-hidden="true" />
          </Button>
        </>
      ) : (
        <form onSubmit={submit} className="flex flex-1 gap-2">
          <input
            aria-label={`New name for ${look.name}`}
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setDraft(null)}
            className={inputClass}
          />
          <Button type="submit" disabled={saving || !draft.trim()}>
            Rename
          </Button>
        </form>
      )}
    </li>
  );
}

// The looks saved by name: saves the event's `look` as one, and renames and deletes them. `list` is useSavedLooks',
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
        <div className="rounded-md bg-muted">
          <h3 className="px-3 py-1.5 text-sm font-semibold">Saved copies</h3>
          {list.items === null && <p className="px-3 py-2 text-sm text-muted-foreground">Loading…</p>}
          {list.items?.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">None yet.</p>}
          <ul>
            {(list.items || []).map((saved) => (
              <SavedRow key={saved.id} look={saved} list={list} />
            ))}
          </ul>
        </div>
      </div>
    </Dialog>
  );
}
