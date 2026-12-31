import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { inputClass } from "../ui/input";
import { TextInput } from "../format/fields";

const NEW_NAME = "New discipline";

// Asks for both names when a second discipline is added, as an only one has none. `onAdd(first, second)` answers whether
// the server took them.
function NameBoth({ onAdd, onCancel }) {
  const [names, setNames] = useState(["", ""]);
  const labels = ["What everyone here is flying", "What else is being flown"];
  const submit = async (e) => {
    e.preventDefault();
    if (await onAdd(...names)) onCancel();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      {labels.map((label, idx) => (
        <label key={label} className="flex flex-col gap-1.5">
          {label}
          <input
            className={inputClass}
            value={names[idx]}
            autoFocus={idx === 0}
            onChange={(e) => setNames(names.map((name, other) => (other === idx ? e.target.value : name)))}
          />
        </label>
      ))}
      <div className="mt-1 flex gap-2">
        <Button type="submit" tone="primary">
          Add
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

// One of several disciplines: its name, how many fly in it, and a button to remove it. `isNew` picks out its name, ready to be typed over.
function Discipline({ name, count, isNew, onRename, onRemove }) {
  const row = useRef(null);
  useEffect(() => {
    if (!isNew) return;
    const input = row.current.querySelector("input");
    input.focus();
    input.select();
  }, [isNew]);
  return (
    <div ref={row} className="flex items-center gap-2">
      <TextInput label={`Name of ${name}`} value={name} onCommit={onRename} />
      <span className="w-7 shrink-0 text-right tabular-nums" title={`${count} ${count === 1 ? "pilot flies" : "pilots fly"} in it`}>
        {count}
      </span>
      <Button size="icon" className="size-6" aria-label={`Remove ${name}`} title={`Remove ${name}`} onClick={onRemove}>
        <X size={14} aria-hidden="true" />
      </Button>
    </div>
  );
}

// Asks before a discipline is removed that `leaving` pilots fly in and no other.
function RemoveAnyway({ name, leaving, onRemove, onKeep }) {
  return (
    <div role="alert" className="flex flex-col gap-1.5">
      <p className="text-warn">
        {leaving} {leaving === 1 ? "pilot is" : "pilots are"} only in {name}, and would leave the event.
      </p>
      <div className="flex gap-2">
        <Button tone="danger" onClick={onRemove}>
          Remove it
        </Button>
        <Button onClick={onKeep}>Keep it</Button>
      </div>
    </div>
  );
}

// What puts the discipline `key` of `entered` back as it is there, with those who fly in no other and would leave with it.
function undoRemoval({ disciplines, entrants }, key) {
  const place = disciplines.findIndex((d) => d.key === key);
  const placed = entrants.map((entrant, idx) => ({ ...entrant, place: idx })).filter((entrant) => entrant.disciplines.includes(key));
  const others = disciplines.filter((d) => d.key !== key);
  return {
    disciplines: {
      // The last one left has lost its name.
      rename: others.length === 1 ? others : [],
      add: [{ key, name: disciplines[place].name, place, pilotIds: placed.filter((e) => e.disciplines.length > 1).map((e) => e.pilotId) }],
    },
    enter: placed.filter((e) => e.disciplines.length === 1).map(({ pilotId, disciplines: flown, class: name, place: at }) => ({ pilotId, disciplines: flown, class: name, place: at })),
  };
}

// A name for one more discipline that none of `disciplines` has.
function unusedName(disciplines) {
  const taken = new Set(disciplines.map(({ name }) => name.toLowerCase()));
  let name = NEW_NAME;
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${NEW_NAME} ${n}`;
  return name;
}

// The event's disciplines, beside its entrants: adding, renaming and removing them. Each change is sent as what was done,
// never as the whole list, so two people editing can't undo each other. `change` and `say` are the Entrants view's.
export default function Disciplines({ entered, change, say }) {
  const { disciplines, entrants } = entered;
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [added, setAdded] = useState(null);
  const several = disciplines.length > 1;
  const naming = asking && !several;
  const onlyIn = (key) => entrants.filter((e) => e.disciplines.length === 1 && e.disciplines[0] === key).length;
  const asked = several && disciplines.find((d) => d.key === removing);

  const add = async (body) => {
    const list = await change({ disciplines: body });
    return list && list.disciplines.at(-1);
  };
  const nameBoth = async (first, second) => {
    const last = await add({ rename: [{ key: disciplines[0].key, name: first }], add: [{ name: second }] });
    if (last) say(`${entrants.length ? `Everyone is in ${first.trim()}. Tick who flies` : `Pilots can now be entered in ${first.trim()} or`} ${last.name}.`, { disciplines: { remove: [last.key] } });
    return Boolean(last);
  };
  const addAnother = async () => setAdded((await add({ add: [{ name: unusedName(disciplines) }] }))?.key ?? null);

  const remove = async ({ key, name }) => {
    setRemoving(null);
    const undo = undoRemoval(entered, key);
    if (await change({ disciplines: { remove: [key] } })) say(`${name} is removed.`, undo);
  };

  return (
    <section aria-label="Disciplines" className="flex flex-col gap-2 text-sm">
      <Eyebrow>Disciplines</Eyebrow>
      <p className="text-muted-foreground">For drones that can't race each other, such as Tinywhoop and 5-inch.</p>
      {several &&
        disciplines.map((d) => (
          <Discipline
            key={d.key}
            name={d.name}
            count={entrants.filter((e) => e.disciplines.includes(d.key)).length}
            isNew={added === d.key}
            onRename={(name) => change({ disciplines: { rename: [{ key: d.key, name }] } })}
            onRemove={() => (onlyIn(d.key) ? setRemoving(d.key) : remove(d))}
          />
        ))}
      {naming && <NameBoth onAdd={nameBoth} onCancel={() => setAsking(false)} />}
      {!several && !naming && <p className="text-muted-foreground">Everyone is in the same competition.</p>}
      {asked && <RemoveAnyway name={asked.name} leaving={onlyIn(asked.key)} onRemove={() => remove(asked)} onKeep={() => setRemoving(null)} />}
      {!asked && !naming && (
        <Button className="self-start" onClick={several ? addAnother : () => setAsking(true)}>
          Add a discipline
        </Button>
      )}
    </section>
  );
}
