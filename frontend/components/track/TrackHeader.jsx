import { Link } from "react-router-dom";
import { Eyebrow } from "../ui/eyebrow";
import { Segmented } from "../ui/segmented";

const SAVE_WORDS = { saved: "Saved", saving: "Saving…", unsaved: "Not saved yet", failed: "Save failed" };
const MODES = [
  ["edit", "Edit"],
  ["preview", "Preview"],
];

// The Track map page's top bar: the event, how many points and whether they are saved, and the
// Edit/Preview switch.
export default function TrackHeader({ event, count, saveState, mode, onMode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-card px-3 py-2">
      <div>
        <Eyebrow>
          <Link to="/events" className="hover:text-foreground">
            Events
          </Link>{" "}
          · Track map
        </Eyebrow>
        <h1 className="font-cond text-xl font-semibold">{event?.name || "…"}</h1>
      </div>
      <span className="text-sm text-muted-foreground">
        {count} {count === 1 ? "point" : "points"} · {SAVE_WORDS[saveState]}
      </span>
      <Segmented className="ml-auto" label="Mode" options={MODES} value={mode} onChange={onMode} />
    </header>
  );
}
