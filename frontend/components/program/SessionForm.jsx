import { useState } from "react";
import { Eyebrow } from "../ui/eyebrow";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";
import { numericOrUndefined } from "./formValues";
import { EditorActions, useEditorSave } from "./actions";

// The Program page's editor for a session, or a new one (`session` null): its name, order and
// race type. Calls `onSaved` after a save, so the page reloads; `onDelete` asks the page to
// delete it, with the same confirm as the tree's Delete.
export default function SessionForm({ session, eventId, deleting, onSaved, onCancel, onDelete, toast }) {
  const [form, setForm] = useState({
    name: session?.name || "",
    order: session?.orderNumber ?? "",
    raceType: session?.raceType || "individual",
  });
  const { saving, save } = useEditorSave(onSaved, toast);

  const submit = () =>
    save(async () => {
      const body = { name: form.name, orderNumber: numericOrUndefined(form.order), raceType: form.raceType || undefined };
      if (session) {
        await api.put(`/api/sessions/${session.id}`, body);
      } else {
        if (!eventId) throw new Error("No active event to attach the session to");
        await api.post("/api/sessions", { eventId, ...body });
      }
    });

  return (
    <>
      <div className="min-h-[200px] space-y-4">
        <div className="space-y-1">
          <Eyebrow>Session</Eyebrow>
          <h2 className="font-cond text-xl font-semibold">{session ? session.name : "New session"}</h2>
          {Boolean(session?.isActive) && <p className="text-xs text-ok">Active — new races attach here.</p>}
        </div>
        <label className="block text-sm text-muted-foreground">
          Session name
          <input className={`mt-1 ${inputClass}`} value={form.name} onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))} />
        </label>
        <label className="block text-sm text-muted-foreground">
          Order number
          <input className={`mt-1 ${inputClass}`} value={form.order} onChange={(e) => setForm((prev) => ({ ...prev, order: e.target.value }))} />
        </label>
        <label className="block text-sm text-muted-foreground">
          Race type
          <select className={`mt-1 ${inputClass}`} value={form.raceType} onChange={(e) => setForm((prev) => ({ ...prev, raceType: e.target.value }))}>
            <option value="individual">Individual</option>
            <option value="team">Team (relay)</option>
          </select>
        </label>
        <p className="text-[13px] text-faint-foreground">How its races are scored comes from the event&apos;s format, not the session.</p>
      </div>
      <EditorActions saving={saving} deleting={deleting} onSave={submit} onCancel={onCancel} onDelete={session ? onDelete : null} />
    </>
  );
}
