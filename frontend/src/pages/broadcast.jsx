import { ToastProvider } from "../../components/Toast";
import TabbedPage from "../../components/TabbedPage";
import CommentaryPanel from "../../components/broadcast/CommentaryPanel";
import GraphicsPanel from "../../components/broadcast/GraphicsPanel";
import OverlayIndexLink from "../../components/broadcast/OverlayIndexLink";
import VideoSlotsPanel from "../../components/broadcast/VideoSlotsPanel";

// The Broadcast page, what goes out to the audience: pick an overlay, configure it, copy its URL
// into an OBS browser source (Graphics); the video wall's slot map; and the commentary and its
// voice. The event's branding is on the Events page.

// The launchers, under the way to them from another computer. That line is here and not in GraphicsPanel, as the
// overlays' index shows the same launchers and is where it leads.
function GraphicsView() {
  return (
    <>
      <OverlayIndexLink />
      <GraphicsPanel />
    </>
  );
}

// The page's views: the graphics (the launchers that build each overlay's URL) at /broadcast, the
// video wall's slot map, and the commentary.
const VIEWS = [
  ["", "Graphics", GraphicsView],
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
