import { useState } from "react";
import { Eyebrow } from "../ui/eyebrow";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";
import { numericOrUndefined } from "./formValues";
import { EditorActions, useEditorSave } from "./actions";

const text = (value) => (value != null && value !== "" ? String(value) : "");

// The Program page's editor for a heat, or a new one in `session` (`heat` null): its session,
// round and heat number (its identity), label, race name and round name. Calls `onSaved` after
// a save, so the page reloads; `onDelete` asks the page to delete it, with the same confirm as
// the tree's Delete.
export default function HeatForm({ heat, session, sessions, eventId, deleting, onSaved, onCancel, onDelete, toast }) {
  const [form, setForm] = useState({
    sessionId: heat?.sessionId ? String(heat.sessionId) : text(session.id),
    roundNumber: text(heat?.roundNumber),
    heatInRound: text(heat?.heatInRound),
    label: heat?.label || "",
    raceName: heat?.raceName || "",
    roundName: heat?.roundName || "",
  });
  const { saving, save } = useEditorSave(onSaved, toast);
  const set = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const submit = () =>
    save(async () => {
      const sessionId = numericOrUndefined(form.sessionId) ?? numericOrUndefined(session.id);
      if (!sessionId) throw new Error("Session is required to create a race");
      // A cleared number is null on an edit, so it clears the heat's; a new heat just leaves it out.
      const blank = heat ? null : undefined;
      const numberOf = (value) => (value === "" ? blank : numericOrUndefined(value));
      if (heat) {
        await api.put(`/api/heats/${heat.id}`, {
          sessionId,
          heatInRound: numberOf(form.heatInRound),
          label: form.label,
          raceName: form.raceName,
          roundName: form.roundName,
          roundNumber: numberOf(form.roundNumber),
        });
      } else {
        await api.post("/api/heats", {
          eventId,
          sessionId,
          heatInRound: numberOf(form.heatInRound),
          label: form.label,
          raceName: form.raceName,
          roundName: form.roundName || undefined,
          roundNumber: numberOf(form.roundNumber),
        });
      }
    });

  return (
    <>
      <div className="min-h-[200px] space-y-4">
        <div className="space-y-1">
          <Eyebrow>Race</Eyebrow>
          <h2 className="font-cond text-xl font-semibold">{heat ? heat.label || heat.raceName || "Heat" : "New heat"}</h2>
          <p className="text-sm text-muted-foreground">{session.name}</p>
        </div>
        <label className="block text-sm text-muted-foreground">
          Session
          <select className={`mt-1 ${inputClass}`} value={form.sessionId || text(session.id)} onChange={set("sessionId")}>
            <option value="" disabled>
              Select session
            </option>
            {sessions.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {`S${s.orderNumber || "?"} - ${s.name}`}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm text-muted-foreground">
            Round number
            <input type="number" min="1" className={`mt-1 ${inputClass}`} placeholder="e.g. 3" value={form.roundNumber} onChange={set("roundNumber")} />
          </label>
          <label className="block text-sm text-muted-foreground">
            Race number in round
            <input
              type="number"
              min="1"
              className={`mt-1 ${inputClass}`}
              placeholder="e.g. 2, for a feed's Heat 2/5"
              value={form.heatInRound}
              onChange={set("heatInRound")}
            />
          </label>
        </div>
        <span className="block text-xs text-faint-foreground">
          Round and race number are the race&apos;s identity — the live feed finds this
          race by them, so the feed&apos;s result for it lands here rather than on a copy. Leave
          both blank for a race with no number (a bracket race); it is then matched by hand.
          {heat && (heat.runNumber ?? 1) > 1 ? ` This is run ${heat.runNumber} of that race.` : ""}
        </span>
        <label className="block text-sm text-muted-foreground">
          Label
          <input className={`mt-1 ${inputClass}`} value={form.label} onChange={set("label")} />
        </label>
        <label className="block text-sm text-muted-foreground">
          Race name
          <input className={`mt-1 ${inputClass}`} value={form.raceName} onChange={set("raceName")} />
        </label>
        <label className="block text-sm text-muted-foreground">
          Round name
          <input className={`mt-1 ${inputClass}`} placeholder="optional — defaults to Round N" value={form.roundName} onChange={set("roundName")} />
        </label>
      </div>
      <EditorActions saving={saving} deleting={deleting} onSave={submit} onCancel={onCancel} onDelete={heat ? onDelete : null} />
    </>
  );
}
