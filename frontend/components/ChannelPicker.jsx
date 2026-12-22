import { channelListText } from "@/lib/frequencyCatalog";
import { cn } from "@/lib/utils";

// A pilot's channel as a drop-down of their group's, saying which are free and whose the others
// are: picking one that is taken swaps the two pilots. `seat` is the pilot's and `seats` the line-up's,
// each with its `pilotId` and `frequencyMhz`, and `channels` what the page can give out: the group's
// `list` in MHz, `give(pilotId, mhz)`, `pilotName` and `busy`, while a change is being saved.
export default function ChannelPicker({ seat, seats, channels }) {
  const { list, give, pilotName, busy } = channels;
  const none = seat.frequencyMhz === null;
  const label = (mhz) => {
    if (mhz === seat.frequencyMhz) return channelListText([mhz]);
    const other = seats.find((taken) => taken.pilotId && taken.frequencyMhz === mhz);
    return `${channelListText([mhz])}, ${other ? `swap with ${pilotName(other.pilotId)}` : "free"}`;
  };
  return (
    <select
      aria-label={`${pilotName(seat.pilotId)}'s channel`}
      value={seat.frequencyMhz ?? ""}
      disabled={busy}
      onChange={(event) => give(seat.pilotId, Number(event.target.value))}
      // A select is as wide as its longest option; the menu shows those whole, so the chip needn't.
      className={cn("h-[21px] w-[48px] shrink-0 rounded bg-secondary px-1 font-mono text-[13px] leading-none font-bold hover:bg-accent", none && "w-auto bg-warn/15 text-warn")}
      title={none ? "Its group has fewer channels than pilots" : `${seat.frequencyMhz} MHz. Choose another to change it before the start.`}
    >
      {none && <option value="">No channel</option>}
      {/* The one it is on may be a channel the group has just stopped using. */}
      {[...new Set([...(none ? [] : [seat.frequencyMhz]), ...list])]
        .sort((a, b) => a - b)
        .map((mhz) => (
          <option key={mhz} value={mhz}>
            {label(mhz)}
          </option>
        ))}
    </select>
  );
}
