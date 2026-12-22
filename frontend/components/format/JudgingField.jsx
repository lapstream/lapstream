import { ExperimentalTag } from "../ui/experimental-tag";
import { Field, SelectInput } from "./fields";
import { choices, JUDGING_HINTS, JUDGING_MODES } from "./words";

// How a group's races are judged. A bracket's races take the bracket's, so it is set there.
export default function JudgingField({ n, set }) {
  return (
    <Field
      label={
        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
          Judging <ExperimentalTag />
        </span>
      }
      hint={JUDGING_HINTS[n.judging || ""]}
    >
      <SelectInput label="Judging" value={n.judging || ""} options={choices(JUDGING_MODES)} onCommit={(judging) => set({ judging: judging || null })} />
    </Field>
  );
}
