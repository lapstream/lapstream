import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import SessionGate from "../components/auth/SessionGate.jsx";
import DashboardPage from "./pages/index.jsx";
import AllEventsPage from "./pages/all-events.jsx";
import AllFormatsPage from "./pages/all-formats.jsx";
import EventsPage from "./pages/events.jsx";
import FormatPage from "./pages/format.jsx";
import JudgePanelPage from "./pages/judge-panel.jsx";
import JudgingPage from "./pages/judging.jsx";
import JudgingSetupPage from "./pages/judging-setup.jsx";
import RaceControlPage from "./pages/race-control.jsx";
import RosterPage from "./pages/roster.jsx";
import TimingPage from "./pages/timing.jsx";
import AllTracksPage from "./pages/all-tracks.jsx";
import TrackPage from "./pages/track.jsx";
import BroadcastPage from "./pages/broadcast.jsx";
import OverlayIndexPage from "./pages/overlay-index.jsx";

// Lazy so that the overlays' stylesheet, which it imports, stays off the admin pages.
const OverlayRoutes = lazy(() => import("./OverlayRoutes.jsx"));
// Lazy for its 3D library.
const PilotViewPage = lazy(() => import("./pages/pilot-view.jsx"));

// Route table replacing Next.js's file-based Pages Router — one <Route> per former
// pages/*.js file, mapped 1:1 to keep every existing URL unchanged.
//
// The admin pages sit behind SessionGate, which asks for a sign-in first. The overlays don't;
// their table is in OverlayRoutes.jsx. Nor does what pilots see of a track.
export default function App() {
  return (
    <Routes>
      <Route element={<SessionGate />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/broadcast/:view?" element={<BroadcastPage />} />
        <Route path="/events/all" element={<AllEventsPage />} />
        <Route path="/events/:id?/:view?" element={<EventsPage />} />
        <Route path="/format/all" element={<AllFormatsPage />} />
        <Route path="/format/:layout?" element={<FormatPage />} />
        <Route path="/judge-panel" element={<JudgePanelPage />} />
        <Route path="/judging" element={<JudgingPage />} />
        <Route path="/judging/setup" element={<JudgingSetupPage />} />
        <Route path="/race-control" element={<RaceControlPage />} />
        <Route path="/roster/:view?" element={<RosterPage />} />
        <Route path="/timing" element={<TimingPage />} />
        <Route path="/track/all" element={<AllTracksPage />} />
        <Route path="/track/:view?" element={<TrackPage />} />
      </Route>
      <Route
        path="/pilot-view"
        element={
          <Suspense fallback={null}>
            <PilotViewPage />
          </Suspense>
        }
      />
      {/* The overlays' index looks out of place here, twice over, and both are on purpose (docs/design/logins.md,
          "The overlays' index"):
          - Outside SessionGate, though it is an admin-style page: whoever sets up OBS on another computer can't
            sign in as the admin there, and it only builds addresses of overlays that are open anyway.
          - Not in OverlayRoutes with the rest of /overlay/: that loads the overlays' stylesheet, which breaks the
            admin's look. */}
      <Route path="/overlay" element={<OverlayIndexPage />} />
      {/* Nothing while it loads: an overlay page is transparent in OBS until it has drawn. */}
      <Route
        path="/overlay/*"
        element={
          <Suspense fallback={null}>
            <OverlayRoutes />
          </Suspense>
        }
      />
    </Routes>
  );
}
