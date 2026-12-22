import { TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { channelListText } from "@/lib/frequencyCatalog";

// A pilot's channel by name ("R1"), with its MHz on hover, wherever pilots are listed with the
// channel they fly. Null is a pilot their group has no channel left for, which the format's checks
// flag too. `className` overrides the look, as inside a chip of the same colour.
export default function ChannelChip({ frequencyMhz, className = "" }) {
  const base = "inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[13px] leading-none font-bold";
  if (frequencyMhz === null) {
    return (
      <span className={cn(base, "bg-warn/15 text-warn", className)} title="Its group has fewer channels than pilots">
        <TriangleAlert size={12} aria-hidden="true" />
        No channel
      </span>
    );
  }
  return (
    <span className={cn(base, "bg-secondary", className)} title={`${frequencyMhz} MHz`}>
      {channelListText([frequencyMhz])}
    </span>
  );
}
