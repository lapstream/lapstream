import { Fragment, useEffect, useState } from "react";
import { RefreshCw, Save, Plus, Trash2 } from "lucide-react";
import { useToast } from "../Toast";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";

// The table's columns, for a row that spans them all.
const COLUMNS = 6;

// When the feed last sent an alias's name, or it was last edited, as a short date.
function lastSeen(alias) {
  const date = new Date(alias.updatedAt);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

// A new pilot for an alias, under its row: the name the feed sent is the likeliest nickname, so it
// starts there, and only the full name is left to type. `onCreate` gets { name, nickname }.
function NewPilotRow({ alias, saving, onCreate, onCancel }) {
  const [name, setName] = useState("");
  const [nickname, setNickname] = useState(alias.rawNickname || "");
  const submit = (e) => {
    e.preventDefault();
    onCreate({ name: name.trim(), nickname: nickname.trim() });
  };
  return (
    <tr>
      <td colSpan={COLUMNS} className="px-2 pb-3">
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2 rounded-lg bg-muted p-3">
          <label className="flex min-w-56 flex-1 flex-col gap-1 text-sm text-muted-foreground">
            Full name
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </label>
          <label className="flex min-w-56 flex-1 flex-col gap-1 text-sm text-muted-foreground">
            Nickname
            <input className={inputClass} value={nickname} onChange={(e) => setNickname(e.target.value)} />
          </label>
          <Button type="button" onClick={onCancel}>
            Cancel
          </Button>
          <Button tone="primary" type="submit" disabled={saving || !name.trim()}>
            Create and assign
          </Button>
        </form>
      </td>
    </tr>
  );
}

// The Roster's Aliases view: the names the timing feed has sent and the pilot each is matched to,
// by default only those waiting for someone to say who they are.
export default function AliasesView() {
  const [aliases, setAliases] = useState([]);
  const [pilots, setPilots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showNeedsReview, setShowNeedsReview] = useState(true);
  const [selection, setSelection] = useState({});
  // The alias whose new-pilot form is open, by id, or null.
  const [creatingFor, setCreatingFor] = useState(null);
  const toast = useToast();

  useEffect(() => {
    loadPilots();
  }, []);

  useEffect(() => {
    loadAliases();
  }, [showNeedsReview]);

  const loadPilots = async () => {
    try {
      setPilots((await api.get("/api/pilots")) || []);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const loadAliases = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (showNeedsReview) params.set("needsReview", "true");
      setAliases((await api.get(`/api/pilot-aliases?${params.toString()}`)) || []);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  // Assigns an alias to a pilot: the one chosen in its row, or `pilotId` when given -- a pilot
  // just created is not in `selection` until the next render.
  const assignAlias = async (alias, pilotId = selection[alias.id]) => {
    if (!pilotId) {
      toast("Choose a pilot for this alias", "warning");
      return;
    }
    setSaving(true);
    try {
      await api.put(`/api/pilot-aliases/${alias.id}`, { pilotId: Number(pilotId), needsReview: false, matchedBy: "manual", confidence: 1 });
      toast("Alias assigned", "success");
      await loadAliases();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  // Creates a pilot from the alias's new-pilot form and assigns the alias to them.
  const createPilotAndAssign = async (alias, pilot) => {
    setSaving(true);
    try {
      const newPilot = await api.post("/api/pilots", pilot);
      setSelection((prev) => ({ ...prev, [alias.id]: newPilot.id }));
      setCreatingFor(null);
      await loadPilots();
      await assignAlias(alias, newPilot.id);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  // Deletes an alias. One waiting on review goes straight away: it only sits in this list, and
  // comes back if the feed sends the name again. A resolved one decides how that name matches.
  const removeAlias = async (alias) => {
    if (!alias.needsReview && !window.confirm(`Delete the alias ${alias.rawNickname}? That name in the feed will no longer match ${alias.pilotName || "a pilot"}.`)) return;
    setSaving(true);
    try {
      await api.del(`/api/pilot-aliases/${alias.id}`);
      toast("Alias deleted", "success");
      await loadAliases();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const plural = aliases.length === 1 ? "" : "es";
  const count = loading ? "Loading..." : showNeedsReview ? `${aliases.length} waiting to be matched` : `${aliases.length} alias${plural}`;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showNeedsReview}
            onChange={(e) => setShowNeedsReview(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          Show only needs review
        </label>
        <Button onClick={loadAliases} disabled={loading}>
          <RefreshCw size={14} aria-hidden="true" />
          Refresh
        </Button>
        <span className="ml-auto text-sm text-muted-foreground">{count}</span>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="text-faint-foreground">
            <tr>
              <th className="px-2 py-2 text-left font-normal">Name in the feed</th>
              <th className="px-2 py-2 text-left font-normal">Match</th>
              <th className="px-2 py-2 text-left font-normal">First seen in</th>
              <th className="px-2 py-2 text-left font-normal">Last seen</th>
              <th className="px-2 py-2 text-left font-normal">Assign to Pilot</th>
              <th className="px-2 py-2 text-left font-normal">Actions</th>
            </tr>
          </thead>
          <tbody>
            {aliases.map((alias) => (
              <Fragment key={alias.id}>
                <tr>
                  <td className="px-2 py-2">{alias.rawNickname || "-"}</td>
                  <td className="px-2 py-2 text-muted-foreground">
                    {alias.matchedBy || "unknown"} - conf {alias.confidence ?? 0}
                    {alias.needsReview ? (
                      <span className="ml-2 rounded bg-warn/10 px-2 py-0.5 text-xs text-warn">Needs review</span>
                    ) : (
                      <span className="ml-2 rounded bg-ok/10 px-2 py-0.5 text-xs text-ok">Resolved</span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-muted-foreground">{alias.eventName || "-"}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-muted-foreground">{lastSeen(alias)}</td>
                  <td className="px-2 py-2">
                    <select
                      className={cn(inputClass, "w-auto min-w-[200px]")}
                      value={selection[alias.id] || alias.pilotId || ""}
                      onChange={(e) => setSelection((prev) => ({ ...prev, [alias.id]: e.target.value }))}
                    >
                      <option value="">Choose pilot</option>
                      {pilots.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => assignAlias(alias)} disabled={saving}>
                        <Save size={14} aria-hidden="true" />
                        Assign
                      </Button>
                      <Button
                        size="sm"
                        aria-expanded={creatingFor === alias.id}
                        onClick={() => setCreatingFor(creatingFor === alias.id ? null : alias.id)}
                        disabled={saving}
                      >
                        <Plus size={14} aria-hidden="true" />
                        Create & assign
                      </Button>
                      <Button size="sm" tone="danger" onClick={() => removeAlias(alias)} disabled={saving} aria-label={`Delete alias ${alias.rawNickname || ""}`}>
                        <Trash2 size={14} aria-hidden="true" />
                        Delete
                      </Button>
                    </div>
                  </td>
                </tr>
                {creatingFor === alias.id && (
                  <NewPilotRow
                    alias={alias}
                    saving={saving}
                    onCreate={(pilot) => createPilotAndAssign(alias, pilot)}
                    onCancel={() => setCreatingFor(null)}
                  />
                )}
              </Fragment>
            ))}
            {!loading && aliases.length === 0 && (
              <tr>
                <td colSpan={COLUMNS} className="px-2 py-4 text-faint-foreground">
                  {showNeedsReview ? "No names waiting to be matched." : "No aliases yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
