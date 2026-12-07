import { Link } from "react-router-dom";
import { FlaskConical, LayoutTemplate, Pencil } from "lucide-react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { CHECK_LOOK } from "./ChecksPanel";

const savedAt = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
};

// The format itself, heading the Format page's side column as the event heads the Events page's:
// the event, the version on screen (which opens the history), the Template, Dry run, Edit and
// checks buttons, and the way to Program until it folds into Format
// (docs/ideas/program-into-format.md). `selected` is the side panel's selection, for showing
// which of its buttons is open.
export default function FormatHeader({ event, view, checks, selected, onToggle, dry, onDry, editing, onEditing, onChecks }) {
  const problems = checks.filter((c) => c.level === "bad" || c.level === "warn");
  const worst = CHECK_LOOK[problems.some((c) => c.level === "bad") ? "bad" : problems.length ? "warn" : "ok"];
  const WorstIcon = worst.icon;

  return (
    <header className="space-y-2 pb-4 shadow-[inset_0_-1px_0_var(--secondary)]">
      <div>
        <Eyebrow>Format</Eyebrow>
        <h1 className="font-cond text-xl font-semibold">{event.name}</h1>
      </div>
      <button
        type="button"
        onClick={() => onToggle({ kind: "history" })}
        className="-mx-1 rounded px-1 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        title="Every saved version, and going back to one"
      >
        Version {view.version}
        {view.note ? `: ${view.note}` : ""}
        {view.savedAt ? ` · ${savedAt(view.savedAt)}` : ""}
      </button>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          aria-pressed={selected?.kind === "templates"}
          onClick={() => onToggle({ kind: "templates" })}
          title="Save this format as a template for other events"
        >
          <LayoutTemplate size={14} aria-hidden="true" />
          Save as template
        </Button>
        <Button
          size="sm"
          tone={dry ? "primary" : "plain"}
          aria-pressed={dry}
          onClick={onDry}
          title={dry ? "End the dry run and go back to the real format" : "Play the format forward with made-up results; nothing is saved"}
        >
          <FlaskConical size={14} aria-hidden="true" />
          Dry run
        </Button>
        <Button
          size="sm"
          tone={editing ? "primary" : "plain"}
          aria-pressed={editing}
          disabled={dry}
          onClick={onEditing}
          title={editing ? "Stop editing: the canvas goes back to view only" : "Move, wire, add and remove nodes on the canvas"}
        >
          <Pencil size={14} aria-hidden="true" />
          {editing ? "Editing" : "Edit"}
        </Button>
        <Button size="sm" onClick={onChecks}>
          <WorstIcon size={15} className={worst.colour} aria-hidden="true" />
          {problems.length ? `${problems.length} to look at` : "Checks pass"}
        </Button>
      </div>
      <Link to="/format/program" className="block text-sm text-link hover:underline">
        Program: the races that have run ›
      </Link>
    </header>
  );
}
