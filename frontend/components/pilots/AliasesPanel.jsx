import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";

// A pilot's aliases in their dialog: the feed nicknames that match them. Adding and removing
// one saves straight away. A pilot not saved yet has none to manage (`pilotId` null).
export default function AliasesPanel({ pilotId, toast }) {
  const [aliases, setAliases] = useState([]);
  const [rawNickname, setRawNickname] = useState("");

  const load = useCallback(async () => {
    if (!pilotId) return;
    try {
      setAliases((await api.get(`/api/pilot-aliases?pilotId=${pilotId}`)) || []);
    } catch (err) {
      toast(err.message, "error");
    }
  }, [pilotId, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const add = async () => {
    if (!pilotId) return;
    if (!rawNickname) {
      toast("Enter a nickname alias", "warning");
      return;
    }
    try {
      await api.post("/api/pilot-aliases", { pilotId, rawNickname, matchedBy: "manual", needsReview: false, confidence: 1 });
      toast("Alias added", "success");
      setRawNickname("");
      await load();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const remove = async (aliasId) => {
    if (!aliasId) return;
    try {
      await api.del(`/api/pilot-aliases/${aliasId}`);
      toast("Alias removed", "success");
      await load();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="rounded-lg bg-muted p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-semibold">Aliases</div>
        {pilotId && (
          <Button size="sm" onClick={load}>
            Refresh
          </Button>
        )}
      </div>
      {pilotId ? (
        <div className="max-h-40 space-y-2 overflow-auto pr-1">
          {aliases.map((a) => (
            <div key={a.id} className="flex items-start justify-between gap-2 rounded bg-card px-2 py-1">
              <div className="text-xs leading-tight">
                <div>{a.rawNickname || "(no nickname)"}</div>
                <div className="text-faint-foreground">Match: {a.matchedBy || "manual"} - conf {a.confidence ?? 0}</div>
              </div>
              <button
                className="text-faint-foreground hover:text-destructive"
                onClick={() => remove(a.id)}
                title="Remove alias"
                aria-label={`Remove alias ${a.rawNickname || ""}`}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {aliases.length === 0 && <div className="text-xs text-faint-foreground">No aliases yet.</div>}
        </div>
      ) : (
        <div className="text-xs text-faint-foreground">Save the pilot first to manage aliases.</div>
      )}

      <div className="mt-3 grid grid-cols-1 gap-2">
        <input
          className={inputClass}
          placeholder="Nickname"
          value={rawNickname}
          onChange={(e) => setRawNickname(e.target.value)}
          disabled={!pilotId}
        />
      </div>
      <div className="flex justify-end mt-2">
        <Button onClick={add} disabled={!pilotId}>
          Add alias
        </Button>
      </div>
    </div>
  );
}
