import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Hand, Lock, TriangleAlert, UserPlus } from "lucide-react";
import { Button } from "../ui/button";
import ChannelChip from "../ChannelChip";
import { SEEDINGS } from "./words";

// What a group line-up's flags from the server mean, in a few words.
function lineupStatus(lineup, titleOf) {
  if (lineup.conflict) return { text: "Changed since it was locked", tone: "text-warn" };
  if (lineup.overflow) return { text: "More pilots than seats", tone: "text-warn" };
  if (lineup.locked) return { text: "Locked", tone: "text-muted-foreground", locked: true };
  if (lineup.runnable) return { text: "Ready to lock", tone: "text-foreground" };
  if (lineup.provisional) return { text: "Provisional", tone: "text-muted-foreground" };
  if (lineup.waitingOn.length) return { text: `Waiting on ${lineup.waitingOn.map(titleOf).join(", ")}`, tone: "text-faint-foreground" };
  return { text: lineup.empty ? "Not needed" : "Waiting for pilots", tone: "text-faint-foreground" };
}

// One seat as a chip: a pilot, or the place a pilot will come from ("Q · 1st"), after the seat's
// channel when `channel` is given (null for a seat with none). `disabled` while picking another
// heat's pilots, and `seat.pending` while the pick is being saved. Without `onClick`, only shown.
function SeatChip({ seat, channel, pilotName, selected, onClick, disabled = false }) {
  const chip = channel !== undefined && <ChannelChip frequencyMhz={channel} className="bg-field" />;
  if (!seat.pilotId) {
    return (
      <span className="inline-flex h-7 items-center gap-1.5 rounded px-2 font-mono text-[13px] text-faint-foreground">
        {chip}
        {seat.label || "To come"}
      </span>
    );
  }
  const look =
    seat.state === "prov"
      ? "bg-transparent italic text-[#cdd2da]"
      : seat.withdrawn
        ? "bg-secondary text-muted-foreground line-through"
        : "bg-secondary text-foreground";
  const className = `inline-flex h-7 max-w-[13rem] items-center gap-1 rounded px-2 text-sm ${look} ${chip ? "pl-1" : ""}`;
  const body = (
    <>
      {chip}
      <span className="truncate">{pilotName(seat.pilotId)}</span>
      {seat.hand && <Hand size={12} className="shrink-0 text-link" aria-label="placed by hand" />}
    </>
  );
  const title = seat.hand ? "Placed by hand" : undefined;
  if (!onClick) {
    return (
      <span className={className} title={title}>
        {body}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`${className} disabled:cursor-not-allowed disabled:opacity-45 ${selected ? "outline-2 outline-offset-1 outline-selected" : ""} ${seat.pending ? "opacity-60" : ""}`}
      title={title}
    >
      {body}
    </button>
  );
}

// A heat's picker switch. Unfilled and in the link colour when off: a filled button here reads as
// one more pilot in the heat.
function PickToggle({ on, onClick }) {
  const Icon = on ? Check : UserPlus;
  return (
    <Button size="sm" className={on ? "mt-2" : "mt-2 -ml-2 text-link"} tone={on ? "primary" : "quiet"} aria-pressed={on} onClick={onClick}>
      <Icon size={14} aria-hidden="true" />
      {on ? "Stop picking" : "Pick pilots"}
    </Button>
  );
}

// A locked line-up whose arriving pilots changed (`conflict`): who is now in and out, and a link
// to its race on Race control, where the change is taken or the line-up kept.
function ChangedSinceLocked({ conflict, raced, pilotName }) {
  return (
    <p className="mt-2 flex gap-1.5 rounded bg-warn/10 p-2 text-[13px]">
      <TriangleAlert size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
      <span>
        The pilots arriving here changed after it was locked.
        {conflict.added.length > 0 && ` Now in: ${conflict.added.map(pilotName).join(", ")}.`}
        {conflict.removed.length > 0 && ` Now out: ${conflict.removed.map(pilotName).join(", ")}.`}
        {raced && " Races have run with it, so it stays as it is."}
        {conflict.slot && (
          <>
            {" "}
            <Link to={`/race-control?slot=${encodeURIComponent(conflict.slot)}`} className="text-link hover:underline">
              Settle it on Race control
            </Link>
            .
          </>
        )}
      </span>
    </p>
  );
}

