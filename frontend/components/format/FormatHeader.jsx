import { Link } from "react-router-dom";
import { Copy, FlaskConical, Pencil } from "lucide-react";
import { Button, buttonClass } from "../ui/button";
import { CHECK_LOOK } from "./ChecksPanel";
import FormatMenu from "./FormatMenu";
import { addressOf } from "./formatAddress";
import { savedAt } from "./words";

// How each kind of format is told apart from the one being raced: its label, and `frame`, drawn round the main column in
// the same colour (it takes up no room).
const FRAME = "relative after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-lg after:ring-2 after:ring-inset";
export const KIND_LOOK = {
  active: { label: "Active", pill: "bg-ok/15 text-ok", frame: "" },
  event: { label: "Not active", pill: "bg-warn/15 text-warn", frame: `${FRAME} after:ring-warn` },
  template: { label: "Template", pill: "bg-hand/15 text-hand", frame: `${FRAME} after:ring-hand` },
  builtin: { label: "Built-in", pill: "bg-link/15 text-link", frame: `${FRAME} after:ring-link` },
};

// What opening one that isn't the active event's means, `active` being the event that is, if any.
function KindNote({ kind, active, layout }) {
  if (kind === "active") return null;
  if (kind === "template") return <p className="text-sm">Events already built from this keep their own copy.</p>;
  if (kind === "builtin") return <p className="text-sm">This comes with Lapstream, so it can&apos;t be changed.</p>;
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

function EditButton({ dry, editing, onEditing }) {
  return (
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
  );
}

// What is done to a format as a whole: editing it, or a built-in one's copy (`onCopy`), a dry run, and its checks.
function Actions({ checks, dry, onDry, onCopy, onChecks, ...edit }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {onCopy ? (
        <Button size="sm" tone="primary" onClick={onCopy} title="Save a copy as a template of your own, and edit that">
          <Copy size={14} aria-hidden="true" />
          Save a copy
        </Button>
      ) : (
        <EditButton dry={dry} {...edit} />
      )}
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

// The format on screen, heading the Format page's side column: whose it is (`open`, useFormatView.js), which is the menu of
// the others (FormatMenu), and, once it has one (`view`), the version, which opens the history, and what is done to it.
// `active` is the active event, or null. `actions` are Actions' props.
export default function FormatHeader({ open, active, view, layout, onHistory, onLibrary, onSave, ...actions }) {
  const version = view?.version && [`Version ${view.version}${view.note ? `: ${view.note}` : ""}`, savedAt(view.savedAt)].filter(Boolean).join(", ");
  const { label, pill } = KIND_LOOK[open.kind];
  return (
    <header className="relative flex flex-col gap-1.5 pb-3 shadow-[inset_0_-1px_0_var(--secondary)]">
      <div className="flex items-center justify-between gap-2">
        <FormatMenu open={open} addressOf={(e) => addressOf(layout, { kind: "event", id: e.isActive ? null : e.id })} onLibrary={onLibrary} onSave={onSave} />
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[13px] ${pill}`}>{label}</span>
      </div>
      <KindNote kind={open.kind} active={active} layout={layout} />
      {!view && <p className="text-sm text-muted-foreground">This event has no format yet.</p>}
      {version && (
        <button
          type="button"
          onClick={onHistory}
          className="max-w-full self-start truncate rounded text-[13px] text-muted-foreground hover:text-foreground hover:underline"
          title={`${version}. Open every saved version, to go back to one`}
        >
          {version}
        </button>
      )}
      {view && <Actions {...actions} />}
    </header>
  );
}
