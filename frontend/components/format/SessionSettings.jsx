import { ArrowDown, ArrowUp } from "lucide-react";
import { shownIds } from "@/lib/formatCanvas";
import { sessionBlocks } from "@/lib/raceRows";
import { Button } from "../ui/button";
import { Field, SelectInput, TextInput } from "./fields";
import Section from "./Section";
import TurnsSettings from "./TurnsSettings";
import { ORDERS } from "./words";

// The earlier and later arrows on a line of a running order, for the thing called `name`.
function MoveButtons({ name, first, last, onMove }) {
  return (
    <>
      <Button size="icon" aria-label={`Run ${name} earlier`} title="Earlier" disabled={first} onClick={() => onMove(-1)}>
        <ArrowUp size={14} aria-hidden="true" />
      </Button>
      <Button size="icon" aria-label={`Run ${name} later`} title="Later" disabled={last} onClick={() => onMove(1)}>
        <ArrowDown size={14} aria-hidden="true" />
      </Button>
    </>
  );
}

const RACE_TYPES = [
  ["individual", "Individual"],
  ["team", "Team (relay)"],
];

// Every session beside `frame`'s arrows, so a move always shows what it passes. Those taking turns share a number and a line
// down the side: one moves among its own, and past another they move together.
function SessionOrder({ frame, sessions, onMove }) {
  const blocks = sessionBlocks(sessions);
  const inTurns = sessions.some((s) => s.frame === frame.id && s.turns);
  return (
    <Section title="Sessions, in running order">
      <ol className="flex flex-col gap-1">
        {blocks.map((block, number) => (
          <li key={block[0].frame} className={block.length > 1 ? "shadow-[inset_2px_0_0_var(--primary)]" : ""}>
            <ol>
              {block.map((s, i) => {
                const mine = s.frame === frame.id;
                const place = sessions.indexOf(s);
                return (
                  <li key={s.frame} aria-current={mine || undefined} className={`flex h-7 items-center gap-1 text-sm ${mine ? "font-semibold text-selected" : "text-muted-foreground"}`}>
                    <span className="w-5 text-right font-mono text-[13px] text-faint-foreground">{i === 0 && number + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    {/* `place` counts from 1. */}
                    {mine && <MoveButtons name={s.name} first={place === 0} last={place === sessions.length - 1} onMove={(step) => onMove(place + 1 + step)} />}
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ol>
      {inTurns && <p className="text-[13px] text-faint-foreground">Those beside the blue line take turns. The one on top goes first.</p>}
    </Section>
  );
}

// A session's settings, in its side panel while editing: its name, its race type and its place
// among the event's sessions (in an event each is the session's own, so changing them isn't a version), which sessions it
// takes turns with, how its groups take turns, their order, and taking it out of the format. The groups themselves join and
// leave from their own settings. A bracket is one entry in the order, since its races run in
// the bracket's own order (the server refuses anything else).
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
        {/* A saved format keeps none. */}
        {session.raceType !== null && (
          <Field label="Race type" tip="In a relay, each of the timing system's rows is a team, shown by the pilot flying its stint.">
            <SelectInput label="Race type" value={session.raceType} options={RACE_TYPES} onCommit={(raceType) => update({ raceType })} />
          </Field>
        )}
        <Field label="Running order" tip="Open rounds always run line-up by line-up, round after round.">
          <SelectInput label="Running order" value={frame.running?.order === "linear" ? "linear" : "interleave"} options={Object.entries(ORDERS)} onCommit={(order) => update({ order })} />
        </Field>
      </Section>
      {view.sessions.length > 1 && <TurnsSettings session={session} onEdit={onEdit} />}
      <SessionOrder frame={frame} sessions={view.sessions} onMove={(place) => update({ place })} />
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
        <p className="mt-1 text-[13px] text-faint-foreground">Its nodes stay on the canvas.</p>
      </div>
    </>
  );
}
