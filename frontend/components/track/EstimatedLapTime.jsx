import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { HelpTip } from "../ui/help-tip";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";

// The event's estimated lap time, over its course: the only thing that reads it is the track
// graphics, until a lap has been flown. Typed in seconds, as a race director thinks of a lap, and
// stored in milliseconds like every other duration. Saved when the box loses focus; blank clears
// it, and the server turns anything out of range into blank rather than refusing.
export default function EstimatedLapTime({ event, onSaved, toast }) {
  const shown = (ms) => (Number.isFinite(ms) ? String(ms / 1000) : "");
  const [typed, setTyped] = useState(shown(event.estimatedLapTimeMs));
  // The last value sent, not the last one answered: a change back made while a save is still on
  // its way has to be sent too.
  const sentMs = useRef(event.estimatedLapTimeMs ?? null);

  const save = async () => {
    const ms = typed.trim() === "" ? null : Number(typed) * 1000;
    const before = sentMs.current;
    if (ms === before) return;
    sentMs.current = ms;
    try {
      const updated = await api.put(`/api/events/${event.id}`, { estimatedLapTimeMs: ms });
      const savedMs = updated.estimatedLapTimeMs ?? null;
      if (sentMs.current === ms) sentMs.current = savedMs;
      // Whatever has been typed since stays.
      setTyped((now) => (now === typed ? shown(savedMs) : now));
      await onSaved();
      toast("Estimated lap time saved", "success");
    } catch (err) {
      if (sentMs.current === ms) sentMs.current = before;
      toast(err.message, "error");
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <label htmlFor="estimated-lap" className="text-sm text-muted-foreground">
        Estimated lap time (seconds)
      </label>
      <HelpTip label="About the estimated lap time">
        Roughly how long a lap of this track takes, so the markers can move before anyone has flown a lap; after that, real lap times take over. Leave it blank if you would rather they stayed still until then.
      </HelpTip>
      <input
        id="estimated-lap"
        className={cn(inputClass, "w-20")}
        type="number"
        min="1"
        step="0.1"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={save}
        placeholder="e.g. 30"
      />
    </div>
  );
}
