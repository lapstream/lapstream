import { Undo2 } from "lucide-react";
import { Button } from "../ui/button";

// The last change made to a line-up by hand (`change`, the view's `undo`), and Undo, which steps back through them one at
// a time. In the side column, so it stays in view down a long Preview.
export default function LastHandChange({ change, busy, onUndo }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="min-w-0 flex-1 text-muted-foreground">{change.note}</span>
      <Button size="sm" className="shrink-0" disabled={busy} onClick={onUndo}>
        <Undo2 size={14} aria-hidden="true" />
        Undo
      </Button>
    </div>
  );
}
