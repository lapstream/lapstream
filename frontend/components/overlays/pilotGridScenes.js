// How the tiles are set up on the two pilot-grid scenes, /overlay/pilot-grid-6 and
// /overlay/pilot-grid-4.
//
// These are DEFAULTS. The scene pages read the tile options from the query string over
// them (PilotGridWidget's paramsToProps), and the Broadcast page's configurator starts from
// them and writes only what differs (tileSearchParams) -- so a scene copied without
// touching anything is a bare URL that shows exactly what is written here, and the page
// and its configurator cannot disagree about what "unchanged" means.
//
// Not here, and not overridable from a URL: the layout (`grid`), the tile count and the
// header reservation. Those are what the OBS video transform behind each scene is lined up
// against, so they stay pinned in the page source.

// The six-pilot scene. Every tile option the widget has, so this reads as the full setup.
// Which delta rows a tile shows is not among them: the session's ranking mode decides
// that (see PilotTile).
export const PILOT_GRID_6_TILES = {
  // "manual" (frequency order) | "position" (race position)
  //
  // Frequency, because the tiles sit over a video wall wired in receiver order. In
  // position order the tiles reshuffle every time a pilot is overtaken and stop matching
  // the video behind them.
  ordering: "manual",
  pilotNameMode: "nickname", // "full" | "nickname" | "code" | "off"
  showTeamLogo: false,
  showTeamName: true,
  showHeadshot: false, // the small circle in the name pill
  showHeroHeadshot: true, // the large cutout in the tile's bottom-left
  showChannel: false, // the "CH R7" chip under the name
  showPlaces: true, // "▲4" movement on the event board, after the name
  showHeadings: false, // "DELTA TIMES" / "LAP TIMES" pills (not the LAP counter)
  showSparkline: true, // lap-trend line, always the last 5 laps
  showSectorHeat: true,
  lapCounterMode: "total", // "total" (2/3) | "lap" (2) | "completed" (2 LAPS) | "off"
  lapHistory: 3, // rows in the LAP TIMES list
};

// The four-pilot scene: the six-pilot scene's tiles, so a pilot's tile reads the same in
// both scenes of one show. A 704x396 tile has more room than a 624x351 one, not less, so
// anything that fits there fits here.
//
// The one difference is the team name, which is off.
export const PILOT_GRID_4_TILES = {
  ...PILOT_GRID_6_TILES,
  showTeamName: false,
};
