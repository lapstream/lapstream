import { cn } from "@/lib/utils";
import { whoIs } from "@/lib/raceChecks";
import { laneStatus, splitNote, ON_TRACK_TITLE } from "@/lib/raceLanes";
import ChannelChip from "../ChannelChip";
import SeatMenu from "../SeatMenu";

const STATUS_TONES = { muted: "text-muted-foreground", ok: "text-ok", warn: "text-warn" };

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
// splits that have no time for them, and their threshold (`thresholdMenu`, ThresholdMenu). Before the start
// (`movable`) the channel opens a menu, to put them on another (`channels`, SeatMenu's, null where they
// can't be) or move them to a spare timer slot (`onMove`).
// `lane` is the pilot's at the start/finish line, and `timer` the timer worked on (lib/raceTimers.js), on which they may have
// no timer slot (`untimed`), and so no threshold.
export default function LaneLabel({ lane, timer, untimed, page, movable, onMove, channels, thresholdMenu }) {
  const status = laneStatus(lane, page);
  const splits = splitNote(lane, page);
  const { seat } = lane;
  const name = whoIs(seat);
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
        {!untimed && thresholdMenu}
      </div>
      {untimed && (
        <span className="truncate text-[13px] text-faint-foreground" title={`${timer.name} has too few timer slots in use to time them.`}>
          No timer slot on {timer.name}
        </span>
      )}
    </div>
  );
}
