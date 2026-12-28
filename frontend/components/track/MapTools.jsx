import { useState } from "react";
import { Image, Play, Trash2, Undo2 } from "lucide-react";
import { Button } from "../ui/button";
import { fileClass } from "../ui/input";
import { Segmented } from "../ui/segmented";

const MODES = [
  ["edit", "Edit"],
  ["preview", "Preview"],
];

// The layout image the course is drawn over: choosing one, and fading it back so the line shows. Behind a
// button, as it is set once.
function LayoutImage({ track, fade, onFade }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative ml-auto">
      <Button aria-expanded={open} onClick={() => setOpen(!open)}>
        <Image size={14} aria-hidden="true" />
        Layout image
      </Button>
      {open && (
        <div className="absolute right-0 top-full z-10 mt-1.5 flex w-80 flex-col gap-3 rounded-lg bg-popover p-3 text-sm shadow-2xl ring-1 ring-secondary">
          <p className="text-muted-foreground">A plan or a picture of the track to draw over. Only this page shows it.</p>
          <input
            type="file"
            aria-label="Layout image file"
            accept="image/png,image/jpeg,image/webp"
            className={fileClass}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) track.chooseLayout(file);
              e.target.value = "";
            }}
          />
          <label className="flex items-center gap-2 text-muted-foreground">
            Fade
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={fade}
              disabled={!track.layoutUrl}
              onChange={(e) => onFade(Number(e.target.value))}
              className="flex-1 accent-primary disabled:opacity-45"
            />
          </label>
        </div>
      )}
    </div>
  );
}

// What Remove says of a thing on the map that the side column has no row for: null for an obstacle, whose row
// has its own.
function removeWords(selected, { timingPoints }) {
  if (selected?.kind === "bend") return "Remove bend";
  if (selected?.kind !== "timingPoint") return null;
  return `Remove timing point ${timingPoints.findIndex(({ id }) => id === selected.id) + 1}`;
}

// The buttons over the map: what it shows, Undo, and the layout image; in Preview, a lap to watch.
export default function MapTools({ track, editing, mode, onMode, onRun, fade, onFade }) {
  const removes = removeWords(editing.selected, track.line);
  return (
    <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex flex-wrap items-start gap-2 *:pointer-events-auto">
      <Segmented label="Mode" options={MODES} value={mode} onChange={onMode} />
      {mode === "edit" ? (
        <>
          {/* Faded, it would let the map show through. */}
          <Button className="disabled:text-faint-foreground disabled:opacity-100" onClick={editing.undo} disabled={!track.canUndo}>
            <Undo2 size={14} aria-hidden="true" />
            Undo
          </Button>
          {removes && (
            <Button tone="danger" onClick={editing.remove}>
              <Trash2 size={14} aria-hidden="true" />
              {removes}
            </Button>
          )}
          <LayoutImage track={track} fade={fade} onFade={onFade} />
        </>
      ) : (
        <Button onClick={onRun} disabled={!track.line.outline}>
          <Play size={14} aria-hidden="true" />
          Run a lap
        </Button>
      )}
    </div>
  );
}
