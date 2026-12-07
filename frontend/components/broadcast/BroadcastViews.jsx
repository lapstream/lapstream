import { ViewSwitch } from "../ui/view-switch";

// The Broadcast tab's views: the graphics (the launchers that build each overlay's URL), the video
// wall's slot map, and the commentary.
const VIEWS = [
  ["/broadcast", "Graphics"],
  ["/broadcast/video-wall", "Video wall"],
  ["/broadcast/commentary", "Commentary"],
];

// The switch between the Broadcast tab's views, heading the surface they share.
export default function BroadcastViews() {
  return <ViewSwitch look="attached" label="Broadcast" views={VIEWS} />;
}
