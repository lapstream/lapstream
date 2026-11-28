import { useState } from "react";
import { Button } from "../ui/button";

// A Program editor's save: runs `request`, then `onSaved` (the page reloads), and toasts the
// outcome. Returns whether one is under way, and the function that runs one.
export function useEditorSave(onSaved, toast) {
  const [saving, setSaving] = useState(false);
  const save = async (request) => {
    setSaving(true);
    try {
      await request();
      await onSaved();
      toast("Saved changes", "success");
    } catch (error) {
      console.error(error);
      toast(error.message, "error");
    } finally {
      setSaving(false);
    }
  };
  return { saving, save };
}

// A Program editor's buttons: Save, Cancel, and Delete for something that already exists.
export function EditorActions({ saving, deleting, onSave, onCancel, onDelete }) {
  const busy = saving || deleting;
  return (
    <div className="flex gap-2 pt-3">
      <Button tone="primary" disabled={busy} onClick={onSave}>
        {saving ? "Saving..." : "Save changes"}
      </Button>
      <Button onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
      {onDelete && (
        <Button tone="danger" onClick={onDelete} disabled={busy}>
          {deleting ? "Deleting..." : "Delete"}
        </Button>
      )}
    </div>
  );
}

// Edit and Delete on a row of the Program tree. Edit is lit while its row is being edited.
export function RowActions({ selected, deleting, onEdit, onDelete }) {
  return (
    <>
      <Button size="sm" tone={selected ? "primary" : "plain"} aria-pressed={selected} onClick={onEdit}>
        Edit
      </Button>
      <Button size="sm" tone="danger" disabled={deleting} onClick={onDelete}>
        Delete
      </Button>
    </>
  );
}
