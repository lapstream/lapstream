import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";

// The side panel for one pilot in a draw's line-ups: where they are and why, and
// moving them to another line-up, withdrawing them, or putting them back where the rule puts
// them. Each edit is saved as a new version of the format; the server refuses one that would
// change a line-up that has raced.
export default function SeatPanel({ draw, view, pilotId, pilotName, onEdit, busy }) {
  const drawView = view.evaluation.nodes[draw.id];
  const key = Object.keys(drawView.outputs).find((k) => drawView.outputs[k].seats.some((s) => s.pilotId === pilotId));
  if (!key) return <p className="text-sm text-muted-foreground">{pilotName(pilotId)} is no longer in {draw.title}.</p>;
  const seat = drawView.outputs[key].seats.find((s) => s.pilotId === pilotId);
  const here = draw.lineups.find((lu) => lu.key === key);
  const where = seat.withdrawn ? "Withdrawn" : here ? `In ${here.label}` : "Not in a line-up";
  const how = seat.withdrawn ? "" : seat.hand ? ", moved there by hand" : ", where the rule puts them";
  const editable = draw.seeding !== "bracket" && draw.seeding !== "seeds";

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Eyebrow>Pilot · {draw.title}</Eyebrow>
        <h2 className="mt-1 font-cond text-xl font-semibold">{pilotName(pilotId)}</h2>
        <p className="text-sm text-muted-foreground">
          {where}
          {how}.
          {seat.state === "prov" && " Provisional until the line-up is locked or starts racing."}
        </p>
      </div>
      {!editable && <p className="text-sm text-muted-foreground">Bracket seats aren't edited by hand.</p>}
      {editable && (
        <>
          <div>
            <h3 className="text-sm font-semibold">Move to</h3>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {draw.lineups
                .filter((lu) => lu.key !== key || seat.withdrawn)
                .map((lu) => (
                  <Button key={lu.key} disabled={busy} onClick={() => onEdit({ action: "move", pilotId, to: lu.key }, `Moved to ${lu.label}`)}>
                    {lu.label}
                  </Button>
                ))}
            </div>
            <p className="mt-1.5 text-[13px] text-faint-foreground">The other seats refill around them by the rule.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(seat.hand || seat.withdrawn) && (
              <Button disabled={busy} onClick={() => onEdit({ action: "restore", pilotId }, "Back where the rule puts them")}>
                Put back where the rule puts them
              </Button>
            )}
            {!seat.withdrawn && (
              <Button disabled={busy} onClick={() => onEdit({ action: "withdraw", pilotId }, "Withdrawn")}>
                Withdraw
              </Button>
            )}
          </div>
          {!seat.withdrawn && <p className="text-[13px] text-faint-foreground">Withdrawing takes them out of every line-up here.</p>}
        </>
      )}
    </div>
  );
}
