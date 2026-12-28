import { Eraser, Trash2, Undo2 } from "lucide-react";
import { Button } from "../ui/button";
import { fileClass } from "../ui/input";
import { Segmented } from "../ui/segmented";

const TOOLS = [
  ["point", "Points"],
  ["timingPoint", "Timing points"],
];

// The tracing tools above the canvas: what a click places (`tool`), choosing the layout image,
// fading it back, Remove for what is selected, Undo and Clear. `track` is useTrackEditor's, and
// `selection` useTraceSelection's. They sit straight in the caller's row, so that it wraps as one.
export default function TraceToolbar({ track, selection, tool, onTool, fade, onFade }) {
  // Clears every point and timing point, after asking; Undo brings them back.
  const clear = () => {
    if (!window.confirm("Clear every point and timing point of this track?")) return;
    track.remember();
    track.edit({ points: [], timingPoints: [] });
  };

  return (
    <>
      <Segmented label="Tool" options={TOOLS} value={tool} onChange={onTool} />
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        Layout image
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className={fileClass}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) track.chooseLayout(file);
            e.target.value = "";
          }}
        />
      </label>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        Fade
        <input
          type="range"
          min={0.1}
          max={1}
          step={0.05}
          value={fade}
          disabled={!track.layoutUrl}
          onChange={(e) => onFade(Number(e.target.value))}
          className="w-32 accent-primary disabled:opacity-45"
        />
      </label>
      <div className="ml-auto flex gap-2">
        <Button onClick={selection.remove} disabled={selection.number === null}>
          <Trash2 size={14} aria-hidden="true" />
          Remove {tool === "timingPoint" ? "timing point" : "point"} {selection.number}
        </Button>
        <Button onClick={selection.undo} disabled={!track.canUndo}>
          <Undo2 size={14} aria-hidden="true" />
          Undo
        </Button>
        <Button tone="danger" onClick={clear} disabled={!track.trace.points.length && !track.trace.timingPoints.length}>
          <Eraser size={14} aria-hidden="true" />
          Clear
        </Button>
      </div>
    </>
  );
}
