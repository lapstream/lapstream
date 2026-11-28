import { useState } from "react";
import { pilotDisplayName } from "@/lib/pilotName";
import { serverOrigin } from "@/lib/serverOrigin";
import { cn } from "@/lib/utils";

// A name's initials: the first letter of each of its first two words ("NINE_LIVES" NL, "Pilot 24"
// P2), or a one-word name's first two ("KPV" KP).
function initialsOf(name) {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "").slice(0, 2);
  return letters.toUpperCase() || "?";
}

// A pilot's headshot in a circle on their team colour, for the Dashboard; their initials where
// there is no headshot. `pilot` is an identity from the feed (a board row, a line-up's pilot or the
// roster): `headshotId` when it has one, else its `pilotId` or `id`. The overlays have their own
// (OverlayMedia.jsx), styled by the overlays' stylesheet, which the admin pages don't load.
export default function PilotAvatar({ pilot, size = 32, className = "" }) {
  const [failed, setFailed] = useState(false);
  const id = pilot.headshotId ?? pilot.pilotId ?? pilot.id;
  const name = pilotDisplayName(pilot, "nickname");
  const initials = initialsOf(name);
  return (
    <span
      className={cn("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full text-[13px] font-semibold text-foreground ring-2 ring-card", className)}
      style={{ width: size, height: size, backgroundColor: pilot.teamColor || pilot.color || "var(--accent)" }}
      title={name}
    >
      {initials}
      {id && !failed && (
        <img src={`${serverOrigin()}/media/headshot?id=${id}`} alt="" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
      )}
    </span>
  );
}

// The first `shown` of `pilots` as overlapping avatars, and how many more there are.
export function AvatarStack({ pilots, shown = 6, size = 30 }) {
  if (!pilots?.length) return null;
  const more = pilots.length - shown;
  return (
    <div className="flex items-center">
      {pilots.slice(0, shown).map((pilot, idx) => (
        <PilotAvatar key={pilot.pilotId ?? pilot.id} pilot={pilot} size={size} className={idx ? "-ml-2" : ""} />
      ))}
      {more > 0 && (
        <span className="-ml-2 inline-grid shrink-0 place-items-center rounded-full bg-secondary px-2 text-[13px] text-muted-foreground ring-2 ring-card" style={{ height: size, minWidth: size }}>
          +{more}
        </span>
      )}
    </div>
  );
}
