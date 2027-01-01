import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import useIsTiming from "./useIsTiming";

// Makes a new event, then opens it, to be set up. `list` is useEvents'.
export default function NewEventForm({ list }) {
  const [name, setName] = useState("");
  const [isWanted, setIsWanted] = useState(true);
  const navigate = useNavigate();
  const isTiming = useIsTiming();

  const create = async (e) => {
    e.preventDefault();
    const made = await list.create({ name, isActive: isWanted && !isTiming });
    if (made) navigate(`/events/${made.id}`);
  };
  return (
    <form onSubmit={create} className="grid gap-3 pb-1 text-left text-sm">
      <div className="flex gap-2">
        <input aria-label="Name for the new event" placeholder="Winter Nationals" autoFocus value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} flex-1`} />
        <Button type="submit" tone="primary" disabled={list.busy || !name.trim()}>
          Make event
        </Button>
      </div>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={isWanted && !isTiming} disabled={isTiming} onChange={(e) => setIsWanted(e.target.checked)} className="mt-0.5 size-4 accent-primary" />
        <span>
          Make it the active event
          <span className="block text-muted-foreground">
            {isTiming ? "The timing is running, so the active event can't change until you stop it." : "Races will be recorded at it, and the overlays will show it."}
          </span>
        </span>
      </label>
    </form>
  );
}
