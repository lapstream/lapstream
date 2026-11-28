import { useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { channelListText } from "@/lib/frequencyCatalog";
import useServerNow from "../hooks/useServerNow";
import useDismiss from "../hooks/useDismiss";
import { TIMER_SETUP_ID } from "./timing/TimerSetupPanel";

// Each level's look (server/services/timing/timerHealth.js): green while records arrive, amber
// after a second without one, red after five.
const LOOKS = {
  live: { dot: "bg-ok", pill: "bg-ok/15 text-foreground" },
  slow: { dot: "bg-warn", pill: "bg-warn/20 text-warn" },
  quiet: { dot: "bg-destructive", pill: "animate-pulse bg-destructive/25 text-destructive motion-reduce:animate-none" },
};

const secondsSince = (atMs, now) => Math.max(0, Math.floor((now - atMs) / 1000));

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

// When the timer was last heard from, as the pill and its details say it.
function lastHeardText(timer, now) {
  if (timer.lastHeardAtMs === null) return "Nothing heard from it yet.";
  if (timer.level === "live") return "Records arriving.";
  return `Nothing from it for ${secondsSince(timer.lastHeardAtMs, now)} s.`;
}

// What went wrong with the receivers' setup (`setupProblems`, timerHealth.js), a sentence for each
// kind of problem: "Receivers 2, 5 and 6 didn't answer the setup sent them."
function setupProblemTexts(problems) {
  const WHAT = { refused: "didn't take", unanswered: "didn't answer" };
  return Object.entries(WHAT).flatMap(([event, what]) => {
    const receivers = problems.filter((problem) => problem.event === event).map(({ receiver }) => String(receiver));
    if (!receivers.length) return [];
    const many = receivers.length > 1;
    return [`Receiver${many ? "s" : ""} ${new Intl.ListFormat("en-GB").format(receivers)} ${what} the setup sent ${many ? "them" : "it"}.`];
  });
}

// Each of the race's receivers: its channel, pilot, background and threshold.
function Receivers({ receivers, seats }) {
  const pilotOn = (receiver) => seats?.find((seat) => seat.receiver === receiver);
  return (
    <table className="w-full tabular-nums">
      <thead>
        <tr className="text-left text-faint-foreground">
          <th className="py-0.5 pr-1.5 font-normal">Receiver</th>
          <th className="py-0.5 pr-1.5 font-normal">Channel</th>
          <th className="py-0.5 pr-1.5 font-normal">Pilot</th>
          <th className="py-0.5 pr-1.5 text-right font-normal">Background</th>
          <th className="py-0.5 text-right font-normal">Threshold</th>
        </tr>
      </thead>
      <tbody>
        {receivers.map(({ receiver, frequencyMhz, background, threshold }) => {
          const seat = pilotOn(receiver);
          return (
            <tr key={receiver}>
              <td className="py-0.5 pr-1.5 font-mono">{receiver}</td>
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

// The timer's details, under the pill: its firmware, when it was last heard, and what to do when
// it's quiet; why it isn't connected, and a receiver that didn't take its setup; its clock and how
// far it has drifted, how long it has been on, the passings this race and any missing; the race's
// receivers; and for an admin, the way to the timer's setup on the Timing page.
function TimerDetails({ timer, seats, now, isAdmin }) {
  const quiet = timer.level !== "live";
  const { passings, missed } = timer;
  const drift = driftText(timer.clockDrift);
  return (
    <div role="dialog" aria-label="The timer" className="absolute top-[calc(100%+6px)] right-0 z-30 flex w-[min(440px,calc(100vw-32px))] flex-col gap-2.5 rounded-lg bg-popover p-3 text-[13px] shadow-2xl ring-1 ring-secondary">
      <h2 className="font-cond text-[17px] leading-tight font-semibold">
        {timer.name}
        {timer.firmware && <span className="ml-2 font-sans text-[13px] font-normal text-faint-foreground">firmware {timer.firmware}</span>}
      </h2>
      <div className="flex flex-col gap-0.5">
        <span className={cn(quiet && "text-destructive")}>{lastHeardText(timer, now)}</span>
        {quiet && (
          <span className="text-muted-foreground">
            If its network dropped, the timer holds its passings and sends them once it's back. If it has hung, switch it off and on: passings since it hung are lost.
          </span>
        )}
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
          {passings} passing{passings === 1 ? "" : "s"} this race, {missed ? <span className="text-destructive">{missed} missing</span> : "none missing"}.
        </span>
      </div>
      {timer.receivers.length > 0 && <Receivers receivers={timer.receivers} seats={seats} />}
      <p className="text-muted-foreground">
        Every race starts at each receiver's default threshold; change one for this race under its pilot on the Race control page.
        {isAdmin && (
          <>
            {" "}
            <Link to={`/timing#${TIMER_SETUP_ID}`} className="text-foreground underline underline-offset-2 hover:text-primary">
              The timer's setup
            </Link>
            , with each receiver's gain, default threshold and background, is on the Timing page.
          </>
        )}
      </p>
    </div>
  );
}

// The timer's pill in the race bar, on every admin page: its name and
// whether records are arriving, and its details on a click (`timer`, race control's, with the
// race's `seats` to name each receiver's pilot; `isAdmin` for the way to its setup). Esc or a
// click elsewhere closes them.
export default function TimerPill({ timer, seats, serverNow, isAdmin }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const now = useServerNow(serverNow, open || timer.level !== "live", 500);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, boxRef);
  const look = LOOKS[timer.level];
  const state = timer.level === "live" ? "live" : timer.lastHeardAtMs === null ? "not heard" : `nothing for ${secondsSince(timer.lastHeardAtMs, now)} s`;
  return (
    <div ref={boxRef} className="relative ml-auto">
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
      {open && <TimerDetails timer={timer} seats={seats} now={now} isAdmin={isAdmin} />}
    </div>
  );
}
