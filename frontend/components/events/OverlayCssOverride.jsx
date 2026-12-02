import { useEffect, useState } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "../ui/card";
import { Button } from "../ui/button";
import { fileClass } from "../ui/input";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

// The active event's overlay CSS override, on the Overlays page: whether it has one, uploading a
// .css file to replace it, and removing it. Each saves straight away. It belongs to the event, so
// Duplicate copies it, and an overlay loads the active event's (docs/overlays.md, "Styling").
export default function OverlayCssOverride() {
  const toast = useToast();
  const [event, setEvent] = useState(null);
  const [hasOverride, setHasOverride] = useState(false);
  const [saving, setSaving] = useState(false);

  // The active event, and whether it has an override.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const active = await api.get("/api/events/active");
        if (cancelled || !active) return;
        const data = await api.get(`/api/events/${active.id}/overlay-css`);
        if (cancelled) return;
        setEvent(active);
        setHasOverride(Boolean(data?.css && data.css.trim().length));
      } catch (err) {
        if (!cancelled) toast(err.message, "error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toast]);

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

  return (
    <Card className="mb-2">
      <CardHeader>
        <CardTitle>Overlay CSS override</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {!event ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : (
          <>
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
            <p className="text-xs text-muted-foreground">
              For this event, {event.name}. Upload a .css file to change the overlays&apos; styling on top
              of the event&apos;s theme (chosen in Edit event on the Events page); every overlay loads it.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
