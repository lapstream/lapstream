import { useState } from "react";
import { X } from "lucide-react";
import useEntrants from "../../hooks/useEntrants";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { cn } from "@/lib/utils";
import AddPilots from "./AddPilots";
import Classes from "./Classes";
import ClassPicker, { classWidth } from "./ClassPicker";
import Disciplines from "./Disciplines";

const UNDO_MS = 6000;
// What a change that leaves `list` says of the pilots it entered, `ids`, where they came too late to be dealt into a line-up.
function lateLine(list, ids) {
  const late = list.entrants.filter(({ pilotId, toPlace }) => toPlace && ids.includes(pilotId));
  return late.length ? ` Racing has started, so place ${late.length === 1 ? "them" : "each of them"} in a line-up on the Format page.` : "";
}
const nameOf = (pilot) => pilot?.nickname || pilot?.name || "";

// One entrant: a tick for each discipline where there are several, their class where the event is split into classes, and a button to take them out, or that they have raced.
function Entrant({ entrant, number, pilot, disciplines, classes, isNew, onTick, onClass, onRemove }) {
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
      {classes.length > 0 && (
        <td>
          <ClassPicker classes={classes} value={entrant.class} label={`${name}'s class`} onPick={onClass} />
        </td>
      )}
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

// The entrants' table, `children` its rows, with a column for each of `disciplines` and one for the class.
function EntrantTable({ disciplines, classes, children }) {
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
          {classes.length > 0 && (
            <th className="font-medium" style={{ width: classWidth(classes) }}>
              Class
            </th>
          )}
          <th className="w-14" aria-label="Take out" />
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

// What the table can list, everyone first: `{ value, label, rows }`, each row an entrant and their number in the whole list.
function listsOf({ disciplines, classes, entrants }) {
  const rows = entrants.map((entrant, idx) => ({ entrant, number: idx + 1 }));
  const list = (value, label, isIn) => ({ value, label, rows: rows.filter(({ entrant }) => isIn(entrant)) });
  return [
    list("", "Everyone", () => true),
    ...(disciplines.length > 1 ? disciplines.map(({ key, name }) => list(`discipline:${key}`, name, (entrant) => entrant.disciplines.includes(key))) : []),
    ...classes.map((name) => list(`class:${name}`, name, (entrant) => entrant.class === name)),
    ...(classes.length ? [list("unclassed", "No class yet", (entrant) => !entrant.class)] : []),
  ];
}

// Picks which of `lists` the table shows, with how many each has. Where there is only everyone, it says how many.
function Show({ value, onChange, lists }) {
  if (lists.length === 1) return <span className="ml-auto text-sm text-muted-foreground">{lists[0].rows.length} entered</span>;
  return (
    <select aria-label="Show" value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputClass, "ml-auto w-auto")}>
      {lists.map((list) => (
        <option key={list.value} value={list.value}>
          {list.label} ({list.rows.length})
        </option>
      ))}
    </select>
  );
}

// The Events page's Entrants view: who is entered in the event, active or not, one row each. Changes save as they are
// made, with an Undo for entering pilots and taking one out. See docs/ideas/entrants.md.
export default function EntrantsView({ event, toast }) {
  const { entered, pilots, change } = useEntrants(event.id, toast);
  // Which of the lists is shown (listsOf).
  const [picked, setShown] = useState("");
  // Those just entered, marked until the next change.
  const [fresh, setFresh] = useState([]);
  if (!entered) return null;

  const { entrants, classes } = entered;
  const several = entered.disciplines.length > 1;
  const disciplines = several ? entered.disciplines : [];
  const lists = listsOf(entered);
  // Its discipline or class may have gone since.
  const shown = lists.find(({ value }) => value === picked) ?? lists[0];
  // The list with one entrant changed, to show until the server answers.
  const withChanged = (pilotId, changed) => ({ ...entered, entrants: entrants.map((other) => (other.pilotId === pilotId ? { ...other, ...changed } : other)) });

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
    const name = nameOf(pilots.get(pilotId));
    if (!now.length) {
      toast(`${name} has to fly in something. To take them out of the event, use the cross.`, "warning");
      return;
    }
    const list = await change({ change: [{ pilotId, disciplines: now }] }, withChanged(pilotId, { disciplines: now }));
    const late = list && on ? lateLine(list, [pilotId]) : "";
    if (late) toast(`${name} is entered in ${entered.disciplines.find((d) => d.key === key).name}.${late}`, "info", { duration: UNDO_MS });
  };

  const putInClass = ({ pilotId }, name) => {
    setFresh([]);
    change({ change: [{ pilotId, class: name }] }, withChanged(pilotId, { class: name }));
  };

  return (
    <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_256px]">
      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex min-h-8 items-center gap-2">
          <AddPilots pilots={pilots} entrants={entrants} disciplines={disciplines} onAdd={enter} toast={toast} />
          <Show value={shown.value} onChange={setShown} lists={lists} />
        </div>
        {shown.rows.length ? (
          <EntrantTable disciplines={disciplines} classes={classes}>
            {shown.rows.map(({ entrant, number }) => (
              <Entrant
                key={entrant.pilotId}
                entrant={entrant}
                number={number}
                pilot={pilots.get(entrant.pilotId)}
                disciplines={disciplines}
                classes={classes}
                isNew={fresh.includes(entrant.pilotId)}
                onTick={(key, on) => tick(entrant, key, on)}
                onClass={(name) => putInClass(entrant, name)}
                onRemove={() => remove(entrant, number - 1)}
              />
            ))}
          </EntrantTable>
        ) : (
          <p className="px-1 py-6 text-[15px] text-muted-foreground">{entrants.length ? "Nobody here." : "Nobody is entered yet."}</p>
        )}
      </div>
      <div className="flex flex-col gap-6">
        <Disciplines entered={entered} change={change} say={say} />
        <Classes entered={entered} change={change} say={say} />
      </div>
    </div>
  );
}
