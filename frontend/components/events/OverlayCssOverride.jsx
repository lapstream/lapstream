import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { fileClass } from "../ui/input";
import { api } from "@/lib/api";

// The event's overlay CSS override, the Events page's Overlay CSS view: whether it has one,
// uploading a .css file to replace it, and removing it. Each saves straight away. It belongs to the
// event, so Duplicate copies it, and an overlay loads the active event's (docs/overlays.md,
// "Styling").
export default function OverlayCssOverride({ event, toast }) {
  const [hasOverride, setHasOverride] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get(`/api/events/${event.id}/overlay-css`)
      .then((data) => !cancelled && setHasOverride(Boolean(data?.css && data.css.trim().length)))
      .catch((err) => !cancelled && toast(err.message, "error"));
    return () => {
      cancelled = true;
    };
  }, [event.id, toast]);

  // Save the event's overlay CSS; empty removes the override.
  const save = async (cssText, message) => {
    setSaving(true);
    try {
      await api.put(`/api/events/${event.id}/overlay-css`, { css: cssText || "" });
      setHasOverride(Boolean(cssText.trim().length));
      toast(message, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  // Ingest a selected CSS file and save it for the event.
  const handleFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => save(typeof e.target?.result === "string" ? e.target.result : "", "Overlay CSS uploaded");
    reader.readAsText(file);
  };

  if (hasOverride === null) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="max-w-2xl space-y-3 text-sm">
      <p className="text-muted-foreground">
        A .css file for anything the theme and its colours don&apos;t cover, such as a font of your own. It goes on top of both, every overlay loads it,
        and it saves as soon as it is chosen. How to write one:{" "}
        <a href="/guide/broadcast/overlay-theme.html#override" target="_blank" rel="noreferrer" className="text-primary hover:underline">
          Choosing the overlays&apos; look
        </a>
        .
      </p>
      <div className="flex items-center gap-2 text-xs">
        <span className={`rounded-full px-2 py-1 ${hasOverride ? "bg-ok/10 text-ok" : "bg-muted text-muted-foreground"}`}>
          {hasOverride ? "Override uploaded" : "No override file"}
        </span>
        {hasOverride && (
          <Button tone="danger" size="sm" onClick={() => save("", "Overlay CSS cleared")} disabled={saving}>
            Remove override
          </Button>
        )}
      </div>
      <input
        type="file"
        accept=".css,text/css"
        aria-label="Overlay CSS file"
        onChange={(e) => handleFile(e.target.files?.[0] || null)}
        disabled={saving}
        className={fileClass}
      />
    </div>
  );
}
