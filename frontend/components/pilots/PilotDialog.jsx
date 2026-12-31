import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";
import AliasesPanel from "./AliasesPanel";
import HeadshotPicker from "./HeadshotPicker";
import PilotCategories from "./PilotCategories";

// The class a pilot usually flies in, typed or picked from the names in use, as an event only fills in one it has.
function UsualClass(props) {
  const [names, setNames] = useState([]);
  useEffect(() => {
    // Only suggestions, so the box works without them.
    api.get("/api/class-names").then(setNames, () => {});
  }, []);
  return (
    <div>
      <label htmlFor="pilot-usual-class" className="mb-1 block text-sm text-muted-foreground">Usual class</label>
      <input id="pilot-usual-class" className={inputClass} list="class-names" autoComplete="off" placeholder="e.g. Pro" {...props} />
      <datalist id="class-names">
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <div className="mt-1 text-xs text-faint-foreground">
        How good they are, not the kind of drone. It is filled in when you enter them in an event that has this class.
      </div>
    </div>
  );
}

// The Pilots page's dialog for adding a pilot (`pilot.id` null) or editing one: name,
// nickname, code, "say it as", team, usual class and categories, which save together, and for a saved pilot their headshot and
// aliases, which save on their own. Calls `onSaved` after a save or a new headshot, so the
// page reloads with the new pictures, `onDeleted` after a delete, and `onClose` after either.
export default function PilotDialog({ pilot, teams, loadingTeams, headshotUrl, onSaved, onDeleted, onClose, toast }) {
  const [form, setForm] = useState({
    name: pilot.name || "",
    nickname: pilot.nickname || "",
    spokenName: pilot.spokenName || "",
    code: pilot.code || "",
    usualClass: pilot.usualClass || "",
    teamId: pilot.teamId || "",
  });
  // Null until read, and until then a save leaves them as they are.
  const [categories, setCategories] = useState(null);
  const [newCategory, setNewCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const selectedTeam = form.teamId ? teams.find((t) => String(t.id) === String(form.teamId)) : null;
  const set = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

  useEffect(() => {
    const isIn = ({ pilotIds }) => pilotIds.includes(pilot.id);
    api.get("/api/categories").then(
      (list) => setCategories(list.map((category) => ({ id: category.id, name: category.name, on: isIn(category) }))),
      (error) => toast(error.message, "error")
    );
  }, [pilot.id, toast]);

  const save = async () => {
    if (!form.name.trim()) {
      toast("Pilot name is required", "warning");
      return;
    }
    setSaving(true);
    try {
      const body = {
        name: form.name,
        nickname: form.nickname,
        spokenName: form.spokenName,
        code: form.code,
        usualClass: form.usualClass,
        teamId: form.teamId ? Number(form.teamId) : null,
        ...(categories && { categories: [...categories.filter(({ on }) => on).map(({ id, name }) => id ?? name), ...[newCategory.trim()].filter(Boolean)] }),
      };
      if (pilot.id) {
        await api.put(`/api/pilots/${pilot.id}`, body);
        toast("Pilot saved", "success");
      } else {
        await api.post("/api/pilots", body);
        toast("Pilot created", "success");
      }
      await onSaved();
      onClose();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    const confirm = window.confirm("Delete this pilot? This will remove their aliases, laps, and results.");
    if (!confirm) return;
    setDeleting(true);
    try {
      await api.del(`/api/pilots/${pilot.id}`);
      toast("Pilot deleted", "success");
      await onDeleted();
      onClose();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog
      title={pilot.id ? "Edit pilot" : "Add pilot"}
      subtitle={pilot.code ? `#${pilot.code}` : null}
      onClose={onClose}
      className="max-w-4xl"
      footer={
        <>
          {pilot.id && (
            <Button tone="danger" className="mr-auto" onClick={remove} disabled={saving || deleting}>
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          )}
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button tone="primary" onClick={save} disabled={saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-3">
          <div>
            <label htmlFor="pilot-name" className="mb-1 block text-sm text-muted-foreground">Full name</label>
            <input id="pilot-name" className={inputClass} value={form.name} onChange={set("name")} disabled={saving} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pilot-nickname" className="mb-1 block text-sm text-muted-foreground">Nickname</label>
              <input id="pilot-nickname" className={inputClass} value={form.nickname} onChange={set("nickname")} disabled={saving} />
            </div>
            <div>
              <label htmlFor="pilot-code" className="mb-1 block text-sm text-muted-foreground">Short code (3 letters, must be unique)</label>
              <input
                id="pilot-code"
                className={inputClass}
                value={form.code}
                onChange={(e) => setForm((prev) => ({ ...prev, code: e.target.value.toUpperCase() }))}
                disabled={saving}
                placeholder="e.g. ABC"
              />
            </div>
          </div>
          <div>
            <label htmlFor="pilot-spoken-name" className="mb-1 block text-sm text-muted-foreground">
              Say it as
            </label>
            <input
              id="pilot-spoken-name"
              className={inputClass}
              value={form.spokenName}
              onChange={set("spokenName")}
              disabled={saving}
              placeholder="e.g. Super Nova"
            />
            <div className="mt-1 text-xs text-faint-foreground">
              How the commentary voice says their name, spelled as it sounds. Leave empty to say it as written.
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pilot-team" className="mb-1 block text-sm text-muted-foreground">Team</label>
              <select id="pilot-team" className={inputClass} value={form.teamId || ""} onChange={set("teamId")} disabled={saving || loadingTeams}>
                <option value="">No team</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
              <div className="mt-1 flex items-center gap-2 text-xs text-faint-foreground">
                <div
                  className="h-4 w-4 rounded-full"
                  style={{ backgroundColor: selectedTeam?.color || "var(--faint-foreground)" }}
                />
                <span>{selectedTeam ? selectedTeam.name : "No team selected"}</span>
              </div>
            </div>
            <UsualClass value={form.usualClass} onChange={set("usualClass")} disabled={saving} />
          </div>
          {categories && <PilotCategories categories={categories} typed={newCategory} onChange={setCategories} onType={setNewCategory} disabled={saving} />}
        </div>

        <div className="space-y-3">
          {pilot.id && <HeadshotPicker pilot={pilot} headshotUrl={headshotUrl} disabled={saving} onUploaded={onSaved} toast={toast} />}
          <AliasesPanel pilotId={pilot.id} toast={toast} />
        </div>
      </div>
    </Dialog>
  );
}
