import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { TextInput } from "../format/fields";

// What the Entrants view's Disciplines and Classes are both made of.

// Asks for two names, to go from everyone together to two groups. `onSubmit(first, second)` answers whether the server
// took them.
export function NameTwo({ labels, initial = ["", ""], action, onSubmit, onCancel }) {
  const [names, setNames] = useState(initial);
  const submit = async (e) => {
    e.preventDefault();
    if (await onSubmit(...names)) onCancel();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      {labels.map((label, idx) => (
        <label key={label} className="flex flex-col gap-1.5">
          {label}
          <input
            className={inputClass}
            value={names[idx]}
            autoFocus={idx === 0}
            onChange={(e) => setNames(names.map((name, other) => (other === idx ? e.target.value : name)))}
          />
        </label>
      ))}
      <div className="mt-1 flex gap-2">
        <Button type="submit" tone="primary">
          {action}
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

// One group: its name, how many are in it, and a button to remove it, where `onRemove` is given. `isNew` picks out its name,
// ready to be typed over.
export function NamedRow({ name, count, isNew, onRename, onRemove }) {
  const row = useRef(null);
  useEffect(() => {
    if (!isNew) return;
    const input = row.current.querySelector("input");
    input.focus();
    input.select();
  }, [isNew]);
  return (
    <div ref={row} className="flex items-center gap-2">
      <TextInput label={`Name of ${name}`} value={name} onCommit={onRename} />
      <span className="w-7 shrink-0 text-right tabular-nums" title={`${count} ${count === 1 ? "pilot" : "pilots"} in it`}>
        {count}
      </span>
      {onRemove && (
        <Button size="icon" className="size-6" aria-label={`Remove ${name}`} title={`Remove ${name}`} onClick={onRemove}>
          <X size={14} aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

// `base`, or it and a number where `names` has it already.
export function unusedName(base, names) {
  const taken = new Set(names.map((name) => name.toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} ${n}`;
  return name;
}
