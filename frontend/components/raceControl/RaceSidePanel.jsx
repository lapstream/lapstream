import { Link } from "react-router-dom";
import { CircleAlert, CircleCheck, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { checkFocus, checkText, isLive } from "@/lib/raceChecks";
import { countable } from "@/lib/raceEdits";
import { HAND_HOW, ON_TRACK_TITLE, RESULTS_TITLE, bestText, changeText, lapMs, pilotsInOrder, resultTime } from "@/lib/raceLanes";
import { formatRaceTime, formatSpan } from "@/lib/raceTimeline";
import { timerColours } from "@/lib/raceTimers";
import { Button } from "../ui/button";
import ChannelChip from "../ChannelChip";
import Block, { SideColumn } from "./Block";

// A key's name as the panel shows it.
function Key({ children }) {
  return <span className="rounded bg-black/25 px-1.5 font-mono font-semibold whitespace-nowrap">{children}</span>;
}

// Which race this is and where else to look: the race just finalised while this one is live, or
// back to the race being run from one read back. A live race's name is the race bar's.
function RaceHeading({ page, live }) {
  const { race } = page;
  if (live) {
    return page.previous ? (
      <Link to={`/race-control?heat=${page.previous.heatId}`} className="px-0.5 text-[13px] text-link hover:underline">
        The race before: {page.previous.name}
      </Link>
    ) : null;
  }
  return (
    <div className="flex flex-col gap-1 px-0.5">
      <span className="font-cond text-[13px] font-semibold tracking-[0.08em] text-faint-foreground uppercase">{race.rulesNode?.title ?? "Race control"}</span>
      <span className="font-cond text-lg leading-tight font-semibold">
        {race.name}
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
        <span>Peak {detection.peak} on timer slot {lane.timerSlot}.</span>
        <span>Not counted: {detection.reason}.</span>
      </div>
      {edits.editable && countable(detection) && (
        <div>
          <Button size="sm" onClick={() => edits.count(lane.timerSlot, detection)}>
            {detection.status === "stopped" ? "Count it again" : lane.split ? "Count it instead" : "Count it as a lap"}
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

// Lap `lap` of `lane`'s pilot divided into its sectors (`page.sectors`, from the server), each with the colour of
// the timer it ends at. Nothing for a lap with none.
function LapSectors({ page, lane, lap }) {
  const sectors = page.sectors.find((candidate) => candidate.pilotId === lane.seat.pilotId && candidate.lap === lap);
  if (!sectors) return null;
  return (
    <dl aria-label={`Lap ${lap}'s sectors`} className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
      {sectors.seconds.map((seconds, idx) => (
        <div key={idx} className="flex items-center gap-1.5">
          <span className={cn("size-2 rounded-full", timerColours(idx === sectors.seconds.length - 1 ? 0 : idx + 1).dot)} aria-hidden="true" />
          <dt className="text-muted-foreground">Sector {idx + 1}</dt>
          <dd className="font-mono font-semibold">{seconds === null ? "–" : formatSpan(seconds * 1000)}</dd>
        </div>
      ))}
    </dl>
  );
}

// What a flag selected is, and what it took: the holeshot, a lap, or a crossing of a split timer.
function flagWords(page, lane, flagIdx) {
  const flag = lane.flags[flagIdx];
  if (lane.split) return { lap: flag.number, what: `Split ${lane.split} on lap ${flag.number}`, took: null };
  const took = formatSpan(lapMs(lane, flagIdx, page.toneAtMs));
  if (flagIdx === 0) return { lap: null, what: "The holeshot", took: `${took} after the start tone` };
  const finish = lane.finishedAtMs !== null && flagIdx === lane.flags.length - 1;
  return { lap: flagIdx, what: `Lap ${flagIdx}${finish ? ", the finish" : ""}`, took: `Lap time ${took}` };
}

// A pass that counts, selected: which lap, when, its lap time and sectors, how it was timed, and taking it
// away. Moving it is done in the layout showing (`layout`).
function SelectedFlag({ page, lane, flagIdx, at, edits, layout }) {
  const flag = lane.flags[flagIdx];
  const { what, took, lap } = flagWords(page, lane, flagIdx);
  return (
    <>
      <div className="flex flex-col gap-0.5 text-[13px]">
        <strong>
          {what} at {at(flag.atMs, flag.hand ? 2 : 3)}
        </strong>
        {took && <span>{took}</span>}
        {flag.hand ? <span className="text-hand">{HAND_HOW[flag.how]}</span> : <span>Timed by the timer: a peak of {flag.peak} on timer slot {lane.timerSlot}.</span>}
      </div>
      <LapSectors page={page} lane={lane} lap={lap} />
      {edits.editable && (
        <>
          <div>
            <Button size="sm" onClick={() => edits.remove(lane.timerSlot, flag.key)}>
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
  const lane = lanes.find((candidate) => candidate.timerSlot === selected.timerSlot);
  const flagIdx = lane?.flags.findIndex((flag) => flag.key === selected.key) ?? -1;
  const detection = lane?.detections.find((candidate) => candidate.key === selected.key);
  if (!lane || (flagIdx < 0 && !detection)) return null;
  const close = (
    <Button size="icon" aria-label="Close" title="Close" onClick={onClose}>
      <X size={15} aria-hidden="true" />
    </Button>
  );
  const at = (atMs, places) => formatRaceTime(atMs - page.toneAtMs, places);
  return (
    <Block title={`${lane.seat.callsign || lane.seat.name} · ${lane.split ? `Split ${lane.split}, ` : ""}timer slot ${lane.timerSlot}`} aside={close} className="bg-selected/10 ring-1 ring-selected/35">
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
        !isLive(check) && (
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
// whose pilot isn't known yet says where they will come from. Its name opens it, where a channel can
// be changed.
function UpNext({ upNext }) {
  if (!upNext) {
    return (
      <Block title="Next race">
        <p className="text-[13px] text-muted-foreground">Nothing after this race in the session.</p>
      </Block>
    );
  }
  return (
    <Block title="Next race" aside={<Link to={`/race-control?slot=${encodeURIComponent(upNext.slotKey)}`} className="text-[13px] text-link hover:underline">{[upNext.sessionName, upNext.name].filter(Boolean).join(", ")}</Link>}>
      {upNext.waiting && <p className="text-[13px] text-muted-foreground">Waiting on a result before it can run.</p>}
      <ul className="flex flex-col gap-1 text-[13px]">
        {upNext.seats.map((seat, i) => (
          <li key={seat.pilotId ?? `seat-${i}`} className="flex items-center gap-2">
            {seat.pilotId && <ChannelChip frequencyMhz={seat.frequencyMhz} />}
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

// Each pilot's place, laps, time and best lap: in their order on track as race control has the race
// now, and, once it is finalised, as its result. A race in no slot has none, so it stays on track.
function Places({ page, lanes }) {
  const heading = page.ranked ? { title: "Results", hint: RESULTS_TITLE } : { title: "On track", hint: ON_TRACK_TITLE };
  if (page.toneAtMs === null) {
    return (
      <Block {...heading}>
        <p className="text-[13px] text-muted-foreground">Places, laps and times show from the holeshot on, worked out as each crossing comes in.</p>
      </Block>
    );
  }
  return (
    <Block {...heading} aside={<span className="text-[13px] text-faint-foreground">* timed by hand</span>}>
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
          {pilotsInOrder(page, lanes).map((lane) => {
            const time = resultTime(lane, page);
            return (
              <tr key={lane.timerSlot}>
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

// The side panel beside the race's layout (`layout`, the timeline or the table): the race, its
// slot (`slot`, the format's blocks for it), what is selected, the checks (a click going to one
// with `onCheck`), the pilots in order, the changes and the keys. `lanes` are the start/finish timer's, and
// `timerLanes` those of the timer worked on, which the selection is in.
export default function RaceSidePanel({ page, lanes, timerLanes, live, selected, onSelect, edits, layout, onCheck, slot }) {
  const { look, change } = KEYS[layout];
  const splits = layout === "timeline" ? page.race.splits.length : 0;
  const keys = [...look, ...(splits ? [[`1 to ${splits + 1}`, "Work on another timer"]] : []), ...(edits.editable ? change : [])];
  return (
    <SideColumn>
      <RaceHeading page={page} live={live} />
      {selected && <Selected page={page} lanes={timerLanes} selected={selected} onClose={() => onSelect(null)} edits={edits} layout={layout} />}
      {slot}
      <Checks page={page} lanes={lanes} edits={edits} onCheck={onCheck} />
      <Places page={page} lanes={lanes} />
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
    </SideColumn>
  );
}
