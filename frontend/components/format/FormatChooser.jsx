import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../ui/button";
import { useToast } from "../Toast";
import { TemplateQuestions, useTemplateQuestions } from "./TemplateQuestions";
import { api } from "@/lib/api";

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

// The built-in formats and saved templates to start from, what the one picked asks, and the button that builds it. With a
// `discipline`, by its key, it is for that one alone, so a template with races for several isn't offered. `onBuild` answers
// null when it was refused.
export default function FormatChooser({ eventId, discipline, onBuild, busy }) {
  const toast = useToast();
  const [presets, setPresets] = useState([]);
  const [templates, setTemplates] = useState([]);
  // { preset: key } or { templateId }; the first built-in format until one is picked.
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    let isGone = false;
    Promise.all([api.get("/api/format-presets"), api.get("/api/format-templates")])
      .then(([builtIn, saved]) => {
        if (isGone) return;
        setPresets(builtIn);
        setTemplates(saved);
      })
      .catch((error) => !isGone && toast(error.message, "error"));
    return () => {
      isGone = true;
    };
  }, [toast]);

  const offered = templates.filter((t) => !discipline || t.disciplines < 2);
  const chosen = picked ?? (presets.length ? { preset: presets[0].key } : null);
  const isPicked = (s) => Boolean(chosen) && chosen.preset === s.preset && chosen.templateId === s.templateId;
  const source = chosen && { ...chosen, ...(discipline && { discipline }) };
  const asked = useTemplateQuestions(eventId, source);

  const submit = async (e) => {
    e.preventDefault();
    // One refused may be for a class or discipline changed since the questions were asked.
    if (!(await onBuild({ ...source, answers: asked.answers }))) asked.reload();
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
        {presets.map((p) => (
          <Choice key={p.key} chosen={isPicked({ preset: p.key })} onChoose={() => setPicked({ preset: p.key })} title={p.name}>
            {p.description}
          </Choice>
        ))}
      </div>
      {offered.length > 0 && (
        <>
          <h3 className="mt-1 text-sm font-semibold">Saved templates</h3>
          <div className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
            {offered.map((t) => (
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
          <Link to={`/events/${eventId}/entrants`} className="text-link hover:underline">
            Entrants list
          </Link>
          , which you can fill in before or after.
        </p>
        <Button tone="primary" type="submit" disabled={busy || !asked.isReady}>
          Build the format
        </Button>
      </div>
    </form>
  );
}
