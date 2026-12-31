import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { TemplateQuestions, useTemplateQuestions } from "./TemplateQuestions";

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

// Builds an event's first format from a built-in format or a saved template (`presets` and
// `templates`, null while loading), for whoever is entered, which can be nobody yet. Heats, seats and finals are
// reshaped on the canvas afterwards, where a draw's heats and seats carry on into the group it
// fills, so a format sized for another field is a few edits from this one.
export default function TemplateForm({ event, presets, templates, onBuild, busy }) {
  // { preset: key } or { templateId }; the first built-in format until one is picked.
  const [picked, setPicked] = useState(null);
  const source = picked ?? (presets?.length ? { preset: presets[0].key } : null);
  const isPicked = (s) => Boolean(source) && source.preset === s.preset && source.templateId === s.templateId;

  const asked = useTemplateQuestions(event.id, source);

  const submit = async (e) => {
    e.preventDefault();
    // One refused may be for a class or discipline changed since the questions were asked.
    if (!(await onBuild({ ...source, answers: asked.answers }))) asked.reload();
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
      </div>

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
        <TemplateQuestions asked={asked} />
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          <p className="text-sm text-muted-foreground">
            It takes whoever is on the event&apos;s{" "}
            <Link to={`/events/${event.id}/entrants`} className="text-link hover:underline">
              Entrants list
            </Link>
            , which you can fill in before or after.
          </p>
          <Button tone="primary" type="submit" disabled={busy || !asked.isReady}>
            Build the format
          </Button>
        </div>
      </section>
    </form>
  );
}