// A draw's heading: its name and seeding, how many pilots were placed by hand, and, unless
// `readOnly`, undoing those changes and locking the line-ups whose pilots are all known.
function DrawHeading({ draw, view, onLock, onClear, busy, readOnly }) {
  const drawView = view.evaluation.nodes[draw.id];
  const lockable = !readOnly && drawView.feeds.some((f) => {
    const lineup = view.evaluation.nodes[f.group].lineups[f.lineup];
    return !lineup.locked && lineup.runnable;
  });
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h3 className="font-cond text-base font-semibold">{draw.title}</h3>
      <span className="text-sm text-muted-foreground">{SEEDINGS[draw.seeding] || draw.seeding}</span>
      {drawView.edits > 0 && (
        <span className="inline-flex items-center gap-1 text-sm text-link">
          <Hand size={13} aria-hidden="true" />
          {drawView.edits} changed by hand
        </span>
      )}
      <div className="ml-auto flex flex-wrap gap-2">
        {!readOnly && drawView.edits > 0 && (
          <Button disabled={busy} onClick={onClear} title="Every pilot goes back where the rule puts them">
            Undo hand changes
          </Button>
        )}
        {lockable && (
          <Button tone="primary" disabled={busy} onClick={onLock} title="Lock the line-ups whose pilots are all known">
            Lock line-ups
          </Button>
        )}
      </div>
    </div>
  );
}

