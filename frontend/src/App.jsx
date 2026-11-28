import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import SessionGate from "../components/auth/SessionGate.jsx";
import DashboardPage from "./pages/index.jsx";
import EventsPage from "./pages/events.jsx";
import FormatPage from "./pages/format.jsx";
import JudgePanelPage from "./pages/judge-panel.jsx";
import JudgingPage from "./pages/judging.jsx";
import JudgingSetupPage from "./pages/judging-setup.jsx";
import PilotAliasesPage from "./pages/pilot-aliases.jsx";
import PilotsPage from "./pages/pilots.jsx";
import ProgramPage from "./pages/program.jsx";
import RaceControlPage from "./pages/race-control.jsx";
import TeamsPage from "./pages/teams.jsx";
import TimingPage from "./pages/timing.jsx";
import TrackPage from "./pages/track.jsx";
import OverlaysPage from "./pages/overlays.jsx";

// Lazy so that the overlays' stylesheet, which it imports, stays off the admin pages.
const OverlayRoutes = lazy(() => import("./OverlayRoutes.jsx"));

// Route table replacing Next.js's file-based Pages Router — one <Route> per former
// pages/*.js file, mapped 1:1 to keep every existing URL unchanged.
//
// The admin pages sit behind SessionGate, which asks for a sign-in first. The overlays don't;
// their table is in OverlayRoutes.jsx.
export default function App() {
  return (
    <Routes>
      <Route element={<SessionGate />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/events" element={<EventsPage />} />
        <Route path="/events/:id/track" element={<TrackPage />} />
        <Route path="/format/program" element={<ProgramPage />} />
        <Route path="/format/:layout?" element={<FormatPage />} />
        <Route path="/judge-panel" element={<JudgePanelPage />} />
        <Route path="/judging" element={<JudgingPage />} />
        <Route path="/judging/setup" element={<JudgingSetupPage />} />
        <Route path="/overlays/:view?" element={<OverlaysPage />} />
        <Route path="/pilot-aliases" element={<PilotAliasesPage />} />
        <Route path="/pilots" element={<PilotsPage />} />
        <Route path="/race-control" element={<RaceControlPage />} />
        <Route path="/teams" element={<TeamsPage />} />
        <Route path="/timing" element={<TimingPage />} />
      </Route>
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
