import { useState } from "react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { NamedRow, NameTwo, unusedName } from "./namedRows";

// The pilots still without a class, and a button for each class that puts them all in it.
function Unclassed({ pilotIds, classes, onPut }) {
  const count = pilotIds.length;
  return (
    <>
      <div className="flex justify-between text-warn">
        <span>No class yet</span>
        {/* In line with the counts above it, which have a button beside them where a class can be removed. */}
        <span className={`tabular-nums ${classes.length > 2 ? "pr-8" : ""}`}>{count}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {classes.map((name) => (
          <Button key={name} onClick={() => onPut(name)}>
            {count === 1 ? "Put them" : `Put all ${count}`} in {name}
          </Button>
        ))}
      </div>
    </>
  );
}

// What splitting the event says, once everyone whose usual class it has is in it.
function splitLine({ classes, entrants }) {
  const left = entrants.filter((e) => !e.class).length;
  if (left && left === entrants.length) return "Now give each pilot a class.";
  if (left) return `${left === 1 ? "1 pilot needs" : `${left} pilots need`} a class. The others are in their usual one.`;
  return entrants.length ? "Everyone is in their usual class." : `The event is split into ${classes.join(" and ")}.`;
}

// The event's classes, beside its entrants: Open to everyone, or split into two or more. Each change is sent as what was
// done, as for its disciplines (Disciplines). `change` and `say` are the Entrants view's.
export default function Classes({ entered, change, say }) {
  const { classes, entrants } = entered;
  const [asking, setAsking] = useState(false);
  const [added, setAdded] = useState(null);
  const isSplit = classes.length > 0;
  const naming = asking && !isSplit;
  const pilotsIn = (name) => entrants.filter((e) => e.class === name).map((e) => e.pilotId);
  const unclassed = pilotsIn(null);
  // What puts `names` back as they are now, with their pilots.
  const undoRemoval = (names) => ({ classes: { add: names.map((name) => ({ name, place: classes.indexOf(name), pilotIds: pilotsIn(name) })) } });

  const split = async (first, second) => {
    const list = await change({ classes: { add: [{ name: first }, { name: second }] } });
    if (list) say(splitLine(list), { classes: { remove: list.classes } });
    return Boolean(list);
  };
  const addAnother = async () => {
    const name = unusedName("New class", classes);
    if (await change({ classes: { add: [{ name }] } })) setAdded(name);
  };
  const remove = async (name) => {
    const count = pilotsIn(name).length;
    if (await change({ classes: { remove: [name] } })) say(`${name} is removed.${count ? ` ${count === 1 ? "Its pilot needs" : "Its pilots need"} a class.` : ""}`, undoRemoval([name]));
  };
  const backToOpen = async () => {
    if (await change({ classes: { remove: classes } })) say("Everyone is in Open.", undoRemoval(classes));
  };
  const putRest = async (name) => {
    const inClass = (given) => ({ change: unclassed.map((pilotId) => ({ pilotId, class: given })) });
    if (await change(inClass(name))) say("Everyone has a class.", inClass(null));
  };

  return (
    <section aria-label="Classes" className="flex flex-col gap-2 text-sm">
      <Eyebrow>Classes</Eyebrow>
      <p className="text-muted-foreground">How good a pilot is, such as Pro or Sport, not the kind of drone.</p>
      {classes.map((name, idx) => (
        <NamedRow
          // By place, as its name is what changes.
          key={idx}
          name={name}
          count={pilotsIn(name).length}
          isNew={added === name}
          onRename={(to) => change({ classes: { rename: [{ name, to }] } })}
          onRemove={classes.length > 2 ? () => remove(name) : null}
        />
      ))}
      {isSplit && unclassed.length > 0 && <Unclassed pilotIds={unclassed} classes={classes} onPut={putRest} />}
      {isSplit && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={addAnother}>Add a class</Button>
          <Button onClick={backToOpen}>Back to Open</Button>
        </div>
      )}
      {naming && <NameTwo labels={["First class", "Second class"]} initial={["Pro", "Sport"]} action="Split" onSubmit={split} onCancel={() => setAsking(false)} />}
      {!isSplit && !naming && (
        <>
          <p className="text-muted-foreground">Open: everyone races together.</p>
          <Button className="self-start" onClick={() => setAsking(true)}>
            Split into classes
          </Button>
        </>
      )}
    </section>
  );
}