// A draw's line-ups, as the groups they feed will race them: who is in each, whether
// it is locked, and a late change to a locked one, which is settled on Race control. Clicking a
// pilot selects them; moving or withdrawing them is in the side panel. With `readOnly`, as on
// Preview, the line-ups are only shown: line-up work is in the draw's panel.
//
// A draw made by hand also has a picker on each heat: with one on, clicking a name in "Not in a line-up"
// puts them in that heat and clicking a name in that heat takes them out, until it is full or the
// picker is turned off. Only for a draw by hand: in the others, moving a pilot refills the seats
// around them, so a heat can't be filled by picking. `onPick(edit)` sends a move or a restore, one
// after another, so a quick run of clicks isn't refused as stale.
export default function LineupsBlock({ draw, view, pilotName, selectedPilot, onSelectPilot, onPick, canPick, onLock, onClear, busy, readOnly }) {
  // The key of the heat being picked for, or null.
  const [picking, setPicking] = useState(null);
  // Picks still being saved, shown where they are going: { pilotId: heat key, or "rest" }.
  const [pending, setPending] = useState({});
  const drawView = view.evaluation.nodes[draw.id];
  const titleOf = (id) => view.graph.nodes[id]?.title || id;
  const fedLineup = (key) => {
    const feed = drawView.feeds.find((f) => f.out === key);
    return feed ? { feed, lineup: view.evaluation.nodes[feed.group].lineups[feed.lineup] } : null;
  };
  // A list of seats as it will be once the picks being saved land: `key` is where the list is.
  const withPending = (seats, key) => [
    ...seats.filter((seat) => !(seat.pilotId in pending) || pending[seat.pilotId] === key),
    ...Object.keys(pending)
      .filter((id) => pending[id] === key && !seats.some((seat) => seat.pilotId === Number(id)))
      .map((id) => ({ pilotId: Number(id), pending: true })),
  ];
  const seatsOf = (key) => {
    const fed = fedLineup(key);
    return withPending(fed ? fed.lineup.seats : drawView.outputs[key]?.seats || [], key);
  };
  const rest = withPending(drawView.outputs.rest?.seats || [], "rest");
  const pickable = (lu) => !readOnly && canPick && draw.seeding === "hand" && !fedLineup(lu.key)?.lineup.locked;
  const pickingFor = draw.lineups.find((lu) => lu.key === picking && pickable(lu)) || null;
  const pickedCount = pickingFor ? seatsOf(pickingFor.key).length : 0;
  const pickingFull = Boolean(pickingFor) && pickedCount >= pickingFor.seats;

  // Moves a pilot to `to` (a heat's key, or "rest" for "Not in a line-up") straight away on screen, and
  // saves it. A heat just filled ends its picker. A refused pick goes back when the view returns.
  const pick = async (pilotId, to) => {
    setPending((was) => ({ ...was, [pilotId]: to }));
    if (to !== "rest" && pickedCount + 1 >= pickingFor.seats) setPicking(null);
    await onPick(to === "rest" ? { action: "restore", pilotId } : { action: "move", pilotId, to });
    setPending(({ [pilotId]: _saved, ...others }) => others);
  };

  return (
    <div className="px-3 py-3">
      <DrawHeading draw={draw} view={view} onLock={onLock} onClear={onClear} busy={busy} readOnly={readOnly} />

      <div className="mt-2 grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))]">
        {draw.lineups.map((lu) => {
          const fed = fedLineup(lu.key);
          const seats = seatsOf(lu.key);
          const pickingHere = pickingFor?.key === lu.key;
          const status = fed ? lineupStatus(fed.lineup, titleOf) : null;
          const conflict = fed?.lineup.conflict;
          return (
            <div key={lu.key} className={`rounded-md bg-muted p-2 ${pickingHere ? "outline-2 outline-selected" : ""}`}>
              <div className="flex items-center gap-2 text-sm">
                <span className="font-semibold">{lu.label}</span>
                {status && (
                  <span className={`ml-auto inline-flex items-center gap-1 text-[13px] ${status.tone}`}>
                    {status.locked && <Lock size={12} aria-hidden="true" />}
                    {status.text}
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {seats.map((seat, i) => (
                  <SeatChip
                    key={seat.pilotId ?? `seat-${i}`}
                    seat={seat}
                    channel={view.ownTiming ? seat.frequencyMhz : undefined}
                    pilotName={pilotName}
                    selected={!pickingFor && selectedPilot === seat.pilotId}
                    disabled={Boolean(pickingFor) && !pickingHere}
                    onClick={readOnly ? undefined : () => (pickingHere ? pick(seat.pilotId, "rest") : onSelectPilot(seat.pilotId))}
                  />
                ))}
                {seats.length === 0 && <span className="text-[13px] text-faint-foreground">{fed?.lineup.empty ? "Nobody is in it, so it won't run." : "Nobody yet."}</span>}
              </div>
              {pickable(lu) && (
                <PickToggle on={pickingHere} onClick={() => setPicking(pickingHere ? null : lu.key)} />
              )}
              {conflict && <ChangedSinceLocked conflict={conflict} raced={fed.lineup.raced} pilotName={pilotName} />}
            </div>
          );
        })}
      </div>

      {/* Held on screen while picking: in the Canvas panel, six heats push it off the bottom. */}
      <div className={pickingFor ? "sticky bottom-0 z-10 mt-2 bg-card pb-2" : ""}>
        {pickingFor && (
          <p className="text-sm text-muted-foreground">
            {pickingFull
              ? `${pickingFor.label} is full. Click a name in it to take them out.`
              : `Click a name below to put them in ${pickingFor.label}: ${pickedCount} of ${pickingFor.seats} seats filled.`}
          </p>
        )}

        {rest.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1 text-sm">
            <span className="mr-1 text-muted-foreground">Not in a line-up:</span>
            {rest.map((seat, i) => (
              <SeatChip
                key={seat.pilotId ?? `rest-${i}`}
                seat={seat}
                pilotName={pilotName}
                selected={!pickingFor && selectedPilot === seat.pilotId}
                disabled={pickingFull}
                onClick={readOnly ? undefined : () => (pickingFor ? pick(seat.pilotId, pickingFor.key) : onSelectPilot(seat.pilotId))}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
