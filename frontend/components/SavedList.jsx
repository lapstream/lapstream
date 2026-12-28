import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "./ui/button";

const FIELD = "h-8 min-w-0 flex-1 rounded-md bg-field px-2 text-sm text-foreground";
const ICON_BUTTON = "inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-secondary";

// A name to save something under, starting as `suggested`.
export function SaveAs({ label, suggested, disabled, onSave }) {
  const [name, setName] = useState(suggested);
  const submit = (e) => {
    e.preventDefault();
    onSave(name);
  };
  return (
    <form onSubmit={submit} className="flex gap-2">
      <input aria-label={label} value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
      <Button tone="primary" type="submit" disabled={disabled || !name.trim()}>
        Save
      </Button>
    </form>
  );
}

// One thing saved by name: its `picture` if it has one, its name with `detail` under it, any `children` to use it
// by, then rename and delete. `list` is useSavedList's, and `what` one of them is called. Renaming turns the name
// into a field; Enter saves it, Escape puts it back.
function SavedRow({ item, what, list: { saving, rename, remove }, detail, picture, children }) {
  const [draft, setDraft] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (draft.trim() === item.name || (await rename(item, draft))) setDraft(null);
  };
  return (
    <li className="flex items-center gap-2 px-3 py-1.5 text-sm">
      {picture}
      {draft === null ? (
        <>
          <span className="min-w-0 flex-1">
            <span className="block truncate">{item.name}</span>
            <span className="block text-[13px] text-faint-foreground">{detail}</span>
          </span>
          {children}
          <button
            type="button"
            aria-label={`Rename the ${what} ${item.name}`}
            disabled={saving}
            onClick={() => setDraft(item.name)}
            className={`${ICON_BUTTON} hover:text-foreground`}
          >
            <Pencil size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Delete the ${what} ${item.name}`}
            disabled={saving}
            onClick={() => remove(item)}
            className={`${ICON_BUTTON} hover:text-destructive`}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </>
      ) : (
        <form onSubmit={submit} className="flex flex-1 gap-2">
          <input
            aria-label={`New name for ${item.name}`}
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setDraft(null)}
            className={FIELD}
          />
          <Button type="submit" disabled={saving || !draft.trim()}>
            Rename
          </Button>
        </form>
      )}
    </li>
  );
}

// What is saved by name for any event to use, under `heading`. `list` is useSavedList's, `what` one of them is
// called, and `rowOf(item)` gives a row's `detail`, `picture` and `children`.
export function SavedList({ heading, what, list, rowOf }) {
  return (
    <div className="rounded-md bg-muted">
      <h3 className="px-3 py-1.5 text-sm font-semibold">{heading}</h3>
      {list.items === null && <p className="px-3 py-2 text-sm text-muted-foreground">Loading…</p>}
      {list.items?.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">None yet.</p>}
      <ul>
        {(list.items || []).map((item) => (
          <SavedRow key={item.id} item={item} what={what} list={list} {...rowOf(item)} />
        ))}
      </ul>
    </div>
  );
}
