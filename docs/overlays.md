# Overlays

Broadcast graphics served by the frontend (port 3000 in dev) and composited in OBS. Configure
them and copy their URLs from the **Broadcast** page's Graphics (`/broadcast`) rather than building URLs by
hand. Overlays only select and format fields; every value is calculated on the server (see
[`architecture.md`](architecture.md#where-calculations-belong)).

## Widgets, scenes and routes

- A **widget** is a component in `frontend/components/overlays/`, listed in `registry.js`. It
  reads the feed from the page's `<RaceDataProvider>` (one WebSocket per page, reopened by
  itself when lost) and takes its options as **props, never from the URL** — several widgets
  share one query string. Each maps URL params to props with a `paramsToProps` export beside it.
- **Routes:**
  - `/overlay/` is the overlays' index (`src/pages/overlay-index.jsx`): the Broadcast page's launchers, open to
    anyone, for whoever sets up OBS on another computer. Both show `components/broadcast/GraphicsPanel.jsx`. It is
    an admin-style page, so its route is in `App.jsx` and not `OverlayRoutes.jsx`
    ([`design/logins.md`](design/logins.md), "The overlays' index").
  - `/overlay/solo/:name` mounts one widget (e.g. `/overlay/solo/timing-tower`). Widgets
    flagged `belowTitle` in `registry.js` (the tower, stat cards, track graphics, pace cards)
    start below the title block's band; `?chrome=0` removes the block and puts them back at the
    top. A widget's `inset` and `bottom` there place it alone on the canvas (the tower's margin,
    the pace cards and the commentary ticker as lower thirds).
  - `/overlay/quad` puts four widgets in 945x525 quadrants, for a TV at the venue, not the
    broadcast: no title block, sponsor row or keyline. Editing `quad.jsx` *is* the layout.
  - `/overlay/pilot-grid-6` and `/overlay/pilot-grid-4` are the two composed pilot-grid scenes.
  - `/overlay/_gallery` shows every widget, in any built-in theme, with the theme's tokens as
    swatches at the top; `/overlay/normalized` is a debug dump of the feed.
- **Every overlay page draws the background photo unless the URL says `?bg=0`.** Testing and
  screenshots happen far more than a live show, and the photo makes them look like the OBS
  scene and keeps text readable. A source keyed over live video needs `?bg=0`: the Broadcast
  page's "Show background image" box, unticked. The photo is the theme's
  `--overlay-scene-image`, in its own tones (`public/img/bg-<theme>.jpg`, `bg.jpg` for the
  default), since the title block and the boards' headings sit on it with no panel. An event
  can upload its own on its Images view (`event.sceneImage`), which the canvas writes over the
  theme's in the `overlays.customiser` layer.
- **Every overlay draws in the active event's theme**, with the event's overlay CSS on top
  ("Styling", below). Neither is in the URL: both belong to the event, not the scene.
- **A pilot's name follows one setting per overlay:** `?pilotname=` (`?name=` on the lineup
  boards, bracket, leaderboard and race recap) is `full`, `nickname` or `code`, resolved by
  `lib/pilotName.js`, and defaults to the nickname (`DEFAULT_PILOT_NAME_MODE`), the name a pilot
  races under, falling back to the full name. The feed carries all three for every pilot, in the
  race or not ([`normalized-schema.md`](normalized-schema.md), "Core Entities"), so the setting
  picks the same one for each. A configurator offers it with `PilotNameSelect`; the track map
  keeps its own default, the code.
- `e2e/widgetRegistry.spec.js` loads every registered widget, so a new one is covered
  automatically.
- **Offering one on the Broadcast page** takes a configurator in
  `frontend/components/overlays/configurators/` (its options, defaults and the URL they write;
  copy a neighbour) and an entry in `SCENES` or `OVERLAYS` in `components/broadcast/GraphicsPanel.jsx`. Write
  only what differs from the overlay's own defaults, so an untouched copy is a bare URL;
  `baseParams` in `OverlayControls.jsx` does that for the background and live signal. It may call no route that
  needs a sign-in, as the index shows it too: read what it needs of the event from the live feed. Add
  its launcher to `e2e/broadcast.spec.js`.
