import { useEffect, useState } from "react";
import { RefreshCw, Save, Plus, Trash2 } from "lucide-react";
import AdminLayout from "../../components/AdminLayout";
import { ToastProvider, useToast } from "../../components/Toast";
import { cn } from "@/lib/utils";
import { Button } from "../../components/ui/button";
import { inputClass } from "../../components/ui/input";
import { api } from "@/lib/api";

// When the feed last sent an alias's name, or it was last edited, as a short date.
function lastSeen(alias) {
  const date = new Date(alias.updatedAt);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

function PilotAliasesPageContent() {
  const [aliases, setAliases] = useState([]);
  const [pilots, setPilots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showNeedsReview, setShowNeedsReview] = useState(true);
  const [selection, setSelection] = useState({});
  const [createPilotForm, setCreatePilotForm] = useState({ name: "", nickname: "" });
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

  // Creates a pilot from the quick-create form and assigns the alias to them.
  const createPilotAndAssign = async (alias) => {
    if (!createPilotForm.name.trim()) {
      toast("Enter a name for the new pilot", "warning");
      return;
    }
    setSaving(true);
    try {
      const newPilot = await api.post("/api/pilots", {
        name: createPilotForm.name,
        nickname: createPilotForm.nickname,
      });
      setSelection((prev) => ({ ...prev, [alias.id]: newPilot.id }));
      setCreatePilotForm({ name: "", nickname: "" });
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

  return (
    <AdminLayout active="aliases">
      <div className="mb-2 grid grid-cols-1 gap-2 lg:grid-cols-4">
        <div className="rounded-lg bg-card flex flex-wrap items-center gap-3 p-4 lg:col-span-3">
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
          </div>

          <div className="rounded-lg bg-card space-y-2 p-4">
            <div className="font-cond text-lg font-semibold">Quick create pilot</div>
            <input
              className={inputClass}
              placeholder="Name"
              value={createPilotForm.name}
              onChange={(e) => setCreatePilotForm((p) => ({ ...p, name: e.target.value }))}
            />
            <input
              className={inputClass}
              placeholder="Nickname (optional)"
              value={createPilotForm.nickname}
              onChange={(e) => setCreatePilotForm((p) => ({ ...p, nickname: e.target.value }))}
            />
            <div className="text-xs text-faint-foreground">Use this to quickly create a pilot, then assign an alias.</div>
          </div>
        </div>

        <div className="rounded-lg bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <div className="font-cond text-lg font-semibold">Aliases</div>
              <div className="text-sm text-muted-foreground">
                {loading ? "Loading..." : `${aliases.length} alias${aliases.length === 1 ? "" : "es"}`}
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-faint-foreground">
                <tr>
                  <th className="px-2 py-2 text-left font-normal">Nickname</th>
                  <th className="px-2 py-2 text-left font-normal">Match</th>
                  <th className="px-2 py-2 text-left font-normal">First seen in</th>
                  <th className="px-2 py-2 text-left font-normal">Last seen</th>
                  <th className="px-2 py-2 text-left font-normal">Assign to Pilot</th>
                  <th className="px-2 py-2 text-left font-normal">Actions</th>
                </tr>
              </thead>
              <tbody>
                {aliases.map((alias) => (
                  <tr key={alias.id}>
                    <td className="px-2 py-2">{alias.rawNickname || "-"}</td>
                    <td className="px-2 py-2 text-muted-foreground">
                      {alias.matchedBy || "unknown"} - conf {alias.confidence ?? 0}
                      {alias.needsReview ? (
                        <span className="ml-2 rounded bg-warn/10 px-2 py-0.5 text-xs text-warn">
                          Needs review
                        </span>
                      ) : (
                        <span className="ml-2 rounded bg-ok/10 px-2 py-0.5 text-xs text-ok">
                          Resolved
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-muted-foreground">{alias.eventName || "-"}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-muted-foreground">{lastSeen(alias)}</td>
                    <td className="py-2 px-2">
                      <select
                        className={cn(inputClass, "w-auto min-w-[200px]")}
                        value={selection[alias.id] || alias.pilotId || ""}
                        onChange={(e) =>
                          setSelection((prev) => ({
                            ...prev,
                            [alias.id]: e.target.value,
                          }))
                        }
                      >
                        <option value="">Choose pilot</option>
                        {pilots.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-2">
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => assignAlias(alias)} disabled={saving}>
                          <Save size={14} aria-hidden="true" />
                          Assign
                        </Button>
                        <Button size="sm" onClick={() => createPilotAndAssign(alias)} disabled={saving}>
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
                ))}
                {!loading && aliases.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-2 py-4 text-faint-foreground">
                      No aliases to review.
                    </td>
                  </tr>
                )}
                {loading && (
                  <tr>
                    <td colSpan={6} className="px-2 py-4 text-faint-foreground">
                      Loading aliases...
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
    </AdminLayout>
  );
}

export default function PilotAliasesPage() {
  return (
    <ToastProvider>
      <PilotAliasesPageContent />
    </ToastProvider>
  );
}

