import { Eyebrow } from "../ui/eyebrow";
import { frameMembers } from "@/lib/formatCanvas";
import { Section } from "./NodeSettings";
import { SessionControls } from "./SessionPanel";
import SessionSettings from "./SessionSettings";
import { SEEDINGS, nodeBadge, racedText, rulesText } from "./words";

// One thing in a session, in the words its node on the canvas uses: its name and badge, then
// its rules, seeding or bracket, and how far it has raced. Clicking it opens its own panel.
function Member({ n, v, bracketName, onSelect }) {
  const badge = nodeBadge(n, v);
  const about = { rankingGroup: rulesText(n), draw: SEEDINGS[n.seeding] || n.seeding, nodeGroup: bracketName }[n.type];
  return (
    <button type="button" onClick={onSelect} className="flex w-full flex-col gap-0.5 rounded-md bg-secondary px-2.5 py-1.5 text-left hover:bg-accent">
      <span className="flex w-full items-center gap-2">
        <span className="min-w-0 truncate text-sm font-semibold">{n.title}</span>
        {badge && (
          <span className="ml-auto shrink-0 rounded bg-black/30 px-1.5 py-0.5 text-[13px] font-semibold uppercase tracking-[0.04em]">{badge}</span>
        )}
      </span>
      <span className="text-[13px] text-muted-foreground">{[about, racedText(n, v)].filter(Boolean).join(" · ")}</span>
    </button>
  );
}

// The side panel for a session, the same from either view: its running controls, what is in it
// as the canvas shows it (a bracket's stages as the bracket), each opening its own panel, and,
// while editing, its settings.
export default function SessionOverview({ frameId, view, editing, onSelectNode, onActivate, onStop, onResume, onEdit, onRemoved, busy }) {
  const frame = (view.graph.frames || []).find((f) => f.id === frameId);
  const session = view.sessions.find((s) => s.frame === frameId);
  if (!frame || !session) return <p className="text-sm text-muted-foreground">That session is no longer in the format.</p>;
  const bracketNames = Object.fromEntries(view.brackets || []);
  const members = frameMembers(view.graph, frame);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Eyebrow>Session</Eyebrow>
        <h2 className="mt-1 font-cond text-xl font-semibold">{session.name}</h2>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SessionControls session={session} onActivate={onActivate} onStop={onStop} onResume={onResume} busy={busy} />
      </div>
      <Section title="In this session">
        {members.length === 0 && <p className="text-sm text-muted-foreground">Nothing in it yet.</p>}
        {members.map((id) => {
          const n = view.graph.nodes[id];
          return <Member key={id} n={n} v={view.evaluation.nodes[id] || {}} bracketName={bracketNames[n.bracket]} onSelect={() => onSelectNode(id)} />;
        })}
      </Section>
      {editing && <SessionSettings frame={frame} session={session} view={view} onEdit={onEdit} onRemoved={onRemoved} />}
    </div>
  );
}