- **Its picture on that page** is `frontend/public/img/overlay-previews/<launcher key>.jpg`:
  add it to `PREVIEWS` in `e2e/renderOverlayPreviews.js` and run `npm run overlay:previews --
  <key>`, with the dev server up (it draws from fixture frames, not your database). The page
  sorts launchers by title itself. Run it again for any launcher whose look changes; nothing
  fails when a picture goes out of date, though a missing one fails `broadcast.spec.js`.

**Every browser source must be 1920x1080.** Every overlay sits on the fixed `OverlayCanvas`,
so a source at another size crops rather than scales. Scale it in the OBS scene instead.

## Catalogue

| Widget | What it shows |
|---|---|
| `pilot-grid` | Per-pilot tiles over the video wall (pinned geometry; see below) |
| `timing-tower` | A board as a vertical tower |
| `leaderboard` | A board as a table, grouped by the finals it seeds |
| `pace-cards` | Per pilot: race position, last lap, best window this race, TO PB |
| `commentary-ticker` | The race commentary as a lower third, a line at a time ([design](design/race-commentary-log.md)) |
| `pace-spread` | The field on a time axis, banded into pace groups |
| `form-chart` | Every pilot plotted as standing against consistency (a long-slot board) |
| `gap-graph` | Each entrant's gap to the leader, lap by lap, in a heads-up race (a full-canvas board) |
| `bracket` | A bracket from the event's format, as the rule books draw it (a long-slot board) |
| `team-standings` | A Team standings node's teams: logo, every pilot's cutout, total (a between-heats board) |
| `team-standings-card` | The same teams as a stat card: place, colour, name, total |
| `track-bar` / `track-lanes` | Race progress: every pilot on one rail, or one rail each |
| `track-map` | The event's track as a loop, a dot per pilot going round it with their code |
| `heat-lineup` | Who is on the line for the heat the feed has loaded |
| `next-heat-lineup` | Who is up next, from the running order ([design](design/format-graph.md)); for a bracket race, a band over the heads says where each place goes, how the final is won, or which places a small final decides |
| `race-recap` | The heat that just finished |
| `session-title`, `race-status`, `round-heat` | Header-strip cards: title, flag + clock, round/heat |
| `fastest-lap`, `fastest-laps`, `battle` | Stat cards: event fastest lap, best window lap by lap, closest fight |
| `penalties` | A judged race's field: laps flown, penalties, the laps that count ([judging](design/judging-penalties.md)) |

Notes:
- **The four ranking overlays show a board**: `timing-tower`, `leaderboard`, `pace-spread` and
  `form-chart`. By default that is the live board, the ranking the race in progress counts
  towards; `?board=<name>` shows a board the event's format names instead (the Broadcast page
  lists them), named in the title of those that have one (`boardTitle`). A name the format doesn't have shows nothing rather than a different board.
  `?category=<id>` shows a category's pilots alone, whichever board that is. The server places them, for that page's
  connection only, as every board for every category would make each message many times the size; so it goes for the
  whole page, and a widget has nothing to do for it but name the category in its title.
  See `derived.liveBoard` in [`normalized-schema.md`](normalized-schema.md).
- **The bracket** draws `derived.brackets` (the first, or `?bracket=<id>`). `?side=winners` or
  `losers` draws one side; both sides of a 32 don't fit legibly, so with both asked for it
  draws the side the next race is on. A 64 doesn't fit even one side and is clipped. Seat rows
  shrink from 27 to 22px to fit, never the 15px names. A single elimination is one side, drawn
  without side captions whatever `?side` says, with its small final under the final; the
  key's ↓ then reads "to the small final", and without one there is no ↓ to explain.
  `?view=follow` draws it larger than the screen instead (three columns across, one seat a
  row, 22px names, any size of bracket) and moves over it like a camera to the bracket's
  `focus`: the race up next, the races drawn as lines into it and the ones its top places go
  to. When they don't all fit (a final between the two sides), it frames the most of them it
  can, the race up next always whole. It glides there when the focus moves on. Each time the
  page opens or OBS puts its scene on air (`obsSourceActiveChanged`), it opens on
  `focus.last`, the race just run, for three seconds first. A pilot who dropped in from a race
  with no line into theirs has "from R7" on their seat. There is no mini-map: unreadable on
  stream. While a MultiGP final's Ironman clause
  is on (`final.ironman.state`), the top qualifier has a ★ after their name in every box they
  are in, with a line in the key. It goes once Ironman is won or off; a win then shows as any
  other.
