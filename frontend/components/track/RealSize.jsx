import { useState } from "react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";

// A common racing gate's opening, suggested until someone says.
const USUAL_GATE = 1.5;

function Metres({ label, help, value, onChange, ...input }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-semibold">{label}</span>
      <span className="text-muted-foreground">{help}</span>
      <span className="flex items-center gap-2">
        <input type="number" step="any" value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} {...input} />
        metres
      </span>
    </label>
  );
}

// Asks the track's real size, which 3D needs and Simple does without: `size` as it is, null before it is given.
// `hasLayout` is whether there is an image to measure across. `onCancel` is left out where there is nothing to go
// back to, and `saveLabel` is the button's words before there is a size.
export default function RealSize({ size, hasLayout, saveLabel = "Show in 3D", onSave, onCancel }) {
  const [width, setWidth] = useState(size?.width ?? "");
  const [gate, setGate] = useState(size?.gate ?? USUAL_GATE);
  const submit = (e) => {
    e.preventDefault();
    onSave({ width: Number(width), gate: Number(gate) });
  };
  return (
    <form onSubmit={submit} className="grid max-w-md gap-4 rounded-lg bg-card p-4 shadow-2xl ring-1 ring-secondary">
      <h2 className="font-cond text-lg font-semibold leading-tight">How big is the track?</h2>
      <Metres
        label={hasLayout ? "Width of the layout image" : "Width of the map"}
        help={`How far it is on the ground from the left edge of the ${hasLayout ? "image" : "map"} to the right edge. A rough guess is fine.`}
        value={width}
        onChange={setWidth}
        min={1}
        max={5000}
        required
        autoFocus
      />
      <Metres label="Size of a gate" help="One side of the opening the drones fly through." value={gate} onChange={setGate} min={0.1} max={20} required />
      <div className="flex justify-end gap-2">
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button tone="primary" type="submit">
          {size ? "Save" : saveLabel}
        </Button>
      </div>
    </form>
  );
}
