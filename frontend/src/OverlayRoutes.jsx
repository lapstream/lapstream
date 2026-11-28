import { Routes, Route } from "react-router-dom";
// Imported here, not in main.jsx: App loads this module lazily, so the broadcast stylesheet
// reaches only the overlay pages. On the admin's its element defaults overrode Tailwind's
// utilities (its `* { border-width: 0 }` beat every `border` class).
import "../styles/overlays.css";
import NormalizedOverlay from "./pages/overlay/normalized.jsx";
import OverlayGalleryPage from "./pages/overlay/gallery.jsx";
import PilotGrid4Overlay from "./pages/overlay/pilot-grid-4.jsx";
import PilotGrid6Overlay from "./pages/overlay/pilot-grid-6.jsx";
import QuadOverlay from "./pages/overlay/quad.jsx";
import SoloOverlay from "./pages/overlay/solo.jsx";

// The overlay pages, under /overlay/. They need no sign-in: OBS and spectators open them.
export default function OverlayRoutes() {
  return (
    <Routes>
      <Route path="_gallery" element={<OverlayGalleryPage />} />
      <Route path="normalized" element={<NormalizedOverlay />} />
      {/* Two pilot-grid scenes, named for the count of tiles because that IS their
          geometry -- different cell sizes, different leftover canvas, different video
          transform in the OBS scene behind them. */}
      <Route path="pilot-grid-6" element={<PilotGrid6Overlay />} />
      <Route path="pilot-grid-4" element={<PilotGrid4Overlay />} />
      <Route path="quad" element={<QuadOverlay />} />
      <Route path="solo/:name" element={<SoloOverlay />} />
    </Routes>
  );
}
