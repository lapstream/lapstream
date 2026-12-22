import { useEffect, useState } from "react";
import { inputClass } from "../ui/input";

// The inputs of the Format page's settings panels. Each sends its value when it is left or
// Enter is pressed, not on every keystroke, because every change the server takes is a new
// version. `onCommit` answers the server's view, or null when it refused the change; a
// refused value goes back to what the server has.

// A label and its control on one line, as the settings panels lay them out. `group` is for a row
// of buttons, which a <label> can't hold: a click anywhere on it would press the first.
export function Field({ label, hint, children, group = false }) {
  const Row = group ? "div" : "label";
  return (
    <Row className="grid grid-cols-[42%_minmax(0,1fr)] items-center gap-2 text-sm">
      <span className="text-right text-muted-foreground">{label}</span>
      <span className="min-w-0">{children}</span>
      {hint && <span className="col-start-2 text-[13px] text-faint-foreground">{hint}</span>}
    </Row>
  );
}

// A draft of a server value: follows the server until edited, and goes back to it when the
// server refuses the edit.
function useDraft(value, onCommit, same = (a, b) => a === b) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = async (next = draft) => {
    if (same(next, value)) return;
    const answer = await onCommit(next);
    if (!answer) setDraft(value);
  };
  return [draft, setDraft, commit, () => setDraft(value)];
}

// Keys every committing text input shares: Enter sends, Escape puts the old value back.
const keys = (revert) => (e) => {
  if (e.key === "Enter") e.currentTarget.blur();
  if (e.key === "Escape") {
    revert();
    e.currentTarget.blur();
  }
};

// A line of text.
export function TextInput({ value, onCommit, disabled, mono = false, placeholder, label }) {
  const [draft, setDraft, commit, revert] = useDraft(value ?? "", (v) => onCommit(v.trim()), (a, b) => a.trim() === b);
  return (
    <input
      aria-label={label}
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => commit()}
      onKeyDown={keys(revert)}
      className={`${inputClass} ${mono ? "font-mono" : ""}`}
    />
  );
}

// Points typed as "10, 7, 5": anything that isn't a number goes to the server as it is, and
// the server's refusal says what is wrong.
const pointsFrom = (text) =>
  text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((p) => (Number.isFinite(Number(p)) ? Number(p) : p));

// A points scale, for 1st, 2nd, 3rd and so on.
export function PointsInput({ value, onCommit, label }) {
  return <TextInput label={label} value={(value || []).join(", ")} mono onCommit={(text) => onCommit(pointsFrom(text))} />;
}

// A whole number; blank means none when `blank` says what that stands for.
export function NumberInput({ value, onCommit, disabled, min = 1, max = 999, blank = null, label }) {
  const shown = value == null ? "" : String(value);
  const [draft, setDraft, commit, revert] = useDraft(shown, (v) => onCommit(v.trim() === "" ? null : Number(v)), (a, b) => a.trim() === b);
  return (
    <input
      aria-label={label}
      type="number"
      min={min}
      max={max}
      value={draft}
      disabled={disabled}
      placeholder={blank || undefined}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => commit()}
      onKeyDown={keys(revert)}
      // No spinner arrows: they take half of a narrow box, and the keyboard's arrows still work.
      className={`${inputClass} font-mono [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
    />
  );
}

// One of a fixed set, sent as soon as it is picked. `options` are [value, label] pairs.
export function SelectInput({ value, options, onCommit, disabled, label }) {
  const [draft, setDraft, commit] = useDraft(value, onCommit);
  return (
    <select
      aria-label={label}
      value={draft}
      disabled={disabled}
      onChange={(e) => {
        const next = options.find(([v]) => String(v) === e.target.value)[0];
        setDraft(next);
        commit(next);
      }}
      className={inputClass}
    >
      {options.map(([v, text]) => (
        <option key={String(v)} value={String(v)}>
          {text}
        </option>
      ))}
    </select>
  );
}

// Some of a fixed set, a toggle each, sent as soon as one is pressed. `options` are [value, label]
// pairs, and the values pressed are sent in their order.
export function ToggleSetInput({ value, options, onCommit, disabled, label }) {
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const [draft, setDraft, commit] = useDraft(value || [], onCommit, same);
  const toggle = (picked) => {
    const next = options.map(([v]) => v).filter((v) => (v === picked ? !draft.includes(v) : draft.includes(v)));
    setDraft(next);
    commit(next);
  };
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={draft.includes(v)}
          disabled={disabled}
          onClick={() => toggle(v)}
          className={`h-7 min-w-9 rounded px-1.5 font-mono text-[13px] font-semibold ${
            draft.includes(v) ? "bg-primary text-primary-foreground" : "bg-field text-muted-foreground hover:text-foreground"
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

// A tick box, sent as soon as it changes.
export function CheckInput({ value, onCommit, disabled, label }) {
  const [draft, setDraft, commit] = useDraft(Boolean(value), onCommit);
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={draft}
      disabled={disabled}
      onChange={(e) => {
        setDraft(e.target.checked);
        commit(e.target.checked);
      }}
      className="h-4 w-4 accent-primary"
    />
  );
}
