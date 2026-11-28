import { Link } from "react-router-dom";
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { checkFocus, checkText } from "@/lib/raceChecks";
import { countable } from "@/lib/raceEdits";
import { HAND_HOW, bestText, changeText, lapMs, resultTime } from "@/lib/raceLanes";
import { formatRaceTime, formatSpan } from "@/lib/raceTimeline";
import { Button } from "../ui/button";
import ChannelChip from "../ChannelChip";

// A key's name as the panel shows it.
function Key({ children }) {
  return <span className="rounded bg-black/25 px-1.5 font-mono font-semibold whitespace-nowrap">{children}</span>;
}

// One block of the side panel, with its heading and, on the right, anything beside it.
function Block({ title, aside, className, children }) {
  return (
    <section className={cn("flex flex-col gap-2 rounded-md bg-muted p-2.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-cond text-[15px] font-semibold tracking-[0.06em] uppercase">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

// Which race this is and where else to look: the race just finalised while this one is live, or
// back to the race being run from one read back. A live race's name is the race bar's.
function RaceHeading({ page, live }) {
  const { race } = page;
  if (live) {
    return page.previous ? (
      <Link to={`/race-control?heat=${page.previous.heatId}`} className="px-0.5 text-[13px] text-link hover:underline">
        The race before: {page.previous.label}
      </Link>
    ) : null;
  }
  return (
    <div className="flex flex-col gap-1 px-0.5">
      <span className="font-cond text-[13px] font-semibold tracking-[0.08em] text-faint-foreground uppercase">{race.rulesNode?.title ?? "Race control"}</span>
      <span className="font-cond text-lg leading-tight font-semibold">
        {race.label}
        <span className="ml-2 rounded bg-done px-1.5 py-0.5 align-middle font-sans text-[13px] font-normal text-done-foreground">{page.finalised ? "Finalised" : "Ended"}</span>
      </span>
      <Link to="/race-control" className="text-[13px] text-link hover:underline">
        Back to the race being run
      </Link>
    </div>
  );
}

// A detection that doesn't count, selected: when, its peak, why, and counting it.
function SelectedDetection({ lane, detection, at, edits }) {
  return (
    <>
      <div className="flex flex-col gap-0.5 text-[13px]">
        <strong>A detection at {at(detection.atMs, 3)}</strong>
        <span>Peak {detection.peak} on receiver {lane.receiver}.</span>
        <span>Not counted: {detection.reason}.</span>
      </div>
      {edits.editable && countable(detection) && (
        <div>
          <Button size="sm" onClick={() => edits.count(lane.receiver, detection)}>
            {detection.status === "stopped" ? "Count it again" : "Count it as a lap"}
          </Button>
        </div>
      )}
    </>
  );
}

// How to move a lap selected in each layout.
const MOVE_HINTS = {
  timeline: "Move it by dragging its flag, or nudge it with the arrow keys.",
  table: "Move it by typing a new time into its cell.",
};

// A pass that counts, selected: which lap, when, its lap time, how it was timed, and taking it
// away. Moving it is done in the layout showing (`layout`).
function SelectedFlag({ page, lane, flagIdx, at, edits, layout }) {
  const flag = lane.flags[flagIdx];
  const finish = lane.finishedAtMs !== null && flagIdx === lane.flags.length - 1;
  const what = flagIdx === 0 ? "The holeshot" : `Lap ${flagIdx}${finish ? ", the finish" : ""}`;
  const took = formatSpan(lapMs(lane, flagIdx, page.toneAtMs));
  return (
    <>
      <div className="flex flex-col gap-0.5 text-[13px]">
        <strong>
          {what} at {at(flag.atMs, flag.hand ? 2 : 3)}
        </strong>
        <span>{flagIdx === 0 ? `${took} after the start tone` : `Lap time ${took}`}</span>
        {flag.hand ? <span className="text-hand">{HAND_HOW[flag.how]}</span> : <span>Timed by the timer: a peak of {flag.peak} on receiver {lane.receiver}.</span>}
      </div>
      {edits.editable && (
        <>
          <div>
            <Button size="sm" onClick={() => edits.remove(lane.receiver, flag.key)}>
              {flag.hand ? "Remove it" : "Don't count it"} <Key>Del</Key>
            </Button>
          </div>
          <p className="text-[13px] text-muted-foreground">{MOVE_HINTS[layout]}</p>
        </>
      )}
    </>
  );
}

// What is selected, a pass that counts or a detection that doesn't, in a block of its own at the
// top of the panel.
function Selected({ page, lanes, selected, onClose, edits, layout }) {
  const lane = lanes.find((candidate) => candidate.receiver === selected.receiver);
  const flagIdx = lane?.flags.findIndex((flag) => flag.key === selected.key) ?? -1;
  const detection = lane?.detections.find((candidate) => candidate.key === selected.key);
  if (!lane || (flagIdx < 0 && !detection)) return null;
  const close = (
    <button type="button" className="text-[13px] text-muted-foreground hover:text-foreground" onClick={onClose}>
      Close
    </button>
  );
  const at = (atMs, places) => formatRaceTime(atMs - page.toneAtMs, places);
  return (
    <Block title={`${lane.seat.callsign || lane.seat.name} · receiver ${lane.receiver}`} aside={close} className="bg-selected/10 ring-1 ring-selected/35">
      {detection ? (
        <SelectedDetection lane={lane} detection={detection} at={at} edits={edits} />
      ) : (
        <SelectedFlag page={page} lane={lane} flagIdx={flagIdx} at={at} edits={edits} layout={layout} />
      )}
    </Block>
  );
}

// A check's level as an icon: red for bad, amber for warn, and a tick once marked fine.
function CheckIcon({ check }) {
  if (check.fine) return <CircleCheck size={16} className="mt-px shrink-0 text-ok" aria-label="Marked fine" />;
  if (check.level === "bad") return <CircleAlert size={16} className="mt-px shrink-0 text-destructive" aria-label="Needs a look" />;
  return <TriangleAlert size={16} className="mt-px shrink-0 text-warn" aria-label="Worth a look" />;
}

// One check: what it found, a click going to it (`onGo`) where it has somewhere to go, and, while
// the race can be changed, marking it fine; once marked, who did.
function CheckRow({ check, text, onGo, edits }) {
  const words = (
    <>
      <CheckIcon check={check} />
      <span className={cn(check.fine && "text-muted-foreground")}>{text}</span>
    </>
  );
  return (
    <li className="flex flex-col gap-1">
      {onGo ? (
        <button type="button" className="flex w-full items-start gap-2 rounded-md px-1 py-1 text-left hover:bg-accent" onClick={onGo}>
          {words}
        </button>
      ) : (
        <div className="flex items-start gap-2 px-1 py-1">{words}</div>
      )}
      {check.fine ? (
        <span className="pl-7 text-faint-foreground">Marked fine{check.fine.by ? ` by ${check.fine.by}` : ""}</span>
      ) : (
        edits.editable &&
        check.kind !== "not-seen" && (
          <div className="pl-7">
            <Button size="sm" onClick={() => edits.markFine(check.key)} title="It has been looked at and is right: the race bar stops counting it">
              Mark as fine
            </Button>
          </div>
        )
      )}
    </li>
  );
}

// What needs a look (server/services/timing/raceChecks.js), worst first, each going to its lap on
// a click (`onCheck`); before the start, whether every pilot is seen on their channel.
function Checks({ page, lanes, edits, onCheck }) {
  const seatOf = (pilotId) => page.race.seats.find((seat) => seat.pilotId === pilotId);
  if (!page.checks.length) {
    const before = page.toneAtMs === null;
    const allClear = before ? (page.allSeen ? "Every pilot is seen on their channel." : "Nothing to look at yet.") : "Nothing looks out of place.";
    return (
      <Block title="Checks">
        <div className="flex items-start gap-2 px-1 text-[13px]">
          <CircleCheck size={16} className="mt-px shrink-0 text-ok" aria-hidden="true" />
          {allClear}
        </div>
      </Block>
    );
  }
  return (
    <Block title="Checks">
      <ul className="flex flex-col gap-1 text-[13px]">
        {page.checks.map((check) => (
          <CheckRow
            key={check.key}
            check={check}
            text={checkText(check, seatOf(check.pilotId), page.toneAtMs)}
            onGo={checkFocus(check, lanes, page.toneAtMs) ? () => onCheck(check) : null}
            edits={edits}
          />
        ))}
      </ul>
    </Block>
  );
}

// The race after this one, each pilot with their channel, for the pilots who come to ask. A seat
// whose pilot isn't known yet says where they will come from.
function UpNext({ upNext }) {
  if (!upNext) {
    return (
      <Block title="Next race">
        <p className="text-[13px] text-muted-foreground">Nothing after this race in the session.</p>
      </Block>
    );
  }
  return (
    <Block title="Next race" aside={<span className="text-[13px] text-muted-foreground">{upNext.label}</span>}>
      {upNext.waiting && <p className="text-[13px] text-muted-foreground">Waiting on a result before it can run.</p>}
      <ul className="flex flex-col gap-1 text-[13px]">
        {upNext.seats.map((seat, i) => (
          <li key={seat.pilotId ?? `seat-${i}`} className="flex items-center gap-2">
            <ChannelChip frequencyMhz={seat.frequencyMhz} />
            {seat.pilotId ? (
              <span>{seat.callsign || seat.name || `Pilot ${seat.pilotId}`}</span>
            ) : (
              <span className="font-mono text-faint-foreground">{seat.label || "To be decided"}</span>
            )}
          </li>
        ))}
      </ul>
    </Block>
  );
}

// Each pilot's place, laps, time and best lap as race control has the race now.
function Results({ page, lanes }) {
  if (page.toneAtMs === null) {
    return (
      <Block title="Results">
        <p className="text-[13px] text-muted-foreground">Places, laps and times show from the holeshot on, worked out as each crossing comes in.</p>
      </Block>
    );
  }
  const rows = [...lanes].sort((a, b) => (a.result?.position ?? 99) - (b.result?.position ?? 99));
  return (
    <Block title="Results" aside={<span className="text-[13px] text-faint-foreground">* timed by hand</span>}>
      <table className="w-full text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-faint-foreground">
            <th className="py-0.5 pr-1.5 font-normal">#</th>
            <th className="py-0.5 pr-1.5 font-normal">Pilot</th>
            <th className="py-0.5 pr-1.5 text-right font-normal">Laps</th>
            <th className="py-0.5 pr-1.5 text-right font-normal">Time</th>
            <th className="py-0.5 text-right font-normal">Best</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((lane) => {
            const time = resultTime(lane, page);
            return (
              <tr key={lane.receiver}>
                <td className="py-1 pr-1.5 font-mono">{lane.result?.position ?? "–"}</td>
                <td className="py-1 pr-1.5">{lane.seat.callsign || lane.seat.name}</td>
                <td className="py-1 pr-1.5 text-right font-mono">{lane.result?.scoredLaps ?? 0}</td>
                <td className={cn("py-1 pr-1.5 text-right font-mono", time.short && "text-warn")}>
                  {time.text}
                  {time.hand && <span className="text-hand">*</span>}
                </td>
                <td className="py-1 text-right font-mono">{bestText(lane)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Block>
  );
}

// The race director's changes to this race, newest first, with who made them, and undo: the
// change it takes back next marked, as Ctrl+Z shows nothing first.
function Changes({ page, edits }) {
  const undo = edits.canUndo && (
    <Button size="sm" onClick={edits.undo} title={edits.undoTitle}>
      Undo <Key>Ctrl+Z</Key>
    </Button>
  );
  return (
    <Block title="Changes" aside={undo}>
      {page.changes.length ? (
        <ul className="flex flex-col gap-1 text-[13px]">
          {[...page.changes].reverse().map((change, idx) => (
            <li key={page.changes.length - idx} className="flex gap-2">
              <span className="font-mono whitespace-nowrap text-faint-foreground">{formatRaceTime(change.atMs - page.toneAtMs, 0)}</span>
              <span>
                {changeText(change, page)}
                {change.by && <span className="text-faint-foreground"> · {change.by}</span>}
                {edits.canUndo && change === edits.nextUndo && <span className="text-faint-foreground"> ← Undo</span>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-muted-foreground">None yet. A change never alters what the timer recorded, only what counts, so each can be undone.</p>
      )}
    </Block>
  );
}

// The keys in each layout: those that only look, and those for changing the race, once it can be.
const KEYS = {
  timeline: {
    look: [
      ["Space", "Start the race, from any page"],
      ["F", "Fit the race"],
      ["Ctrl+scroll", "Zoom"],
      ["Shift+scroll", "Move along"],
      ["Esc", "Clear the selection"],
    ],
    change: [
      ["Del", "Take the selected lap away"],
      ["Ctrl+Z", "Undo"],
      ["A", "Add a lap, then click where"],
      ["Double-click", "Add a lap there"],
      ["N", "Snapping on or off"],
      ["← →", "Nudge the selected lap 0.05 s"],
    ],
  },
  table: {
    look: [
      ["Space", "Start the race, from any page"],
      ["← ↑ → ↓", "Move between cells"],
      ["Esc", "Clear the selection, or cancel typing"],
    ],
    change: [
      ["Enter", "Change the time, or just type it"],
      ["Double-click", "Change the time"],
      ["Tab", "Save it and move right"],
      ["Ins", "Insert a lap before it"],
      ["Del", "Take the selected lap away"],
      ["Ctrl+Z", "Undo"],
    ],
  },
};

// The side panel beside the race's layout (`layout`, the timeline or the table): the race, what
// is selected, the checks (a click going to one with `onCheck`), the results, the changes and the
// keys. It stays in view as the page scrolls on a wide screen.
export default function RaceSidePanel({ page, lanes, live, selected, onSelect, edits, layout, onCheck }) {
  const { look, change } = KEYS[layout];
  const keys = edits.editable ? [...look, ...change] : look;
  return (
    <aside aria-label="The race's details" className="flex flex-col gap-3 rounded-lg bg-card p-3 min-[1020px]:sticky min-[1020px]:top-2 min-[1020px]:max-h-[calc(100vh-16px)] min-[1020px]:overflow-auto">
      <RaceHeading page={page} live={live} />
      {selected && <Selected page={page} lanes={lanes} selected={selected} onClose={() => onSelect(null)} edits={edits} layout={layout} />}
      <Checks page={page} lanes={lanes} edits={edits} onCheck={onCheck} />
      <Results page={page} lanes={lanes} />
      {live && <UpNext upNext={page.upNext} />}
      <Changes page={page} edits={edits} />
      <Block title="Keys">
        <div className="grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-2.5 gap-y-1 text-[13px]">
          {keys.map(([key, what]) => (
            <span key={key} className="contents">
              <Key>{key}</Key>
              <span className="text-muted-foreground">{what}</span>
            </span>
          ))}
        </div>
      </Block>
    </aside>
  );
}
