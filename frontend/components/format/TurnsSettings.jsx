import { Fragment } from "react";
import { Field, SelectInput } from "./fields";
import Section from "./Section";
import { SWAPS } from "./words";

// The start of the order the ticked sessions make, as the server works it out.
function Example({ example }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] text-muted-foreground">So the order is:</span>
      <div className="flex flex-wrap items-center gap-1 text-[13px]">
        {example.steps.map((step, i) => (
          <Fragment key={step}>
            {i > 0 && <span className="text-faint-foreground">→</span>}
            <span className="rounded bg-secondary px-1.5 py-0.5">{step}</span>
          </Fragment>
        ))}
        {example.goesOn && <span className="text-faint-foreground">→ …</span>}
      </div>
    </div>
  );
}

// Which sessions take turns with this one, in its side panel while editing: a tick for each of the others, with the reason
// beside one that can't, and how those ticked swap. Every session of the set shows the same, so any of them can change it.
export default function TurnsSettings({ session, onEdit }) {
  const { turns, turnChoices } = session;
  const on = turnChoices.filter((choice) => choice.isOn).map((choice) => choice.session);
  const setTurns = (others, by) => onEdit({ op: "setTurns", session: session.frame, others, by });
  const by = turns?.by ?? "round";
  return (
    <Section title="Taking turns">
      <p className="text-[13px] text-muted-foreground">Sessions run one after another, unless you tick some to take turns with this one.</p>
      {turnChoices.map(({ session: id, name, isOn, why }) => (
        <label key={id} className={`flex items-center gap-2 text-sm ${why ? "text-faint-foreground" : ""}`}>
          <input
            type="checkbox"
            checked={isOn}
            disabled={Boolean(why)}
            onChange={(e) => setTurns(e.target.checked ? [...on, id] : on.filter((other) => other !== id), by)}
            className="h-4 w-4 shrink-0 accent-primary"
          />
          <span>{name}</span>
          {why && <span className="ml-auto text-right text-[13px]">{why}</span>}
        </label>
      ))}
      {turns && (
        <>
          <Field label="They swap">
            <SelectInput label="They swap" value={by} options={Object.entries(SWAPS)} onCommit={(next) => setTurns(on, next)} />
          </Field>
          <Example example={turns.example} />
        </>
      )}
    </Section>
  );
}
