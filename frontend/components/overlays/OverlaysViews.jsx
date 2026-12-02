import { ViewSwitch } from "../ui/view-switch";

// The Overlays tab's views: the graphics (the launchers that build each overlay's URL), the video
// wall's slot map, and the commentary.
const VIEWS = [
  ["/overlays", "Graphics"],
  ["/overlays/video-wall", "Video wall"],
  ["/overlays/commentary", "Commentary"],
];

// The switch between the Overlays tab's views, at the top of each.
export default function OverlaysViews() {
  return <ViewSwitch label="Overlays" views={VIEWS} />;
}
