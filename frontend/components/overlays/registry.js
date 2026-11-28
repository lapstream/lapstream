import BattleWidget, { paramsToProps as battleParams } from "./BattleWidget";
import BracketWidget, { paramsToProps as bracketParams } from "./BracketWidget";
import CommentaryTickerWidget, { paramsToProps as commentaryTickerParams } from "./CommentaryTickerWidget";
import FastestLapWidget, { paramsToProps as fastestLapParams } from "./FastestLapWidget";
import FastestLapsWidget, { paramsToProps as fastestLapsParams } from "./FastestLapsWidget";
import HeatLineupWidget, { paramsToProps as heatLineupParams } from "./HeatLineupWidget";
import NextHeatLineupWidget, { paramsToProps as nextHeatLineupParams } from "./NextHeatLineupWidget";
import PaceCardsWidget, { paramsToProps as paceCardsParams } from "./PaceCardsWidget";
import PenaltiesWidget, { paramsToProps as penaltiesParams } from "./PenaltiesWidget";
import LeaderboardWidget, { paramsToProps as leaderboardParams } from "./LeaderboardWidget";
import FormChartWidget, { paramsToProps as formChartParams } from "./FormChartWidget";
import GapGraphWidget, { paramsToProps as gapGraphParams } from "./GapGraphWidget";
import PaceSpreadWidget, { paramsToProps as paceSpreadParams } from "./PaceSpreadWidget";
import PilotGridWidget, { paramsToProps as pilotGridParams } from "./PilotGridWidget";
import RaceRecapWidget, { paramsToProps as raceRecapParams } from "./RaceRecapWidget";
import RaceStatusWidget, { paramsToProps as raceStatusParams } from "./RaceStatusWidget";
import RoundHeatWidget, { paramsToProps as roundHeatParams } from "./RoundHeatWidget";
import SectorRecordsWidget, { paramsToProps as sectorRecordsParams } from "./SectorRecordsWidget";
import SessionTitleWidget, { paramsToProps as sessionTitleParams } from "./SessionTitleWidget";
import TeamStandingsCardWidget, { paramsToProps as teamStandingsCardParams } from "./TeamStandingsCardWidget";
import TeamStandingsWidget, { paramsToProps as teamStandingsParams } from "./TeamStandingsWidget";
import TimingTowerWidget, { paramsToProps as timingTowerParams } from "./TimingTowerWidget";
import TrackBarWidget, { paramsToProps as trackBarParams } from "./TrackBarWidget";
import TrackLanesWidget, { paramsToProps as trackLanesParams } from "./TrackLanesWidget";
import TrackMapWidget, { paramsToProps as trackMapParams } from "./TrackMapWidget";

