import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "../Toast";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";
import {
  DEFAULT_FREQUENCY_ORDER,
  formatFrequencyDisplay,
  formatFrequencyLabel,
} from "../../lib/frequencyCatalog";

// The Broadcast page's panel for the video wall's slot map: which channel sits in which cell.
// The map is server-side state several overlays read, so it is loaded rather than assumed,
// and saved through its own endpoint rather than the general settings save, so moving a
// channel does not restart the ingest source mid-event.
export default function VideoSlotsPanel() {
  const toast = useToast();
  // Null until the saved map arrives. The editor waits for it: nine empty slots shown in its
  // place would read as "nothing assigned", and one save would make that true on air.
  const [slots, setSlots] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const order = await api.get("/api/overlay-order");
        if (active) setSlots(order.overlayVideoSlots);
      } catch (err) {
        if (active) setError(err.message);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const save = async (nextSlots) => {
    try {
      setSlots((await api.post("/api/overlay-order", { overlayVideoSlots: nextSlots })).overlayVideoSlots);
      toast("Video slots saved", "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-3 rounded-lg bg-card p-4">
      <div>
        <h2 className="font-cond text-lg font-semibold">Video Slots</h2>
        <div className="mt-1 text-sm text-muted-foreground">
          Assign each channel to its cell of the 3x3 video wall. The pilot grids place
          tiles by slot, and a pilot on a channel with no slot is left off. Overlays
          using manual ordering list channels in slot order.
        </div>
      </div>
      {slots ? (
        <VideoSlotsEditor slots={slots} onSave={save} />
      ) : error ? (
        <div className="text-sm text-destructive">Could not load the video slots: {error}</div>
      ) : (
        <div className="text-sm text-muted-foreground">Loading video slots…</div>
      )}
    </div>
  );
}

// Editor for the slot map: a 3x3 grid mirroring the multiview, one channel per cell. A
// channel held by one slot is not offered to the others, so it cannot be assigned twice.
//
// Always on screen rather than in a modal, so edits are a draft until saved: overlays
// poll the saved map, and a half-finished rearrangement must not reach air.
//
// `slots` is the saved map exactly as the server sends it: nine entries, already cleaned.
function VideoSlotsEditor({ slots, onSave }) {
  const [draft, setDraft] = useState(slots);

  useEffect(() => {
    setDraft(slots);
  }, [slots]);

  const dirty = draft.some((value, idx) => value !== slots[idx]);

  const setSlot = (idx, freq) =>
    setDraft((prev) => prev.map((value, i) => (i === idx ? freq : value)));

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2">
        {draft.map((freq, idx) => {
          const takenElsewhere = new Set(draft.filter((value, i) => i !== idx && value !== null));
          const slot = idx + 1;
          return (
            <div
              key={slot}
              className={`flex min-w-0 flex-col gap-1.5 rounded-md p-2 ${
                freq === null ? "bg-muted" : "bg-ok/10"
              }`}
            >
              <div className="flex h-5 items-center gap-1 text-xs">
                <span className="font-semibold">Slot {slot}</span>
                {freq !== null && (
                  <button
                    className="ml-auto rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                    onClick={() => setSlot(idx, null)}
                    title={`Clear slot ${slot}`}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              {/* Channel labels only: the column is ~105px wide on a laptop, too narrow for
                  "R7/F8 (5880)". The MHz figure is in the tooltip. */}
              <select
                className={cn(inputClass, "px-1.5")}
                value={freq ?? ""}
                title={freq === null ? `Slot ${slot} empty` : formatFrequencyDisplay(freq)}
                onChange={(e) => setSlot(idx, e.target.value === "" ? null : Number(e.target.value))}
              >
                <option value="">—</option>
                {DEFAULT_FREQUENCY_ORDER.filter((option) => !takenElsewhere.has(option)).map((option) => (
                  <option key={option} value={option} title={formatFrequencyDisplay(option)}>
                    {formatFrequencyLabel(option)}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
      <div className="text-xs text-faint-foreground">
        Slots 1, 2, 4 and 5 appear on both pilot grids. Slots 3 and 6 appear on the six-pilot
        grid only. Slots 7–9 are not shown on either yet.
      </div>
      <div className="flex items-center gap-2">
        <Button onClick={() => setDraft(slots.map(() => null))}>Clear All</Button>
        {dirty && <Button onClick={() => setDraft(slots)}>Revert</Button>}
        <Button tone="primary" className="ml-auto" onClick={() => onSave(draft)} disabled={!dirty}>
          {dirty ? "Save Slots" : "Saved"}
        </Button>
      </div>
    </div>
  );
}
