import { CheckInput, Field, NumberInput, SelectInput } from "./fields";
import JudgingField from "./JudgingField";
import NamesSection from "./NamesSection";
import RaceControlSection from "./RaceControlSection";
import { FoldingSection } from "./Section";
import { bracketSummary, finalSummary, raceSummary } from "./summaries";
import { choices, RULES } from "./words";

const FINALS = [
  ["single", "One race"],
  ["untilWon", "First to two wins"],
];

// Which bracket it is, and what happens to the pilots knocked out.
function ChartSection({ n, view, set }) {
  const singleOffered = (view.singleBrackets || []).includes(n.bracket);
  return (
    <FoldingSection kind="nodeGroup" title="Bracket" summary={bracketSummary(n, view)}>
      <Field label="Bracket">
        <SelectInput label="Bracket" value={n.bracket} options={view.brackets || []} onCommit={(bracket) => set({ bracket })} />
      </Field>
      {singleOffered && (
        <Field label="Double elimination" tip="Gives those who miss out a second chance, on a losers' side. Without it, a pilot who misses out once is out.">
          <CheckInput label="Double elimination" value={n.doubleElimination} onCommit={(doubleElimination) => set({ doubleElimination })} />
        </Field>
      )}
      {!n.doubleElimination && (
        <Field label="Small final" tip="Those out in the semi-finals race for the places below the final.">
          <CheckInput label="Small final" value={n.smallFinal} onCommit={(smallFinal) => set({ smallFinal })} />
        </Field>
      )}
      <Field label="Knockout places">
        <SelectInput label="Knockout places" value={n.rule} options={choices(RULES)} onCommit={(rule) => set({ rule })} />
      </Field>
    </FoldingSection>
  );
}

// How the final is won.
function FinalSection({ n, view, set }) {
  const headsUp = String(n.bracket).startsWith("headsUp");
  const ironmanOffered = (view.ironmanBrackets || []).includes(n.bracket);
  return (
    <FoldingSection kind="nodeGroup" title="Final" summary={finalSummary(n)}>
      <Field label="Final" tip={n.final === "untilWon" ? "Everyone but the winner is placed on their summed positions, then on the last race." : null}>
        <SelectInput label="Final" value={n.final} options={FINALS} onCommit={(final) => set(final === "untilWon" ? { final, reset: false } : { final, ironman: false })} />
      </Field>
      {ironmanOffered && n.final === "untilWon" && (
        <Field label="Ironman" tip="The top qualifier, unbeaten in the bracket, wins by winning the first final race.">
          <CheckInput label="Ironman" value={n.ironman} onCommit={(ironman) => set({ ironman })} />
        </Field>
      )}
      {headsUp && n.doubleElimination && n.final === "single" && (
        <Field label="Grand-final reset" tip="Run it again if the losers'-side pilot wins.">
          <CheckInput label="Grand-final reset" value={n.reset} onCommit={(reset) => set({ reset })} />
        </Field>
      )}
    </FoldingSection>
  );
}

// A bracket: what it is built from. Changing any of it rebuilds the races inside, a new
// bracket brings its rule book's final and knockout places with it, and turning double
// elimination off brings FAI's small final (the server's defaults, edits.js).
export default function BracketSettings({ n, view, set, onEdit }) {
  return (
    <>
      <ChartSection n={n} view={view} set={set} />
      <FoldingSection kind="nodeGroup" title="Race" summary={raceSummary(n)}>
        <Field label="Race distance" tip="In every race of the bracket.">
          <NumberInput label="Race distance" value={n.raceDistance} max={99} unit="laps" onCommit={(raceDistance) => set({ raceDistance })} />
        </Field>
        <JudgingField n={n} set={set} />
      </FoldingSection>
      <FinalSection n={n} view={view} set={set} />
      <RaceControlSection n={n} event={view.evaluation.nodes[n.id].eventRaceRules} eventId={view.eventId} set={set} />
      <NamesSection n={n} view={view} set={set} onEdit={onEdit} />
    </>
  );
}