- **The gap graph** draws `derived.gapHistory`: heads-up races only, relays included, so in
  qualifying it says so. Zero (the leader) is at the foot, and each line runs from the start
  through every timing point the entrant has crossed (lap lines, and sector timers where the
  track has them), ending at their latest with their name. The gap axis fits the gaps up to
  the server's `capMs`; past it a line runs dotted along the ceiling, its name showing the
  gap. The lap axis is the track graphics' (`trackLaps`). Lap lines get a dot while every
  lap is ticked (12 laps or fewer).
- **The commentary ticker** shows `derived.commentary`'s newest line, or with `?lines=3` the
  two before it too, one row each. Lines swap rather than scroll. Lines that arrive together
  (the result, where pilots go and up next, at the checkered) are shown one after another,
  each up for 1.5 s plus 50 ms a character, so about 4 s for a race call and 14 s for a full
  qualifying result (`frontend/lib/ticker.js`). The band clears `?clear=` seconds (20 by
  default, 0 for never) after the last line went up, and is not drawn empty. Opened
  mid-event, it shows only the lines of that last stretch, not the backlog. It carries none of
  the Commentary panel's marks: a result that can still change says so in its own words.
- **The team graphics** draw `derived.teamBoards` (the format's first, or `?board=<name>`).
  The board is sized for 4 to 8 teams of 2 to 4 pilots: rows take up to 120px and share
  out the space when 8 teams don't fit that, so the cutouts shrink with them (~89px at 8).
  Pilot columns are as many as the biggest team, so they line up. A pilot who doesn't count
  is dimmed; a team short of the pilots that count shows how many it has under its total,
  since on places that is why it sits below bigger totals. The card has no logos or pilots.
- **The leaderboard's groups are the finals its board seeds** (the board's `seededInto`), each at its
  own size with its code behind it. Pilots heading for none, and the whole field on a board that
  seeds nothing, have no letter and are cut into groups of `?group=` (default 6) for the layout.
- **The leaderboard fits a big field by measuring itself.** It steps to a tighter layout when they don't fit above the sponsor
  row: 18px text in two columns up to 27 pilots, 16px up to 36, 16px in three columns up to 54.
  Bigger than that clips at the foot. Text never drops below 16px.
- **The leaderboard and the recap take their figure columns from `?cols=`**: keys, in the
  order drawn. A cap per overlay keeps each table at a width it was measured for
  (`e2e/leaderboard.spec.js`, `e2e/raceRecap.spec.js`); picks past it are cut.
  - Leaderboard: `score` (the board's scoring figure), `behind`, `speed` (top speed, whole
    kph), `pits` (count and total, "2 · 14.3s"). Default `score,behind`. At most three, and
    two once the groups sit three across (37+ pilots), where the last one picked is dropped.
  - Recap: `best`, `avg`, `score`, `speed`, `pits`. Default `best,avg,score`. At most four.
    Each column costs about three laps of lap grid: times stay legible up to 25 laps beside one
    column, 22 beside two, 19 beside three and 16 beside four. A longer race (a relay runs 50 or
    more) keeps a chip per lap, coloured as ever, but drops the times, and heads lap 1, every
    fifth and the last; the best and average lap stay in the figure columns.
  - The recap's lap grid is a heat map: each lap shaded in one of five greens by how it ranks
    among all the race's laps (`lapBand`), so the pilot who was quicker all race has the
    greenest row, with the event record the one lap in violet. A key in the head row says so.
  - A speed or pit column stays hidden until someone on the board, or in the race, has a
    reading (`hasTopSpeed` / `hasPitStops`). The pick keeps its place meanwhile, so nothing
    past the cap moves into it.
- **Stat cards size to their content**, not their slot (they are corner sources), and share
  one card design and height. The battle card takes `?pos=` (default: the closest fight) and
  `?scale=` (gap in seconds at which its bar reads empty).
- **The lineup boards** take their roster from `derived.displayOrder`, **not**
  the live board's `inCurrentRace` — that flag only turns true once a pilot has a time, so it is
  empty for all of staging, the one time the board is on screen. They reflow for three to six
  pilots because nothing behind them is pinned.
