import { useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { api } from "@/lib/api";

const FIELD = "h-8 min-w-0 flex-1 rounded-md bg-field px-2 text-sm text-foreground";
const ICON_BUTTON = "inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-secondary";

// Saves the format as a template any event can start from, and lists the templates saved so
// far. A template keeps the nodes, wires, rules and layout, and leaves out what belongs to
// this event: the entrants, hand draws and hand edits, and the sessions, keeping their names.
export default function TemplatesPanel({ eventId, eventName, toast }) {
  const [templates, setTemplates] = useState(null);
  const [name, setName] = useState(eventName);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    api
      .get("/api/format-templates")
      .then((rows) => live && setTemplates(rows || []))
      .catch(() => live && setTemplates([]));
    return () => {
      live = false;
    };
  }, []);

  // Sends a change and shows the list it answers with. Resolves to whether it went through.
  const send = async (request, message) => {
    setSaving(true);
    try {
      const data = await request();
      setTemplates(data.templates);
      toast(message, "success");
      return true;
    } catch (error) {
      toast(error.message, "error");
      return false;
    } finally {
      setSaving(false);
    }
  };
  // A name already taken offers to replace that template rather than refusing.
  const save = (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    const taken = (templates || []).find((t) => t.name.toLowerCase() === trimmed.toLowerCase());
    if (taken && !window.confirm(`There's already a template called ${taken.name}. Replace it with this format?`)) return;
    send(
      () => api.post("/api/format-templates", { eventId, name, replace: Boolean(taken) }),
      taken ? `Replaced the template ${trimmed}` : `Saved as the template ${trimmed}`
    );
  };
  const rename = (t, next) => send(() => api.put(`/api/format-templates/${t.id}`, { name: next }), `Renamed the template to ${next.trim()}`);
  const remove = (t) => {
    if (!window.confirm(`Delete the template ${t.name}? Formats built from it keep their own copy.`)) return;
    send(() => api.del(`/api/format-templates/${t.id}`), `Deleted the template ${t.name}`);
  };

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Eyebrow>Templates</Eyebrow>
        <h2 className="mt-1 font-cond text-xl font-semibold">Save as a template</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Keeps the nodes, wires, rules and layout for any event to start from. The entrants, hand draws and hand edits stay
          here, and the sessions are kept by name. Saving under a template&apos;s name replaces it.
        </p>
      </div>
      <form onSubmit={save} className="flex gap-2">
        <input aria-label="Template name" value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
        <Button tone="primary" type="submit" disabled={saving || !name.trim()}>
          Save
        </Button>
      </form>
      <div className="rounded-md bg-muted">
        <h3 className="px-3 py-1.5 text-sm font-semibold">Saved templates</h3>
        {templates === null && <p className="px-3 py-2 text-sm text-muted-foreground">Loading...</p>}
        {templates?.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">None yet.</p>}
        <ul>
          {(templates || []).map((t) => (
            <TemplateRow key={t.id} template={t} saving={saving} onRename={rename} onRemove={remove} />
          ))}
        </ul>
      </div>
    </div>
  );
}

// One saved template: its name and what it makes, with rename and delete. Renaming turns the
// name into a field; Enter saves it, Escape puts it back.
function TemplateRow({ template: t, saving, onRename, onRemove }) {
  const [draft, setDraft] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (draft.trim() === t.name || (await onRename(t, draft))) setDraft(null);
  };
  return (
    <li className="flex items-center gap-2 px-3 py-1.5 text-sm">
      {draft === null ? (
        <>
          <span className="min-w-0 flex-1">
            <span className="block truncate">{t.name}</span>
            <span className="block text-[13px] text-faint-foreground">
              {t.groups} group{t.groups === 1 ? "" : "s"}
              {t.sessions.length ? ` in ${t.sessions.join(", ")}` : ""}
            </span>
          </span>
          <button
            type="button"
            aria-label={`Rename the template ${t.name}`}
            disabled={saving}
            onClick={() => setDraft(t.name)}
            className={`${ICON_BUTTON} hover:text-foreground`}
          >
            <Pencil size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Delete the template ${t.name}`}
            disabled={saving}
            onClick={() => onRemove(t)}
            className={`${ICON_BUTTON} hover:text-destructive`}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </>
      ) : (
        <form onSubmit={submit} className="flex flex-1 gap-2">
          <input
            aria-label={`New name for ${t.name}`}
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
