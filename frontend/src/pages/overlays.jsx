import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { Card, CardContent } from "../../components/ui/card";
import { ExperimentalTag } from "../../components/ui/experimental-tag";
import { ToastProvider } from "../../components/Toast";
import AdminLayout from "../../components/AdminLayout";
import { api } from "@/lib/api";
import CommentaryPanel from "../../components/overlays/CommentaryPanel";
import OverlayCssOverride from "../../components/overlays/OverlayCssOverride";
import ThemeValuesPanel from "../../components/overlays/ThemeValuesPanel";
import EventLogosPanel from "../../components/overlays/EventLogosPanel";
import VideoSlotsPanel from "../../components/overlays/VideoSlotsPanel";
import OverlaysViews from "../../components/overlays/OverlaysViews";
import BattleConfigurator from "../../components/overlays/configurators/BattleConfigurator";
import BracketConfigurator from "../../components/overlays/configurators/BracketConfigurator";
import CommentaryTickerConfigurator from "../../components/overlays/configurators/CommentaryTickerConfigurator";
import {
  FastestLapConfigurator,
  FastestLapsConfigurator,
  SectorRecordsConfigurator,
} from "../../components/overlays/configurators/FastestLapConfigurators";
import FormChartConfigurator from "../../components/overlays/configurators/FormChartConfigurator";
import GapGraphConfigurator from "../../components/overlays/configurators/GapGraphConfigurator";
import LeaderboardConfigurator from "../../components/overlays/configurators/LeaderboardConfigurator";
import {
  HeatLineupConfigurator,
  NextHeatLineupConfigurator,
} from "../../components/overlays/configurators/LineupConfigurators";
import PaceCardsConfigurator from "../../components/overlays/configurators/PaceCardsConfigurator";
import PaceSpreadConfigurator from "../../components/overlays/configurators/PaceSpreadConfigurator";
import PenaltiesConfigurator from "../../components/overlays/configurators/PenaltiesConfigurator";
import {
  PilotGrid4Configurator,
  PilotGrid6Configurator,
} from "../../components/overlays/configurators/PilotGridConfigurators";
import QuadConfigurator from "../../components/overlays/configurators/QuadConfigurator";
import RaceProgressConfigurator from "../../components/overlays/configurators/RaceProgressConfigurator";
import RaceRecapConfigurator from "../../components/overlays/configurators/RaceRecapConfigurator";
import RaceStatusConfigurator from "../../components/overlays/configurators/RaceStatusConfigurator";
import SessionTitleConfigurator from "../../components/overlays/configurators/SessionTitleConfigurator";
import {
  TeamStandingsCardConfigurator,
  TeamStandingsConfigurator,
} from "../../components/overlays/configurators/TeamStandingsConfigurators";
import TimingTowerConfigurator from "../../components/overlays/configurators/TimingTowerConfigurator";
import TrackLanesConfigurator from "../../components/overlays/configurators/TrackLanesConfigurator";
import TrackMapConfigurator from "../../components/overlays/configurators/TrackMapConfigurator";

// Overlay control page: pick an overlay, configure it, copy its URL into an OBS browser
// source. Below them, the rest of what goes out to the audience: the commentary and its voice,
// and the active event's overlay CSS override.
//
// Overlay options deliberately live in component state and are NOT persisted: the URL is
// the artifact. Once it is pasted into OBS that scene owns those settings, so a page
// remembering a different set would mislead rather than help. The one exception is the
// video slot map, which is genuinely global and saved server-side because several
// overlays read it.

// The two groups the launchers are split into, and what separates them: how many widgets
// a source draws, not what the graphic is for. Each entry names the configurator its
// launcher opens.
//
// A SCENE composites several widgets onto one canvas and is taken into OBS as a single
// browser source. There are three: the quad, and the two pilot grids -- each of which
// reads as one graphic but is a header strip and a tile grid mounted together, and is the
// reason this grouping is by composition rather than by feel.
//
// The two pilot grids are listed by PILOT COUNT because that is what separates them. It
// is not a display option on one scene: six tiles are 640x360 and four are 816x459, the
// canvas each leaves over is a different shape, and the OBS scene behind each has its own
// video transform. Picking the wrong one does not look slightly off -- the graphics come
// away from the video entirely.
//
// An OVERLAY is one widget on its own canvas. Every one of them is also mountable in a
// scene slot (see components/overlays/registry.js and the catalogue in quad.jsx), so the
// split is about what you paste into OBS, not about what can go where.
const SCENES = [
  {
    key: "quad",
    title: "Quad Scene",
    blurb: "Four widgets in quadrants, for a TV at the venue",
    Configurator: QuadConfigurator,
  },
  {
    key: "pilotGrid6",
    title: "Six-Pilot Grid",
    blurb: "Header strip over 3x2 tiles at 640x360, with a records bar along the foot",
    Configurator: PilotGrid6Configurator,
  },
  {
    key: "pilotGrid4",
    title: "Four-Pilot Grid",
    blurb: "The same strip over 2x2 tiles at 816x459, with a timing tower down the right",
    Configurator: PilotGrid4Configurator,
  },
];

