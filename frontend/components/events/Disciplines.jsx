import { useState } from "react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { NamedRow, NameTwo, unusedName } from "./namedRows";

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
  const addAnother = async () => setAdded((await add({ add: [{ name: unusedName("New discipline", disciplines.map(({ name }) => name)) }] }))?.key ?? null);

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
          <NamedRow
            key={d.key}
            name={d.name}
            count={entrants.filter((e) => e.disciplines.includes(d.key)).length}
            isNew={added === d.key}
            onRename={(name) => change({ disciplines: { rename: [{ key: d.key, name }] } })}
            onRemove={() => (onlyIn(d.key) ? setRemoving(d.key) : remove(d))}
          />
        ))}
      {naming && (
        <NameTwo labels={["What everyone here is flying", "What else is being flown"]} action="Add" onSubmit={nameBoth} onCancel={() => setAsking(false)} />
      )}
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
