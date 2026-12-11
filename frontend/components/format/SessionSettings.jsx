import { ArrowDown, ArrowUp } from "lucide-react";
import { shownIds } from "@/lib/formatCanvas";
import { Button } from "../ui/button";
import { Field, SelectInput, TextInput } from "./fields";
import { Section } from "./NodeSettings";
import { ORDERS } from "./words";

// The earlier and later arrows on a line of a running order, for the thing called `name`.
function MoveButtons({ name, first, last, onMove }) {
  const look = "inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-secondary disabled:opacity-30";
  return (
    <>
      <button type="button" aria-label={`Run ${name} earlier`} disabled={first} onClick={() => onMove(-1)} className={look}>
        <ArrowUp size={14} aria-hidden="true" />
      </button>
      <button type="button" aria-label={`Run ${name} later`} disabled={last} onClick={() => onMove(1)} className={look}>
        <ArrowDown size={14} aria-hidden="true" />
      </button>
    </>
  );
}

const RACE_TYPES = [
  ["individual", "Individual"],
  ["team", "Team (relay)"],
];

// A session's settings, in its side panel while editing: its name, its race type and its place
// among the event's sessions (each the session's own, so changing them isn't a version), how its
// groups take turns, their order, and taking it out of the format. The groups themselves join and
// leave from their own settings. A bracket is one entry in the order, since its races run in
// the bracket's own order (the server refuses anything else). Every session is listed beside
// this one's arrows, so a move always shows what it passes.
export default function SessionSettings({ frame, session, view, onEdit, onRemoved }) {
  const update = (set) => onEdit({ op: "updateSession", session: frame.id, set });
  const sequence = (frame.running?.sequence || frame.nodes || []).filter((id) => view.graph.nodes[id]?.type === "rankingGroup");
  const ids = shownIds(view.graph, sequence);
  const swap = (i, j) => {
    const order = [...ids];
    [order[i], order[j]] = [order[j], order[i]];
    update({ sequence: order.flatMap((entry) => sequence.filter((id) => (view.graph.nodes[id].parent || id) === entry)) });
  };

  return (
    <>
      <Section title="Settings">
        <Field label="Name">
          <TextInput label="Session name" value={session.name} onCommit={(name) => update({ name })} />
        </Field>
        <Field label="Race type" hint="A relay: each of the timing system's rows is a team, shown by the pilot flying its stint">
          <SelectInput label="Race type" value={session.raceType} options={RACE_TYPES} onCommit={(raceType) => update({ raceType })} />
        </Field>
        <Field label="Running order" hint="Open rounds always run line-up by line-up, round after round">
          <SelectInput label="Running order" value={frame.running?.order === "linear" ? "linear" : "interleave"} options={Object.entries(ORDERS)} onCommit={(order) => update({ order })} />
        </Field>
      </Section>
      <Section title="Sessions, in running order">
        <ol className="flex flex-col gap-1">
          {view.sessions.map((s, i) => {
            const mine = s.frame === frame.id;
            return (
              <li key={s.frame} aria-current={mine || undefined} className={`flex h-7 items-center gap-1 text-sm ${mine ? "font-semibold text-selected" : "text-muted-foreground"}`}>
                <span className="w-5 text-right font-mono text-[13px] text-faint-foreground">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                {/* `place` counts from 1. */}
                {mine && <MoveButtons name={s.name} first={i === 0} last={i === view.sessions.length - 1} onMove={(step) => update({ place: i + 1 + step })} />}
              </li>
            );
          })}
        </ol>
      </Section>
      <Section title="Groups, in running order">
        {ids.length === 0 && <p className="text-sm text-muted-foreground">None yet. Drag a group or bracket onto this session on the canvas, or choose this session in its own settings.</p>}
        <ol className="flex flex-col gap-1">
          {ids.map((id, i) => (
            <li key={id} className="flex items-center gap-1 text-sm">
              <span className="w-5 text-right font-mono text-[13px] text-faint-foreground">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">{view.graph.nodes[id].title}</span>
              <MoveButtons name={view.graph.nodes[id].title} first={i === 0} last={i === ids.length - 1} onMove={(step) => swap(i, i + step)} />
            </li>
          ))}
        </ol>
      </Section>
      <div className="pt-3">
        <Button
          tone="danger"
          onClick={async () => {
            if (await onEdit({ op: "removeSession", session: frame.id })) onRemoved();
          }}
        >
          Take {session.name} out of the format
        </Button>
        <p className="mt-1 text-[13px] text-faint-foreground">Its nodes stay on the canvas, and the session stays on Program.</p>
      </div>
    </>
  );
}