const OVERLAYS = [
  {
    key: "leaderboard",
    title: "Leaderboard",
    blurb: "Event standings as a table, ranked on the session's format",
    Configurator: LeaderboardConfigurator,
  },
  {
    key: "tower",
    title: "Timing Tower",
    blurb: "The event leaderboard with gap and metric columns",
    Configurator: TimingTowerConfigurator,
  },
  {
    key: "paceCards",
    title: "Pace Cards",
    blurb: "Per-pilot race position, pace against their own best, and splits",
    Configurator: PaceCardsConfigurator,
  },
  {
    key: "commentaryTicker",
    title: "Commentary Ticker",
    blurb: "The race commentary as a lower third, a line at a time",
    Configurator: CommentaryTickerConfigurator,
  },
  {
    key: "raceProgress",
    title: "Race Progress",
    blurb: "Live marker per pilot along a lap-by-lap bar",
    Configurator: RaceProgressConfigurator,
  },
  {
    key: "trackLanes",
    title: "Track Lanes",
    blurb: "One rail per pilot, filling in their colour as they progress",
    Configurator: TrackLanesConfigurator,
  },
  {
    key: "trackMap",
    title: "Track Map",
    blurb: "The event's traced track, a dot per pilot going round it",
    Configurator: TrackMapConfigurator,
  },
  {
    key: "paceSpread",
    title: "Pace Spread",
    blurb: "Every pilot on one time axis, grouped by pace",
    Configurator: PaceSpreadConfigurator,
  },
  {
    key: "formChart",
    title: "Form Chart",
    blurb: "Position against consistency, split into quadrants at the field median",
    Configurator: FormChartConfigurator,
  },
  {
    key: "gapGraph",
    title: "Gap Graph",
    blurb: "Each entrant's gap to the leader, lap by lap, in a heads-up race",
    Configurator: GapGraphConfigurator,
  },
  {
    key: "bracket",
    title: "Bracket",
    blurb: "The event's bracket, drawn as the rule books draw it",
    Configurator: BracketConfigurator,
  },
  {
    key: "teamStandings",
    title: "Team Standings",
    blurb: "Each team's logo, pilots and total, from the format's team standings",
    Configurator: TeamStandingsConfigurator,
  },
  {
    key: "sessionTitle",
    title: "Session Title",
    blurb: "The title block: organiser, event and session",
    Configurator: SessionTitleConfigurator,
  },
  {
    key: "raceStatus",
    title: "Race Status",
    blurb: "The flag state and how long the race has been running",
    Configurator: RaceStatusConfigurator,
  },
  {
    key: "fastestLap",
    title: "Fastest Lap",
    blurb: "The event's fastest lap and who set it",
    Configurator: FastestLapConfigurator,
  },
  {
    key: "fastestLaps",
    title: "Fastest Laps",
    blurb: "The event's best scoring window, lap by lap",
    Configurator: FastestLapsConfigurator,
  },
  {
    key: "sectorRecords",
    title: "Sector Records",
    blurb: "The event's fastest split in every sector, and the ideal lap",
    Configurator: SectorRecordsConfigurator,
  },
  {
    key: "teamStandingsCard",
    title: "Team Standings Card",
    blurb: "Each team's place, colour and total, for a corner of the race feed",
    Configurator: TeamStandingsCardConfigurator,
  },
  {
    key: "penalties",
    title: "Penalties",
    blurb: "A judged race's field: laps flown, penalties, and the laps that count",
    Configurator: PenaltiesConfigurator,
    experimental: true,
  },
  {
    key: "battle",
    title: "Battle",
    blurb: "The fight for one position in the race on screen",
    Configurator: BattleConfigurator,
  },
  {
    key: "raceRecap",
    title: "Race Recap",
    blurb: "The last finished heat: podium and a lap-by-lap breakdown",
    Configurator: RaceRecapConfigurator,
  },
  {
    key: "heatLineup",
    title: "Heat Lineup",
    blurb: "Who is on the line for the heat in the feed, with their form so far",
    Configurator: HeatLineupConfigurator,
  },
  {
    key: "nextHeatLineup",
    title: "Next Heat Lineup",
    blurb: "Who is up after them, off the running order of the event's format",
    Configurator: NextHeatLineupConfigurator,
  },
];

