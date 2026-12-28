import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { ledCount, lightName } from "./words";

// Puts another light in the place of `light`: a spare, one in the list and not in use, or one a search has just
// found. `lights` is useLights', and `where` the light's gate, if it has one.
export default function ReplaceLight({ light, where, lights, onClose }) {
  const [busy, setBusy] = useState(false);
  const spares = lights.lights.filter(({ id, place, answering }) => id !== light.id && !place && answering !== false);
  const choices = [...spares.map((spare) => [spare, false]), ...(lights.found ?? []).map((spare) => [spare, true])];
  const use = async (spare, isFound) => {
    setBusy(true);
    if (await lights.replace(light, spare, isFound)) onClose();
    else setBusy(false);
  };
  return (
    <Dialog title={`Replace ${lightName(light)}`} subtitle={`Turn the other light on, then choose it here. It takes this one's place${where ? ` (${where})` : ""}, and this one is set to not in use.`} onClose={onClose}>
      <div className="grid gap-3">
        {choices.length === 0 && <p className="text-sm text-muted-foreground">{lights.searching ? "Looking for lights on your network…" : "There are no spare lights in your list. Click Find lights to look for one."}</p>}
        <ul className="grid gap-1.5">
          {choices.map(([spare, isFound]) => (
            <li key={spare.id} className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {lightName(spare)}, {ledCount(spare)}
              </span>
              <Button size="sm" aria-label={`Flash ${lightName(spare)}`} onClick={() => lights.flash(spare, isFound)}>
                Flash it
              </Button>
              <Button size="sm" tone="primary" aria-label={`Use ${lightName(spare)}`} disabled={busy} onClick={() => use(spare, isFound)}>
                Use this one
              </Button>
            </li>
          ))}
        </ul>
        <Button className="justify-self-start" disabled={lights.searching} onClick={() => lights.search()}>
          <Search size={14} aria-hidden="true" />
          Find lights
        </Button>
      </div>
    </Dialog>
  );
}
