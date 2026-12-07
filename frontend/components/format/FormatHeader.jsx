import { FlaskConical, LayoutTemplate, Pencil } from "lucide-react";
import FormatBar from "./FormatBar";
import { CHECK_LOOK } from "./ChecksPanel";

const savedAt = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
};

// The Format page's bar (FormatBar) with, after the tabs, the version on screen (which opens the
// history) and the Template, Dry run, Edit and checks buttons. `selected` is the side panel's
// selection, for showing which of its buttons is open.
export default function FormatHeader({ event, view, checks, selected, onToggle, dry, onDry, editing, onEditing, onChecks }) {
  const problems = checks.filter((c) => c.level === "bad" || c.level === "warn");
  const worst = CHECK_LOOK[problems.some((c) => c.level === "bad") ? "bad" : problems.length ? "warn" : "ok"];
  const WorstIcon = worst.icon;
  const version = `Version ${view.version}${view.note ? `: ${view.note}` : ""}${view.savedAt ? ` · ${savedAt(view.savedAt)}` : ""}`;

  return (
    <FormatBar title={event.name}>
      {/* Takes the room the buttons leave and cuts the note short, rather than pushing them onto
          a line of their own; the whole note is in its title and in the history it opens. */}
      <button
        type="button"
        onClick={() => onToggle({ kind: "history" })}
        className="min-w-0 flex-1 truncate rounded px-1 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        title={`${version}. Every saved version, and going back to one`}
      >
        {version}
      </button>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
        <button
          type="button"
          aria-pressed={selected?.kind === "templates"}
          onClick={() => onToggle({ kind: "templates" })}
          title="Save this format as a template for other events"
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-secondary px-3 text-sm hover:bg-accent"
        >
          <LayoutTemplate size={14} aria-hidden="true" />
          Save as template
        </button>
        <button
          type="button"
          aria-pressed={dry}
          onClick={onDry}
          title={dry ? "End the dry run and go back to the real format" : "Play the format forward with made-up results; nothing is saved"}
          className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm ${
            dry ? "bg-primary text-primary-foreground hover:bg-primary-hover" : "bg-secondary hover:bg-accent"
          }`}
        >
          <FlaskConical size={14} aria-hidden="true" />
          Dry run
        </button>
        <button
          type="button"
          aria-pressed={editing}
          disabled={dry}
          onClick={onEditing}
          title={editing ? "Stop editing: the canvas goes back to view only" : "Move, wire, add and remove nodes on the canvas"}
          className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm disabled:opacity-45 ${
            editing ? "bg-primary text-primary-foreground hover:bg-primary-hover" : "bg-secondary hover:bg-accent"
          }`}
        >
          <Pencil size={14} aria-hidden="true" />
          {editing ? "Editing" : "Edit"}
        </button>
        <button type="button" onClick={onChecks} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-secondary px-3 text-sm hover:bg-accent">
          <WorstIcon size={15} className={worst.colour} aria-hidden="true" />
          {problems.length ? `${problems.length} to look at` : "Checks pass"}
        </button>
      </div>
    </FormatBar>
  );
}
