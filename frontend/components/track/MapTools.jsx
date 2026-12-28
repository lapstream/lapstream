import { useState } from "react";
import { Image, Play, Ruler, Trash2, Undo2 } from "lucide-react";
import { Button } from "../ui/button";
import { fileClass } from "../ui/input";
import { Segmented } from "../ui/segmented";

const MODES = [
  ["simple", "Simple"],
  ["3d", "3D"],
  ["preview", "Preview"],
];
const VIEWS = [
  ["corner", "Corner"],
  ["side", "Side"],
  ["above", "Above"],
];
const LIGHT = [
  ["day", "Day"],
  ["night", "Night"],
];

// The layout image the course is drawn over: choosing one, and fading it back so the line shows. Behind a
// button, as it is set once. `beside` is whether a button to its left keeps them both at the right.
function LayoutImage({ track, fade, onFade, beside }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`relative ${beside ? "" : "ml-auto"}`}>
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

// Where to look from in 3D.
export const ViewButtons = ({ onLook }) =>
  VIEWS.map(([from, label]) => (
    <Button key={from} onClick={() => onLook(from)}>
      {label}
    </Button>
  ));

// The 3D view's own buttons: where to look from, and its colours by day, to be seen in sunlight, or by night.
export function ViewTools({ onLook, day, onDay }) {
  return (
    <div className="flex flex-wrap items-center gap-2 *:pointer-events-auto">
      <ViewButtons onLook={onLook} />
      <Segmented label="Day or night" options={LIGHT} value={day ? "day" : "night"} onChange={(light) => onDay(light === "day")} />
    </div>
  );
}

// The buttons over the map: what it shows, Undo, and the layout image, with the track's size in 3D; in Preview, a
// lap to watch.
export default function MapTools({ track, editing, mode, onMode, onRun, fade, onFade, onSize }) {
  const removes = removeWords(editing.selected, track.line);
  return (
    <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex flex-wrap items-start gap-2 *:pointer-events-auto">
      <Segmented label="How to see the course" options={MODES} value={mode} onChange={onMode} />
      {mode !== "preview" ? (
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
          {mode === "3d" && track.size && (
            <Button className="ml-auto" onClick={onSize}>
              <Ruler size={14} aria-hidden="true" />
              Size
            </Button>
          )}
          <LayoutImage track={track} beside={mode === "3d" && Boolean(track.size)} fade={fade} onFade={onFade} />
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