- **`track-bar` vs `track-lanes`**: one rail is compact and reads gaps as distance, but markers
  collide in a pack; lanes never overlap but grow with the field. They share the roster, axis,
  colours and motion (`frontend/hooks/useTrackMotion.js`, over `stepMarker` in
  `frontend/lib/trackMotion.js`), so they always agree. The frame loop also greys a marker
  (stale, not away yet, or waiting at the line for the timing), since that changes between
  feed ticks. Past 10 laps both draw one lap (`session.trackAxis`), with the lead lap beside
  the rail and each pilot's lap on their badge or at the end of their lane; see
  [`track-map-calculations.md`](track-map-calculations.md), "Race format".
- **The track map** draws the feed's `event.track`, drawn on the
  Track page. The map draws only the fraction of the current
  lap, so each lap winds round the loop again; a pilot who has finished leaves it once their
marker reaches the line. The timing points
  placed on the Track page are red lines across the track. Where they match the timing's
  sectors, the map's, the bar's and the lanes' markers move sector by sector
  ([`track-map-calculations.md`](track-map-calculations.md), "Timing points"). The line
  itself is `TrackLine.jsx`, which carries its own colours so the Track page's Preview draws
  it the same without the overlays' stylesheet. Its colour runs from a pale desaturated blue at the
  start to pure white at the finish, subtle enough to read as a white line; SVG has no
  gradient along a path, so it is drawn as short pieces (`outlinePieces`). Both use
  `server/shared/trackLine.mjs` for the curve, so the line drawn is the line on air. The
  start/finish is a chequered strip two squares deep, just wider than the track and a dot, so
  a dot parked on it leaves both ends showing. A full-screen overlay (`/overlay/solo/track-map`),
  the quad's bottom-left quadrant, and the foot of the four-pilot scene's rail; it is a `fill`
  widget, so it fits any slot.
  - Dots are the pilot's team colour, or their channel colour without a team.
  - `?pilotname=` (`pilotName` prop) labels each dot `code` (default), `full`, `nickname`, or
    `off` for dots only. `?arrows=0` (`showArrows`) drops the direction marks.
  - The `scale` prop (no URL parameter) sizes the line and markers together, and
    `showCentreLine={false}` drops the dark line down the track's middle for one solid line.
    The rail's map is dots only, with no arrows or centre line, at 0.5 and 300px tall: the
    tiles beside it say who each colour is.
- **The pilot grid's position badge is timed fact, not an estimate.** It shows the place as
  timed at the pilot's last timing point (`positionByPilot.racePosition`: the track position, or in a
  judged race the judged one), blank until their first timing point, as do the pace cards. The track graphics estimate between timing points, so a marker can show
  a pass that the badge only picks up at the next one. Once a pilot's result is settled
  (`derived.finishByPilot`) a "Finished" panel sits mid-tile: place and total race time in a
  heads-up race, or "DNF" with the laps flown for a pilot short of the distance at the flag;
  in qualifying, from the checkered flag, this heat's best window and the pilot's event
  standing with its movement chip. Qualifying tiles keep the badge although
  there it is track order (laps flown), not a ranking: the tiles stay consistent, and in some
  qualifying formats, round robin for one, that order matters to viewers.
- **A judged race's penalties** (`session.judging` is `judged`) show on the graphics already
  on air. The pilot grid puts a chip beside the lap counter: red for laps off ("−1") and for
  seconds once added ("+30s"), amber while seconds wait for the finish. A disqualified pilot's
  tile reads "Disqualified" with the laps they flew, and its badge "DQ". The recap puts each
  penalty on the line under the pilot's name ("+5s JUMP START"); when the line is short the
  team gives way, then the penalties' names, never their effect. A lap a penalty struck is
  crossed through on both. The `penalties` board is the whole field: a full-canvas board like
  the leaderboard. All of it reads `derived.adjustmentsByPilot` and
  `lastRace.pilots[].adjustments`, worded by `frontend/lib/penalties.js`.
- `round-heat` is in no scene on purpose: it is registered so it is ready for a layout that
  needs it.

## Ordering: tiles follow video frequency

