import { ToastProvider } from "../../components/Toast";
import TabbedPage from "../../components/TabbedPage";
import CommentaryPanel from "../../components/broadcast/CommentaryPanel";
import GraphicsPanel from "../../components/broadcast/GraphicsPanel";
import VideoSlotsPanel from "../../components/broadcast/VideoSlotsPanel";

// The Broadcast page, what goes out to the audience: pick an overlay, configure it, copy its URL
// into an OBS browser source (Graphics); the video wall's slot map; and the commentary and its
// voice. The event's branding is on the Events page.

// The page's views: the graphics (the launchers that build each overlay's URL) at /broadcast, the
// video wall's slot map, and the commentary.
const VIEWS = [
  ["", "Graphics", GraphicsPanel],
  ["video-wall", "Video wall", VideoSlotsPanel],
  ["commentary", "Commentary", CommentaryPanel],
];

// Wrap in the toast provider so copy and save feedback works.
function BroadcastPageWithToast() {
  return (
    <ToastProvider>
      <TabbedPage active="broadcast" label="Broadcast" base="/broadcast" views={VIEWS} />
    </ToastProvider>
  );
}

export default BroadcastPageWithToast;
