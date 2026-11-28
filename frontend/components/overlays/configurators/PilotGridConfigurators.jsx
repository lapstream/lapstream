import {
  LapCounterSelect,
  LapHistorySelect,
  OrderingSelect,
  OverlayConfigurator,
  PilotNameSelect,
  baseParams,
  useOverlayOptions,
} from "../OverlayControls";
import { tileSearchParams } from "../PilotGridWidget";
import { PILOT_GRID_4_TILES, PILOT_GRID_6_TILES } from "../pilotGridScenes";

// The tile toggles both scenes share. Keyed by the widget's own prop names, so an option's
// state goes straight to tileSearchParams.
const TILE_TOGGLES = [
  { key: "showTeamLogo", label: "Show team logo" },
  { key: "showTeamName", label: "Show team name" },
  { key: "showHeadshot", label: "Show pilot headshot (small, in the name pill)" },
  { key: "showHeroHeadshot", label: "Show large headshot overlay (bottom-left)" },
  { key: "showHeadings", label: "Show DELTA TIMES / LAP TIMES headings" },
  { key: "showSparkline", label: "Show lap trend sparkline" },
  { key: "showSectorHeat", label: "Show sector heat band (when available)" },
  { key: "showChannel", label: "Show channel label" },
  { key: "showPlaces", label: "Show leaderboard movement" },
];

// What separates the two scenes here: their tiles' setup, and one scene option each.
const SIX = {
  title: "Six-Pilot Grid Scene",
  route: "pilot-grid-6",
  tiles: PILOT_GRID_6_TILES,
  own: { key: "strip", label: "Show header strip" },
};
const FOUR = {
  title: "Four-Pilot Grid Scene",
  route: "pilot-grid-4",
  tiles: PILOT_GRID_4_TILES,
  own: { key: "rail", label: "Show right-hand rail (timing tower and track map)" },
};

// A pilot-grid scene's options. The tiles start from the scene's setup in pilotGridScenes.js,
// the same defaults the scene reads its URL over, so the toggles show what the scene actually
// draws and only a changed option reaches the URL.
//
// No layout select: each layout is its own scene, lined up against its own OBS video
// transform, so the choice is made by which launcher is opened.
function PilotGridConfigurator({ scene, open, onClose }) {
  const { title, route, tiles, own } = scene;
  const [opts, set] = useOverlayOptions({ background: true, [own.key]: true, live: true, ...tiles });
  const params = baseParams(opts);
  if (!opts[own.key]) params.set(own.key, "0");
  tileSearchParams(opts, tiles, params);

  return (
    <OverlayConfigurator
      title={title}
      open={open}
      onClose={onClose}
      toggles={[
        { key: "background", label: "Show background image" },
        own,
        ...TILE_TOGGLES,
        { key: "live", label: "Show live-data signal indicator" },
      ]}
      opts={opts}
      onChange={set}
      route={route}
      params={params}
    >
      <OrderingSelect value={opts.ordering} onChange={(value) => set("ordering", value)} />
      <PilotNameSelect allowHidden value={opts.pilotNameMode} onChange={(value) => set("pilotNameMode", value)} />
      <LapHistorySelect value={opts.lapHistory} onChange={(value) => set("lapHistory", value)} />
      <LapCounterSelect value={opts.lapCounterMode} onChange={(value) => set("lapCounterMode", value)} />
    </OverlayConfigurator>
  );
}

// The six-pilot scene: 3x2 tiles at 640x360.
export function PilotGrid6Configurator(props) {
  return <PilotGridConfigurator scene={SIX} {...props} />;
}

// The four-pilot scene: 2x2 tiles at 816x459, with a timing tower down the right.
export function PilotGrid4Configurator(props) {
  return <PilotGridConfigurator scene={FOUR} {...props} />;
}
