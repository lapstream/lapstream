import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { secondsSince, timerLook } from "@/lib/timerHealth";

// How long the timer has been on: "38 min", "2 h 5 min".
function uptimeText(ms) {
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

// What went wrong with the timer slots' setup (`setupProblems`, timerHealth.js), a sentence for
// each kind of problem: "Timer slots 2, 5 and 6 didn't answer the setup sent them."
function setupProblemTexts(problems) {
  const WHAT = { refused: "didn't take", unanswered: "didn't answer" };
  return Object.entries(WHAT).flatMap(([event, what]) => {
    const timerSlots = problems.filter((problem) => problem.event === event).map(({ timerSlot }) => String(timerSlot));
    if (!timerSlots.length) return [];
    const many = timerSlots.length > 1;
    return [`Timer slot${many ? "s" : ""} ${new Intl.ListFormat("en-GB").format(timerSlots)} ${what} the setup sent ${many ? "them" : "it"}.`];
  });
}

// What to do about a timer that has gone silent, for each level but live. A split timer's never stops a race.
const ADVICE = {
  startFinish: {
    slow: "Keep racing for now. The timer may come straight back, and this turns red if it doesn't.",
    quiet: "Lapstream can't get the timer back. If a race is running, end it. Then check the timer's power and connection, and if both are fine, switch it off and on.",
  },
  split: {
    quiet: "Keep racing. Only sector times are affected, and if the timer comes back, it carries on by itself.",
  },
};

// What is wrong with `timer`, and what to do about it, most pressing first: nothing for one working, or
// stopped, as somebody chose that. `nameOf(pilotId)` names a pilot with no timer slot on a split timer.
function notesOn(timer, { isSplit, nameOf }) {
  if (timer.stopped) return [];
  const { missing, other, pilotsWithoutTimes = [] } = timer;
  const without = pilotsWithoutTimes.map(nameOf);
  return [
    other && `This isn't ${timer.name}. ${other.name ? `${other.name} is` : `A timer with the ID ${other.reportedId} is`} at its address.`,
    ADVICE[isSplit ? "split" : "startFinish"][timer.level],
    !timer.connected && (timer.failure ?? "Lapstream isn't connected to this timer."),
    ...setupProblemTexts(timer.setupProblems),
    missing > 0 && `${missing} pass${missing === 1 ? " hasn't" : "es haven't"} reached Lapstream.`,
    timer.stoppedTiming && "It stopped timing for part of this race, so any laps flown then are lost.",
    without.length > 0 && `${new Intl.ListFormat("en-GB").format(without)} ${without.length === 1 ? "gets" : "get"} no times here, because this timer doesn't have enough timer slots in use.`,
  ].filter(Boolean);
}

// When the timer was last heard from. "Now" while it works, as a count always moving would draw the eye.
function lastSeenText({ stopped, level, lastHeardAtMs }, now) {
  if (stopped) return "–";
  if (lastHeardAtMs === null) return "Not yet";
  return level === "live" ? "Now" : `${secondsSince(lastHeardAtMs, now)} s ago`;
}

// One timer: its place on the course and name, how it is doing, and under them what is wrong with it. An
// admin's click anywhere on it opens its settings on the Timing page.
function TimerRows({ timer, role, isSplit, nameOf, now, isAdmin, onClose }) {
  const look = timerLook(timer, isSplit);
  const notes = notesOn(timer, { isSplit, nameOf });
  // Whether a timer gone quiet is still on can't be told.
  const isOn = !timer.stopped && timer.level !== "quiet" && timer.switchedOnAtMs !== null;
  return (
    <tbody aria-label={role} className={cn("relative border-t border-secondary", isAdmin && "hover:bg-secondary/40")}>
      <tr>
        <td className="py-2 pr-3 pl-3">
          {isAdmin ? (
            <Link to={`/timing?timer=${encodeURIComponent(timer.key)}`} onClick={onClose} className="block font-semibold after:absolute after:inset-0" title="Open this timer's settings on the Timing page">
              {role}
            </Link>
          ) : (
            <span className="block font-semibold">{role}</span>
          )}
          <span className="text-faint-foreground">{timer.name}</span>
        </td>
        <td className="py-2 pr-3">
          <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 whitespace-nowrap", look.pill)}>
            <span className={cn("size-2 rounded-full", look.dot)} aria-hidden="true" />
            {look.word}
          </span>
        </td>
        <td className="py-2 pr-3 whitespace-nowrap">{lastSeenText(timer, now)}</td>
        <td className="hidden py-2 pr-3 whitespace-nowrap sm:table-cell">{isOn ? uptimeText(now - timer.switchedOnAtMs) : "–"}</td>
        <td className="py-2 pr-3 text-right">{timer.passings}</td>
        {isAdmin && (
          <td className="w-7 pr-2 text-faint-foreground">
            <ChevronRight size={16} aria-hidden="true" />
          </td>
        )}
      </tr>
      {notes.length > 0 && (
        <tr>
          <td colSpan={6} className="px-3 pb-2.5">
            {notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </td>
        </tr>
      )}
    </tbody>
  );
}

// The panel under the timer's pill in the race bar: whether each of race control's timers is working, in the
// order the lap meets them, and what to do about one that isn't. Only that: each timer slot's pilot, channel and
// levels are on the Race control and Timing pages, where they can be changed. `seats` are the race's, to name its pilots.
export default function TimersPanel({ timer, splits, seats, now, isAdmin, onClose }) {
  const nameOf = (pilotId) => {
    const seat = seats?.find((one) => one.pilotId === pilotId);
    return seat?.callsign || seat?.name || "Somebody";
  };
  const shared = { nameOf, now, isAdmin, onClose };
  return (
    <div
      role="dialog"
      aria-label="The timers"
      className="absolute top-[calc(100%+6px)] right-0 z-30 max-h-[calc(100vh-120px)] w-[min(560px,calc(100vw-32px))] overflow-y-auto rounded-lg bg-popover text-[13px] shadow-2xl ring-1 ring-secondary"
    >
      <table className="w-full tabular-nums">
        <thead>
          <tr className="text-left text-faint-foreground">
            <th className="py-2 pr-3 pl-3 font-normal">Timer</th>
            <th className="py-2 pr-3 font-normal">Status</th>
            <th className="py-2 pr-3 font-normal">Last seen</th>
            <th className="hidden py-2 pr-3 font-normal sm:table-cell">Uptime</th>
            <th className="py-2 pr-3 text-right font-normal">Passes this race</th>
            {isAdmin && <th aria-hidden="true" />}
          </tr>
        </thead>
        <TimerRows timer={timer} role="Start/finish line" isSplit={false} {...shared} />
        {splits.map((split) => (
          <TimerRows key={split.key} timer={split} role={`Split ${split.split}`} isSplit {...shared} />
        ))}
      </table>
    </div>
  );
}
