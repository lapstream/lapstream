import { Pencil, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

// What is chosen on a page that lists everything of one kind (FindPage.jsx), beside the list. With no room there it
// stays at the foot of the screen, over the list.
export default function ChosenPanel({ label, className, children }) {
  return (
    <aside
      aria-label={label}
      className={cn(
        "sticky bottom-0 z-10 flex max-h-[44vh] flex-col overflow-y-auto rounded-t-lg bg-popover p-3 shadow-[0_-10px_30px_rgb(0_0_0/0.6)] roomy:static roomy:col-start-2 roomy:row-span-2 roomy:row-start-1 roomy:max-h-none roomy:rounded-none roomy:bg-card roomy:shadow-[inset_1px_0_0_var(--secondary)]",
        className
      )}
    >
      {children}
    </aside>
  );
}

// The buttons after the name of one that is the user's own, `change` saying what the first does, and `keptFor` why it can't
// be deleted, if it can't.
export const NameButtons = ({ change, onChange, onDelete, keptFor = null }) => (
  <>
    <Button size="icon" aria-label={change} title={change} onClick={onChange}>
      <Pencil size={14} aria-hidden="true" />
    </Button>
    <Button size="icon" tone="danger" aria-label="Delete" title={keptFor ?? "Delete"} disabled={Boolean(keptFor)} onClick={onDelete}>
      <Trash2 size={14} aria-hidden="true" />
    </Button>
  </>
);

// What using the one called `name` at `event` asks first, in the place of the one the event has: what that does, as
// `children`.
export const AskToUse = ({ name, event, busy, onUse, onClose, children }) => (
  <Dialog
    title={`Use ${name} for ${event.name}?`}
    onClose={onClose}
    footer={
      <>
        <Button onClick={onClose}>Cancel</Button>
        <Button tone="primary" disabled={busy} autoFocus onClick={onUse}>
          Use it
        </Button>
      </>
    }
  >
    <p className="text-sm text-muted-foreground">{children}</p>
  </Dialog>
);

// What deleting it asks first, in place, with the question as `children`.
export const AskDelete = ({ busy, onDelete, onKeep, children }) => (
  <div className="flex flex-wrap items-center gap-1.5">
    <p className="mr-1 text-sm text-muted-foreground">{children}</p>
    <Button tone="danger" disabled={busy} onClick={onDelete}>
      Delete
    </Button>
    <Button onClick={onKeep}>Keep it</Button>
  </div>
);
