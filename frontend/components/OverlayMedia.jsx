// Shared media elements for the overlays: a pilot headshot and a team logo.
//
// Both are avatars -- a circle, a background colour, an image clipped to it -- and both
// render the SAME `.overlay-avatar` primitive, which is the point of the file. Four widgets
// show a headshot and three show a logo; before this they each assembled one out of
// whatever was to hand, which is how the timing tower ended up with a hairline border the
// leaderboard did not have and the pilot grid ended up showing a browser broken-image
// icon.
//
// These previously carried Tailwind utility classes (`rounded-full`, `w-full h-full
// object-cover`). That was a real coupling and not just untidy: Tailwind is the ADMIN
// side's design system, loaded from globals.css, so a change made for a settings page
// could silently restyle a live broadcast graphic. Overlay components use overlay
// classes.
import { useState } from "react";

// Both are at or under `--overlay-avatar-maximum-size` in styles/overlays/tokens.css, which is the
// real cap: `.overlay-avatar` clamps to it whatever a caller asks for. These are the sizes
// widgets actually want, not the limit.
export const HEADSHOT_SIZE = 42;
export const LOGO_IMG_SIZE = 40;

// Shown when a pilot has no headshot on file, or when the one on file fails to load.
// Transparent, so the team colour behind it shows through -- see the note on `.overlay-avatar`.
const PILOT_PLACEHOLDER = "/assets/pilot-placeholder.svg";

export function HeadshotAvatar({
  mediaBase = "",
  pilotId,
  headshotId,
  name,
  teamColor,
  size = HEADSHOT_SIZE,
  className = "",
}) {
  const resolvedId = headshotId ?? pilotId;
  const [failed, setFailed] = useState(false);

  // A pilot with no id at all still gets an avatar. Returning nothing used to collapse
  // the column and shift every row's layout, so a field where half the pilots had photos
  // rendered as a ragged edge rather than a list.
  const src =
    resolvedId && !failed ? `${mediaBase}/media/headshot?id=${resolvedId}` : PILOT_PLACEHOLDER;

  return (
    <div
      className={`overlay-avatar ${className}`.trim()}
      style={{
        "--overlay-avatar-size": `${size}px`,
        // Undefined rather than a hard-coded grey, so the primitive's own fallback
        // applies and the colour is chosen in one place.
        "--overlay-avatar-background": teamColor || undefined,
      }}
    >
      <img
        // Keyed on the id so a row reused for a different pilot retries their photo
        // instead of inheriting the previous pilot's failure.
        key={resolvedId || "placeholder"}
        src={src}
        alt={name ? `${name} headshot` : "Pilot headshot"}
        onError={() => setFailed(true)}
      />
    </div>
  );
}

export function TeamLogoAvatar({
  mediaBase = "",
  teamId,
  teamName,
  size = LOGO_IMG_SIZE,
  className = "",
}) {
  const [failed, setFailed] = useState(false);

  // No team, or a logo that will not load: hold the space rather than collapsing it, for
  // the same reason the headshot does.
  if (!teamId || failed) {
    return (
      <div
        className={`overlay-avatar overlay-avatar--logo ${className}`.trim()}
        style={{ "--overlay-avatar-size": `${size}px` }}
      />
    );
  }

  return (
    <div
      className={`overlay-avatar overlay-avatar--logo ${className}`.trim()}
      style={{ "--overlay-avatar-size": `${size}px` }}
    >
      <img
        key={teamId}
        src={`${mediaBase}/media/teamLogo?id=${teamId}`}
        alt={teamName || "Team logo"}
        onError={() => setFailed(true)}
      />
    </div>
  );
}
