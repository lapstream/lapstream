import { Link } from "react-router-dom";
import { FlaskConical, Pencil } from "lucide-react";
import { Button, buttonClass } from "../ui/button";
import { CHECK_LOOK } from "./ChecksPanel";
import FormatMenu from "./FormatMenu";
import { savedAt } from "./words";

// Said where the event isn't the active one, `active` being the one that is, if any.
function NotActive({ active, layout }) {
  return (
    <div className="flex min-h-7 items-center gap-2 text-sm">
      <span className="flex-1 text-warn">{active ? `Races and overlays use ${active.name}.` : "No event is active."}</span>
      {active && (
        <Link to={`/format/${layout}`} className={buttonClass({ size: "sm" })}>
          Go to it
        </Link>
      )}
    </div>
  );
}

function ChecksButton({ checks, onClick }) {
  const problems = checks.filter((c) => c.level === "bad" || c.level === "warn");
  const worst = CHECK_LOOK[problems.some((c) => c.level === "bad") ? "bad" : problems.length ? "warn" : "ok"];
  const Icon = worst.icon;
  return (
    <Button size="sm" onClick={onClick}>
      <Icon size={15} className={worst.colour} aria-hidden="true" />
      {problems.length ? `${problems.length} to look at` : "Checks pass"}
    </Button>
  );
}

// What is done to a format as a whole: editing it, a dry run, and its checks.
function Actions({ checks, dry, onDry, editing, onEditing, onChecks }) {
  return (
    <div className="flex flex-wrap gap-1.5">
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
      <ChecksButton checks={checks} onClick={onChecks} />
    </div>
  );
}

// The format on screen, heading the Format page's side column: whose it is, which is the menu of the others (FormatMenu),
// and, once it has one (`view`), the version, which opens the history, and what is done to it. `active` is the active event,
// or null, and `isActive` whether this one is it. `actions` are Actions' props.
export default function FormatHeader({ event, active, isActive, view, layout, onToggle, ...actions }) {
  const version = view && [`Version ${view.version}${view.note ? `: ${view.note}` : ""}`, savedAt(view.savedAt)].filter(Boolean).join(", ");
  return (
    <header className="relative flex flex-col gap-1.5 pb-3 shadow-[inset_0_-1px_0_var(--secondary)]">
      <div className="flex items-center justify-between gap-2">
        <FormatMenu
          event={event}
          addressOf={(e) => `/format/${layout}${e.isActive ? "" : `?event=${e.id}`}`}
          buttons={view ? [{ label: "Save as template", title: "Save this format as a template for other events", onClick: () => onToggle({ kind: "templates" }) }] : []}
        />
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[13px] ${isActive ? "bg-ok/15 text-ok" : "bg-warn/15 text-warn"}`}>{isActive ? "Active" : "Not active"}</span>
      </div>
      {!isActive && <NotActive active={active} layout={layout} />}
      {view ? (
        <button
          type="button"
          onClick={() => onToggle({ kind: "history" })}
          className="max-w-full self-start truncate rounded text-[13px] text-muted-foreground hover:text-foreground hover:underline"
          title={`${version}. Open every saved version, to go back to one`}
        >
          {version}
        </button>
      ) : (
        <p className="text-sm text-muted-foreground">This event has no format yet.</p>
      )}
      {view && <Actions {...actions} />}
    </header>
  );
}
