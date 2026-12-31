import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { api } from "@/lib/api";
import { savedAt } from "./words";

// Every saved version of the format, newest first. Going back saves the old version again as
// the newest, so the step back is in the history too; the server refuses one that would
// change a line-up that has raced.
export default function HistoryPanel({ base, version, onRestore, busy }) {
  const [versions, setVersions] = useState(null);
  useEffect(() => {
    let live = true;
    api
      .get(`${base}/versions`)
      .then((rows) => live && setVersions(rows || []))
      .catch(() => live && setVersions([]));
    return () => {
      live = false;
    };
  }, [base, version]);

  return (
    <div className="flex flex-col gap-2">
      <Eyebrow>Versions</Eyebrow>
      {versions === null && <p className="text-sm text-muted-foreground">Loading...</p>}
      <ol className="flex flex-col gap-2">
        {(versions || []).map((v) => (
          <li key={v.version} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">
              {v.note || "Saved"}
              <span className="block text-[13px] text-faint-foreground">
                Version {v.version}, {savedAt(v.createdAt)}
              </span>
            </span>
            {v.version === version ? (
              <span className="shrink-0 text-[13px] text-ok">On screen</span>
            ) : (
              <Button size="sm" className="shrink-0" disabled={busy} onClick={() => onRestore(v.version)} title="Saves that version again as the newest">
                Go back to this
              </Button>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
