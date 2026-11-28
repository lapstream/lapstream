import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { ToastProvider, useToast } from "../../components/Toast";
import AdminLayout from "../../components/AdminLayout";
import { Button } from "../../components/ui/button";
import { inputClass } from "../../components/ui/input";
import PilotCard from "../../components/pilots/PilotCard";
import PilotDialog from "../../components/pilots/PilotDialog";
import { api } from "@/lib/api";
import { serverOrigin } from "@/lib/serverOrigin";

// The Pilots page: every pilot, searchable, and a dialog to add or edit one
// (components/pilots/). The page holds the list and the teams the dialog offers.
function PilotsPageContent() {
  const [pilots, setPilots] = useState([]);
  const [editing, setEditing] = useState(null);
  const [teams, setTeams] = useState([]);
  const [loadingPilots, setLoadingPilots] = useState(false);
  const [loadingTeams, setLoadingTeams] = useState(false);
  // Changed after a save or a new headshot, so every picture is fetched again.
  const [cacheBust, setCacheBust] = useState(Date.now());
  const [filter, setFilter] = useState("");
  const toast = useToast();

  const mediaBase = serverOrigin();

  const filtered = useMemo(() => {
    if (!filter) return pilots;
    const term = filter.toLowerCase();
    return pilots.filter(
      (p) =>
        p.name?.toLowerCase().includes(term) ||
        p.nickname?.toLowerCase().includes(term) ||
        p.teamName?.toLowerCase().includes(term) ||
        String(p.code).includes(term)
    );
  }, [filter, pilots]);

  const loadPilots = useCallback(async () => {
    setLoadingPilots(true);
    try {
      setPilots((await api.get("/api/pilots")) || []);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoadingPilots(false);
    }
  }, [toast]);

  const loadTeams = useCallback(async () => {
    setLoadingTeams(true);
    try {
      const sortedTeams = ((await api.get("/api/teams")) || []).slice().sort((a, b) => {
        const aName = (a?.name || "").toLowerCase();
        const bName = (b?.name || "").toLowerCase();
        return aName.localeCompare(bName);
      });
      setTeams(sortedTeams);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoadingTeams(false);
    }
  }, [toast]);

  useEffect(() => {
    loadTeams();
    loadPilots();
  }, [loadTeams, loadPilots]);

  const reloadWithPictures = async () => {
    setCacheBust(Date.now());
    await loadPilots();
  };

  return (
    <AdminLayout active="pilots">
      <div className="mb-2 flex flex-col gap-2 rounded-lg bg-card p-2 md:flex-row md:items-center md:justify-between">
        <input
          type="text"
          placeholder="Search pilots by name, nickname, team, or code"
          className={cn(inputClass, "h-10 flex-1 px-3")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <Button tone="primary" size="lg" onClick={() => setEditing({ id: null, code: "", name: "", nickname: "", teamId: null })}>
          <Plus size={16} aria-hidden="true" />
          Add pilot
        </Button>
      </div>

      {loadingPilots ? (
        <div className="text-faint-foreground">Loading pilots...</div>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {filtered.map((p) => (
            <PilotCard key={p.id} pilot={p} headshotBase={mediaBase} cacheBust={cacheBust} onEdit={setEditing} />
          ))}
          {filtered.length === 0 && <div className="text-faint-foreground">No pilots found.</div>}
        </div>
      )}

      {editing && (
        <PilotDialog
          key={editing.id ?? "new"}
          pilot={editing}
          teams={teams}
          loadingTeams={loadingTeams}
          headshotUrl={editing.id ? `${mediaBase}/media/headshot?id=${editing.id}&v=${cacheBust}` : null}
          onSaved={reloadWithPictures}
          onDeleted={loadPilots}
          onClose={() => setEditing(null)}
          toast={toast}
        />
      )}
    </AdminLayout>
  );
}

export default function PilotsPage() {
  return (
    <ToastProvider>
      <PilotsPageContent />
    </ToastProvider>
  );
}
