import { Field, SelectInput } from "./fields";
import { sessionOf } from "./summaries";

// Which session runs a node, picked from the format's sessions.
export default function SessionField({ n, view, onEdit }) {
  const sessions = view.sessions.filter((s) => view.graph.frames?.some((f) => f.id === s.frame));
  return (
    <Field label="Session" tip={n.type === "draw" ? "Only draws the session's box around it on the canvas." : "The session that runs its races."}>
      <SelectInput
        label="Session"
        value={sessionOf(n, view)?.frame || ""}
        options={[["", "None"], ...sessions.map((s) => [s.frame, s.name])]}
        onCommit={(session) => onEdit({ op: "setSession", node: n.id, session: session || null })}
      />
    </Field>
  );
}
