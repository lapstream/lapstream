import { cn } from "@/lib/utils";
import { laneStatus, splitNote, ON_TRACK_TITLE } from "@/lib/raceLanes";
import { Button } from "../ui/button";
import ChannelChip from "../ChannelChip";
import SeatMenu from "../SeatMenu";

const STATUS_TONES = { muted: "text-muted-foreground", ok: "text-ok", warn: "text-warn" };

// The pilot's threshold for this race. While the race is staged or under way: lower or raise it,
// which previews on the lane, then Send gives it to the timer from that moment. Every race starts
// at the default. Once the race is over, only the values it ran at. `aboveBackground` is the
// race's levels'. A timer that sets its own has TimersOwnLevel instead.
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

// The level a pass starts at on a timer that sets its own, as it last said, with nothing to change.
function TimersOwnLevel({ lane }) {
  return (
    <div className="flex items-center gap-1.5" title="The level the signal has to rise above for a pass. The timer sets it itself, and changes it as it learns the pilot's signal.">
      <span className="text-[13px] text-faint-foreground">Threshold</span>
      <span className="font-mono text-[13px] font-semibold">{lane.thresholds.at(-1)?.value ?? "–"}</span>
      <span className="text-[13px] text-faint-foreground">auto</span>
    </div>
  );
}

// The timer slot a pilot was moved to (SeatMenu), in amber, as "TS 3", the glossary's short form, named in
// full on hover. One on their usual timer slot has nothing shown, as their status needs the room.
function MovedTimerSlot({ lane }) {
  const { movedFrom } = lane.seat;
  if (movedFrom === null) return null;
  return (
    <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 font-mono text-[13px] leading-none font-bold text-warn" title={`Timer slot ${lane.timerSlot}, moved from timer slot ${movedFrom}`}>
      TS {lane.timerSlot}
    </span>
  );
}

// The label beside a pilot's lane: their channel, place and name; where they are in the race, with any
// splits that have no time for them; and their threshold. Before the start (`movable`) the channel opens a menu, to put them on another
// (`channels`, SeatMenu's, null where they can't be) or move them to a spare timer slot (`onMove`).
// `lane` is the pilot's at the start/finish line; `timerLane` is theirs on the timer worked on (`timer`,
// lib/raceTimers.js), which the threshold is for.
export default function LaneLabel({ lane, timer, timerLane, page, editable, movable, onMove, channels, pending, onStep, onSend }) {
  const status = laneStatus(lane, page);
  const splits = splitNote(lane, page);
  const { seat } = lane;
  const { aboveBackground, automatic } = timer.levels.threshold;
  const name = seat.callsign || seat.name || `Pilot ${seat.pilotId}`;
  return (
    <div className="flex min-w-0 flex-col justify-center gap-0.5 bg-muted/40 px-2.5 py-1.5">
      <div className="flex min-w-0 items-center gap-1.5">
        {movable ? (
          <SeatMenu seat={seat} seats={page.race.seats} name={name} channels={channels} timerSlots={{ current: lane.timerSlot, spares: page.race.spares, onMove }} />
        ) : (
          <ChannelChip frequencyMhz={seat.frequencyMhz} />
        )}
        {lane.result?.position && page.toneAtMs !== null && (
          <span title={ON_TRACK_TITLE} className="rounded bg-primary px-1 py-0.5 font-mono text-[13px] leading-none font-bold text-primary-foreground">
            P{lane.result.position}
          </span>
        )}
        <span className="truncate font-cond text-[17px] leading-tight font-semibold">{name}</span>
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <MovedTimerSlot lane={lane} />
        <span className={cn("truncate text-[13px]", STATUS_TONES[status.tone])}>{status.text}</span>
        {splits && (
          <span className="min-w-0 truncate text-[13px] text-faint-foreground" title={splits.title}>
            {splits.text}
          </span>
        )}
      </div>
      {timerLane.timerSlot === null ? (
        <span className="truncate text-[13px] text-faint-foreground" title={`${timer.name} has too few timer slots in use to time them.`}>
          No timer slot on {timer.name}
        </span>
      ) : automatic ? (
        <TimersOwnLevel lane={timerLane} />
      ) : (
        <ThresholdControl lane={timerLane} aboveBackground={aboveBackground} editable={editable} pending={pending} onStep={onStep} onSend={onSend} />
      )}
    </div>
  );
}
