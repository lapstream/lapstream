import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import PilotPicker from "./PilotPicker";

// One format to start from: a built-in one or a saved template.
function Choice({ chosen, onChoose, title, children }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      className={`flex flex-col gap-1 rounded-lg p-3 text-left ${chosen ? "bg-primary/15" : "bg-muted hover:bg-secondary"}`}
    >
      <span className="font-cond text-lg font-semibold">{title}</span>
      <span className="text-sm text-muted-foreground">{children}</span>
    </button>
  );
}

// The pilots to enter, and the Build button.
function Entrants({ pilots, entrants, onChange, canBuild }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg bg-card p-4">
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 className="font-cond text-lg font-semibold">Entrants</h2>
        <span className="text-sm text-muted-foreground">{entrants.size} selected</span>
      </div>
      <PilotPicker pilots={pilots} selected={entrants} onChange={onChange} height="max-h-72 xl:max-h-[30rem]" />
      <div className="flex justify-end">
        <Button tone="primary" type="submit" disabled={!canBuild}>
          Build the format
        </Button>
      </div>
    </section>
  );
}

// Builds an event's first format from a built-in format or a saved template (`presets` and
// `templates`, null while loading), with the entrants picked here. Heats, seats and finals are
// reshaped on the canvas afterwards, where a draw's heats and seats carry on into the group it
// fills, so a format sized for another field is a few edits from this one.
export default function TemplateForm({ event, pilots, presets, templates, onBuild, busy }) {
  // { preset: key } or { templateId }; the first built-in format until one is picked.
  const [picked, setPicked] = useState(null);
  const [entrants, setEntrants] = useState(() => new Set());

  const sorted = useMemo(
    () => [...pilots].sort((a, b) => String(a.nickname || a.name).localeCompare(String(b.nickname || b.name))),
    [pilots]
  );
  const source = picked ?? (presets?.length ? { preset: presets[0].key } : null);
  const isPicked = (s) => Boolean(source) && source.preset === s.preset && source.templateId === s.templateId;
  const entrantIds = sorted.filter((p) => entrants.has(p.id)).map((p) => p.id);

  const submit = (e) => {
    e.preventDefault();
    onBuild(source, entrantIds);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 py-2">
      <div className="max-w-4xl">
        <Eyebrow>Format · {event.name}</Eyebrow>
        <h1 className="mt-1 font-cond text-2xl font-semibold">Choose a format to start from</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The format says what is meant to run: the line-ups, the finals, and how each is scored. Until the event has one, its
          races count towards nothing. Start from one of these, then change line-ups, seats and finals on the canvas to fit the
          field.
        </p>
        {/* Races can have run before there is a format; until Program folds into Format they are
            listed there (docs/ideas/program-into-format.md). */}
        <Link to="/format/program" className="mt-2 inline-block text-sm text-link hover:underline">
          Program: the races that have run ›
        </Link>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className="flex flex-col gap-3 rounded-lg bg-card p-4">
          <h2 className="font-cond text-lg font-semibold">Start from</h2>
          <div className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
            {(presets || []).map((p) => (
              <Choice key={p.key} chosen={isPicked({ preset: p.key })} onChoose={() => setPicked({ preset: p.key })} title={p.name}>
                {p.description}
              </Choice>
            ))}
          </div>
          {templates?.length > 0 && (
            <>
              <h3 className="mt-1 text-sm font-semibold">Saved templates</h3>
              <div className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
                {templates.map((t) => (
                  <Choice key={t.id} chosen={isPicked({ templateId: t.id })} onChoose={() => setPicked({ templateId: t.id })} title={t.name}>
                    {t.groups} group{t.groups === 1 ? "" : "s"}
                    {t.sessions.length ? ` in ${t.sessions.join(", ")}` : ""}.
                  </Choice>
                ))}
              </div>
            </>
          )}
          <p className="text-[13px] text-faint-foreground">
            The sessions a format needs are found by name, or made. Save any format as a template from its page.
          </p>
        </section>

        <Entrants
          pilots={pilots}
          entrants={entrants}
          onChange={setEntrants}
          canBuild={!busy && Boolean(source) && entrants.size > 0}
        />
      </div>
    </form>
  );
}
