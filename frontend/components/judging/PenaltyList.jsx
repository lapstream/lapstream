import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";
import { PENALTY_KINDS } from "@/lib/penalties";

const ROW = "grid grid-cols-[minmax(0,1fr)_11rem_4rem_auto] items-center gap-2";

// The amount a kind takes when it is picked: one, for a kind that needs an amount.
const amountFor = (kind, amount) => (PENALTY_KINDS[kind]?.counted ? amount || 1 : null);

// An event's penalty list, on Judging's setup: what the head judge picks from when upholding a
// flag. Each change saves straight away. A penalty already given keeps its own copy, so editing
// the list changes no decision.
export default function PenaltyList({ eventId, toast }) {
  const [types, setTypes] = useState([]);
  // Bumped on every load so the rows remount with what is saved, a refused edit included.
  const [loaded, setLoaded] = useState(0);
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    () =>
      api
        .get(`/api/events/${eventId}/penalty-types`)
        .then((data) => {
          setTypes(data || []);
          setLoaded((n) => n + 1);
        })
        .catch((err) => toast(err.message, "error")),
    [eventId, toast]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Sends one change, then reloads the list. Answers whether the server took it.
  const change = async (request, message) => {
    setSaving(true);
    try {
      await request();
      if (message) toast(message, "success");
      return true;
    } catch (err) {
      toast(err.message, "error");
      return false;
    } finally {
      await load();
      setSaving(false);
    }
  };

  // Saves an edit to one entry, unless nothing changed.
  const update = (type, fields) => {
    const next = { ...type, ...fields };
    if (next.name === type.name && next.kind === type.kind && next.amount === type.amount) return;
    change(() => api.put(`/api/penalty-types/${type.id}`, next));
  };

  return (
    <div className="space-y-2">
      {types.map((type) => (
        <PenaltyRow
          key={`${type.id}:${loaded}`}
          type={type}
          disabled={saving}
          onChange={(fields) => update(type, fields)}
          onRemove={() => change(() => api.del(`/api/penalty-types/${type.id}`), "Penalty removed")}
        />
      ))}
      <NewPenaltyRow
        disabled={saving}
        onAdd={(payload) => change(() => api.post(`/api/events/${eventId}/penalty-types`, payload), "Penalty added")}
      />
      <p className="text-xs text-faint-foreground">
        What the head judge picks from when upholding a flag. Judging is set for each race group on the Format page.
      </p>
    </div>
  );
}

// The row that adds an entry to the end of the list. `onAdd` answers whether the server took
// it; the name clears for the next one when it did.
function NewPenaltyRow({ disabled, onAdd }) {
  const [draft, setDraft] = useState({ name: "", kind: "laps", amount: "1" });
  const counted = PENALTY_KINDS[draft.kind].counted;

  const add = async () => {
    if (await onAdd({ ...draft, amount: amountFor(draft.kind, Number(draft.amount)) })) {
      setDraft((d) => ({ ...d, name: "" }));
    }
  };

  return (
    <div className={ROW}>
      <input
        className={inputClass}
        value={draft.name}
        placeholder="e.g. Cut a gate"
        aria-label="New penalty name"
        disabled={disabled}
        onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
        onKeyDown={(e) => e.key === "Enter" && draft.name.trim() && add()}
      />
      <KindSelect value={draft.kind} disabled={disabled} onChange={(kind) => setDraft((d) => ({ ...d, kind }))} />
      <input
        className={inputClass}
        type="number"
        min="1"
        aria-label="New penalty amount"
        value={counted ? draft.amount : ""}
        disabled={disabled || !counted}
        onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))}
      />
      <Button size="sm" onClick={add} disabled={disabled || !draft.name.trim()}>
        Add
      </Button>
    </div>
  );
}

// One entry on the list. The name and amount save when the box loses focus; the kind as soon
// as it is picked.
function PenaltyRow({ type, disabled, onChange, onRemove }) {
  const [name, setName] = useState(type.name);
  const [amount, setAmount] = useState(type.amount == null ? "" : String(type.amount));
  const counted = PENALTY_KINDS[type.kind]?.counted;
  return (
    <div className={ROW}>
      <input
        className={inputClass}
        value={name}
        aria-label="Penalty name"
        disabled={disabled}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => onChange({ name: name.trim() })}
      />
      <KindSelect
        value={type.kind}
        disabled={disabled}
        onChange={(kind) => onChange({ kind, amount: amountFor(kind, type.amount) })}
      />
      <input
        className={inputClass}
        type="number"
        min="1"
        aria-label="Amount"
        value={counted ? amount : ""}
        disabled={disabled || !counted}
        onChange={(e) => setAmount(e.target.value)}
        onBlur={() => counted && onChange({ amount: Number(amount) })}
      />
      <Button tone="danger" size="icon" onClick={onRemove} disabled={disabled} aria-label={`Remove ${type.name}`} title="Remove">
        <Trash2 size={14} aria-hidden="true" />
      </Button>
    </div>
  );
}

// The kind of a penalty, as a drop-down.
function KindSelect({ value, disabled, onChange }) {
  return (
    <select className={inputClass} value={value} aria-label="Kind" disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {Object.entries(PENALTY_KINDS).map(([kind, { label }]) => (
        <option key={kind} value={kind}>
          {label}
        </option>
      ))}
    </select>
  );
}