The pilot grid is composited over a multiplexed video wall wired in receiver order, so **tile
order must be video frequency and must never move during a race**. Both scenes and the widget
default to `manual` (frequency, from the video slot map saved via `/api/overlay-order`);
`?ordering=position` is opt-in. Guarded by `e2e/pilotGridScenes.spec.js` ("lays tiles out in
receiver order").

**What the values mean.** The pilot grid, pace cards, timing tower and leaderboard take
`?ordering=position` or `manual`. `position` orders by place: race position on the grid and
pace cards, board place on the tower and leaderboard. `manual` follows the video slot map. The
tower and leaderboard default to `position`, the grid and pace cards to `manual`. The two
line-up boards take `?order=roster` (the default: `derived.displayOrder`, stable through a
heat) or `manual`. A value a graphic doesn't know falls back to its default.

## Pilot-grid geometry and OBS

In OBS each pilot grid scene is three layers, bottom to top: a background image, the video
feeds (each cropped to its tile, so only 4 or 6 show), and the overlay page. Everything
outside the tiles (the header strip, the four-pilot rail, the bottom band) sits over the
background image, not over video.

Both scenes are a **fixed 1920x1080 canvas** over a video wall of 640x360 cells in a 3x3
arrangement. The cell sizes are tokens on `.overlay-root` in `styles/overlays/scenes.css`;
the tiles, bottom band and rail are measured from them. The show's keyline is drawn 6px in
from the edge, so the tiles are sized to stay clear of it — both are still exact 16:9 zooms,
so the video is scaled, never stretched.

| Scene | Tile | Tile block | OBS video transform | Leftover canvas |
|---|---|---|---|---|
| `pilot-grid-6` | 624x351 | 1872x702 | **0.975x**, at x 24, y 162 | 216px band below (record cards) |
| `pilot-grid-4` | 704x396 | 1408x792 | **1.100x**, at x 10, y 162 | 492px rail right (tower, track map at its foot), 126px band below (sponsors) |

- **Changing a tile size means changing the OBS transform to match**, or the graphics come
  away from the video.
- The 162px header strip is the same in both, so title, progress bar and flag state hold
  position when a director cuts between them. The title block carries the event's logo.
- The pilot count *is* the geometry, which is why they are two routes and not a `?grid=`
  parameter. The pilot grid clips rather than shrinks in a quadrant.
- `e2e/pilotGridScenes.spec.js` asserts this geometry in a browser.

## Logos

Each event has a logo and a list of sponsors, uploaded on the event's Images view on the
Events page (`components/events/EventImagesPanel.jsx`) and published on the feed as `event.logo` and
`event.sponsors`. The logo sits in the title block on every scene and in any cell a pilot grid
leaves empty; in the title block it takes the accent bar's height up to 4:1, and a wider logo
shrinks to that width (`titleLogoBox`); the sponsors are the row along the foot of the scenes that carry it, each drawn at
the same area (`lib/logos.js`), so a square mark and a long wordmark weigh the same. A chosen
image is scaled down in the browser to fit 800 pixels and stored as a PNG; the server reads its
size from the file, so the layout can't drift from the image. Duplicating an event copies them.
"Try the demo" gives the demo event Lapstream's logo and made-up sponsors (`server/assets/demo-logos`, drawn by
`e2e/renderDemoImages.js`, `npm run demo:images`), which the overlay tests' fixture feed carries too, and its
made-up teams and pilots their logos and headshots. Their words are white, for the dark themes; the script
also draws each with dark words for the light theme's screenshots (`docs/screenshots/demo-logos-on-light`),
since an event holds one logo each. The headshots (`server/assets/demo-headshots`) are
photographs of people who don't exist, generated with ChatGPT, their backgrounds removed with `rembg`
(`isnet-general-use`). Each is a 512-pixel square as wide as the shoulders at its foot, so its bottom row is
clothing from corner to corner: the pilot grid stands a headshot on a tile's foot with nothing behind it, and a
transparent or pale row there would show the video under the shoulders.

## Styling

- Tokens live in `styles/overlays/tokens.css`; per-widget CSS in `styles/overlays/widgets/`.
  Overlay stylesheets are user-editable.
- **Three kinds of variable**, each in one place. *Theme* tokens are what a theme sets: the
  ground, panel and text, accent, positive, warning, danger, the result and pace-group
  colours, the font, the keyline width (0 for none) and the corner radius. *Derived* tokens,
  the second tier of `tokens.css`, are mixed from those with `color-mix()` in oklab, or are
  the same for every theme, and a theme leaves them alone. A widget's own layout variables
  (`--lineup-*`, `--timing-column-*`) are declared on its root, in its own file. A widget
  names a theme or derived token directly, never a second name for one.
