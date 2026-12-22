import { cn } from "@/lib/utils";
import { laneStatus, ON_TRACK_TITLE } from "@/lib/raceLanes";
import { Button } from "../ui/button";
import ChannelChip from "../ChannelChip";
import ChannelPicker from "../ChannelPicker";

const STATUS_TONES = { muted: "text-muted-foreground", ok: "text-ok", warn: "text-warn" };

// The pilot's threshold for this race. While the race is staged or under way: lower or raise it,
// which previews on the lane, then Send gives it to the timer from that moment. Every race starts
// at the default. Once the race is over, only the values it ran at. `aboveBackground` is the
// race's levels'.
function ThresholdControl({ lane, aboveBackground, editable, pending, onStep, onSend }) {
  const values = lane.thresholds.map((entry) => entry.value).filter((value, idx, all) => value !== all[idx - 1]);
  const current = lane.thresholds.at(-1)?.value ?? null;
  const name = lane.seat.callsign || lane.seat.name;
  // A LapRF's threshold is a height above the background; FPVGate's `enter` a level of its own.
  const means = aboveBackground ? "A height above the timer slot's background." : "The level the signal has to rise above for a pass.";
  const word = (
    <span className="text-[13px] text-faint-foreground" title={`${means} Every race starts at the default.`}>
      Threshold
    </span>
  );
  if (!editable) {
    return (
      <div className="flex items-center gap-1.5">
        {word}
        <span className="font-mono text-[13px] font-semibold">{values.join(" → ") || "–"}</span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1">
      {pending === null ? (
        word
      ) : (
        <Button size="sm" tone="primary" onClick={onSend} title={`Send ${pending} to the timer for timer slot ${lane.timerSlot}`}>
          Send
        </Button>
      )}
      <Button size="sm" className="w-7 px-0" aria-label={`Lower ${name}'s threshold`} onClick={() => onStep(-1)}>
        −
      </Button>
      <span className={cn("min-w-[38px] text-center font-mono text-[13px] font-semibold", pending !== null && "text-selected")}>{pending ?? current}</span>
      <Button size="sm" className="w-7 px-0" aria-label={`Raise ${name}'s threshold`} onClick={() => onStep(1)}>
        +
      </Button>
    </div>
  );
}

// The timer slot the pilot is on. Before the start (`movable`), a drop-down of the race's `spares`:
// picking one moves the pilot onto it (`onMove(timerSlot)`), off a timer slot giving trouble.
// Otherwise it is shown only for a pilot who has been moved, as their status needs the room. The chip
// says "TS 3", the glossary's short form, and its title names it in full: "Timer slot 3" would leave
// no room for the status beside it.
function TimerSlotControl({ lane, movable, spares, onMove }) {
  const chip = "rounded bg-secondary px-1.5 py-0.5 font-mono text-[13px] leading-none font-bold";
  const { movedFrom } = lane.seat;
  const moved = movedFrom === null ? "" : `, moved from timer slot ${movedFrom}`;
  if (!movable) {
    if (!moved) return null;
    return (
      <span className={cn(chip, "text-warn")} title={`Timer slot ${lane.timerSlot}${moved}`}>
        TS {lane.timerSlot}
      </span>
    );
  }
  const name = lane.seat.callsign || lane.seat.name;
  return (
    <select
      aria-label={`${name}'s timer slot`}
      value={lane.timerSlot}
      onChange={(event) => onMove(Number(event.target.value))}
      // A select is as wide as its longest option; the menu shows those whole, so the chip needn't.
      className={cn(chip, "h-[21px] w-[62px] shrink-0 py-0 hover:bg-accent", moved && "text-warn")}
      title={`Timer slot ${lane.timerSlot}${moved}. If it is giving trouble, choose a spare before the start.`}
    >
      <option value={lane.timerSlot}>TS {lane.timerSlot}</option>
      {spares.length ? (
        spares.map((timerSlot) => (
          <option key={timerSlot} value={timerSlot}>
            Move to timer slot {timerSlot}
          </option>
        ))
      ) : (
        <option disabled>No spare timer slot</option>
      )}
    </select>
  );
}

// The label beside a pilot's lane: their channel, place and name; their timer slot and where they
// are in the race; and their threshold. Before the start (`movable`) they can be moved to one of the
// race's spare timer slots (`onMove`), and put on another channel (`channels`, ChannelPicker's, null
// where they can't be).
export default function LaneLabel({ lane, page, editable, movable, onMove, channels, pending, onStep, onSend }) {
  const status = laneStatus(lane, page);
  const { seat } = lane;
  return (
    <div className="flex min-w-0 flex-col justify-center gap-0.5 bg-muted/40 px-2.5 py-1.5">
      <div className="flex min-w-0 items-center gap-1.5">
        {movable && channels ? <ChannelPicker seat={seat} seats={page.race.seats} channels={channels} /> : <ChannelChip frequencyMhz={seat.frequencyMhz} />}
        {lane.result?.position && page.toneAtMs !== null && (
          <span title={ON_TRACK_TITLE} className="rounded bg-primary px-1 py-0.5 font-mono text-[13px] leading-none font-bold text-primary-foreground">
            P{lane.result.position}
          </span>
        )}
        <span className="truncate font-cond text-[17px] leading-tight font-semibold">{seat.callsign || seat.name || `Pilot ${seat.pilotId}`}</span>
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <TimerSlotControl lane={lane} movable={movable} spares={page.race.spares} onMove={onMove} />
        <span className={cn("truncate text-[13px]", STATUS_TONES[status.tone])}>{status.text}</span>
      </div>
      <ThresholdControl lane={lane} aboveBackground={page.race.levels.threshold.aboveBackground} editable={editable} pending={pending} onStep={onStep} onSend={onSend} />
    </div>
  );
}
