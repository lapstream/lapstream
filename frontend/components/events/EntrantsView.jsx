import { useState } from "react";
import { X } from "lucide-react";
import useEntrants from "../../hooks/useEntrants";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { cn } from "@/lib/utils";
import AddPilots from "./AddPilots";
import Disciplines from "./Disciplines";

const UNDO_MS = 6000;
// What a change that leaves `list` says of the pilots it entered, `ids`, where they came too late to be dealt into a line-up.
function lateLine(list, ids) {
  const late = list.entrants.filter(({ pilotId, toPlace }) => toPlace && ids.includes(pilotId));
  return late.length ? ` Racing has started, so place ${late.length === 1 ? "them" : "each of them"} in a line-up on the Format page.` : "";
}
const nameOf = (pilot) => pilot?.nickname || pilot?.name || "";

// One entrant: a tick for each discipline where there are several, and a button to take them out, or that they have raced.
function Entrant({ entrant, number, pilot, disciplines, isNew, onTick, onRemove }) {
  const name = nameOf(pilot);
  return (
    <tr className={`h-8 shadow-[inset_0_-1px_0_var(--secondary)] ${isNew ? "bg-primary/20" : "hover:bg-muted"}`}>
      <td className="pr-2 text-right text-[13px] tabular-nums text-faint-foreground">{number}</td>
      <td className="truncate" title={pilot?.name}>
        {name}
      </td>
      <td className="truncate text-muted-foreground">{pilot?.teamName}</td>
      {disciplines.map(({ key, name: discipline }) => (
        <td key={key} className="text-center">
          <input
            type="checkbox"
            aria-label={`${name} flies ${discipline}`}
            checked={entrant.disciplines.includes(key)}
            onChange={(e) => onTick(key, e.target.checked)}
            className="h-4 w-4 align-middle accent-primary"
          />
        </td>
      ))}
      <td className="pr-1 text-right">
        {entrant.raced ? (
          <span className="text-[13px] text-faint-foreground" title="A pilot who has raced can't be taken out. On the Format page, you can withdraw them from line-ups that haven't raced.">
            Raced
          </span>
        ) : (
          <Button size="icon" className="size-6" aria-label={`Take ${name} out`} title={`Take ${name} out of the event`} onClick={onRemove}>
            <X size={14} aria-hidden="true" />
          </Button>
        )}
      </td>
    </tr>
  );
}

// The entrants' table, `children` its rows, with a column for each of `disciplines`.
function EntrantTable({ disciplines, children }) {
  return (
    <table aria-label="Entrants" className="w-full table-fixed text-[15px]">
      <thead className="text-left text-[13px] text-muted-foreground">
        <tr className="h-7">
          <th className="w-8" aria-label="Number" />
          <th className="font-medium">Pilot</th>
          <th className="font-medium">Team</th>
          {disciplines.map(({ key, name }) => (
            <th key={key} className="w-24 truncate text-center font-medium" title={name}>
              {name}
            </th>
          ))}
          <th className="w-14" aria-label="Take out" />
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

// Picks whose entrants the table lists, with how many each has: everyone's, or those of one discipline.
function Show({ value, onChange, disciplines, entrants }) {
  return (
    <select aria-label="Show" value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputClass, "ml-auto w-auto")}>
      <option value="">Everyone ({entrants.length})</option>
      {disciplines.map(({ key, name }) => (
        <option key={key} value={key}>
          {name} ({entrants.filter((entrant) => entrant.disciplines.includes(key)).length})
        </option>
      ))}
    </select>
  );
}

// The Events page's Entrants view: who is entered in the event, active or not, one row each. Changes save as they are
// made, with an Undo for entering pilots and taking one out. See docs/ideas/entrants.md.
export default function EntrantsView({ event, toast }) {
  const { entered, pilots, change } = useEntrants(event.id, toast);
  // The discipline shown, or everyone's.
  const [picked, setShown] = useState("");
  // Those just entered, marked until the next change.
  const [fresh, setFresh] = useState([]);
  if (!entered) return null;

  const { entrants } = entered;
  const several = entered.disciplines.length > 1;
  const disciplines = several ? entered.disciplines : [];
  // It may have been removed since.
  const shown = disciplines.some(({ key }) => key === picked) ? picked : "";
  const numbered = entrants.map((entrant, idx) => ({ entrant, number: idx + 1 }));
  const rows = shown ? numbered.filter(({ entrant }) => entrant.disciplines.includes(shown)) : numbered;

  const say = (message, undo) => toast(message, "success", { duration: UNDO_MS, action: { label: "Undo", onClick: () => change(undo) } });

  const enter = async (picks, into) => {
    const before = new Set(entrants.map(({ pilotId }) => pilotId));
    const list = await change({ enter: picks.map(({ id, name }) => ({ ...(id ? { pilotId: id } : { name }), ...(several ? { disciplines: into } : {}) })) });
    if (!list) return false;
    const added = list.entrants.map(({ pilotId }) => pilotId).filter((id) => !before.has(id));
    setFresh(added);
    setShown("");
    say((picks.length === 1 ? `${picks[0].name} is entered.` : `${picks.length} pilots are entered.`) + lateLine(list, added), { remove: added });
    return true;
  };

  const remove = async ({ pilotId, disciplines: flown, class: name }, place) => {
    setFresh([]);
    if (await change({ remove: [pilotId] })) say(`${nameOf(pilots.get(pilotId))} is taken out.`, { enter: [{ pilotId, disciplines: flown, class: name, place }] });
  };

  const tick = async ({ pilotId, disciplines: flown }, key, on) => {
    setFresh([]);
    const now = on ? [...flown, key] : flown.filter((other) => other !== key);
    const meanwhile = { ...entered, entrants: entrants.map((other) => (other.pilotId === pilotId ? { ...other, disciplines: now } : other)) };
    const name = nameOf(pilots.get(pilotId));
    if (!now.length) {
      toast(`${name} has to fly in something. To take them out of the event, use the cross.`, "warning");
      return;
    }
    const list = await change({ change: [{ pilotId, disciplines: now }] }, meanwhile);
    const late = list && on ? lateLine(list, [pilotId]) : "";
    if (late) toast(`${name} is entered in ${entered.disciplines.find((d) => d.key === key).name}.${late}`, "info", { duration: UNDO_MS });
  };

  return (
    <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_256px]">
      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex min-h-8 items-center gap-2">
          <AddPilots pilots={pilots} entrants={entrants} disciplines={disciplines} onAdd={enter} toast={toast} />
          {several ? (
            <Show value={shown} onChange={setShown} disciplines={disciplines} entrants={entrants} />
          ) : (
            <span className="ml-auto text-sm text-muted-foreground">{entrants.length} entered</span>
          )}
        </div>
        {rows.length ? (
          <EntrantTable disciplines={disciplines}>
            {rows.map(({ entrant, number }) => (
              <Entrant
                key={entrant.pilotId}
                entrant={entrant}
                number={number}
                pilot={pilots.get(entrant.pilotId)}
                disciplines={disciplines}
                isNew={fresh.includes(entrant.pilotId)}
                onTick={(key, on) => tick(entrant, key, on)}
                onRemove={() => remove(entrant, number - 1)}
              />
            ))}
          </EntrantTable>
        ) : (
          <p className="px-1 py-6 text-[15px] text-muted-foreground">{entrants.length ? "Nobody here." : "Nobody is entered yet."}</p>
        )}
      </div>
      <Disciplines entered={entered} change={change} say={say} />
    </div>
  );
}
