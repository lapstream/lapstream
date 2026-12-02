import { Segmented } from "../ui/segmented";

const SAVE_WORDS = { saved: "Saved", saving: "Saving…", unsaved: "Not saved yet", failed: "Save failed" };
const MODES = [
  ["edit", "Edit"],
  ["preview", "Preview"],
];

// The Track map view's top bar: how many points and whether they are saved, and the Edit/Preview
// switch. The event's name heads the page's right-hand column.
export default function TrackHeader({ count, saveState, mode, onMode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="text-sm text-muted-foreground">
        {count} {count === 1 ? "point" : "points"} · {SAVE_WORDS[saveState]}
      </span>
      <Segmented className="ml-auto" label="Mode" options={MODES} value={mode} onChange={onMode} />
    </header>
  );
}
