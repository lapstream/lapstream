import { Link } from "react-router-dom";
import { CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";

export const CHECK_LOOK = {
  bad: { icon: CircleX, colour: "text-destructive" },
  warn: { icon: TriangleAlert, colour: "text-warn" },
  info: { icon: Info, colour: "text-link" },
  ok: { icon: CircleCheck, colour: "text-ok" },
};

const CHECK_ROW = "flex min-w-0 flex-1 gap-2 text-left text-sm";
// Reaches past the text, to light up around it.
const CHECK_LINK = `${CHECK_ROW} -mx-1.5 -my-1 rounded px-1.5 py-1 hover:bg-secondary`;

// The checks settled on Race control, at the race they name (`slot`): a locked line-up whose
// arriving pilots changed is taken or kept there, at the race still to run that uses it.
const ON_RACE_CONTROL = new Set(["conflict"]);

// The checks settled by moving pilots between a draw's line-ups, which is done on Preview: late pilots still to be put in one,
// and a pilot who flies twice in a row across sessions taking turns.
const ON_PREVIEW = new Set(["late", "twice-across-turns"]);
const showsLineups = (check, node) => ON_PREVIEW.has(check.code) && node?.type === "draw";

// Where a check is settled, as a link's address: its race on Race control, the slot's or a race
// in no slot's; null for one settled on the canvas, or nowhere in particular.
function raceControlAddress(check) {
  if (ON_RACE_CONTROL.has(check.code) && check.slot) return `/race-control?slot=${encodeURIComponent(check.slot)}`;
  return check.node == null && check.heatId != null ? `/race-control?heat=${check.heatId}` : null;
}

// The server's checks on the format, worst first as the server sends them. A check settled on
// Race control opens its race there: one about a race and no node, such as the races that count
// nowhere, and a line-up's change since it was locked. One settled by moving pilots shows the draw's line-ups on Preview, and
// any other about one node shows that node on the canvas. One whose cause can rightly stand carries the
// `subject` it is about, and Dismiss, which `onDismiss` sends; one with `countAs`, a race and the
// slot it may be, has Count it as, which `onCountAs` sends. Neither in a dry run. Race control runs only the active event, so
// another's (`isActive` false) has no links there.
export default function ChecksPanel({ checks, nodes, onShowNode, onShowLineups, onDismiss = null, onCountAs = null, isActive, busy = false }) {
  return (
    <div className="flex flex-col gap-2">
      <Eyebrow>Checks</Eyebrow>
      <ul className="flex flex-col gap-1.5">
        {checks.map((check, i) => {
          const look = CHECK_LOOK[check.level] || CHECK_LOOK.info;
          const Icon = look.icon;
          const address = isActive ? raceControlAddress(check) : null;
          const linked = !address && check.node && nodes[check.node];
          const onPreview = showsLineups(check, linked);
          const body = (
            <>
              <Icon size={16} className={`mt-0.5 shrink-0 ${look.colour}`} aria-label={check.level} />
              <span>{check.text}</span>
            </>
          );
          return (
            <li key={`${check.code}-${i}`} className="flex items-start gap-1">
              {linked && (
                <button type="button" onClick={() => (onPreview ? onShowLineups : onShowNode)(check.node)} title={`Show ${linked.title || "it"} on ${onPreview ? "Preview" : "the canvas"}`} className={CHECK_LINK}>
                  {body}
                </button>
              )}
              {address && (
                <Link to={address} title="Open it on Race control" className={CHECK_LINK}>
                  {body}
                </Link>
              )}
              {!linked && !address && <div className={CHECK_ROW}>{body}</div>}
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
