import { ExperimentalTag } from "../ui/experimental-tag";
import { Field, SelectInput } from "./fields";
import { choices, JUDGING_MODES } from "./words";

// How a group's races are judged. A bracket's races take the bracket's, so it is set there.
export default function JudgingField({ n, set }) {
  return (
    <Field
      label={
        <span className="flex flex-col items-end">
          Judging <ExperimentalTag />
        </span>
      }
      about="Judging"
      tip="Advisory sends penalties to the race director, who enters them in the timing system. Judged counts them here, and the timing system is never changed."
    >
      <SelectInput label="Judging" value={n.judging || ""} options={choices(JUDGING_MODES)} onCommit={(judging) => set({ judging: judging || null })} />
    </Field>
  );
}
