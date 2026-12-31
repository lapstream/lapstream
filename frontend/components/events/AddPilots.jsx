import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import usePopover from "../../hooks/usePopover";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";

// More picks than this are read in the list alone, as a row of them would push the Add button about.
const MOST_LISTED = 8;

// A pick is `{ id, name }`, with no id for a name nobody has yet, who is made a pilot when they are added.
const keyOf = ({ id, name }) => id ?? `new ${name}`;
const samePilot = (a, b) => keyOf(a) === keyOf(b);

// Whom `typed` finds among everyone on the Roster and the new names picked, or those of them in `category` where one is
// picked, those starting with it first: `found`; those of them `free` to pick; and whether it is a name nobody has.
function search({ typed, category, pilots, picks, isIn }) {
  const wanted = typed.trim().toLowerCase();
  const everyone = [...pilots.values()].map(({ id, name, nickname }) => ({ id, name: nickname || name, full: name }));
  const starts = ({ name }) => (wanted && name.toLowerCase().startsWith(wanted) ? 0 : 1);
  const matching = [...everyone, ...picks.filter(({ id }) => !id)]
    .filter(({ name, full = "" }) => `${name} ${full}`.toLowerCase().includes(wanted))
    .sort((a, b) => starts(a) - starts(b) || a.name.localeCompare(b.name));
  const found = category ? matching.filter(({ id }) => category.pilotIds.includes(id)) : matching;
  return {
    found,
    free: found.filter((pilot) => !isIn.has(pilot.id) && !picks.some((pick) => samePilot(pick, pilot))),
    isNew: Boolean(wanted) && !matching.some(({ name, full = "" }) => [name, full].some((own) => own.toLowerCase() === wanted)),
  };
}

