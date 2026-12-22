import { Field, SelectInput } from "./fields";
import LineupList from "./LineupList";
import { choices, FILL_HINTS, FILLS, LINEUP_COUNTS, SEEDINGS } from "./words";

// Whether a draw's line-ups are a list or made for everyone who arrives, and how they fill. A
// bracket's pattern needs a set number of races, so it has neither; filling is for the two
// seedings that can do either.
function DrawChoices({ n, drawView, set }) {
  const fill = n.fill || (n.seeding === "random" ? "even" : "top");
  let hint = null;
  if (n.enoughForAll) hint = drawView.lineupsStay ? "This stays as it is now that one is locked or has flown. To change it, choose A list you make" : "As many as it takes to seat every pilot who arrives";
  return (
    <>
      {n.seeding !== "bracket" && (
        <Field label="Line-ups" hint={hint}>
          <SelectInput label="Line-ups" value={n.enoughForAll ? "everyone" : "list"} options={choices(LINEUP_COUNTS)} onCommit={(value) => set({ enoughForAll: value === "everyone" })} />
        </Field>
      )}
      {(n.seeding === "inorder" || n.seeding === "random") && (
        <Field label="Fill" hint={FILL_HINTS[fill]}>
          <SelectInput label="Fill" value={fill} options={choices(FILLS)} onCommit={(value) => set({ fill: value })} />
        </Field>
      )}
    </>
  );
}

// What follows a draw's line-ups, as the server says (`fills`, `feeds`): the group it fills heat for
// heat, or the line-ups it seats.
function DrawLeads({ view, drawView }) {
  const filled = drawView.fills && view.graph.nodes[drawView.fills];
  let text = null;
  if (filled && drawView.madeBy) text = `${filled.title} always has the same line-ups as this draw.`;
  else if (filled) text = `${filled.title} follows these line-ups: adding, removing or resizing one here does the same there.`;
  else if (drawView.madeBy) text = "New line-ups aren't wired to anything. To have a ranking group gain them too, wire each line-up here to the same one in the group.";
  else if (drawView.feeds?.length > 0) text = "Seats carry on to the line-ups these fill.";
  return text && <p className="text-[13px] text-faint-foreground">{text}</p>;
}

// A draw: how it deals, and its line-ups.
export default function DrawSettings({ n, view, set, onEdit }) {
  const drawView = view.evaluation.nodes[n.id] || {};
  const counts = drawView.pilotCounts || {};
  return (
    <>
      <Field label="Seeding">
        {/* Seeding by number is a built bracket's, set up from its chart. */}
        <SelectInput label="Seeding" value={n.seeding} options={choices(SEEDINGS).filter(([key]) => key !== "seeds")} onCommit={(seeding) => set({ seeding })} />
      </Field>
      <DrawChoices n={n} drawView={drawView} set={set} />
      <LineupList n={n} counts={n.lineups.map((lu) => counts[lu.key] ?? null)} left={counts.rest ?? null} made={Boolean(drawView.madeBy)} onEdit={onEdit} />
      <DrawLeads view={view} drawView={drawView} />
    </>
  );
}
