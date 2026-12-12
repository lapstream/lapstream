import { Button } from "../ui/button";
import { ActiveMark } from "../format/SessionPanel";
import { stopText } from "../format/words";
import Block from "./Block";

// A session in the side panel, opened from its name in the strip (docs/design/race-control.md,
// "Running the event"): whether it is the active one, or Set active; where it stopped; and Stop
// after this round and Stop now on a session of open rounds, or Carry on once it has stopped.
// `actions` are runActions (format/slotActions.js); `onClose` goes back to the race's slot.
export default function SessionBlock({ session, actions, busy, onClose }) {
  const close = (
    <Button size="sm" tone="quiet" onClick={onClose}>
      Close
    </Button>
  );
  return (
    <Block title={session.name} aside={close}>
      <div className="flex flex-wrap items-center gap-1.5">
        {session.active ? (
          <ActiveMark />
        ) : (
          <Button size="sm" disabled={busy} onClick={() => actions.activate(session)} title="Races the timing system runs from now on count here">
            Set active
          </Button>
        )}
        {session.stoppable && !session.stop && (
          <>
            <Button size="sm" disabled={busy} onClick={() => actions.stop(session, "round")} title="The round in progress finishes; no new round starts">
              Stop after this round
            </Button>
            <Button size="sm" disabled={busy} onClick={() => actions.stop(session, "now")} title="The round in progress stops where it is">
              Stop now
            </Button>
          </>
        )}
        {session.stop && (
          <Button size="sm" disabled={busy} onClick={() => actions.resume(session)}>
            Carry on
          </Button>
        )}
      </div>
      {session.stop && <p className="text-[13px] text-muted-foreground">{stopText(session.stop)}</p>}
    </Block>
  );
}