- **One typeface, applied once.** `--overlay-font` is Barlow, bundled so a graphic is laid out
  alike on every computer, and only `.overlay-root` (`scenes.css`) applies it. A widget never
  names a font itself, or an event's own font would miss it (`e2e/overlayTheme.spec.js`). Text
  is `--overlay-font-weight-regular` (500) unless a rule says otherwise.
- **Derived from three colours.** The raised surfaces are the panel stepped towards the
  text (lighter on a dark theme, darker on a light one); borders the same, further;
  hairlines, scrims and outlines the text at an alpha; muted and dim text the text mixed
  into the panel; shadows the ground darkened. So a theme that sets ground, panel and text
  gets a consistent set of everything else.
- **Themes.** A built-in theme sets theme tokens on
  `.overlay-root[data-overlay-theme="<key>"]`, in `styles/overlays/themes/<key>.css`, inside
  the `overlays.themes` layer: `green-and-gold` and `light`, with the default `tokens.css`
  alone. Its key is listed in `raceStore/events.js` and `lib/overlayThemes.js` too.
  `e2e/themeContrast.spec.js` checks every one: text 4.5:1 on every surface and fill, and a
  mark whose colour is the message (a state, a result, a pace group) 3:1 on a panel.
- **Decoration hooks.** `.pilot-tile::before` and `::after` are left free for a theme to
  draw on, outside the markup so no tidy of the tile can remove them. Green and gold puts
  its gold facets there, in the tile's lower left, the one corner its graphics leave to
  the video.
