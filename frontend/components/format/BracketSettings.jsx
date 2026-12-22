import { CheckInput, Field, NumberInput, SelectInput } from "./fields";
import JudgingField from "./JudgingField";
import RaceRulesFields from "./RaceRulesFields";
import { choices, RULES } from "./words";

// A bracket: what it is built from. Changing any of it rebuilds the races inside, a new
// bracket brings its rule book's final and knockout places with it, and turning double
// elimination off brings FAI's small final (the server's defaults, edits.js).
export default function BracketSettings({ n, view, set }) {
  const headsUp = String(n.bracket).startsWith("headsUp");
  const ironmanOffered = (view.ironmanBrackets || []).includes(n.bracket);
  const singleOffered = (view.singleBrackets || []).includes(n.bracket);
  return (
    <>
      <Field label="Bracket">
        <SelectInput label="Bracket" value={n.bracket} options={view.brackets || []} onCommit={(bracket) => set({ bracket })} />
      </Field>
      {singleOffered && (
        <Field label="Double elimination" hint={n.doubleElimination ? "A losers' side for those who miss out" : "Miss out once and you are out"}>
          <CheckInput label="Double elimination" value={n.doubleElimination} onCommit={(doubleElimination) => set({ doubleElimination })} />
        </Field>
      )}
      {!n.doubleElimination && (
        <Field label="Small final" hint="Those out in the semi-finals race for the places below the final">
          <CheckInput label="Small final" value={n.smallFinal} onCommit={(smallFinal) => set({ smallFinal })} />
        </Field>
      )}
      <Field label="Race distance" hint="Laps, in every race of the bracket">
        <NumberInput label="Race distance" value={n.raceDistance} max={99} onCommit={(raceDistance) => set({ raceDistance })} />
      </Field>
      <JudgingField n={n} set={set} />
      <Field label="Final" hint={n.final === "untilWon" ? "The rest place on their summed positions, then the last race" : null}>
        <SelectInput
          label="Final"
          value={n.final}
          options={[
            ["single", "One race"],
            ["untilWon", "First to two wins"],
          ]}
          onCommit={(final) => set(final === "untilWon" ? { final, reset: false } : { final, ironman: false })}
        />
      </Field>
      {ironmanOffered && n.final === "untilWon" && (
        <Field label="Ironman" hint="The top qualifier, unbeaten in the bracket, wins by winning the first final race">
          <CheckInput label="Ironman" value={n.ironman} onCommit={(ironman) => set({ ironman })} />
        </Field>
      )}
      {headsUp && n.doubleElimination && n.final === "single" && (
        <Field label="Grand-final reset" hint="Run it again if the losers'-side pilot wins">
          <CheckInput label="Grand-final reset" value={n.reset} onCommit={(reset) => set({ reset })} />
        </Field>
      )}
      <Field label="Knockout places">
        <SelectInput label="Knockout places" value={n.rule} options={choices(RULES)} onCommit={(rule) => set({ rule })} />
      </Field>
      <RaceRulesFields n={n} set={set} />
    </>
  );
}
