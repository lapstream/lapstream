import { useEffect, useRef } from "react";
import { openTrackViewer } from "../../viewer/trackViewer";

// What a pilot sees when they open a track's link, which goes to the website (docs/design/track-page.md, 16). Here too,
// so that whoever shares it can look at it first with no internet, and with no sign-in, as a pilot has none.
export default function PilotViewPage() {
  const root = useRef(null);
  useEffect(() => openTrackViewer(root.current), []);
  return <main ref={root} />;
}