- **Text on a coloured fill.** The accent and the state colours are drawn as text as well
  as fills, so they must read on the ground; text drawn on them is
  `--overlay-text-inverse`, the ground colour, which then reads on them in either kind of
  theme. A fill under `--overlay-text` (a place badge, the leader's) is a state colour
  mixed towards the panel, for the same reason.
- **Corners**: `--overlay-radius` is a panel's or a card's; `-small` (a half: chips, table
  headers, plots) and `-x-small` (a quarter: swatches, bars, lap chips) follow it. Pills stay
  fully round.
- **`--overlay-keyline-width` is registered as a `<length>`** (`@property`), so a theme's
  bare `0` is a length: unregistered, it made the frame's `calc()` invalid and moved every
  graphic on the scene.
- **Names are written out in full**, for the organiser editing a sheet: `--canvas-width`,
  `--overlay-font-size-x-large`, `.pilot-tile__lap-counter`, never `-w`, `-bg`, `-pad` or
  `xl`. One prefix, `overlay-`, for tokens, shared classes and the scene's structure; each
  widget's classes are BEM under its own block. Long names are kept readable with spacing,
  grouping and comments.
- **Layers** (`styles/overlays.css`), each beating the one before whatever the selectors:
  tokens, themes, customiser, base, resets, primitives, widgets, scenes. All are nested under one `overlays`
  layer, because the admin's Tailwind declares a `base` layer too and same-named layers
  merge. `resets` holds the `*` resets a widget needs to clear inherited type; it sits ahead
  of primitives so a reset can never undo a later decision. Scenes come last because placing
  a widget must beat the widget's own idea of its size.
- **An event's theme and overlay CSS.** The theme is chosen on the event's Colours view and
  reaches the overlays as `event.overlayTheme` in the feed, which `OverlayCanvas` puts on
  `.overlay-root` as `data-overlay-theme`, so a change shows without a reload. The overlay CSS,
  uploaded on its Overlay CSS view, is stored as `data/overlay-css/overlays-<eventId>.css` and
  linked by the canvas from `/media/overlayCss?key=<eventId>`. It is unlayered, so it beats
  every layer, the theme's included, without a more specific selector; it must not be wrapped
  in `@layer`, since inside one of ours its rules fall back under that layer's order. With
  none, the theme stands alone.
- **The theme customiser** (the event's Colours view, `ThemeValuesPanel.jsx`) sits
  between the two: the values an event picks reach the overlays as `event.overlayThemeValues`
  and the canvas writes them into the `overlays.customiser` layer, over the theme and under
  the overlay CSS. The server takes only the main colours, the keyline width and the radius,
  as `#rrggbb` or whole pixels, so a value can't carry CSS. The card imports
  `styles/overlays/theme-tokens.css` (the tokens and the themes, nothing else) to read the
  theme's own values and check contrast with `lib/overlayContrast.js`, the rules
  `e2e/themeContrast.spec.js` holds the built-in themes to.
- **Turned down:** writing the picked colours into the event's overlay CSS, which holds hand-written rules a picker
  would overwrite; and choosing the theme in an overlay's URL, as it is the whole event's branding. OBS 31 is the
  oldest supported, for `color-mix()` and relative colour syntax.
- **How a widget sizes** is declared in `registry.js` as `size`, and `scenes.css` lists each
  widget under one of four: *fill* (takes its slot and clips; the default, so a growing tower
  can't push its neighbours), *band* (the slot's width, its own height: lower thirds),
  *content* (its own size, top-left: the stat cards), *canvas* (the full 1920x1080: the
  pilot grid).
- **The panel is opt-in.** A widget that draws on the shared surface puts `overlay-panel` on
  its root element; a board whose cards or groups are the surface leaves it off. The pilot
  grids' top strip clears panels, so the scene shows through behind the track bar.
- **Colour and type rules.** A literal colour belongs in `tokens.css`, nowhere else; the one
  exception is the track line (`TrackLine.jsx`), which the admin's Track page draws too and
  which holds on any ground in its own light-in-dark colours. Text colours are opaque, not
  white at an alpha, so their contrast can be checked; hairlines and scrims are the
  exception, meant to take the colour beneath them. Type is in pixels: the
  canvas is scaled as a whole by OBS, so there is nothing for a relative unit to follow. The
  smaller and more uppercase the type, the wider it is tracked.
- **Channel colours** follow Betaflight's LED colours (white, red, orange, yellow, green,
  blue, violet, pink), so a pilot's colour on screen matches their quad. They are the same
  in every theme: they may be made brighter or more saturated, but never swapped for a
  theme's own. They are validated as a set: each clears 3:1 on the default theme's surfaces,
  and no two are closer than ΔE 15.7 under normal vision or any of the three
  colour-blindnesses, which is why they differ in lightness as well as hue. They are listed
  once, in `server/services/channelColor.js`, and reach the overlays and the admin pages in
  the feed's pilot `color`; the stylesheets hold no copy. Being identities, they are not a
  palette for other meanings. The pace-group colours are a theme's own, validated for
  neighbouring groups only, so their order matters.
- **A pilot's or team's colour** is drawn through `.overlay-identity` (`primitives.css`):
  the JSX sets the raw `--team-color` and `--pilot-color` inline (`identityStyle()`) and
  the stylesheet gives `--identity-color`. A team colour is held to the theme's OKLCH
  lightness range (`--overlay-identity-lightness-minimum` and `-maximum`), with relative
  colour syntax, so a navy team reads on a dark theme and a yellow one on a light theme;
  a channel colour, the feed's `color` for a pilot with no team, is drawn as given. A
  widget derives its own variable from `--identity-color` where a state must override it
  (`--marker-color`, `--lane-color`), since an inline value would beat the state's rule.
- `.overlay-root--composite` is the see-through skin for scenes keyed over something: the
  pilot grid scenes, and the between-heats boards over a photo. It makes only two surfaces
  see-through: panels (`--overlay-surface-1`, 78%) and table bodies (`--overlay-surface-data`, 86%).
  Table headers, chips and the pilot grid's tiles draw on the ground or the raised surfaces
  (`--overlay-surface-2`, `-3`), which are solid on every scene so they stay readable.
  Borders become hairlines. No backdrop blur: it costs a GPU pass per panel per frame in OBS.
- Tokens are declared on `.overlay-root` as well as `:root`, so a token built from another
  follows the skin. An event's overlay CSS must set its tokens on `.overlay-root`; a
  value set only on `:root` never reaches an overlay.
- Readability: overlays get watched on phones, where text becomes readable at about 14px.
  Text a viewer must read (values, stat labels, identity codes) should be ≥14px; decorative
  or inferable text may stay smaller. Survey before raising sizes — pinned layouts break.

## Checking an overlay

Build-green proves nothing about an overlay; look at it. See
[`dev-notes.md`](dev-notes.md#looking-at-an-overlay-playwright) for `npm run test:e2e` and
`npm run shot`.
