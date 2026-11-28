import { ViewSwitch } from "../ui/view-switch";

// The Overlays tab's views: the graphics (the launchers that build each overlay's URL), the video
// wall's slot map, the event's branding (its logos and overlay CSS), and the commentary.
const VIEWS = [
  ["/overlays", "Graphics"],
  ["/overlays/video-wall", "Video wall"],
  ["/overlays/branding", "Branding"],
  ["/overlays/commentary", "Commentary"],
];

// The switch between the Overlays tab's views, at the top of each.
export default function OverlaysViews() {
  return <ViewSwitch label="Overlays" views={VIEWS} />;
}
