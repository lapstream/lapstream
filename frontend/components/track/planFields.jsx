import { useRef } from "react";

// The parts the course's side column is made of.

export function Field({ label, children }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

export function Tick({ label, hint, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
      <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        <span className="block text-xs text-faint-foreground">{hint}</span>
      </span>
    </label>
  );
}

// A slider for something of the course's, `changed(value)` being the plan with it there: one Undo for each go at it.
export function PlanSlider({ track, label, value, min = 0, max, step, changed }) {
  const held = useRef(false);
  const letGo = () => {
    held.current = false;
  };
  const slide = (next) => {
    if (!held.current) track.remember();
    held.current = true;
    track.edit(changed(next));
  };
  return (
    <Field label={label}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => slide(Number(e.target.value))}
        onPointerUp={letGo}
        onKeyUp={letGo}
        onBlur={letGo}
        className="w-full accent-primary"
      />
    </Field>
  );
}