// One launcher tile, with a picture of the graphic (`e2e/renderOverlayPreviews.js` draws them, one
// per launcher key). The picture is decoration: the title beside it names the launcher.
function LauncherCard({ previewKey, title, blurb, experimental, onClick }) {
  return (
    <button
      className="flex w-full items-start gap-3 rounded-lg bg-muted p-2 text-left hover:bg-secondary"
      onClick={onClick}
    >
      <img
        src={`/img/overlay-previews/${previewKey}.jpg`}
        alt=""
        loading="lazy"
        className="aspect-video w-45 shrink-0 rounded"
      />
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2">
          <span data-slot="launcher-title" className="font-cond text-lg font-semibold">
            {title}
          </span>
          {experimental && <ExperimentalTag />}
        </span>
        <span className="mt-0.5 block text-sm text-muted-foreground">{blurb}</span>
      </span>
    </button>
  );
}

// A titled group of launchers, in alphabetical order, so a new one has an obvious place. `onOpen`
// is called with the clicked entry's `key`.
function LauncherSection({ title, blurb, items, onOpen }) {
  const sorted = [...items].sort((a, b) => a.title.localeCompare(b.title));
  return (
    <section>
      <h2 className="font-cond text-xl font-semibold">{title}</h2>
      <div className="mb-2 text-sm text-muted-foreground">{blurb}</div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {sorted.map((item) => (
          <LauncherCard
            key={item.key}
            previewKey={item.key}
            title={item.title}
            blurb={item.blurb}
            experimental={item.experimental}
            onClick={() => onOpen(item.key)}
          />
        ))}
      </div>
    </section>
  );
}

// The Graphics view: the launchers, and the configurator dialogs they open.
function GraphicsView() {
  // The key of the launcher whose configurator is open, or null.
  const [openKey, setOpenKey] = useState(null);
  // The active event's named boards, for the ranking overlays' board picker.
  const [boards, setBoards] = useState([]);
  // And its brackets, for the bracket overlay's picker.
  const [brackets, setBrackets] = useState([]);
  // And its team standings, for the team graphics' picker.
  const [teamBoards, setTeamBoards] = useState([]);

  // The boards the active event's format names, off the published feed the overlays read. An
  // event with no format yet has none, and the picker offers only "What's racing now".
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const derived = (await api.get("/api/feed"))?.derived || {};
        if (!active) return;
        setBoards(Object.values(derived.boards || {}).map((board) => ({ name: board.name, title: board.title })));
        setBrackets((derived.brackets || []).map(({ id, title, bracket }) => ({ id, title, bracket })));
        setTeamBoards(Object.values(derived.teamBoards || {}).map(({ name, title }) => ({ name, title })));
      } catch (_) {
        // Non-fatal: the overlays still work on the live board.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <Card>
        <CardContent className="flex flex-col gap-5">
          <LauncherSection
            title="Scenes"
            blurb="Several widgets composited onto one 1920x1080 canvas, taken into OBS as a single browser source."
            items={SCENES}
            onOpen={setOpenKey}
          />
          <LauncherSection
            title="Overlays"
            blurb="One graphic per source. Each is a single widget on its own canvas, so any of them can also be dropped into a scene slot."
            items={OVERLAYS}
            onOpen={setOpenKey}
          />
        </CardContent>
      </Card>

      {/* Every configurator stays mounted and draws its dialog only while open, so an
          overlay's options survive the dialog being closed and reopened. */}
      {[...SCENES, ...OVERLAYS].map(({ key, Configurator }) => (
        <Configurator
          key={key}
          open={openKey === key}
          onClose={() => setOpenKey(null)}
          boards={boards}
          brackets={brackets}
          teamBoards={teamBoards}
        />
      ))}
    </>
  );
}

// The Branding view: the event's logos, its theme colours, and its overlay CSS override.
function BrandingView() {
  return (
    <div className="grid grid-cols-1 items-start gap-x-2 lg:grid-cols-[2fr_1fr]">
      <EventLogosPanel />
      <div>
        <ThemeValuesPanel />
        <OverlayCssOverride />
      </div>
    </div>
  );
}

// Each view by its address after /overlays/; the bare /overlays is Graphics.
const VIEW_CONTENT = { "video-wall": VideoSlotsPanel, branding: BrandingView, commentary: CommentaryPanel };

// The page: the tabs, and the view the address names. An address it doesn't know opens Graphics.
function OverlaysPage() {
  const { view } = useParams();
  if (view && !VIEW_CONTENT[view]) return <Navigate to="/overlays" replace />;
  const Content = view ? VIEW_CONTENT[view] : GraphicsView;
  return (
    <AdminLayout active="overlays">
      <OverlaysViews />
      <Content />
    </AdminLayout>
  );
}

// Wrap in the toast provider so copy and save feedback works.
function OverlaysPageWithToast() {
  return (
    <ToastProvider>
      <OverlaysPage />
    </ToastProvider>
  );
}

export default OverlaysPageWithToast;
