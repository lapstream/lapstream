import { CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";

export const CHECK_LOOK = {
  bad: { icon: CircleX, colour: "text-destructive" },
  warn: { icon: TriangleAlert, colour: "text-warn" },
  info: { icon: Info, colour: "text-link" },
  ok: { icon: CircleCheck, colour: "text-ok" },
};

// The server's checks on the format, worst first as the server sends them. A check about one
// node is a link that shows that node on the canvas. One whose cause can rightly stand carries the
// `subject` it is about, and Dismiss, which `onDismiss` sends; one with `countAs`, a race and the
// slot it may be, has Count it as, which `onCountAs` sends. Neither in a dry run.
export default function ChecksPanel({ checks, nodes, onShowNode, onDismiss = null, onCountAs = null, busy = false }) {
  return (
    <div className="flex flex-col gap-2">
      <Eyebrow>Checks</Eyebrow>
      <p className="text-sm text-muted-foreground">Run after every change. Select a race to see who flies it.</p>
      <ul className="flex flex-col gap-1.5">
        {checks.map((check, i) => {
          const look = CHECK_LOOK[check.level] || CHECK_LOOK.info;
          const Icon = look.icon;
          const linked = check.node && nodes[check.node];
          const body = (
            <>
              <Icon size={16} className={`mt-0.5 shrink-0 ${look.colour}`} aria-label={check.level} />
              <span>{check.text}</span>
            </>
          );
          return (
            <li key={`${check.code}-${i}`} className="flex items-start gap-1">
              {linked ? (
                <button
                  type="button"
                  onClick={() => onShowNode(check.node)}
                  title={`Show ${linked.title || "it"} on the canvas`}
                  className="flex min-w-0 flex-1 gap-2 rounded-md bg-muted px-2.5 py-2 text-left text-sm hover:bg-secondary"
                >
                  {body}
                </button>
              ) : (
                <div className="flex min-w-0 flex-1 gap-2 rounded-md bg-muted px-2.5 py-2 text-sm">{body}</div>
              )}
              {check.countAs && onCountAs && (
                <Button size="sm" disabled={busy} onClick={() => onCountAs(check)}>
                  Count it as {check.countAs.name}
                </Button>
              )}
              {check.subject && onDismiss && (
                <Button size="sm" disabled={busy} onClick={() => onDismiss(check)}>
                  Dismiss
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
