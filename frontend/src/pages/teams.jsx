import { useEffect, useRef, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { ToastProvider, useToast } from "../../components/Toast";
import AdminLayout from "../../components/AdminLayout";
import ImageCropperModal from "../../components/ImageCropperModal";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { inputClass } from "../../components/ui/input";
import { api } from "@/lib/api";
import { serverOrigin } from "@/lib/serverOrigin";

function TeamCard({ team, onEdit, logoBase, cacheBust }) {
  const logoUrl = `${logoBase}/media/teamLogo?id=${team.id}&v=${cacheBust}`;

  return (
    <button
      className="flex w-full items-center gap-3 rounded-lg bg-card p-3 text-left hover:bg-muted"
      onClick={() => onEdit(team)}
    >
      <div className="flex aspect-square h-14 w-14 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted">
        <img
          src={logoUrl}
          alt={team.name}
          className="w-full h-full object-cover"
          onError={(e) => {
            e.target.onerror = null;
            e.target.src = "/assets/user-placeholder.svg";
          }}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <div className="truncate font-cond text-lg font-semibold">{team.name}</div>
        </div>
        <div className="text-xs text-faint-foreground">{team.logoExt ? "Logo uploaded" : "No logo"}</div>
      </div>
      <div
        className="h-6 w-6 shrink-0 rounded-full"
        style={{ backgroundColor: team.color || "var(--faint-foreground)" }}
      />
    </button>
  );
}

export default function TeamsPage() {
  return (
    <ToastProvider>
      <TeamsPageContent />
    </ToastProvider>
  );
}

function TeamsPageContent() {
  const [teams, setTeams] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [form, setForm] = useState({});
  const [editing, setEditing] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [logoFile, setLogoFile] = useState(null);
  const [cacheBust, setCacheBust] = useState(Date.now());
  const [filter, setFilter] = useState("");
  const toast = useToast();
  const fileInputRef = useRef(null);

  const mediaBase = serverOrigin();

  useEffect(() => {
    loadTeams();
  }, []);

  useEffect(() => {
    if (!filter) {
      setFiltered(teams);
      return;
    }
    const term = filter.toLowerCase();
    setFiltered(teams.filter((t) => t.name?.toLowerCase().includes(term)));
  }, [filter, teams]);

  const loadTeams = async () => {
    setLoading(true);
    try {
      const list = (await api.get("/api/teams")) || [];
      setTeams(list);
      setFiltered(list);
      const nextForm = {};
      list.forEach((t) => {
        nextForm[t.id] = {
          name: t.name || "",
          color: t.color || "#777777",
        };
      });
      setForm(nextForm);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const updateField = (id, key, value) => {
    setForm((prev) => ({
      ...prev,
      [id]: {
        ...(prev[id] || {}),
        [key]: value,
      },
    }));
  };

  const startCreate = () => {
    setForm((prev) => ({
      ...prev,
      new: { name: "", color: "#777777" },
    }));
    setEditing({ id: "new" });
  };

  const saveTeam = async () => {
    if (!editing) return;
    const id = editing.id;
    const payload = form[id];
    if (!payload?.name) {
      toast("Team name is required", "warning");
      return;
    }

    setSaving(true);
    try {
      if (id === "new") await api.post("/api/teams", payload);
      else await api.put(`/api/teams/${id}`, payload);
      toast("Team saved", "success");
      setCacheBust(Date.now());
      await loadTeams();
      setEditing(null);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const uploadLogo = async (imageData) => {
    if (!editing || !imageData) return;
    setUploading(true);
    try {
      let targetId = editing.id;

      // If this is a new team, create it first so we have an ID for the logo
      if (targetId === "new") {
        const payload = form.new || {};
        if (!payload.name) {
          toast("Enter a team name before uploading a logo", "warning");
          setUploading(false);
          return;
        }
        const created = await api.post("/api/teams", payload);
        if (!created?.id) {
          throw new Error("Failed to create team before upload");
        }
        targetId = created.id;
        // Keep editing the newly created team
        setEditing(created);
        setForm((prev) => ({
          ...prev,
          [created.id]: {
            name: created.name,
            color: created.color || payload.color || "#777777",
          },
        }));
      }

      await api.post(`/api/teams/${targetId}/logo`, { imageData });
      toast("Uploaded logo", "success");
      setCacheBust(Date.now());
      await loadTeams();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleLogoFile = (file) => {
    if (!file || !editing) return;
    setLogoFile(file);
  };

  const handleLogoCropCancel = () => {
    setLogoFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleLogoCropped = async (imageData) => {
    await uploadLogo(imageData);
    handleLogoCropCancel();
  };

  const currentForm = editing ? form[editing.id] || {} : {};
  const logoUrl =
    editing && editing.id !== "new" ? `${mediaBase}/media/teamLogo?id=${editing.id}&v=${cacheBust}` : null;

  return (
    <AdminLayout active="teams">
      <div className="mb-2 flex items-center gap-2 rounded-lg bg-card p-2">
        <input
          type="text"
          placeholder="Search teams by name"
          className={cn(inputClass, "h-10 px-3")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          disabled={loading}
        />
        <Button tone="primary" size="lg" className="shrink-0" onClick={startCreate}>
          <Plus size={16} aria-hidden="true" />
          Add Team
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
        {filtered.map((team) => (
          <TeamCard
            key={team.id}
            team={team}
            logoBase={mediaBase}
            cacheBust={cacheBust}
            onEdit={(t) => setEditing(t)}
          />
        ))}
      </div>

      {editing && (
        <Dialog
          title={editing.id === "new" ? "Add Team" : "Edit Team"}
          subtitle={editing.id !== "new" ? `Team #${editing.id}` : null}
          onClose={() => setEditing(null)}
          className="max-w-xl"
          footer={
            <>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
              <Button tone="primary" onClick={saveTeam} disabled={saving}>
                {saving ? "Saving..." : "Save"}
              </Button>
            </>
          }
        >

            <div className="flex items-center gap-4 mb-4">
              <div
                className="group relative aspect-square h-20 w-20 flex-shrink-0 cursor-pointer overflow-hidden rounded-full bg-muted"
                onClick={() => {
                  if (uploading || saving) return;
                  fileInputRef.current?.click();
                }}
              >
                <img
                  src={logoUrl || "/assets/user-placeholder.svg"}
                  alt={currentForm.name || "Team logo"}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.src = "/assets/user-placeholder.svg";
                  }}
                />
                <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                  <Pencil size={18} className="text-foreground" />
                </div>
              </div>
              <div className="text-sm">
                <div className="font-semibold">Upload logo</div>
                <div className="text-muted-foreground">Click the avatar to choose an image.</div>
                {uploading && <div className="text-xs text-faint-foreground">Uploading...</div>}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleLogoFile(e.target.files?.[0])}
                disabled={uploading || saving}
              />
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="team-name" className="mb-1 block text-sm text-muted-foreground">Team Name</label>
                <input
                  id="team-name"
                  className={inputClass}
                  value={currentForm.name || ""}
                  onChange={(e) => updateField(editing.id, "name", e.target.value)}
                  disabled={saving}
                />
              </div>
              <div>
                <label htmlFor="team-color" className="mb-1 block text-sm text-muted-foreground">Team Color</label>
                <input
                  id="team-color"
                  type="color"
                  className={cn(inputClass, "h-10 cursor-pointer p-1")}
                  value={currentForm.color || "#777777"}
                  onChange={(e) => updateField(editing.id, "color", e.target.value)}
                  disabled={saving}
                />
              </div>
            </div>
        </Dialog>
      )}

      <ImageCropperModal
        file={logoFile}
        isOpen={!!logoFile}
        onCancel={handleLogoCropCancel}
        onComplete={handleLogoCropped}
        title="Crop logo"
        aspect={1}
      />
    </AdminLayout>
  );
}

