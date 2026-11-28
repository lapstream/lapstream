import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { api } from "@/lib/api";

const when = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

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
      <Eyebrow>History</Eyebrow>
      <p className="text-sm text-muted-foreground">Every change is saved as a version. Going back saves that version again.</p>
      {versions === null && <p className="text-sm text-muted-foreground">Loading...</p>}
      <ol className="flex flex-col gap-1.5">
        {(versions || []).map((v) => (
          <li key={v.version} className="rounded-md bg-muted px-2.5 py-2 text-sm">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[13px] text-faint-foreground">v{v.version}</span>
              <span className="min-w-0 flex-1">{v.note || "Saved"}</span>
            </div>
            <div className="mt-1 flex items-center gap-2 text-[13px] text-muted-foreground">
              <span>{when(v.createdAt)}</span>
              {v.version === version ? (
                <span className="ml-auto text-foreground">Current</span>
              ) : (
                <Button className="ml-auto h-7" disabled={busy} onClick={() => onRestore(v.version)}>
                  Go back to this
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
