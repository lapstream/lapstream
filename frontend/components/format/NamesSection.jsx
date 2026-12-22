import { Field, TextInput } from "./fields";
import { FoldingSection } from "./Section";
import SessionField from "./SessionField";
import { namesSummary } from "./summaries";

// What a node is called and the session it is in, with any settings of its own (`children`) between.
export default function NamesSection({ n, view, set, onEdit, children }) {
  return (
    <FoldingSection kind={n.type} title="Names" summary={namesSummary(n, view)}>
      <Field label="Name">
        <TextInput label="Name" value={n.title} onCommit={(title) => set({ title })} />
      </Field>
      {children}
      <SessionField n={n} view={view} onEdit={onEdit} />
    </FoldingSection>
  );
}
