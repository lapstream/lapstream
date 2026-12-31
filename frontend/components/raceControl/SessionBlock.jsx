import { Lock, X } from "lucide-react";
import { isMarkedActive } from "@/lib/raceRows";
import { formatStamp } from "@/lib/timeUtils";
import { Button } from "../ui/button";
import { ActiveMark } from "../format/SessionPanel";
import { stopText } from "../format/words";
import Block from "./Block";

// Locking the session's results, so that nothing changes them, once it has no race left to run
// (docs/design/scoring-again.md, "Locking a session's results"); once locked, by whom and when, and
// unlocking them.
function ResultsLock({ session, actions, busy }) {
  const { resultsLocked: locked, resultsLockable } = session;
  if (locked) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="flex items-center gap-1.5">
          <Lock size={14} aria-hidden="true" />
          Results locked{locked.by && ` by ${locked.by}`}, {formatStamp(locked.at)}
        </span>
        <Button size="sm" disabled={busy} onClick={() => actions.unlockResults(session)} title="Its races can be corrected again. Line-ups that are locked stay as they are">
          Unlock results
        </Button>
      </div>
    );
  }
  if (!resultsLockable) return <p className="text-[13px] text-muted-foreground">You can lock its results once it has no races left to run.</p>;
  return (
    <div className="flex flex-col items-start gap-1.5 text-[13px]">
      <Button size="sm" disabled={busy} onClick={() => actions.lockResults(session)}>
        Lock results
      </Button>
      <p className="text-muted-foreground">
        Give pilots time to question their results first. Locking them stops any more changes, and fixes the line-ups and channels of the races they lead to.
      </p>
    </div>
  );
}

const LIST = new Intl.ListFormat("en-GB");

// What `session` taking turns with `others` means for its buttons: they are set active together, and stopping one leaves the
// others going (`left`, those with races left to run).
function turnsText(session, others) {
  const together = LIST.format(others.map((other) => other.name));
  if (!session.active) return `It takes turns with ${together}, so they are set active together.`;
  const left = others.filter(isMarkedActive);
  if (!left.length) return null;
  const names = LIST.format(left.map((other) => other.name));
  if (session.stop || !isMarkedActive(session)) return `${names} ${left.length === 1 ? "carries" : "carry"} on without it.`;
  return `It takes turns with ${names}.${session.stoppable ? ` Stopping it doesn't stop ${left.length === 1 ? names : "the others"}.` : ""}`;
}

// Set active, on a session that isn't. Those it takes turns with (`others`) go active with it.
function SetActive({ session, others, actions, busy }) {
  const label = others.length ? `Set ${others.length === 1 ? "both" : "all"} active` : "Set active";
  return (
    <Button size="sm" disabled={busy} onClick={() => actions.activate([session, ...others])} title="Races the timing system runs from now on count here">
      {label}
    </Button>
  );
}

// A session in the side panel, opened from its name in the strip (docs/design/race-control.md,
// "Running the event"): whether it is the active one, or Set active; where it stopped; and Stop
// after this round and Stop now on a session of open rounds, or Carry on once it has stopped; and
// locking its results.
// `sessions` are all the event's, for those it takes turns with. `actions` are runActions (format/slotActions.js); `onClose`
// goes back to the race's slot.
export default function SessionBlock({ session, sessions, actions, busy, onClose }) {
  const others = sessions.filter((other) => other !== session && session.turns?.sessions.includes(other.frame));
  const turns = others.length > 0 && turnsText(session, others);
  const close = (
    <Button size="icon" aria-label="Close" title="Close" onClick={onClose}>
      <X size={15} aria-hidden="true" />
    </Button>
  );
  return (
    <Block title={session.name} aside={close}>
      <div className="flex flex-wrap items-center gap-1.5">
        {isMarkedActive(session) && <ActiveMark />}
        {!session.active && <SetActive session={session} others={others} actions={actions} busy={busy} />}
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
        {session.stop && !session.resultsLocked && (
          <Button size="sm" disabled={busy} onClick={() => actions.resume(session)}>
            Carry on
          </Button>
        )}
      </div>
      {session.stop && <p className="text-[13px] text-muted-foreground">{stopText(session.stop)}</p>}
      {turns && <p className="text-[13px] text-muted-foreground">{turns}</p>}
      <ResultsLock session={session} actions={actions} busy={busy} />
    </Block>
  );
}