// Every widget that can be mounted on its own at /overlay/solo/:name.
//
// Deliberately just a map: adding a widget is one import and one line. It holds no
// layout or configuration of its own -- options are props, and `paramsToProps` lives
// beside each widget -- which is what keeps this a lookup table rather than a layout
// engine to maintain.
//
// Three descriptive fields beyond the component itself:
//
//   size       How the widget behaves in a slot. This is a CONTRACT, not a hint -- the
//              scene layer styles `[data-widget-size]` and every widget must declare one:
//                fill     takes the slot exactly, in both axes (tower, pace spread)
//                band     takes the slot's width, keeps its own height (track bar, ribbon)
//                content  sizes to its own content, sits top-left (the stat cards)
//                canvas   pinned geometry at 1920x1080; clips in anything smaller
//              Before this existed the four behaviours were discovered one at a time and
//              patched into `.overlay-widget` as exceptions. Adding a widget now means
//              picking one of four, not finding out which exception it turns out to be.
//
//   composite  Present only on the graphics that are keyed over something else, which is
//              now the exception rather than the rule: everything else is consumed
//              wholesale by OBS or shown as a standalone board, on an opaque scene.
//
//   belowTitle Alone on a canvas, start the widget below the title block's band. Set on the
//              graphics that lay out from the top-left corner and would otherwise sit under
//              the block. Not derivable from `size`: the boards already lay out around the
//              band, and the pilot grid is pinned to the video wall and must not move.
//
// And two for where a widget sits alone on the canvas, when that is not flush top-left:
//
//   inset      Padding around it, as CSS (`--overlay-solo-inset`).
//   bottom     Pinned to the foot of the canvas, centred, instead of the top.
export const OVERLAY_WIDGETS = {
  "timing-tower": {
    label: "Timing Tower",
    size: "fill",
    belowTitle: true,
    inset: "1.5rem",
    Component: TimingTowerWidget,
    paramsToProps: timingTowerParams,
  },
  "form-chart": {
    label: "Form Chart",
    // A long-slot board over a still, like the pace spread it sits beside in the queue.
    composite: "photo",
    // Full canvas, and PINNED: the plot box is stated in canvas pixels because the widget
    // places its labels before the browser lays anything out (see FormChartWidget).
    size: "canvas",
    Component: FormChartWidget,
    paramsToProps: formChartParams,
  },
  "gap-graph": {
    label: "Gap Graph",
    // A board cut to during a heads-up race or held at its end, over a still like the form
    // chart.
    composite: "photo",
    // Full canvas, and PINNED: the widget places the names in canvas pixels.
    size: "canvas",
    Component: GapGraphWidget,
    paramsToProps: gapGraphParams,
  },
  bracket: {
    label: "Bracket",
    // A long-slot board over a still, like the form chart.
    composite: "photo",
    // Full canvas, and PINNED: the widget places every box in canvas pixels.
    size: "canvas",
    Component: BracketWidget,
    paramsToProps: bracketParams,
  },
  "pace-spread": {
    label: "Pace Spread",
    // On its own it is a between-heats board -- title band, sponsor row -- keyed over a
    // still like the leaderboard. In a scene slot (the quad) the page decides that instead.
    composite: "photo",
    size: "fill",
    Component: PaceSpreadWidget,
    paramsToProps: paceSpreadParams,
  },
  "fastest-lap": {
    label: "Fastest Lap",
    size: "content",
    belowTitle: true,
    Component: FastestLapWidget,
    paramsToProps: fastestLapParams,
  },
  "fastest-laps": {
    label: "Fastest Laps",
    size: "content",
    belowTitle: true,
    Component: FastestLapsWidget,
    paramsToProps: fastestLapsParams,
  },
  "sector-records": {
    label: "Sector Records",
    // A stat card, but a row per sector, so it is taller than its siblings and not one of
    // the interchangeable four.
    size: "content",
    belowTitle: true,
    Component: SectorRecordsWidget,
    paramsToProps: sectorRecordsParams,
  },
  penalties: {
    label: "Penalties",
    // A full-canvas board like the leaderboard, laid out around the title band itself.
    size: "fill",
    composite: "photo",
    Component: PenaltiesWidget,
    paramsToProps: penaltiesParams,
  },
  "team-standings-card": {
    label: "Team Standings Card",
    // A stat card, a row per team, so taller than the interchangeable four like the sector
    // records card.
    size: "content",
    belowTitle: true,
    Component: TeamStandingsCardWidget,
    paramsToProps: teamStandingsCardParams,
  },
  battle: {
    label: "Battle for Position",
    size: "content",
    belowTitle: true,
    Component: BattleWidget,
    paramsToProps: battleParams,
  },
  "track-bar": {
    label: "Race Progress",
    size: "band",
    belowTitle: true,
    Component: TrackBarWidget,
    paramsToProps: trackBarParams,
  },
  "track-lanes": {
    label: "Track Lanes",
    size: "band",
    belowTitle: true,
    Component: TrackLanesWidget,
    paramsToProps: trackLanesParams,
  },
  "track-map": {
    label: "Track Map",
    // Fits the traced loop into whatever slot it is given, keeping its shape.
    size: "fill",
    belowTitle: true,
    Component: TrackMapWidget,
    paramsToProps: trackMapParams,
  },
  leaderboard: {
    label: "Leaderboard",
    size: "fill",
    // Sits over a still photograph on the between-heats board.
    composite: "photo",
    Component: LeaderboardWidget,
    paramsToProps: leaderboardParams,
  },
  "team-standings": {
    label: "Team Standings",
    // A full-canvas board between heats like the leaderboard, laid out around the title band.
    size: "fill",
    composite: "photo",
    Component: TeamStandingsWidget,
    paramsToProps: teamStandingsParams,
  },
  "pace-cards": {
    label: "Pace Cards",
    size: "band",
    belowTitle: true,
    // A lower third.
    inset: "3rem 2rem",
    bottom: true,
    Component: PaceCardsWidget,
    paramsToProps: paceCardsParams,
  },
  "commentary-ticker": {
    label: "Commentary Ticker",
    size: "band",
    // A lower third, set in like the pace cards.
    inset: "3rem 2rem",
    bottom: true,
    Component: CommentaryTickerWidget,
    paramsToProps: commentaryTickerParams,
  },
  "race-recap": {
    label: "Race Recap",
    // Keyed over whatever the scene puts behind it -- a still, a slate, a slow drone
    // shot. It is a between-heats board, so there is no live video it has to stay out of
    // the way of, but there is usually something back there worth seeing.
    composite: "photo",
    // A full-canvas board like the pilot grid. Its geometry is pinned in canvas pixels,
    // at one of three sizes the widget picks from the size of the heat.
    size: "canvas",
    Component: RaceRecapWidget,
    paramsToProps: raceRecapParams,
  },
  "heat-lineup": {
    label: "Heat Lineup",
    // Keyed over whatever the scene puts behind it while the heat stages -- a still, a
    // slate, a shot of the grid. Same reasoning as the recap board: no live racing it
    // has to stay clear of, but usually something back there worth seeing.
    composite: "photo",
    // Full-canvas, but NOT pinned the way the grid and the recap are. Those two have
    // something fixed behind them; this one does not, so it reflows to the field it is
    // given rather than leaving a hole where a sixth pilot would have been.
    size: "canvas",
    Component: HeatLineupWidget,
    paramsToProps: heatLineupParams,
  },
  "next-heat-lineup": {
    label: "Next Heat Lineup",
    // Same treatment as heat-lineup, which it mirrors card for card -- the difference is
    // only which heat it names and where that answer comes from.
    composite: "photo",
    size: "canvas",
    Component: NextHeatLineupWidget,
    paramsToProps: nextHeatLineupParams,
  },
  "pilot-grid": {
    label: "Pilot Grid",
    size: "canvas",
    // Composited over the video feeds and, around the tiles, a background image. The
    // tiles stay solid; see the composite skin in overlays/tokens.css.
    composite: "video",
    Component: PilotGridWidget,
    paramsToProps: pilotGridParams,
  },
  "session-title": {
    label: "Session Title",
    // Fills its slot and centres the block in it, rather than taking its own height at
    // the slot's top. In the pilot grid's top strip it is one of three across, so it
    // wants the height it is given -- and a title that centred itself against its own
    // content would sit at a different height from the race status card beside it.
    size: "fill",
    Component: SessionTitleWidget,
    paramsToProps: sessionTitleParams,
  },
  "race-status": {
    label: "Race Status",
    size: "content",
    belowTitle: true,
    Component: RaceStatusWidget,
    paramsToProps: raceStatusParams,
  },
  "round-heat": {
    label: "Round & Heat",
    // Sized by its content like the other stat cards. In no scene, on purpose: it is here
    // for a layout that needs it.
    size: "content",
    belowTitle: true,
    Component: RoundHeatWidget,
    paramsToProps: roundHeatParams,
  },
};

export function getWidget(name) {
  return OVERLAY_WIDGETS[name] || null;
}