// The category to look in, or null for everyone, where there are any.
function LookIn({ category, onChange }) {
  const [categories, setCategories] = useState([]);
  useEffect(() => {
    // Only another way to find pilots, so the panel works without them.
    api.get("/api/categories").then(setCategories, () => {});
  }, []);
  if (!categories.length) return null;
  return (
    <select aria-label="Category" value={category?.id ?? ""} onChange={(e) => onChange(categories.find(({ id }) => String(id) === e.target.value) ?? null)} className={cn(inputClass, "w-auto max-w-44 ring-1 ring-inset ring-faint-foreground")}>
      <option value="">Everyone</option>
      {categories.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}

// One line of the panel under the list, after what it says.
function Line({ says, children, ...group }) {
  return (
    <div className="flex min-h-7 flex-wrap items-center gap-x-1.5 gap-y-1" {...group}>
      <span className="w-26 shrink-0 font-medium text-muted-foreground">{says}</span>
      {children}
    </div>
  );
}

// The pilots found, ticked where picked and off where already entered (`isIn`), with `first` the one Enter picks.
function Found({ found, first, picks, isIn, onToggle, children }) {
  return (
    <div className="grid h-[269px] auto-rows-[29px] grid-cols-2 content-start gap-x-2 gap-y-px overflow-y-auto sm:grid-cols-3 md:grid-cols-5">
      {found.map((pilot) => {
        const entered = isIn.has(pilot.id);
        const look = entered ? "text-faint-foreground" : `hover:bg-muted ${pilot === first ? "bg-muted" : ""}`;
        return (
          <label key={keyOf(pilot)} title={pilot.full} className={`flex items-center gap-2 rounded px-1.5 ${look}`}>
            <input
              type="checkbox"
              checked={entered || picks.some((pick) => samePilot(pick, pilot))}
              disabled={entered}
              onChange={() => onToggle(pilot)}
              className="h-4 w-4 shrink-0 accent-primary"
            />
            <span className="truncate">{pilot.name}</span>
          </label>
        );
      })}
      {children}
    </div>
  );
}

// Those picked, each a button that unpicks them.
function Picked({ picks, onToggle }) {
  return (
    <Line says={picks.length ? `${picks.length} picked` : "Nobody picked"}>
      {picks.length <= MOST_LISTED &&
        picks.map((pilot) => (
          <Button key={keyOf(pilot)} size="sm" aria-label={`Unpick ${pilot.name}`} onClick={() => onToggle(pilot)}>
            {pilot.name}
            <X size={13} aria-hidden="true" />
          </Button>
        ))}
    </Line>
  );
}

// A tick for each discipline, `into` the keys of those ticked.
function FlyIn({ disciplines, into, onChange }) {
  return (
    <Line says="They will fly in" role="group" aria-label="They will fly in">
      {disciplines.map(({ key, name }) => (
        <label key={key} className="mr-2 flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={into.includes(key)}
            onChange={(e) => onChange(e.target.checked ? [...into, key] : into.filter((other) => other !== key))}
            className="h-4 w-4 accent-primary"
          />
          {name}
        </label>
      ))}
    </Line>
  );
}

// The panel, read in the order it is used: find, pick, what they will fly in where the event has several `disciplines`,
// add. Enter picks the first match, and with nothing typed adds everyone picked, so a list can be typed in without
// the mouse.
function Panel({ pilots, entrants, disciplines, onAdd, onClose, toast }) {
  const [typed, setTyped] = useState("");
  const [picks, setPicks] = useState([]);
  const [into, setInto] = useState([]);
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState(null);
  const find = useRef(null);
  const isIn = new Set(entrants.map(({ pilotId }) => pilotId));
  const { found, free, isNew } = search({ typed, category, pilots, picks, isIn });
  const ready = picks.length > 0 && (!disciplines.length || into.length > 0);

  const toggle = (pilot) => setPicks(picks.some((pick) => samePilot(pick, pilot)) ? picks.filter((pick) => !samePilot(pick, pilot)) : [...picks, { id: pilot.id, name: pilot.name }]);
  const pick = (pilot) => {
    toggle(pilot);
    setTyped("");
    find.current.focus();
  };
  const pickNew = () => pick({ id: null, name: typed.trim() });
  const add = async () => {
    if (!picks.length || busy) return;
    if (!ready) {
      toast("Tick what they will fly in first.", "warning");
      return;
    }
    setBusy(true);
    if (await onAdd(picks, into)) onClose();
    else setBusy(false);
  };
  const onEnter = (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (!typed.trim()) add();
    else if (free.length) pick(free[0]);
    else if (isNew) pickNew();
  };

  return (
    <div
      role="dialog"
      aria-label="Add pilots"
      className="absolute left-0 top-9 z-30 flex w-[752px] max-w-[calc(100vw-3rem)] flex-col gap-3 rounded-lg bg-popover p-3.5 text-sm shadow-[0_18px_50px_rgba(0,0,0,0.7)] ring-1 ring-secondary"
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={find}
          autoFocus
          autoComplete="off"
          aria-label="Find a pilot, or type a new name"
          placeholder="Find a pilot, or type a new name"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={onEnter}
          className={`${inputClass} max-w-[290px] ring-1 ring-inset ring-faint-foreground`}
        />
        <LookIn category={category} onChange={setCategory} />
        <Button size="sm" onClick={() => setPicks([...picks, ...free.map(({ id, name }) => ({ id, name }))])}>
          Tick all shown
        </Button>
        <Button size="sm" onClick={() => setPicks([])}>
          Clear ticks
        </Button>
      </div>
      <Found found={found} first={typed.trim() ? free[0] : null} picks={picks} isIn={isIn} onToggle={toggle}>
        {isNew && (
          <Button size="sm" className="col-span-full justify-self-start" onClick={pickNew}>
            Add “{typed.trim()}” as a new pilot
          </Button>
        )}
        {!found.length && !isNew && <span className="col-span-full px-1.5 text-muted-foreground">Nobody here.</span>}
      </Found>
      <Picked picks={picks} onToggle={toggle} />
      {disciplines.length > 0 && <FlyIn disciplines={disciplines} into={into} onChange={setInto} />}
      <div className="flex items-center gap-2">
        <Button tone="primary" disabled={!ready || busy} onClick={add}>
          {picks.length ? `Add ${picks.length} pilot${picks.length === 1 ? "" : "s"}` : "Add pilots"}
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}

// The Add pilots button, and the panel it opens, which a press elsewhere closes. `pilots` is everyone on the Roster by id,
// and `onAdd(picks, disciplineKeys)` resolves to whether they were entered.
export default function AddPilots({ pilots, entrants, disciplines, onAdd, toast }) {
  const { open, toggle, close, box } = usePopover();
  return (
    <div ref={box} className="relative">
      <Button tone="primary" aria-expanded={open} onClick={toggle}>
        Add pilots
      </Button>
      {open && <Panel pilots={pilots} entrants={entrants} disciplines={disciplines} onAdd={onAdd} onClose={close} toast={toast} />}
    </div>
  );
}
