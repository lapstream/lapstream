import { useCallback, useEffect, useState } from "react";
import { Segmented } from "../ui/segmented";
import { api } from "@/lib/api";

// What building from `source` asks about the event's disciplines and classes, and will change there, with the answers so
// far, by the question's id. `match` is null until the server has said; `reload` asks it again.
export function useTemplateQuestions(eventId, source) {
  const query = source && new URLSearchParams(source).toString();
  // By query, so an answer that comes late can't be taken for the format picked since.
  const [found, setFound] = useState({});
  const [answers, setAnswers] = useState({});
  const load = useCallback(async () => {
    if (!query) return;
    let match = null;
    let error = null;
    try {
      match = await api.get(`/api/events/${eventId}/format/template?${query}`);
    } catch (e) {
      error = e.message;
    }
    setFound((all) => ({ ...all, [query]: { match, error } }));
  }, [eventId, query]);
  useEffect(() => {
    load();
  }, [load]);

  const { match = null, error = null } = found[query] ?? {};
  const given = Object.fromEntries((match?.questions ?? []).filter((q) => q.options.some((o) => o.value === answers[q.id])).map((q) => [q.id, answers[q.id]]));
  const answer = (id, value) => setAnswers((all) => ({ ...all, [id]: value }));
  return { match, error, answers: given, answer, isReady: Boolean(match) && match.questions.length === Object.keys(given).length, reload: load };
}

// The questions a format asks before it is built, and what building it changes in the event.
export function TemplateQuestions({ asked }) {
  const { match, error, answers, answer } = asked;
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!match?.questions.length && !match?.notes.length) return null;
  return (
    <div className="flex flex-col gap-3 rounded-md bg-muted p-3 text-sm">
      {match.questions.map(({ id, text, options }) => (
        <div key={id} className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span>{text}</span>
          <Segmented options={options.map(({ value, label }) => [value, label])} value={answers[id]} onChange={(value) => answer(id, value)} label={text} />
        </div>
      ))}
      {match.notes.map((note) => (
        <p key={note} className="text-muted-foreground">
          {note}
        </p>
      ))}
    </div>
  );
}
