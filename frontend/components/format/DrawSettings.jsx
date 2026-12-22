import { Field, SelectInput } from "./fields";
import LineupList from "./LineupList";
import NamesSection from "./NamesSection";
import { FoldingSection } from "./Section";
import { lineupsSummary, seedingSummary } from "./summaries";
import { choices, FILLS, LINEUP_COUNTS, SEEDINGS } from "./words";

// Whether a draw's line-ups are a list or made for everyone who arrives, and how they fill. A
// bracket's pattern needs a set number of races, so it has neither; filling is for the two
// seedings that can do either.
function DrawChoices({ n, drawView, set }) {
  const stays = n.enoughForAll && drawView.lineupsStay;
  return (
    <>
      {n.seeding !== "bracket" && (
        <Field
          label="Line-ups"
          tip="Enough for everyone makes as many as it takes to seat every pilot who arrives."
          hint={stays ? "This stays as it is now that one is locked or has flown. To change it, choose A list you make" : null}
        >
          <SelectInput label="Line-ups" value={n.enoughForAll ? "everyone" : "list"} options={choices(LINEUP_COUNTS)} onCommit={(value) => set({ enoughForAll: value === "everyone" })} />
        </Field>
      )}
      {(n.seeding === "inorder" || n.seeding === "random") && (
        <Field label="Fill" tip="From the top fills the first line-up, then the next, so the last may be short. Spread evenly makes the line-ups as equal as possible.">
          <SelectInput label="Fill" value={n.fill || (n.seeding === "random" ? "even" : "top")} options={choices(FILLS)} onCommit={(value) => set({ fill: value })} />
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

// A draw: how it deals, its line-ups, and its names.
export default function DrawSettings({ n, view, set, onEdit }) {
  const drawView = view.evaluation.nodes[n.id] || {};
  const pilotCounts = drawView.pilotCounts || {};
  const counts = n.lineups.map((lu) => pilotCounts[lu.key] ?? null);
  return (
    <>
      <FoldingSection kind="draw" title="Seeding" summary={seedingSummary(n)}>
        <Field label="Seeding">
          {/* Seeding by number is a built bracket's, set up from its chart. */}
          <SelectInput label="Seeding" value={n.seeding} options={choices(SEEDINGS).filter(([key]) => key !== "seeds")} onCommit={(seeding) => set({ seeding })} />
        </Field>
      </FoldingSection>
      <FoldingSection kind="draw" title="Line-ups" {...lineupsSummary(n, counts)}>
        <DrawChoices n={n} drawView={drawView} set={set} />
        <LineupList n={n} counts={counts} left={pilotCounts.rest ?? null} made={Boolean(drawView.madeBy)} onEdit={onEdit} />
        <DrawLeads view={view} drawView={drawView} />
      </FoldingSection>
      <NamesSection n={n} view={view} set={set} onEdit={onEdit} />
    </>
  );
}
