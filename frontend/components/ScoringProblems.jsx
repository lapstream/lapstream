import { useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { CHECK_LOOK } from "./format/ChecksPanel";

// The warning under the admin header when the race on the feed isn't scored as it should be
// (`session.scoringProblems`, worked out by the server: a session outside the format, or the
// timing system starting a race differently from how its rules score it). A banner, because
// it matters while a race is running and the operator may be looking anywhere. Dismissing it hides these problems until they change, so a practice
// session run outside the format on purpose doesn't keep asking.
export default function ScoringProblems({ problems }) {
  const [dismissed, setDismissed] = useState(null);
  const list = Array.isArray(problems) ? problems : [];
  const key = list.map((p) => p.text).join("|");
  if (!list.length || key === dismissed) return null;
  const bad = list.some((p) => p.level === "bad");
  return (
    <div
      className={`mb-2 flex items-start gap-3 rounded-lg px-3 py-2.5 ${
        bad ? "bg-destructive/[0.08]" : "bg-warn/[0.08]"
      }`}
    >
      <ul className="min-w-0 flex-1 space-y-1 text-sm">
        {list.map((problem) => {
          const look = CHECK_LOOK[problem.level] || CHECK_LOOK.warn;
          const Icon = look.icon;
          return (
            <li key={problem.code} className="flex gap-2">
              <Icon size={16} className={`mt-0.5 shrink-0 ${look.colour}`} aria-hidden="true" />
              <span>{problem.text}</span>
            </li>
          );
        })}
      </ul>
      <Link
        to="/format"
        className="inline-flex h-8 shrink-0 items-center rounded-md bg-secondary px-3 text-sm font-medium hover:bg-accent"
      >
        Format
      </Link>
      <button
        type="button"
        aria-label="Dismiss"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
        onClick={() => setDismissed(key)}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}
