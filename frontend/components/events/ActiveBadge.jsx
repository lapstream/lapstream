import { CheckCircle2 } from "lucide-react";

// Marks the active event, by its name.
export default function ActiveBadge() {
  return (
    <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-ok/10 px-2.5 py-1 text-sm text-ok">
      <CheckCircle2 size={14} aria-hidden="true" />
      Active
    </span>
  );
}
