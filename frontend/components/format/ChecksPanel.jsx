import { CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react";
import { Eyebrow } from "../ui/eyebrow";

export const CHECK_LOOK = {
  bad: { icon: CircleX, colour: "text-destructive" },
  warn: { icon: TriangleAlert, colour: "text-warn" },
  info: { icon: Info, colour: "text-link" },
  ok: { icon: CircleCheck, colour: "text-ok" },
};

// The server's checks on the format, worst first as the server sends them. A check about one
// node is a link that shows that node on the canvas.
export default function ChecksPanel({ checks, nodes, onShowNode }) {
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
            <li key={`${check.code}-${i}`}>
              {linked ? (
                <button
                  type="button"
                  onClick={() => onShowNode(check.node)}
                  title={`Show ${linked.title || "it"} on the canvas`}
                  className="flex w-full gap-2 rounded-md bg-muted px-2.5 py-2 text-left text-sm hover:bg-secondary"
                >
                  {body}
                </button>
              ) : (
                <div className="flex gap-2 rounded-md bg-muted px-2.5 py-2 text-sm">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
