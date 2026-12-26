import { useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { channelListText } from "@/lib/frequencyCatalog";
import { TIMER_LOOKS, heardText, secondsSince } from "@/lib/timerHealth";
import useServerNow from "../hooks/useServerNow";
import useDismiss from "../hooks/useDismiss";

// How long the timer has been on, in words: "38 minutes", "2 hours 5 minutes".
function onForText(ms) {
  const minutes = Math.floor(ms / 60000);
  const hours = Math.floor(minutes / 60);
  const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
  return hours ? `${plural(hours, "hour")} ${plural(minutes % 60, "minute")}` : plural(minutes, "minute");
}

// How far the timer's clock has drifted from ours (`clockDrift`, timerHealth.js), in words:
// "1 ms ahead of ours in 10 minutes". Null until it has been read for a minute.
function driftText(drift) {
  if (!drift) return null;
  const minutes = Math.round(drift.overMs / 60000);
  const way = drift.ms === 0 ? "level with ours" : `${Math.abs(drift.ms)} ms ${drift.ms > 0 ? "ahead of" : "behind"} ours`;
  return `${way} in ${minutes} minute${minutes === 1 ? "" : "s"}`;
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

// Each of the race's timer slots: its channel, pilot, background and threshold.
function TimerSlots({ timerSlots, seats }) {
  const pilotOn = (timerSlot) => seats?.find((seat) => seat.timerSlot === timerSlot);
  return (
    <table className="w-full tabular-nums">
      <thead>
        <tr className="text-left text-faint-foreground">
          <th className="py-0.5 pr-1.5 font-normal">Timer slot</th>
          <th className="py-0.5 pr-1.5 font-normal">Channel</th>
          <th className="py-0.5 pr-1.5 font-normal">Pilot</th>
          <th className="py-0.5 pr-1.5 text-right font-normal">Background</th>
          <th className="py-0.5 text-right font-normal">Threshold</th>
        </tr>
      </thead>
      <tbody>
        {timerSlots.map(({ timerSlot, frequencyMhz, background, threshold }) => {
          const seat = pilotOn(timerSlot);
          return (
            <tr key={timerSlot}>
              <td className="py-0.5 pr-1.5 font-mono">{timerSlot}</td>
              <td className="py-0.5 pr-1.5">
                {channelListText([frequencyMhz])} <span className="font-mono text-faint-foreground">{frequencyMhz}</span>
              </td>
              <td className="py-0.5 pr-1.5">{seat?.callsign || seat?.name || "–"}</td>
              <td className="py-0.5 pr-1.5 text-right font-mono">{background ?? "–"}</td>
              <td className="py-0.5 text-right font-mono">{threshold ?? "–"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// What to do about a timer that has stopped sending, for each level but live.
const ADVICE = {
  slow: "Keep racing for now. The timer may come straight back, and this turns red if it doesn't.",
  quiet: "Lapstream can't get the timer back. If a race is running, end it. Then check the timer's power and connection, and if both are fine, switch it off and on.",
};

// Where the thresholds come from, and where to change one.
const thresholdsText = ({ setsOwnLevels }) =>
  setsOwnLevels
    ? "The timer sets its own thresholds, and changes them as it learns each pilot's signal."
    : "Every race starts at each timer slot's default threshold; change one for this race under its pilot on the Race control page.";

// A split timer in the panel (`split`, splitTimers.js on the server's status): how it is doing, what is
// wrong with it, its passings, and the race's pilots with no timer slot there (named from `seats`).
function SplitTimer({ split, seats, now, isAdmin }) {
  const without = split.pilotsWithoutTimes.map((pilotId) => seats?.find((seat) => seat.pilotId === pilotId)).map((seat) => seat?.callsign || seat?.name || "Somebody");
  const { passings, missing } = split;
  return (
    <section aria-label={`Split ${split.split}`} className="flex flex-col gap-0.5 border-t border-secondary pt-2">
      <h3 className="font-cond text-[15px] leading-tight font-semibold">
        Split {split.split} <span className="ml-1 font-sans text-[13px] font-normal text-faint-foreground">{split.name}</span>
      </h3>
      {split.stopped ? (
        <span className="text-muted-foreground">Stopped on the Timing page.</span>
      ) : (
        <>
          <span className={split.level === "live" ? undefined : "text-warn"}>{heardText(split, now)}.</span>
          {split.level === "quiet" && <span className="text-muted-foreground">Keep racing: only sector times are affected. If it comes back, it carries on by itself.</span>}
          {!split.connected && <span className="text-warn">{split.failure ?? "Not connected."}</span>}
          {setupProblemTexts(split.setupProblems).map((text) => (
            <span key={text} className="text-warn">
              {text}
            </span>
          ))}
        </>
      )}
      <span>
        {passings} passing{passings === 1 ? "" : "s"} this race{missing ? <span className="text-warn">, {missing} missing</span> : ""}.
      </span>
      {without.length > 0 && <span className="text-warn">No times here for {new Intl.ListFormat("en-GB").format(without)}, as it has too few timer slots in use.</span>}
      {isAdmin && (
        <Link to={`/timing?timer=${encodeURIComponent(split.key)}`} className="self-start text-foreground underline underline-offset-2 hover:text-primary">
          Its setup
        </Link>
      )}
    </section>
  );
}

// The start/finish timer's details: its firmware, when it was last heard, and what to do when
// it has stopped sending; why it isn't connected, and a timer slot that didn't take its setup; its clock and
// how far it has drifted, how long it has been on, the passings this race, any missing, and
// whether it stopped timing for any of the race; the race's timer slots; and for an admin, the way to the timer's setup on the Timing page.
// `title` goes before its name.
function TimerDetails({ timer, title, seats, now, isAdmin }) {
  const { passings, missing } = timer;
  // A silent timer can't say what it has counted, and one that stopped timing counted nothing then.
  const noneMissing = timer.level === "live" && !timer.stoppedTiming ? "none missing" : "none known to be missing";
  const drift = driftText(timer.clockDrift);
  return (
    <>
      <h2 className="font-cond text-[17px] leading-tight font-semibold">
        {title}
        {timer.name}
        {timer.firmware && <span className="ml-2 font-sans text-[13px] font-normal text-faint-foreground">firmware {timer.firmware}</span>}
      </h2>
      <div className="flex flex-col gap-0.5">
        <span className={TIMER_LOOKS[timer.level].text}>{heardText(timer, now)}.</span>
        {ADVICE[timer.level] && <span className="text-muted-foreground">{ADVICE[timer.level]}</span>}
        {!timer.connected && <span className="text-destructive">{timer.failure ?? "Not connected."}</span>}
        {setupProblemTexts(timer.setupProblems).map((text) => (
          <span key={text} className="text-destructive">
            {text}
          </span>
        ))}
        {timer.lastClockAtMs !== null && (
          <span>
            Its clock was last read {secondsSince(timer.lastClockAtMs, now)} s ago{drift ? `, and has run ${drift}` : ""}.
          </span>
        )}
        {timer.switchedOnAtMs !== null && <span>Switched on {onForText(now - timer.switchedOnAtMs)} ago.</span>}
        <span>
          {passings} passing{passings === 1 ? "" : "s"} this race, {missing ? <span className="text-destructive">{missing} missing</span> : noneMissing}.
        </span>
        {timer.stoppedTiming && <span className="text-destructive">It stopped timing for part of this race, so any laps flown then are lost.</span>}
      </div>
      {timer.timerSlots.length > 0 && <TimerSlots timerSlots={timer.timerSlots} seats={seats} />}
      <p className="text-muted-foreground">
        {thresholdsText(timer)}
        {isAdmin && (
          <>
            {" "}
            <Link to={`/timing?timer=${encodeURIComponent(timer.key)}`} className="text-foreground underline underline-offset-2 hover:text-primary">
              The timer's setup
            </Link>
            , with each timer slot's levels and background, is on the Timing page.
          </>
        )}
      </p>
    </>
  );
}

// The panel under the pill: the start/finish timer's details, then each split timer (`splits`).
function TimersPanel({ timer, splits, seats, now, isAdmin }) {
  const several = splits.length > 0;
  return (
    <div
      role="dialog"
      aria-label={several ? "The timers" : "The timer"}
      className="absolute top-[calc(100%+6px)] right-0 z-30 flex max-h-[calc(100vh-120px)] w-[min(440px,calc(100vw-32px))] flex-col gap-2.5 overflow-y-auto rounded-lg bg-popover p-3 text-[13px] shadow-2xl ring-1 ring-secondary"
    >
      <TimerDetails timer={timer} title={several ? "Start/finish line: " : null} seats={seats} now={now} isAdmin={isAdmin} />
      {splits.map((split) => (
        <SplitTimer key={split.key} split={split} seats={seats} now={now} isAdmin={isAdmin} />
      ))}
    </div>
  );
}

// The split timers gone quiet, in words: "Split 2 quiet", "Splits 1 and 2 quiet". Null with none; one
// stopped by itself isn't, as somebody chose it.
function quietSplitsText(splits) {
  const quiet = splits.filter((split) => !split.stopped && split.level === "quiet").map(({ split }) => String(split));
  return quiet.length ? `Split${quiet.length === 1 ? "" : "s"} ${new Intl.ListFormat("en-GB").format(quiet)} quiet` : null;
}

// The timer's pill in the race bar, on every admin page: its name and
// whether records are arriving, and its details on a click (`timer`, race control's, with the
// race's `seats` to name each timer slot's pilot; `isAdmin` for the way to its setup). Esc or a
// click elsewhere closes them. The pill is the start/finish timer's alone, so its red always means laps are
// being lost; a split timer gone quiet (`splits`) is an amber note beside it (docs/design/split-timing.md, 6).
export default function TimerPill({ timer, splits, seats, serverNow, isAdmin }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const now = useServerNow(serverNow, open || timer.level !== "live", 500);
  const quietSplits = quietSplitsText(splits);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, boxRef);
  const look = TIMER_LOOKS[timer.level];
  const state = timer.level === "live" ? "live" : timer.lastHeardAtMs === null ? "not heard" : `nothing for ${secondsSince(timer.lastHeardAtMs, now)} s`;
  return (
    <div ref={boxRef} className="relative ml-auto flex items-center gap-2">
      {quietSplits && (
        <button type="button" onClick={() => setOpen(!open)} className="text-[13px] text-warn hover:underline" title="Laps are still being timed: click for its details">
          {quietSplits}
        </button>
      )}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn("inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] hover:brightness-125", look.pill)}
        title="The timer: click for its details"
      >
        <span className={cn("size-2 rounded-full", look.dot)} aria-hidden="true" />
        {timer.name} <span className={cn(timer.level === "live" && "text-muted-foreground")}>{state}</span>
      </button>
      {open && <TimersPanel timer={timer} splits={splits} seats={seats} now={now} isAdmin={isAdmin} />}
    </div>
  );
}
