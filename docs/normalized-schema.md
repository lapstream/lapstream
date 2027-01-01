# Normalized Timing Schema

## Goals
- Provide a stable, source-agnostic shape for overlays and tooling.
- Make sources simple: a race system maps its data to a race frame, and our race control hands
  over a resolved race (Sources and the race frame, below); both surface health.
- Keep required fields minimal; allow optional fields with capability flags.

## Envelope (always present)
- `source`: `{ id, type }` — which source the adapter manager is running (`race-control`,
  `race-frame-file`, `race-frame-url`, `race-frame-replay`, `mock`, ...). Set when the source starts; the
  figures don't restate it.
- `status`: `{ state: connected|connecting|error|stale|idle, lastUpdateMs, lastError? }`
- `clock`: `{ now, latencyMs? }` (timestamps in ms since epoch)
- `capabilities`: `{ laps, rounds, teams, channels, sectors, speedTraps, pitStops, judging }` (booleans)
- `meta`: `{ adapterMeta?: {}, uptimeMs?, debug?: {} }`

## Race control (direct timing only)
- `raceControl`: race control's status for the race bar, set by the `race-control` source on
  every change and absent with any other source: `{ state, attempt, toneAtMs, ended,
  finaliseFromMs, lapsMayBeMissing, heatId, race, checks, allSeen, timer, splits, sounds, problem, nextSession }`
  ([`design/race-control.md`](design/race-control.md), "The race bar"). Replaced whole, never
  merged. **Sign-ins only:** an open connection (an overlay, OBS) never gets it
  (`server/services/feedView.js`); the overlays show the race as the feed's race.

## Core Entities
- `event`: `{ id, name, organiser, location, judgingEnabled, track, logo, sponsors, hasFormat, overlayTheme, overlayThemeValues }` — from the database, never the feed (see below).
- `pilots`: `[{ id, name, nickname?, code?, headshotId?, display?: { name?, nickname?, code?, headshotId? }, number?, team?, teamName?, teamId?, teamColor?, logoExt?, videoFrequency?, color?, meta? }]`
  - **`name` is the full name,** as on every other list of pilots the feed publishes: a pilot
    matched to our records carries the record's name, nickname and code
    (`adapters/adapterUtils.js`, `enrichPilots`), so an overlay's name setting picks the same
    name for the pilots in the race as for the rest ([`overlays.md`](overlays.md)). An entrant
    nobody matched keeps the source's callsign as `name`, with no nickname.
  - **`teamColor` vs `color`.** `teamColor` is the team's colour and is **null for a pilot
    with no team** — nothing should render team identity for a team that does not exist.
    `color` is the pilot's *display* colour: their team's when they have one, otherwise the
    colour of their **video channel** (`services/channelColor.js`). An overlay hands both
    to its stylesheet unchanged (`identityStyle()`, `lib/overlayColor.js`), which holds a
    team colour to the theme's lightness range and draws a channel colour as given, the
    same in every theme (`.overlay-identity`, [`overlays.md`](overlays.md), "Styling").
    The event roster (`standings.pilots`) and the identities on `derived.nextHeat` and the
    brackets carry `teamColor` alone: a pilot off the feed has no channel to colour them.
  - The channel colours are the standard LED bands, indexed to Betaflight's `LED_STRIP`
    colour table, so a pilot's marker matches the colour their aircraft is lit in:
    `≤5672` WHITE, `≤5711` RED, `≤5750` ORANGE, `≤5789` YELLOW, `≤5829` GREEN, `≤5867`
    BLUE, `≤5906` DARK_VIOLET, above that DEEP_PINK. Bands are exclusive at the lower
    bound, inclusive at the upper.
  - Keyed on **frequency, not band label**: R7 and F8 are both 5880 MHz, so they must
    colour identically. Note R4 (5769) is YELLOW even though the published Channels column
    omits it, and the whole of Lowband (5362–5621) is WHITE.
  - Resolved from the live frequency on every tick, so reseating a pilot onto a different
    channel between heats changes their colour with no stored state to go stale, and
    assigning them to a team later takes over automatically.
- `session`: `{ id, dbId?, heatDbId?: number|null, slotKey?: string|null, sessionName?: string|null, raceType?: individual|team, rankingMode?: consecutive|fastest_laps|race_result, startType?: lap_only|heads_up, scoringLaps?: number, raceDistance?: number|null, distanceOpen?: bool, judging?: off|advisory|judged, lapCount?: number|null, type: practice|qual|race|final, startTime?, inProgress: bool, finished: bool, timingMode?: live|sim, round?: number, heat?: number, heatId?: string, scoringProblems: [{ code, level, text, node }] }`
  - `rankingMode` is the race format: `consecutive` (qualifying — a timed window, each
    pilot's clock starts at their own first crossing, ranked on the best N laps flown back
    to back), `fastest_laps` (qualifying the same way, ranked on the average of the N
    fastest laps wherever they fell: FAI's option 2) or `race_result` (standing grid, common
    start tone, ranked on laps then total race time). It is the rule of the format group the race counts towards (the group of
    slot the race on the feed will fill, placed as its checkered is, else of the race the
    running order says is next in the session); a race outside the format defaults to
    `consecutive`.
  - `heatDbId` is the race being recorded (our `heats.id`), null between races. `heatId` is
    the timing feed's own name for it. `slotKey` is the format slot of the race on the feed:
    race control's race from staging on, or a feed's race where its checkered will put it, and
    the slot it filled once it has finished. Null between races, for a race that fits no slot,
    and without a format; never the race next, which `derived.nextHeat` names. The Race control
    page's strip opens on it as "now" ([`design/race-control.md`](design/race-control.md)). `judging` is how that race is judged, from its
    format group.
  - `scoringProblems` is what the operator has to know about how the race on the feed is
    scored, shaped as a Format page check (`node` is the scoring group, when there is one).
    The admin header shows them as a banner and the Format page lists them first among its
    checks. Codes: `no-format` / `not-in-format` (`warn`: the session gets the default
    rules), `format-fault` (`bad`: the format can't be evaluated), and
    `heads-up-scored-as-qualifying` / `qualifying-scored-as-heads-up` (`bad`: the timing
    system is starting the race one way and the rules score it the other). A feed shows
    how a race is started only by its pilots' own start times (`entrants[].startedAtMs`:
    every pilot with a lap has one in qualifying, none ever in a heads-up race), so the
    start check needs a lap flown. Warnings only: the rules stay as the format says. Built
    by `scoringProblems()` in `normalizeRace.js`.
  - `startType` (`lap_only` / `heads_up`) is **derived** from `rankingMode` in
    `raceStore.resolveSessionFormat()` and is not stored. It exists as a distinct value
    because the timing maths asks "does this race have a common start instant?", which is
    a different question from how the session is ranked.
  - `scoringLaps` is the N in "best N consecutive". A format group may override the event's
    default (`events.scoringLaps`, itself defaulting to 3); the resolution chain always
    ends in a number, so there is no "no window" state. It stays meaningful in
    `race_result`, where it drives the supplementary consecutive figure.
  - `raceDistance` is the laps actually flown — **a different number from the scoring
    window**: a heat can score best-3-consecutive while letting pilots fly five or six.
    `null` means an OPEN, time-limited distance, which `distanceOpen` mirrors as a flag.
  - **`lapCount` and `trackLaps` are two different numbers.** `lapCount` is the race
    distance (`= raceDistance`, so **null on an open heat**) and is the lap counter's
    denominator and what `finished` is measured against. `trackLaps` is how many laps the
    distance graphics lay out and is always a number: `raceDistance` when fixed, else
    `max(scoringLaps, leaderLaps + 1)` so an open heat's bar grows with the leader and the
    leader is never pinned on the final line. Computed server-side
    (`raceDeltas.resolveDisplayDistance`).
    Do not collapse them. Using the growing figure as the counter's denominator shows every
    leader permanently on the last lap of a race that has no last lap.
    Neither is read from the feed, which only ever states a time cap.
    See [`design/ranking-modes.md`](design/ranking-modes.md).

## Timing Data
- `laps`: `[{ pilotId, idx, lapTimeMs, valid: bool, status, struck, flags?, sectors: [{ idx, lapIdx, sectorTimeMs, intoLapMs, sectorNumber }], speedTraps?, pitStops? }]`
  - A sector's `sectorTimeMs` is null when a split at either end of it was missed. `intoLapMs` is how
    far into the lap it ended, from a source that says so (null otherwise), which places a split
    after a missed one.
  - `lapTimeMs` is null for the lap in progress, which a source that times sectors may list
    with the sectors banked so far (the mock does).
  - `status` is the lap's tone, decided by `toneLaps()` so overlays only map it to a colour:
    `event-record` (at or inside `derived.eventBest.lapMs`, so the event's fastest lap, never
    just the race's), `pilot-best` (the pilot's own fastest this race), `regular`, or null with
    no time. Every lap equal to a best carries its tone, as on the sector board and the recap
    board.
  - `struck`: a judged race's penalty says the lap doesn't count (see Judging below). It is
    `regular`, never a best.
  - **A lap has no wall-clock time.** No source supplies one, so there is no field for it.
    Anything needing "when did this pilot cross" uses crossings — cumulative durations from
    the race start, see `lapModel.buildCrossings()` — turned into an instant with the race's
    own anchor where one is needed: the race's start with a common start, else the pilot's own
    ("Sources and the race frame", below).
- `lastLapsByPilot`: `{ [pilotId]: { idx, lapTimeMs, speedTraps?, pitStops? } }`
  - `speedTraps`: `[{ trapNumber, lapStart, lapFinish, speedKph }]`
  - `pitStops`: `[{ stopNumber, lapStart, lapFinish, timeMs }]`

## Transient Callouts (optional)
- `derived.calloutsByPilot`: `{ [pilotId]: [{ id, type, label, value, unit, display, lapIdx?, createdAt, expiresAt }] }`
  - `type`: `speedTrap | pitStop`
  - `display`: pre-formatted string (e.g., `31.5 kph`, `22.9s`)
  - `expiresAt`: ms since epoch; overlays should render until the server removes expired entries.
  - Callouts live for a fixed TTL (5s, set per adapter via `createCalloutTracker({ ttlMs })`).
    Expiry is the server's job — overlays render whatever they are given and must not
    filter on `expiresAt` themselves.
  - **A pilot whose callouts have expired must be published as an empty array, not
    omitted.** Because `setState` merges (see Working out the figures), dropping the key leaves
    the pilot's last callouts in the store permanently and the overlay keeps showing a
    speed trap from minutes ago. `calloutTracker.update()` already handles this: it
    returns empty arrays for pilots it has previously published, so publish its whole
    result rather than picking keys out of it.
  - Callouts already on screen when a race finishes are left to live out their TTL; only
    *new* callouts stop being raised. A trap set on the final lap is not yanked away the
    instant the race is flagged finished.

## Judging (optional)
- `capabilities.judging`: true when the active event has judging enabled.
- `derived.judgingQueueAll`: `[{ id, heatId?, pilotId?, lapIdx?, timestamp, reason, status, createdBy, resolvedBy?, resolvedAt?, note?, recordingId?, markerOffsetMs?, mine }]` ordered FIFO by `createdAt`.
  A flag raised on a race marked Not a race is left out.
  **Not every connection gets it** (`server/services/feedView.js`, [`design/logins.md`](design/logins.md)):
  an open connection (an overlay, OBS) gets no queue at all, a judge's sign-in gets only the
  flags it raised, and the head judge's or an admin's gets every flag. `mine` marks the
  connection's own. `GET /api/feed` (admin) returns every flag, without `mine`.
- `derived.underReview`: `[pilotId]`, the pilots with a flag waiting on the head judge in the
  race being judged: the race on the feed, else the last to finish, so the marks stay up
  while the head judge decides after the checkered. Overlays mark them; empty once each flag
  is decided. See
  [`design/judging-penalties.md`](design/judging-penalties.md).
- Each queue entry carries `heatId`, the race the flag was raised in, and `lapIdx`, the lap the
  pilot was flying when flagged (null for a flag on a race already finished).
- **Judged mode** (`session.judging` is `judged`): the race's penalties apply on top of the
  feed, in `judgedScoring.judgeLiveRace()`, which the figures call for every source. The usual fields carry
  the judged figures: `totalsByPilot` (`laps`, `totalTimeMs`, `bestLapMs`, `position`), the
  gaps and battles, `lapProgressByPilot`, the bests and deltas, `totalRaceTimeByPilot` and
  `finishByPilot`. The field is ranked by the rule the result is declared by
  (`raceRanking.js`), the feed's position breaking ties, whether or not anyone has a penalty.
  A pilot struck a lap or given laps off is compared in the gaps at the same judged lap as
  everyone else; `positionByPilot` and the track graphics keep the real crossings, but its
  `racePosition` is the judged position. A `seconds` penalty is pending until
  `session.finished`. How the graphics show them: [`overlays.md`](overlays.md).
- `derived.adjustmentsByPilot`: `{ [pilotId]: { timing: { laps, totalTimeMs, bestLapMs },
  lapsOff, secondsAdded, secondsPending, disqualified, list: [{ penaltyId, name, kind, amount,
  lapNumber, status }] } }` — what a judged race's penalties did to each pilot who has one,
  beside the feed's own figures (`timing`), for the chip beside the lap counter or the recap's. `status` is
  `applied`, `pending` (seconds before the finish) or `lap-not-found` (the feed has changed
  the lap since, so it strikes nothing). Empty in a race that isn't judged.
- `markerOffsetMs` is the flag's position in that race's recording; see
  [`design/judging-system.md`](design/judging-system.md).

## Scoring / Control
- `totalsByPilot`: `{ [pilotId]: { laps, bestLapMs?, avgLapMs?, points?, position? } }`
- `standings` (optional): `{ rankingMode, startType, scoringLaps, raceDistance, distanceOpen, pilots, totalsByPilot, lastLapsByPilot, timedLapsByPilot, bestSectors }`
  - Each pilot's figures across the event, from `getStandings()` in
    `server/services/raceStore/standings.js`. **Not a ranking**: the format's groups rank
    pilots, on the boards (`derived.liveBoard` / `derived.boards`). The records, the
    personal-best deltas and the boards' consistency figures read these.
  - What counts is each slot's counting race (the race picked by hand, else its newest) as that
    race shows it: its saved result, else its own record (`v_slot_laps` / `v_slot_results`,
    migration 79; [`design/slot-races.md`](design/slot-races.md)). Plus the race being flown: the
    event's newest timed race until it finishes, which takes its slot at the checkered. A finished
    race in no slot counts for nothing, so an event without a format has only the race being
    flown.
  - `totalsByPilot[id]`: `{ laps, lapsTimed, bestLapMs, bestLapNumber, bestConsecMs,
    bestConsecLaps, bestFastestAvgMs, scoringLaps, avgLapMs, lapConsistencyPct, lapConsistencyBands,
    topSpeedKph, pitStopCount, pitStopMs }`. `laps` counts credited laps; `lapsTimed` and
    everything time-derived use only laps with a time.
  - `topSpeedKph` is the pilot's fastest reading from any speed trap across the event's
    finished races (null with none); a reading on a lap with no time doesn't count.
    `pitStopCount` and `pitStopMs` are every pit stop, counted and summed. In a relay the
    timing "driver" is the team, so these are the team's. Worked out by
    `trapsAndStopsByPilot()` in `raceDeltas.js`, as the race recap's are.
  - `totalsByPilot[id]` carries `bestLapNumber` and `bestConsecLaps`
    (`[{ lapNumber, lapTimeMs }]`) alongside the figures they belong to: which lap the
    pilot's best was, and the laps their best window is made of. Both exist so
    `derived.eventRecords` can attribute and break down a record without running the
    window search a second time somewhere else. `bestLapNumber` is null for a pilot with
    no laps; `bestConsecLaps` is `[]` for one with no valid window.
  - `rankingMode`, `startType`, `scoringLaps`, `raceDistance`, `distanceOpen`: the format of
    the race in progress, as `raceStore.resolveSessionFormat()` resolves it — see the
    `session` shape. `bestConsecMs` is each pilot's best window at this `scoringLaps`, and
    `bestFastestAvgMs` their best one-race average of that many fastest laps: the personal
    best a `fastest_laps` race's "TO PB" is measured against.
  - `rulesFrom`: where those rules came from: `{ session, group: { id, title } | null,
    hasFormat, fault }` — the session's name, the scoring group (null for the default
    rules), whether the event has a format, and why it couldn't be evaluated if it couldn't.
    Null without an event. `session.scoringProblems` is worked out from it.
  - `timedLapsByPilot`: `{ [pilotId]: [{ heatId, sessionId, lapNumber, lapTimeMs, sectorsMs }] }` —
    every timed lap the pilot has flown this event, with the heat, session and lap number it
    was, oldest race first. A typed-in race's laps come ahead of every race flown, as it wasn't
    flown at a time we know. A lap's session is the one its race's slot runs in. `getStandings()`
    already loads these rows to build the aggregates above; the lap
    prediction (`derived.paceByPilot`) weighs recent heats more, leaves lap 1 out of a
    pilot's usual lap and measures each session's lap 1, so it needs all three. Kept rather
    than queried a second time elsewhere. `sectorsMs` is the lap's stored splits in sector
    order, null where one is missing, or null for a lap with none: what the sector
    predictions are split by. The sectors are those of the race on the feed, or between races of the last
    one timed through any: a lap flown with race control's split timers elsewhere has times only for the
    stretches of track the two share (`server/services/sectorStretches.js`,
    [`design/split-timing.md`](design/split-timing.md), 11).
  - `bestSectors`: `{ [sectorIdx]: { ms, pilotId } }` — the event's fastest stored split per
    sector and who set it, from `lap_sectors`, leaving out laps the event isn't scored from;
    strictly faster wins, so the first to set a time keeps it. By the same sectors as `sectorsMs`, so
    one a split timer has moved into starts again. The sector board's
    `event-record` tone and `derived.sectorRecords` are the best of this and the race in
    progress.
- `derived.sectorRecords`: `{ sectors: [{ idx, ms, display, pilotId, setThisHeat }],
  idealLap: { ms, display } | null }` — the sector records card, ready to render: the
  event's fastest split for each sector 1..N (nulls for a sector nobody has timed), who set
  it, and whether the race in progress holds it; then the ideal lap, the sum of the records,
  null until every sector has one. Built with the boards and `eventRecords` between heats,
  from the stored records alone. Empty on a feed with no sectors.
- `derived.gapsByPilot`: `{ [pilotId]: { ahead?, behind?, leader? } }`, each `{ ms?, display? }`.
  Scoped to the **current race only** — unlike the ranking-mode deltas, these never
  consider other heats. `ahead` is the gap to the pilot directly in front, `leader`
  the gap to P1 (the overlays label these "GAP" and "TO P1"), `behind` the gap to the
  pilot following.
  - `display` is what overlays render, and is always a **magnitude**: a leading `-`
    plus three decimals (`-1.234`), `0.000` for the leader, or `-` for a pilot with
    no progress yet. Where the pilot ahead *is* the leader, both gaps show the same
    figure.
  - `ms` is for calculation, not display, and **its sign is not meaningful**. Two
    pilots are compared at the last timing boundary they have both crossed, while
    ranking is by progress, so a pilot who reached that boundary first can already
    have been overtaken — the raw value then reads negative until the next boundary.
    Never branch on `ms` being positive; use `display`, which takes the absolute
    value. Producers should treat positive as "behind" by convention.
  - Built by `computeRaceGaps()` in `server/services/raceDeltas.js`; no source computes
    its own. Omitting this key leaves it permanently
    empty (see the `setState` merge note under Working out the figures) and every overlay
    silently shows `-`.
- `derived.displayOrder`: `[pilotId]` in **roster order, not ranking** — overlays use it to
  keep a pilot's tile in a stable place while positions churn. Built by
  `computeDisplayOrder()` in `server/services/raceDeltas.js`: video frequency first, then
  callsign, then pilot id, with pilots that have no frequency sorted last. The timing
  tower's frequency-ordering mode reads it, so a source that supplies no
  `pilot.videoFrequency` quietly gets callsign order instead.
- `derived.liveBoard` and `derived.boards`: rankings ready to render. `liveBoard` is the one
  the race in progress counts towards — the qualifying ranking while qualifying runs, each
  final while it runs, also when one group holds several (`rankByLineup`) — and is what an overlay shows unless its URL names a board
  (`?board=`). `boards` holds every board the event's format names (a Board node's `name`),
  keyed by that name; `{}` for an event without a format. A board is
  `{ name, title, asAt, sections: [{ label, figure, figureLabel }], rows, seededInto,
  paceClusters, consistencySpread, hasTopSpeed, hasPitStops }`; `name` is null on the live board. `title` is that of the
  ranking the board reads, with the side after it for a class filter ("Event result, Pro").
  `hasTopSpeed` / `hasPitStops` say whether anyone on the board has a reading, so a column
  can stay hidden until someone does: the feed can't say an event has traps or pit stops
  before the first one. Built by `buildBoards()` in
  `server/services/boards.js` from the format engine's evaluation; see
  [`design/format-graph.md`](design/format-graph.md). Races outside the format rank nothing:
  an event without a format has no boards (`liveBoard` null, `boards` `{}`), and a session
  the format doesn't run has no live board.
  - A page opened with `?category=<id>` asks for one [category](ideas/entrants.md#categories)'s leaderboards by the same
    parameter on its WebSocket address. Its connection gets every board with only that category's pilots, placed among
    themselves, their gaps and pace groups too (`services/categoryBoards.js`), and `derived.category`, `{ id, name }`, for
    the title. A category that has been removed gives `category` null and no boards. `derived.categories`, on every
    connection, is the `{ id, name }` of each one there is, for the overlays' options, and never says who is in them.
  - `asAt`: the last race that counts towards the board, `{ nameInRound, roundName }`, which the
    leaderboard says it is at the end of; null before the first. Not `derived.lastRace`, the event's
    last race: during the first final that is still qualifying's.
  - `sections`: a board fed by one group has one section; a stacked board (the event
    result) has one per row of its Standings node, or per line-up when a row's group ranks its
    line-ups one after another, and each row carries its `section` label.
    `figure` is `"time"`, `"points"` or `"wins"`, and `figureLabel` is the header for the
    scoring column: `"3 LAP"`, `"TOTAL"` (a race time), `"POINTS"` or `"WINS"`. Seats still
    waiting for a pilot ("A · 1st" before the A final has run) are left out.
  - `seededInto`: the later line-ups the board's pilots are heading for as it stands, best first:
    `[{ code, pilotIds }]`, `code` the line-up's own (`"A"` for the A final) and `pilotIds` in board
    order. The leaderboard groups by it. It follows who is really in each line-up, so a withdrawn
    pilot is in none and one moved by hand is where they were put; a pilot in none is going nowhere
    from this ranking. `[]` before a race is flown, on a stacked board, for a ranking that seeds
    nothing but a bracket or a single seat (a B final's winner moving up), and where the line-ups
    mix the ranking (heats dealt fast and slow). Built by `seededInto()` in
    `server/services/seeding.js`, with the race in progress counted, unlike `derived.seeding`.
  - `rows`: `[{ pilotId, position, section, scoringMs, points, wins, pointsBehind, deltaMs,
    deltaDisplay, scoringDisplay, gapAheadMs, gapAheadDisplay, leaderGapDisplay, status,
    achieved, laps, bestLapMs, lapConsistencyPct, lapConsistencyBands,
    lapConsistencyProvisional, topSpeedKph, pitStopCount, pitStopMs, lapsRatio, placesGained, baselinePosition, enteredBoard,
    inCurrentRace, clusterId }]`, in board order. Dressed by `dressBoard()` in
    `raceDeltas.js`, so every board reads the same.
  - **The race in progress moves a board.** It joins the group it counts towards as a
    provisional run, so a pilot setting the best window right now climbs the board before
    the laps reach a slot. Only in a group ranked on each pilot's best window: there a live
    figure can only improve a pilot. A race-result group waits for the flag. Once the race
    fills its slot it is not joined again, so nothing is counted twice.
  - `deltaDisplay` is the gap to the leader on the scoring metric: `0.000` for P1, `+x.xxx`
    for everyone else, `-` for a pilot with no qualifying figure. `scoringDisplay` is the
    figure itself, which is what a `race_result` board's column shows instead.
  - On a **points** board `scoringMs`, `deltaMs` and `gapAheadMs` are null, `points` is the
    pilot's total, `pointsBehind` the points to the leader, and the displays are points:
    `scoringDisplay` `"27"`, `leaderGapDisplay` / `gapAheadDisplay` / `deltaDisplay` `"0"`
    for the leader and `"-5"` behind. `status` is null — a record tone is about times.
  - On a **wins** board (a final run until someone has won N races) `wins` is the pilot's
    races won and `scoringDisplay` that count (`"-"` before they have raced). The gap
    displays are all `"-"`: the pilots behind the winner rank on summed finishing
    positions, which a count of wins does not measure. No `status`, no pace groups.
  - `gapAheadDisplay` / `leaderGapDisplay` are gaps along **this board** — to the pilot
    one place above, and to the pilot topping it — on the scoring metric. They keep the
    gap columns' leading `-`, while `deltaDisplay` keeps the metric column's `+`; same
    magnitude for the leader gap, two long-standing conventions. Do not fill a
    leaderboard's gap columns from `derived.gapsByPilot`: that is the current heat only,
    so it compares rows standing nowhere near each other on the board and is blank for
    every pilot not flying.
  - `placesGained` / `baselinePosition` / `enteredBoard` are movement in the movement heat
    (the heat running now, else the last to finish): the same board evaluated without that
    heat's race is the baseline. `enteredBoard` marks a pilot who had no place to move from
    -- no figure before the heat, or no seat on the board at all. All null when there is no
    race to measure: nothing has finished, or the movement heat fills no slot and is not
    joined live.
  - `lapConsistencyProvisional` says that figure rests on fewer than ten laps, which is
    where a single lap stops moving it by a third. It is published, not hidden: at an event
    of three-lap samples five pilots scored 100% by accident and the figure's correlation
    with finishing position collapsed from -0.57 to -0.09, so a graphic needs to be able to
    draw the doubt. See `CONSISTENCY_SAMPLE_LAPS` in `services/raceDeltas.js`.
  - `lapConsistencyPct` is the share of the pilot's laps within 10% of their own best,
    event-wide, `null` under three laps. `lapConsistencyBands` is the same laps as a
    distribution: ten `{ count, ratio }` bands 5% of their best wide, **in the order they
    are drawn** — index 0 is 45% off or worse (open-ended), index 9 is within 5%. `ratio`
    is the bar height against the pilot's own tallest band, decided server-side like
    `lapsRatio`. The two right-hand bands together are `lapConsistencyPct`, so the figure
    and the chart cannot disagree. Both are event-wide with no live counterpart, so they
    move only when laps reach the database. The lineup boards draw the bands; see
    `consistencyBands` in `raceStore/standings.js` for why 5% and why the left band is open.
  - `status` is the tone for the delta: `record` for whoever holds the board's best,
    `regular` otherwise, `null` with no qualifying figure. Only those two apply — the
    figure is the pilot's own best by definition, so it can never sit against their
    personal best the way a single race's can.
  - **The pilot grid's window-delta row reads the live board too**, not
    `pilotDelta.consecDeltaMs`. The timing tower can share a scene with the grid in a
    4-pilot layout, and both label the figure the same way; a tile and a board disagreeing
    about one pilot reads as a fault rather than as two scopes. The race-scoped figure stays
    published for "TO PB", which is deliberately this race against the pilot's own best and
    is what keeps a tile moving while the standing above it holds steady.
  - `achieved` is whether the pilot has met the group's criterion (on a points board, has
    raced in it). Those who have rank above those who have not, by metric; the rest follow
    by laps completed, then by best lap. That last tiebreak matters more than it looks:
    early in an event's first heat NOBODY has a valid window, so the whole field is tied and
    pace is all there is to order it by. `position` is already applied, so an overlay
    renders the rows in order and never re-ranks.
  - Do **not** rank a leaderboard on `totalsByPilot.position` (position on track this
    heat) or order it by `derived.displayOrder` (roster order, see above). Both are
    current-race values and both put the pilot holding the best window wherever they
    happen to be running.
  - A group's board lists every pilot seated in it, and anyone who has flown in it, so a
    pilot who crashed on lap one is still on the board, and last.
  - Also published with **no source running**, built by `standingsState()` in
    `server/index.js` — at boot, whenever the active event changes, and after every format
    edit. Between heats
    and before an event there are no frames, and a leaderboard that sits blank through the
    parts of the day it is most wanted is the wrong answer when the figures are already in
    the database.
  - `clusterId` is the pace group the pilot landed in — see the board's `paceClusters`.
    Null on a board without pace groups; a pilot with no qualifying time gets the `"none"`
    group rather than a null.
- A board's `paceClusters`: `[{ id, index, label, count, minMs, maxMs, rangeDisplay,
  pilotIds }]` — the field split into **pace bands**, fastest first, ready to render. Only a
  time board of one section has them: pace is a time, and a stacked board is several fields.
  A band holds every pilot within a fixed percentage of the leader's scoring time:

  | band | off the leader | label |
  |---|---|---|
  | `c1` | 0–2% | Leaders |
  | `c2` | 2–5% | Front runners |
  | `c3` | 5–10% | Contenders |
  | `c4` | 10–15% | Chase pack |
  | `c5` | 15–30% | Pursuit pack |
  | `c6` | 30–60% | Rear pack |
  | `c7` | 60–100% | Tail enders |
  | `c8` | 100%+ | Backmarkers |

  Plus `"none"`, a trailing block for pilots with no qualifying time — there is nothing to
  measure them against, so they are not banded. `rangeDisplay` is the band's span in whole
  seconds (`"63-64s"`, or `"~61s"` when it is flying one time).
  - **Empty bands are dropped, occupied ones keep their identity.** That is what collapses
    a close heat to one or two groups, while `id` and `index` still say which band it is —
    so a band's colour means the same thing in every race. The leader is 0% off themselves,
    so `c1` always has someone in it and a single-band field is always "Leaders".
  - **Why the server bands them.** It is a derived value like any other: computed once here
    so the pace spread overlay, the timing tower and anything added later agree about who
    is in which band. Colours are **not** published — a band's hue is the overlay's
    business. See AGENTS.md, "Architecture rules".
  - **Why fixed bands and not clustering.** A gap-finding clusterer was tried: a real
    single-class field is a continuum (a 37-pilot heat had no gap above 7.4x the 0.2s
    median), so it reported one group of 36 plus a straggler.
  - Fixed bands also mean the grouping is **stable tick to tick**, so nothing renames
    itself mid-race when a pilot improves by a tenth, and in a close heat nobody is
    captioned a backmarker for being two percent off the pace.
  - The cost is at the other end: on a field spread wide enough, everything past 15% lands
    in one band. Add another threshold above rather than widening the ones below — an empty
    band costs nothing.
- A board's `consistencySpread`: `{ medianPct, sampleLaps, sampled, plotted, thin }` — where
  the field's consistency sits, so the form chart can split its quadrants without deciding
  that for itself. Null when nobody has a figure yet.
  - `medianPct` is the **median**, not a fixed line, because there is no fixed line to
    draw: the same figure spans 3–51% across a well-flown regional qualifier and 25–100%
    across an event of three-lap samples, so a line at 50% would describe the event rather
    than the pilots.
  - It is computed over pilots whose figure is **not** provisional (`sampled` says how
    many that was, `plotted` how many have a figure at all). When nobody clears
    `sampleLaps` the whole field is used and `thin` is true — a chart still gets a line,
    and can caption it honestly.
- `derived.brackets`: every bracket in the event's format, ready for the bracket overlay to
  draw; `[]` without one. Built by `buildBrackets()` in `server/services/bracketBoards.js`,
  one per node group:
  `{ id, title, result, bracket, elimination, seatsPerRace, next, focus, races, smallFinal, final, pilots }`.
  - `result` is what the event result its pilots finish in is called (`"Pro"`) where the event has several,
    else null. A place "in the event" below is then a place in that result.
  - `bracket` names the chart and how it is run (`"FAI, 16 pilots, double elimination"`);
    `elimination` is `double` or `single` (no losers' side); `next` is `{ race, code, title }` for the
    bracket's race that runs next, or null; `pilots` are the identities (as `nextHeat.pilots`)
    of every pilot it names, because a bracket can name entrants who have not raced yet.
  - `focus` is what the bracket overlay's follow view frames: `{ race, races, last }`. `race`
    is the race up next, else the first still to run, else the final (a grand-final reset is
    the final's box). `races` is that race, the races in its `feeds` and the races whose
    `feeds` it is in. `last` is the race run most recently, or null.
  - `races`: every race but the finals, in running order:
    `{ id, code, title, side, stage, column, feeds, state, seats }`. `side` is `winners` or
    `losers` (every race of a single elimination is `winners`); `column` is its depth (1 for the first round, else one more than the races that
    seat it); `feeds` are the races on its own side whose top places go into it, the lines a
    bracket draws. `state` is `done`, `next`, `running`, or the running order's slot state
    (`ready`, `wait`...).
  - A seat is `{ pilotId, label, place, outcome, provisional, from }`: in seat order until the
    race has run, with `label` (`"R7 · 2nd"`) where no pilot is known yet, and `from` (`"R7"`)
    where a known pilot came from a race of the bracket not in `feeds` (a drop from the
    winners' side), else null; then in finishing order with `place` and `outcome` (`through`,
    `drop` to the losers' side or a semi-final's to the small final, or `out`) and no `from`.
    An `out` seat's `finishes` is where it finishes in the event, as in `nextHeat.stakes`;
    null for any other.
  - `final` is one box however many races decide it: `{ id, code, title, kind, state, feeds,
    seats, round, winsNeeded, resetNeeded, ironman, winner }`. `kind` is `single`, `wins` (run until
    someone has `winsNeeded` wins; seats carry `wins` and `positionSum`, and `round` is the round
    under way or next) or `reset` (a heads-up grand final, run again if the losers'-side
    pilot wins it: `resetNeeded`). Seats carry `cameFrom`, the side that put them there.
    `ironman` is `{ pilotId, state }` when a MultiGP final has the Ironman clause, else null:
    the top qualifier, who wins by winning the first final race if unbeaten in the bracket.
  - `smallFinal`: a single elimination's race between the semi-finals' other places, for the
    places below the final, as a box like `final` (always `kind` `single`); null without one.
    `state` is `on` while that can still happen, then `won` or `off`.
    `winner` is set once it is decided.
- `derived.throughGap`: `{ places, byPilot }`, or null in a race with no cut (outside a bracket,
  a final, any race not heads-up, or between races). `places` is how many of the race's top
  places go through. `byPilot` has every pilot below the cut, each with how far they are from
  the pilot holding the last place through: `{ toPilotId, position, gapMs, gapDisplay, band,
  lapsDown }`, so fourth's gap is to second as well as third's. `gapMs` is a magnitude and
  `band` is as on a battle; with `lapsDown` above 0 the time is out of date. Built by
  `computeThroughGap()` in `server/services/raceDeltas.js`, from the cut in `stakesOf()`.
- `derived.seeding`: where each ranking of the event's format seeds its pilots; `[]` without a
  format. One entry per ranking outside a bracket that fills a later race's line-up:
  `{ ranking, title, complete, races, cuts, result, out }`. Built by `seedingOf()` in
  `server/services/seeding.js`, with the boards. Commentary reads it for the run-down when
  qualifying completes; nothing else publishes a final's line-up before it is the next heat.
  - `complete`: the ranking's last slot is filled, or its session stopped. Until then no seat
    it fills is settled. Worked out from the races as recorded, never with the race in
    progress joined, so the last qualifying heat does not complete qualifying at its green.
  - `races`: `[{ race, lineup, title, pilotIds }]`, each line-up it seeds. `race` is the
    group's id; a bracket race is named by its id in `derived.brackets`, whose seats say who
    is in it, so its `pilotIds` is null. Any other race lists its pilots in seat order, null
    for a seat still waiting. A race stays listed once it has run.
  - `cuts`: `[{ race, title, place, pilotId, behind }]`, the best-placed race first, so the first
    is the A final. A bracket counts as one, titled `bracket`. `place` and `pilotId` are the last
    seat as the ranking stands, and `behind` is `[{ pilotId, place, gapMs }]`, every pilot below
    it with a time. A projection until `complete`. `behind` is empty for a ranking not on time.
  - `result`: what the one event result the ranking leads to is called, where the event has several; else null.
  - `out`: `[{ pilotId, place }]`, the pilots the ranking seeds nowhere, with their place in
    it, best first. Empty until `complete`: before then a pilot not yet seated may simply
    not have raced. `place` is null where the ranking leads to several results, as after
    qualifying together before each class's finals: it is a place in none of them.
  - A bracket's own races seeding one another are not here; `derived.brackets` says where
    each place goes.
- `derived.commentary`: `{ lines: [{ id, atMs, heatId, kind, text }] }`, the latest 20 lines of
  the active event's race commentary log, newest first, written ready to show. The ticker and the
  Broadcast page's Commentary panel read it; nothing formats or rewords it. `kind` says what the line is about
  (`server/services/commentary/kinds.js`) and `atMs` is the server's clock. A snapshot path,
  replaced whole from the log each time, and part of the database republish, so it follows an
  event switch and survives a source starting or stopping. The whole log, with each line's
  values, is `GET /api/events/{id}/commentary`. See
  [`design/race-commentary-log.md`](design/race-commentary-log.md).
- `derived.speech`: `{ listening, file, lines: [{ id, decision, afterMs }] }`, what the speech
  feed has done with the commentary, for the Commentary panel
  ([`design/speech-feed.md`](design/speech-feed.md)). `listening` is how many voices
  are on the speech stream saying "done"; `file` is the path of the text file each line is
  written to as it goes out, null for anyone but an admin. `lines` are the latest 40 lines' decisions, by commentary line id,
  oldest first, then the lines still waiting: `decision` is `said`, `stale` (too old by its
  turn), `superseded` (a newer line made it out of date), `cleared` (a new event) or `waiting`;
  `afterMs` is how long after it was written a said line went out, else null. Replaced whole
  when any of it changes, and survives a source starting or stopping.
- `derived.teamBoards`: every Team standings node in the event's format, keyed by its name;
  `{}` without one. The `team-standings` board and `team-standings-card` read it (see
  [`overlays.md`](overlays.md)). Built by `buildBoards()` in `server/services/boards.js`:
  `{ name, title, asAt, scoring, counting, status, rows }`, `asAt` as on a board.
  - `scoring` is `places` (the lowest sum of the counting pilots' places wins) or `points`
    (points per place on the node's scale, most wins); `counting` is how many of each team's
    best pilots count, null for all of them. `status` is what is known of the pilot ranking
    the teams are taken from (`final`, `prov`, `none`).
  - A row is one team, best first: `{ teamId, name, color, logoExt, place, tied, total,
    complete, counted, pilots }`. Teams level on total and on their best pilot share a `place`.
    `complete` is false for a team with fewer pilots than count; scored on places, those
    rank below every full team. `counted` is how many of its pilots count (fewer than
    `counting` for a short team). `pilots` are the team's pilots in the ranking, best first:
    `{ pilotId, place, points, counts }`, with `counts` marking the ones that score.
  - A pilot's team is their own (`pilots.teamId`), read when the format is evaluated. A pilot
    with no team counts for none.
- **Voids and awards.** Every timed lap in `laps` counts in the race's own figures: the feed
  publishes a scored *count* (`entrants[].scoredLaps`) but need not say which lap was voided,
  and a void can renumber the laps after it, so `timedLaps()` in
  `raceDeltas.js` keeps them all. Voids and awards are handled instead by:
  - `results.scoredLaps` (migration 21) — the official count, resolved per heat in
    `getStandings()` (`totalsByPilot.laps` vs `lapsTimed`). Handles **awards**; never acts on
    a count below the laps we hold.
  - The official result of the format slot the heat fills (migrations 32, 44 and 65) —
    typed in, which says which lap went. A heat whose count disagrees with its laps raises
    the `check-laps` check on its slot (`lapCountMismatches` in `raceStore/heats.js`).
  - **An untimed credited lap counts toward the lap count and nothing else** (verified
    against published results): total time, average lap (divides by timed laps), best lap
    and the consecutive window all exclude it.
- `event`: **owned entirely by the database, never by the timing feed.**
  `{ id, name, organiser, location, judgingEnabled, track, logo, sponsors, hasFormat, overlayTheme, overlayThemeValues }`, built by `eventState()` in
  `server/services/databaseState.js` from the active event row. `judgingEnabled` is whether any race of the
  event's format is judged: the mode is set per format group, and the race on the feed
  carries its own as `session.judging` (`off`, `advisory` or `judged`; see
  [`design/judging-penalties.md`](design/judging-penalties.md)). `organiser` and `location` are branding for
  the pilot grid's title block (rendered as `"<organiser> - <location>"`) and are edited on
  the Events page; both are null until set. `track` is the line of the course drawn on the
  Track page: `{ points, timingPoints, aspect }`, the points as `[x, y]` fractions
  of the drawing area in race order from the start/finish line, the timing points as `{ id, along }` in course order, `along` how far
  round the lap each is (0..1), and that area's width
  over its height. Null until the course has three entries, the fewest that make a loop. The server works it out from the course
  (`server/shared/trackLine.mjs`), and the track map overlay draws the curve through the points with the same module.
  `logo` (null with none) and `sponsors` are the images uploaded on the event's Images view, each
  `{ src, alt, w, h }`: `src` a path under the server's `/media`, versioned so a replaced image
  loads afresh, and `w` and `h` its natural size, read from the file when it was stored, so a
  layout can be sized before the image loads. The logo is drawn in the title block and in a
  pilot grid's empty cells; the sponsors are the sponsor row, in this order. `sceneImage` is the
  event's own scene picture, also uploaded on its Images view, as `{ src }` (versioned the same
  way): drawn behind every overlay in place of the theme's, null when the theme's is drawn.
  `hasFormat` is whether the event has a format yet; the Dashboard offers the demo while it has
  none (`POST /api/demo`). `id` is the event's, the key its overlay CSS is fetched by
  (`/media/overlayCss?key=<id>`), null with no event. `overlayTheme` is the built-in theme the
  overlays draw in (`default`, `green-and-gold` or `light`), set on the event's Colours view;
  the overlay CSS goes on top of it ([`overlays.md`](overlays.md), "Styling").
  `overlayThemeValues` are the theme values picked on the same view, laid over the theme
  and under the overlay CSS: an object of token name (without `--overlay-`) to a `#rrggbb`
  colour or a whole-pixel length, `{}` with none.
  The figures deliberately emit **no** `event` block. The frame's `race.className` is the
  race's class, not the event, so publishing it here would
  overwrite the real event name on every frame — it lives on `session.name` instead.
- `session.name` / `session.information`: the race identity from the frame. `name` is its
  `race.className`, the class label (`"FPV"`); `information` is its `race.label`, the heat
  identity the overlays actually want (`"Bracket (Winners) 1-1"`, `"Semi-Final A"`). The
  title block's third line
  is `<sessionName> - Round n - <heat> - <n> Laps`, with any missing part dropped
  rather than leaving a stray separator. Every overlay names the round and heat through the
  same helpers (`roundLabel`, `heatLabel`, `heatIdentity` in `frontend/lib/overlayUtils.js`):
  the heat is `information`, else `Heat <session.heat>`, and never `session.name`.
- `session.sessionName`: the **session's** name for this block of racing — `"Qualifying"`,
  `"Finals"` — read from the active `sessions` row and built by `sessionState()` in
  `server/services/databaseState.js`. A different field from `session.name` on purpose: that
  one is the feed's race/class, this one is the operator's, set on the Format page. Together
  they make the title block's detail line read `"Qualifying - Round 6 - Heat 6/6"`.
  Pushed on a session or event change. `session` is
  merged key-by-key by the store, so the field survives a patch that doesn't mention it. A race
  on the feed sends it too (`titleOf` in `raceIngest.js`), as between sessions taking turns it
  changes from race to race with no operator doing anything. Every path that can change or rename the active session
  has to republish it (`syncDatabaseState()`): event activation, session activation and the
  format's edits. Miss one and the overlays show the previous name until the server restarts.
- `derived.pilotDelta[pilotId].pbDeltaMs` / `pbMs` / `pbStatus` (and the single-lap
  `lapPbDeltaMs` / `lapPbMs` / `lapPbStatus`): the "TO PB" delta — this race's best against
  **that pilot's own best across the whole event**. Every other delta measures against the
  *field's* best; this one measures against the pilot themselves, so it comes from that
  pilot's row in `standings.totalsByPilot`, not from the minimum across all pilots.
  The `pb*` set is the N-window figure the session is scored on; the `lapPb*` set is the
  single lap, always published because best lap is a universal stat whatever N is.
  The PB includes the race in progress, so the value is **never negative** — you cannot be
  faster than your own best when your best counts what you are doing now. `0.000` means "on
  your personal best" and is the normal reading for a pilot who has just improved; a
  positive value means they are that far off their best today. Absent only when the pilot
  has no completed lap at all.
  `pbStatus` is `personal-best` at the PB and `regular` outside it, so the overlay
  does not paint a legitimate `0.000` in the event-record colour.
- `derived.eventBest`: `{ lapMs, consecMs }` — the benchmark every delta is measured
  against, and **the definition of the "record" (purple) tone: fastest of the EVENT**.
  It is the minimum of everything recorded across the event and everything happening in the
  race right now. Both halves matter: standings only move when laps are written to the
  database, so on their own they go stale the instant someone beats the record.
  Do **not** colour the record tone against anything scoped to the race in progress: it would
  mark the fastest lap of the current heat even when a previous heat was quicker.
  Both figures are **read back off `derived.eventRecords`** rather than derived a second
  time, so the benchmark and the record graphic that names its holder cannot disagree.
- `derived.nextHeat`: the heat that runs NEXT, off the running order of the event's format,
  or `null` whenever that cannot be answered. `{ slot, name, fullName, nameInRound,
  roundNumber, heatInRound, pilots, source, stakes }`, where `slot` is the slot key
  (`groupId:round:lineupIndex`); `name`, `fullName` and `nameInRound` what the race is called
  ("R1 H3", "Round 1, Heat 3 of 6", and the line-up's name beside its round, "Heat 3": see
  [`design/slot-races.md`](design/slot-races.md), "What a race is called"); and `heatInRound`
  its place among that round's races in the session (the B final is heat 3 of round 1 when the D and C finals run before it).
  - `stakes`: what a bracket race decides, `null` for any other race (`stakesOf` in
    `bracketBoards.js`, the rule the bracket graphic marks a run race's places with).
    `{ places, final, smallFinal, result }`, two of the first three null; `result` as in `derived.brackets`. `places`: the race's places in order, those going
    the same way to the same race together, `[{ places: [1, 2], outcome, to, finishes }]`,
    `outcome` `through`, `drop` or `out` and `to` `{ code, title, side }` (null when out).
    `finishes` is `{ from, to }` for an `out` entry, else null: where those places finish in
    the event ("13th to 16th"), from the rule book's classification table below the final's
    places. Everyone out at the same stage shares a row, put in order by the group's rule, so
    a row is a range. Where the rule book ranks the places in rows of their own (MultiGP's
    3rds above 4ths) the entry spans them; a bracket seat gives each place its own row. `final`:
    `{ kind, winsNeeded, resetIfWonBy }`, `kind` `single`, `wins` (first to `winsNeeded`) or
    `reset` (a grand final the pilot from race `resetIfWonBy` must win twice). `smallFinal`:
    `{ from, to }`, the places in the event it decides (5 to 8 after a final of four).
  - **This does not come from the timing feed, because the feed cannot answer it.** A
    race frame is one race with no schedule and no lookahead. The running order is built
    by the operator: see [`design/format-graph.md`](design/format-graph.md).
  - **`null` is a real answer, not a missing one.** No format running the active session,
    an order that has run out, or a next race whose pilots aren't known yet (the finals while
    qualifying is still open). The overlay renders nothing in that state: the graphic exists
    to fill a staging gap, and a gap on air beats the wrong six faces. `derived.nextHeat` is
    listed in the store's `SNAPSHOT_PATHS` precisely so a `null` lands instead of merging into
    the heat published before it.
  - `pilots[]` carries IDENTITY — `{ id, pilotId, headshotId, name, code, nickname, team,
    teamId, teamColor, logoExt }`, the same shape as the event roster in `standings.pilots`, so a
    card builds identically whichever list it came off. **Identity is published rather than
    resolved by the overlay, and that is the point of a running order:** it knows who is
    racing before they race, so a pilot who has not yet flown this event is in no
    feed-derived list — in round 1, that is everybody, and an overlay resolving ids would show
    bare numbers. FORM is deliberately not here: position, best lap and the scoring figure
    still come off `derived.liveBoard`, correctly absent for a pilot who has not flown, and
    the board draws placeholders for them.
  - `roundNumber` is counted BY THE RUNNING ORDER, not read off the feed: the format's round
    (or a final's run). The feed lags behind what is actually about to happen — that lag is
    the whole reason this exists — so the order reports "Round 4, Heat 1" while the timing
    system still shows round 3.
  - `source` is `"order"` or `"pinned"`. Pinned means an operator overrode the running
    order, which is the only way the system learns something it cannot see: that a heat is
    being skipped, or slotted back in. The pin releases itself once that heat runs.
  - **Republished on three paths, none of which is the per-frame figures**, because the value
    is owned by the database rather than by the frame: the checkered flag (the frame
    ingest, beside `derived.lastRace`), any write to
    `/api/events/{eventId}/format`, and any change to which session is active
    (`syncDatabaseState`). Operator writes push immediately rather than waiting for the next
    frame — during a staging gap nothing is ticking, so "the next frame will carry it" means
    "after it stopped mattering".
- `derived.lastRace`: the last **finished** heat of the active event in a slot, flown (neither
  typed in nor marked Not a race), shaped for the race recap board and ready to render, or
  `null` before the first such heat finishes (the overlay renders nothing at all in that state
  rather than an empty frame). A race in no slot has no ranking to recap, so the board stays on
  the last one in a slot.
  `{ heatId, eventId, sessionId, sessionName, className, roundName, name, fullName,
  nameInRound, heatNumber, finishedAt, resultStatus, judging, rankingMode, scoringLaps, scoringLabel, fastestLap, hasTopSpeed,
  hasPitStops, pilots }`. `name`, `fullName` and `nameInRound` are what the race is called, as
  on `nextHeat`. `hasTopSpeed` / `hasPitStops` say whether anyone in this race has
  a reading, as on a board. A snapshot path: every producer rebuilds it whole, so a field
  one heat leaves out never keeps the previous heat's value.
  - `judging` is how this race is judged (`off`, `advisory` or `judged`), from its own format
    group. Not `session.judging`, which is the race on the feed: the two differ once the next
    race is on it, or when this result was typed in or imported.
  - `resultStatus` is `provisional` or `final`: whether the result can still change.
    Deciding flags and reviewing video can take 5 to 10 minutes after a race. With judging
    off, a result is final once the next race has started. In advisory mode it also needs
    every flag on the race decided and every standing penalty ticked as entered in the timing
    system, whose result is the one published. A judged race stays provisional until the head judge
    signs it off, which is not built yet. "The next race has started" is a later heat row of
    the event with a start or a finish: rows are made at the green flag, and the start
    (timing system's clock) is never compared with the finish (server's clock). Republished
    when the feed moves to a new race and whenever a flag changes, as well as on the paths
    below.
  - **Which heat is "last" is a chronological question, not a program-order one.** Heats
    are ordered on `finishedAt`, which `recordRaceFinish` stamps inside the same transaction
    that writes the `results` and `laps` rows. Two consequences fall out of that and both
    are load-bearing: a heat still running has no stamp, so it excludes itself with no
    special case, and there is never a window where a heat reads as finished but has no
    results behind it. Ordering by program order instead (session, round, heat number)
    answers differently the moment a round is run out of sequence, a
    re-fly is slotted in, or the next session is activated before the previous one's last
    heat has been recapped. It deliberately **crosses session boundaries**: the last race
    flown is the last race flown.
  - A race frame states no finish time at all, so the stamp is ingest
    wall-clock — which is what makes it genuinely chronological rather than a value the
    upstream feed chose.
  - `scoringLabel` captions the headline figure (`Best 3 consecutive`, `Average of 3
    fastest` in a `fastest_laps` heat, or `Race time` in a `race_result` heat), so a graphic never branches on `rankingMode` to caption itself.
    The format is resolved for **that heat** -- the group whose slot it fills -- not for the
    race live now, so a recap of the last qualifying heat still scores on its own window
    while a finals session is live.
  - `fastestLap`: `{ pilotId, name, ms, display, lapNumber } | null` — the fastest lap of
    **this heat**, which is frequently not the winner's. That is the case the callout
    exists for; when it does belong to the winner it restates the hero card.
  - `roundEnd`: `{ round, title, rows: [{ pilotId, name, position, placesGained, enteredBoard
    }] } | null` — the board at the end of the round this race completed: its group's whole
    ranking, with each pilot's movement over the **round** (not this race alone). Null when the
    race fills no slot, its round still has races to run, or the group's board is this one race
    (a bracket race, a final's first run), which the result has already told. Built by
    `boards.roundBoard`; the commentary reads its top places and climbers.
  - `finalDecided`: `{ title, decidesResult, result, pilots: [{ pilotId, name }] } | null` — the final
    this race decided: a group whose whole result is a block of the event's places, as the A
    to D Finals or a bracket's final are, not seats in later races. In a group whose line-ups
    are ranked one after another, each line-up is a final. `decidesResult` when that
    block is the first of an event result, and `result` is then what that result is called where the
    event has several (else null). `pilots` are the places it settles, in order: the event
    result's when it decides one (which places pilots the final didn't race, such as a
    knockout's third), else the final's own result. Null when the race decided no final, or
    one already decided. Built by `finals.finalDecided`.
  - `pilots[]`: `{ position, pilotId, name, nickname, code, teamName, teamColor,
    lapsCounted, lapsTimed, scoringMs, scoringDisplay, totalTimeMs, gapMs, lapsDown, gapDisplay,
    bestLapMs, bestLapDisplay, bestLapNumber, avgLapMs, avgLapDisplay, topSpeedKph,
    pitStopCount, pitStopMs, discrepancy, disqualified, adjustments, boardPosition, isPersonalBest, placesGained, enteredBoard, laps }`, already
    ranked and positioned.
    - In a judged race the figures are the judged ones, and `adjustments` is the pilot's, as
      in `derived.adjustmentsByPilot` with `timing.bestConsecMs` too (null for none); the
      penalty stack a short race's pilots find out from.
    - `boardPosition` is where the heat leaves the pilot on the board it counted towards:
      the ranking of the group whose slot it fills (qualifying, for a qualifying heat).
      `null` for a heat that fills no slot, which counted towards nothing, and for one that is
      the only race on its board (a bracket race, a final's first run), whose result already
      says it.
    - `placesGained` / `enteredBoard` are that board's rows' pair of the same names,
      measured on **this heat** rather than on the live movement heat. They therefore hold
      while the next heat runs, when the timing tower's chips have moved on to that one.
    - `gapMs` / `gapDisplay` are `null` for P1 and measured on the scoring metric. Like
      every other gap in the feed the ms is a **magnitude**; the display carries its own
      leading `+`.
    - In a `race_result` heat, `lapsDown` is how many laps short of the winner a pilot
      finished (`0` otherwise). A pilot who is laps down has a total time SHORTER than the
      winner's, so a time gap is meaningless: `gapMs` is `null` and `gapDisplay` reads
      `+1 lap` / `+N laps`. A pilot with no scoring time still has a `null` `gapDisplay`.
    - `totalTimeMs` is the time over every lap flown, null with none timed: what a pilot
      short of the scoring window flew, who has no `scoringMs`.
    - `avgLapDisplay` divides by **timed** laps, so a credited lap with no time behind it
      never reports a pace nobody flew.
    - `topSpeedKph`, `pitStopCount` and `pitStopMs` are the standings' figures for this
      race alone, worked out the same way.
  - `pilots[].laps[]`: `{ lapNumber, ms, display, timed, struck, inScoringWindow, status,
    lapBand }`. A credited lap has no time (`ms` null, `timed` false). A `struck` lap doesn't
    count (a judged race's penalty), and is never a record.
    - **`status` and `lapBand` are the whole point of publishing laps here**: the recap is a
      heat map. `lapBand` ranks the lap among every timed, counting lap of the race, all
      pilots together, in fifths: 1 the quickest fifth, 5 the slowest, null with no time or
      struck. By rank, not time, so one crashed lap can't push the rest into one band
      (`raceDeltas.lapBandsOf`). `status` is `regular` | `event-record`, the one exception
      to the shading. Both are calculations, made once on the server; the overlay maps them
      onto colour tokens.
    - The event best behind `event-record` is the standings' fastest lap, so a cut-gate lap
      that a typed-in or imported result took out, or a judged race's penalty struck, never
      holds the record.
    - `inScoringWindow` marks the laps the pilot's score is actually made of, from
      `bestConsecLapNumbers`, so a graphic can bracket them without running the window
      search a second time.
  - **Published on the database path, not per frame.** It is built with the boards and
    `eventRecords` from the database (`standingsState()`: at boot, a heat's result saved or
    restored, and the store reset when a source starts or stops), and by the frame ingest at the
    checkered flag — the only moment it changes during live ingest. The figures never emit it on a frame, and `setState` merges, so
    it survives between heats by design.

- `derived.eventRecords`: `{ fastestLap: { pilotId, ms, display, lapNumber } | null,
  fastestConsec: { pilotId, ms, display, count, laps: [{ lapNumber, ms, display }] } | null }`
  — **who** holds the event's records, and for the window **which laps** it is made of.
  `eventBest` says what the benchmark is; this says who set it. That is a different
  question, and the one a record graphic asks: the fastest-lap and fastest-N-laps cards
  are built on it.
  - Resolved the same way `eventBest` is — the best of everything recorded across the
    event and everything happening in the race right now — and in fact resolved *once*,
    here, with `eventBest` taking its figures from the result. A lap set thirty seconds ago
    therefore holds the record without waiting for a database write.
  - `lapNumber` is null where the source published a bare aggregate with no lap list behind
    it, or where its aggregate disagrees with its own laps: the number is only stated when
    it can be known, never guessed.
  - `count` is the window **actually flown**, taken from `laps.length`, falling back to
    `session.scoringLaps` when a source published a figure without its laps. Those agree in
    every normal case; a widget that trusted `scoringLaps` alone would draw the wrong
    number of slots in the case where they do not.
  - Ties go to the first holder encountered: two pilots matching to the millisecond is not
    a case worth an ordering rule.
  - Also published with **no source running**, built by `standingsState()` in
    `server/index.js` — for the same reason the boards are. A "fastest lap of the event" that sat blank
    between heats would be blank for most of the time it is wanted.
  - Built by `computeEventRecords()` in `server/services/raceDeltas.js`.
- `derived.battles`: `[{ position, aheadPilotId, behindPilotId, gapMs, gapDisplay, band }]` — the
  position fights in the **current race**, ordered by the position being contested.
  `position` is the place at stake: the one its holder (`aheadPilotId`) occupies, with the
  challenger (`behindPilotId`) one place below.
  - A **reshaping of `derived.gapsByPilot`**, not a second calculation — `gapsByPilot[x]
    .ahead` already answers "how far behind the pilot in front am I", and a battle is that
    figure named from the contested position's point of view. It exists so a battle graphic
    and a timing tower cannot quote different gaps for the same two pilots, and so no
    overlay has to walk a running order to work out who is fighting whom.
  - Only pairs where **both** pilots have progress are listed, so the array runs from the
    front and stops where the field does. A pilot who has not started is not in a fight for
    anything, and a battle against them would be drawn on a gap that does not exist.
  - `gapMs` is a **magnitude**, unlike the raw `ms` on a gap, whose sign is not meaningful
    (see `derived.gapsByPilot`). A battle graphic sizes a bar from it, and a value that
    could arrive negative is a bar that could arrive inverted.
  - `gapDisplay` tells it as how far the challenger trails, `+0.420`. The tower shows the
    same gap from the challenger's side, `-0.420`: one figure, its sign following whose
    perspective it is told from.
  - `band` is how close the fight is, from `gapMs`: `neck-and-neck` under a
    second, `close` under two, `clear` at ten or more, null in between or with no gap.
  - Empty when no source is running: `publishStandings()` clears it rather than leaving the
    previous event's last heat on screen as a live contest.
  - Built by `computeBattles()` in `server/services/raceDeltas.js`.
- `derived.lapProgressByPilot`: `{ [pilotId]: { completedLaps, currentLap, totalLaps,
  finished, finalLap, display } }` — the lap counter, published ready to render.
  `finalLap` is true while the pilot flies the last lap of a lap-limited race.
  `currentLap` is the lap being **flown** (completed + 1): a pilot who has crossed the line
  twice is on their third lap. A pilot who has completed the distance holds at the total
  (`50/50`, never `51/50`) and sets `finished`. `totalLaps` and the `/n` half of `display`
  are null/absent when the race is not lap-limited — a timed race has no lap total, and
  inventing a denominator would be worse than showing none.
- `derived.raceLap`: the lap the race is on, as one `lapProgressByPilot` entry: the
  counter of whoever is furthest round (the lead lap, not the judged leader's). Null with
  no pilots. Read by the one-lap track graphics' readout and the penalties board's title.
  Built by `raceLapOf()` in `server/services/raceDeltas.js`.
- `derived.totalRaceTimeByPilot`: `{ [pilotId]: { ms, display, lapsCompleted, finished } }`
  — **heads-up racing only** (an empty map for `lap_only` qualifying, which has no such
  figure). Each pilot's total race time: elapsed from the common start tone to crossing
  the line on their final lap — their reaction, the run-up from the grid, and every lap.
  The feed folds the run-up into lap 1, so `ms` is simply the sum of the pilot's lap times
  (`= FinishDateTimeUTC − the tone`); `display` is `m:ss.mmm`. `finished` is true once the
  pilot has completed the distance (`session.raceDistance`, or the leader's lap count when
  the session is left open) — a pilot below it ranks behind every finisher regardless of
  time. This is the number that decides a heads-up race; see the `race_result` ranking mode
  below and [`design/ranking-modes.md`](design/ranking-modes.md).
- `derived.gapHistory`: `{ pointsPerLap, capMs, byPilot: { [pilotId]: [{ lap, point, ms }] } }`
  — **heads-up racing only** (null for `lap_only`), for the gap graph. Each entrant's gap
  to the leader at every timing point they have crossed, in track order: their time there
  minus the earliest anyone reached it, so whoever led at that point is at 0. In a relay
  the entrant is the team, as the feed times it. Qualifying is left out because each
  pilot's times run from their own first crossing, so a gap there is not a distance on
  track (see `lapModel.js`).
  - `point` counts the timing points of lap `lap` from 1; point `pointsPerLap` is the lap
    line. On a track without sector timing `pointsPerLap` is 1 and every point is a lap line;
    with sectors the points before it are the sector timers, a missed split leaving a timer
    with no point. Sector timers join once someone has finished a lap: until then the sector
    count is a guess (`derived.sectorBoard.sectorCount` learns it), and a point placed
    against it would move.
  - The gap a graphic states between two pilots (`gapsByPilot`, the battles) is likewise taken at the
    last timing point both have a time at, so a split either missed is passed over.
  - `lap` counts laps completed, so in a judged race a struck lap is not one.
  - `capMs` is the largest gap the graph shows; a line above it is clipped. It is one of
    the leader's laps (their `paceByPilot.estimateMs`) or a fifth of their race time at
    the furthest timing point, whichever is larger: a lap alone clips most of a relay, where pit
    swaps put teams laps apart, and the share alone most of a 3-lap bracket. Null with no
    points.
  - Built by `computeGapHistory()` in `raceDeltas.js`.
- `derived.finishByPilot`: `{ [pilotId]: { place, dnf, laps, ms, display, disqualified } }` — each pilot's
  result in the race in progress **once it is settled**, for the pilot grid's "Finished"
  (or "DNF") panel. A pilot whose result is not settled has no entry. Built by
  `computeFinishByPilot()` in `raceDeltas.js`; when a result settles depends on the ranking
  mode:
  - `race_result`: when the pilot completes the distance. `place` is their
    `racePosition`, which by then is the order they took the flag in; `laps` is the
    distance, and `ms` / `display` their total race time. A pilot still short of the
    distance at the checkered flag (`session.finished`) settles then with `dnf: true`:
    `laps` is the laps they completed and `ms` / `display` the time over them (null with
    none), since those laps can still score; `place` is still their place. Laps stop arriving
    at the flag (45 captured races). A race with no distance set has nobody to fall short of
    it, and settles no DNFs.
  - `consecutive` and `fastest_laps` (qualifying): for everyone at once, at the checkered flag
    (`session.finished`). A qualifier who has stopped flying may only have paused, so
    nothing earlier says they are done. `place` is null — finishing order means nothing
    when pilots start when they choose — `dnf` is false, `laps` is the scoring window, and
    `ms` / `display` are their score **this heat** (best window, or N-fastest average), null
    without enough laps for one.
    The grid shows their event standing (the live board's `position`) beneath it, from the
    board.
  - In a judged race a pilot a penalty disqualified settles at once with
    `disqualified: true`: no place and no time, and `laps` the laps they flew (the timing
    count), for "Disqualified · 18 laps flown".
- `derived.paceByPilot`: `{ [pilotId]: { estimateMs, usualMs, source, sampleCount, lastLapGrade, sectorEstimatesMs, sectorSource } }` —
  each pilot's lap prediction, which their live-graphics marker moves at, published ready
  to use. See [`track-map-calculations.md`](track-map-calculations.md), "Estimating lap time".
  `usualMs` is their usual lap: a median of their **flying laps** (lap 2 on) this event,
  each earlier heat counting 0.7 of the next, so a pilot warming up through the day is
  followed. A median because it is robust by construction — a 90-second crash-recovery lap
  barely moves it — which is why there is no separate outlier filter. Do not swap it for an
  average without reinstating one.
  `estimateMs` is the **lap being flown**, centred rather than padded: on lap 1 the usual
  lap plus the lap 1 allowance (this session's median of lap 1 over laps 2 and 3, 1.5 s
  until measured); later, half the usual lap and half the last one, unless the last was over
  1.5× the usual, when it is the usual lap alone. It is also what `positionByPilot.stale`
  is judged against.
  `lastLapGrade` is how far off their usual lap the lap just completed was: `off` (over
  1.15×), `far` (1.3×), `way` (1.5×, the stale factor) or null. Lap 1 is never graded, since
  its time includes the start. Commentary reads it in qualifying, where a pilot who has
  landed must never be called off the pace. The thresholds are starting points, to be tuned.
  `source` is the cascade step that produced the usual lap — `pilot` (3+ flying laps of
  their own, or the first pilot to fly), `blended` (1–2, shrunk toward the field), `field`
  (none of their own), `first-laps` (nobody has a flying lap yet: the lap 1s flown, less the
  allowance), `director` (nobody has flown at all; the operator's entered estimate, as
  entered). It is published rather than inferred because "why is that marker moving at that
  speed" is the first question anyone asks when one looks wrong. `sampleCount` is the
  pilot's flying laps. Both figures are null only when there is no data anywhere and no
  director estimate.
  Laps come from event history (`standings.timedLapsByPilot`) **and the race in progress**,
  for the same reason `resolveEventBests` takes both: standings only move when laps are
  written to the database, so on their own they can trail the race. The race's own heat is
  left out of the history (the ingest passes it as `liveHeatId`), since its laps are
  persisted as it runs.
  The field benchmark for a pilot **excludes that pilot's own laps**. Blending against a
  pool containing your own times is self-referential and quietly weakens the shrinkage.
  `sectorEstimatesMs` is the lap being flown split into its sectors, for markers that move
  sector by sector (between that pilot's `positionByPilot.timingPoints`; null otherwise): each sector takes its share of
  `estimateMs`, and on lap 1 the allowance is all in sector 1. Shares rather than each
  sector's own times, so the lap prediction's warm-up and last-lap terms carry through.
  `sectorSource` is where the shares came from, a cascade like the lap's: `pilot` (3+
  flying laps of their own through every sector), `blended` (1–2, toward the field's),
  `field`, `first-laps` (the lap 1s timed through every sector, the allowance off sector 1),
  `even` (no splits anywhere yet).
- `derived.sectorTiming`: `{ sectors, timingPoints, inUse }` — whether the track graphics'
  markers move sector by sector. `inUse` when the timing points on the event's track
  map (`timingPoints`, how many, 0 until it has a line) are one fewer than the sectors the
  timing has (`sectors`), the start/finish line ending the last. `sectors` is this race's count
  once a lap has proved it (`sectorBoard.countKnown`), else the most this race or the
  event's earlier races (`standings.bestSectors`) have shown, so a race after the first
  needn't wait for a finished lap. 0 without sector timing. On race control's timers nothing is
  matched: `sectors` is one more than the race's split timers, and `inUse` is whether any stands at a
  timing point the map has. The readiness summary's Track map
  line (the Dashboard) says when the two don't match, or which split timers have no point. See [`track-map-calculations.md`](track-map-calculations.md),
  "Timing points".
- `derived.markerTrailMs`: number — how far behind its pilot a track marker runs, so the
  timing has almost always reported a crossing before the marker reaches it. Measured from
  how late this heat's crossings have arrived (the 98th percentile; `services/markerTrail.js`),
  starting from the last heat's, and before anything is measured the source's default
  (an outside system's 2000, the mock's 1000); 0 until a source is running. See
  [`track-map-calculations.md`](track-map-calculations.md), "The trail, measured".
  Every WebSocket message also carries `sentAtMs`, the server's clock as it was sent, which
  the overlays run the markers on ("Server time" there), and every 5 seconds each connection gets
  one with only that and `heartbeat: true`, so a page can tell a quiet feed from a lost link.
- `derived.positionByPilot`: `{ [pilotId]: { lap, sector, crossings, completedLaps,
  lastCrossingRaceMs, lastCrossingAtMs, segmentStartAtMs, lapStartAtMs, lapStartRaceMs,
  previousLapStartAtMs, recentCrossings, timingPoints, sinceMs, startedAtMs, awaitingStart, paceGrade, stale, finished,
  trackPosition, racePosition, lapsDown } }`
  — where each pilot is on track, for the live graphics.
  `trackPosition` is the 1-based order on the circuit **as timed**: most laps, then most
  splits into the lap being flown, then whoever reached that timing point first in real time
  (lap_only pilots are compared on their own start plus their crossing time, not on their
  separate stopwatches). It is null until a pilot crosses their first timing point — on a track
  with no splits, the end of lap 1. In a lap-limited race the count stops at the finish
  line, so finishers keep the order they took the flag in, and a pass over the line
  after the flag moves nobody. Pilots level on every count share the place; nothing else,
  pilot id included, separates them. Laps come from the lap-line crossings
  (`lapModel.buildCrossings` `lapLineMs`), so a missed split costs a pilot that split, not
  a lap.
  It is read from crossings alone and **never from the pace estimate**. The pilot grid's
  position badge and the pace cards state it as fact; the track graphics' markers are an
  interpretation between timing points and look like one. So a marker can show a pass that
  the badge only picks up at the next one. That is deliberate.
  `racePosition` is the place a graphic states -- the badge, the pace cards, a heads-up
  finish: `trackPosition`, except in a judged race, where it is the judged position (laps
  and penalties decided, still no estimate). Null until the first timing point
  either way. A field of its own because it answers a different question, even where the
  two agree.
  `lapsDown` (**heads_up only**, null in lap_only) is how many times the pilot first on track
  has lapped this one, counting only what the lap line proves: when the pilot last crossed
  it, the leader had crossed it as many laps more; and with the leader's laps now against
  theirs, the leader is at least one fewer ahead, since the pilot is less than a lap on. A
  pilot a lap short is not lapped until the timing shows the leader has caught them.
  This is emphatically **not a ranking**. In a lap-only heat pilots launch when they
  choose — up to ~9 seconds apart in the Dr Ox captures — so being ahead on track can
  simply mean having started earlier. Who is *winning* is a different question, answered by
  the delta rows and by `standings`.
  Do **not** use the feed's `PositionOverall` (`totalsByPilot[].position`) for a track
  position. It is the timing system's own running order: it holds a pre-race seeding among
  pilots on equal laps and only re-sorts as laps are banked, so mid-heat it can show the
  pilot with the fastest lap of the race sitting 4th. It is correct at the checkered flag,
  and that is what it is for.
  `startedAtMs` (**lap_only only**) is the wall-clock instant this pilot began their timed
  run — their first scored crossing, from `entrants[].startedAtMs`. Its gap from the
  race start is the pilot's own choice of when to go (they may sit on the grid for clear
  air) and means nothing — it is **not** a holeshot, and there is no `holeshotMs`: the
  feed exposes no grid-to-line reaction figure in either format. Null for
  heads_up, where lap 1 runs from the common start tone.
  `awaitingStart` is true while a pilot has not begun a timed run — still on the grid, or
  (lap_only) holding for clear air — a pilot who has not gone and a pilot flying lap 1
  both have zero completed laps. Overlays render it exactly as `stale` (ghosted grey) and hold the marker
  on the line, but it carries **no did-not-start connotation** and is exempt from `stale`.
  For lap_only it is gated on the per-pilot first crossing (the frame's
  `entrants[].startedAtMs`, which feeds and the mock send in qualifying); for heads_up it is a short grid-grace
  window after the tone, since there is no per-pilot signal.
  Deliberately small and fixed-size. The full crossing history stays on the server: gaps
  are already published, the record lap's splits are already published, and a marker only
  needs its own last boundary. Publishing the history too would ship a rearrangement of
  `laps[]`, which is in the payload already, to satisfy nobody.
  `lap` and `sector` come from `sectorBoard`, not from a second wrap rule — two copies of
  the sector-wrapping logic would drift. `lastCrossingRaceMs` is ms since the race started;
  `lastCrossingAtMs` is that plus the race start anchor.
  **Animate from `lapStartAtMs`, `previousLapStartAtMs` and `completedLaps`, and from
  nothing else.** Marker position is `completedLaps` plus a fraction of a WHOLE lap, so the
  fraction's clock must run from the start of the lap. All three are counted in a single
  pass server-side so they can never disagree for a tick. `previousLapStartAtMs` is when the
  last completed lap began (null before the first lap line): a marker trailing its pilot
  past a crossing follows that lap at its real time.
  **Except where a marker moves sector by sector**, between the `timingPoints`, the ids of the
  track map's points it is corrected at in course order, each pilot's own as a quiet split timer
  is left out ([`track-map-calculations.md`](track-map-calculations.md), "Timing points"): there they
  animate from `recentCrossings`, the pilot's last four timing point crossings, oldest
  first, as `{ atMs, laps, point }` -- the wall-clock instant on the same clock as
  `lapStartAtMs`, laps completed there, and the timing point's place in `timingPoints` from 1, 0 being the
  start/finish line. The race's start is the first. A lap line comes from the lap-line
  crossings, so a missed final split still ends its lap; another missed split is a timing
  point with no entry. Both are null for a marker that moves lap by lap, and `recentCrossings` without an anchor.
  The other two anchors exist but are *not* for animation, and picking the wrong one has
  bitten twice:
  - `lastCrossingAtMs` is null until a pilot's first timing point, so keying off it freezes
    every marker on the start line for the whole of lap 1, then jumps when the first lands.
  - `segmentStartAtMs` (last crossing, or the race start before the first) advances
    at **every** crossing including mid-lap sector timers, while the lap count only moves at
    the lap line. On a 3-sector track that resets the fraction's clock a third of the way
    round while the lap count stays put, so the predicted position collapses and the marker
    visibly stalls until the curve climbs back — once per sector, every lap. It is the
    right field for "how long since we last heard from this pilot", which is what `sinceMs`
    measures and what `stale` is judged on.
  `completedLaps` here can differ from `lapProgressByPilot.completedLaps`, which follows
  the feed's own scored-lap count; this one counts laps we actually hold a time for. A
  persistent disagreement means the feed is reporting laps it has not given us times for,
  which is worth surfacing rather than hiding.
  `finished` mirrors `lapProgressByPilot[pilotId].finished` and exists so consumers do not
  have to join the two maps to know whether a parked marker has completed the race or
  stopped. **`sinceMs` is correct at publish time
  only** — it is for display and for anything that re-reads on a tick, never for animation.
  Both absolute fields are null when `session.startTime` is unavailable, which is honest:
  without an anchor there is no way to place a marker mid-segment.
  `sinceMs` clamps at zero rather than going negative. That happens when the feed's lap
  durations exceed elapsed race time — a wrong anchor, or feed latency. Zero means "just
  arrived at this timing point", which keeps the marker monotonic; a negative value would drive it
  backwards, and markers must never move backwards except on an explicit race-control
  correction.
  `stale` goes true past 1.5x the pilot's estimate with no crossing, and means the overlay
  should ghost the marker rather than keep asserting it. It covers crashes and dropped
  detections identically, because from the server's side they are indistinguishable. A
  pilot with no estimate is never stale — there would be nothing to measure against — and
  neither is a **finished** one: finishing means no more crossings, so a purely
  elapsed-based rule would ghost every finisher shortly after they took the flag.
  `paceGrade` is the same measure in steps: how far past their estimate the pilot is with
  no crossing, `off` (1.15×), `far` (1.3×) or `way`, else null, with the same exemptions.
  `way` is the stale factor itself, so `stale` is true exactly when `paceGrade` is `way`.
  Commentary calls a heads-up pilot off the pace from it.
- `session.startTime`: **ms since epoch, not a string.** It starts from the frame's
  `race.startedAtMs`, which the race-frame check (`adapters/raceFrame.js`) makes null when it
  isn't a number — never `NaN`, which would propagate into every position record as a
  silently broken anchor. A source that has its start as a date string converts it in its
  bridge; a bare `YYYY-MM-DDTHH:MM:SS` meant as UTC needs its `Z`, or `Date.parse` reads it as
  local time and shifts the whole race by the
  server's offset.
  **It is not solely the feed's value.** `server/services/raceAnchor.js` resolves it: the
  feed's own start wins when it parses, and otherwise the anchor is *derived* from the
  timing data. The derivation is that a pilot's largest banked crossing time is race time
  they have definitely flown, so the race began at or before `now - maxCrossing`; keeping
  the smallest such bound seen converges on the truth from above and is exact at each
  crossing. That also recovers the right answer when the server joins a race already in
  progress, which a naive "anchor on the first tick" would get badly wrong.
  A missing race start therefore costs accuracy rather than switching the graphics off. A feed
  clears the start while a race is staging and reissues it after an aborted start; the anchor honours both. It is stateful, one per source, keyed on round +
  heat (never the class).
- `session.trackAxis`: what the distance graphics' axis spans. `"race"` is a segment per
  lap, up to 10 laps; past that (`trackLaps > 10`) it is `"lap"`: one lap, each pilot
  labelled with their lap, and the lead lap (`derived.raceLap`) beside it. An open heat
  switches once, mid-race, as `trackLaps` grows past 10. Resolved by
  `raceDeltas.resolveTrackAxis()`; see [`track-map-calculations.md`](track-map-calculations.md),
  "Race format".
- `session.lapCount` / `session.trackLaps`: the race distance and the graphics' lap
  count. `lapCount` is `session.raceDistance` — **null when the distance is open**, because
  a time-limited heat counts toward nothing and its lap counter must read "LAP 3", not
  "LAP 3/3". `trackLaps` is always a number, resolved **server-side** by
  `raceDeltas.resolveDisplayDistance()`: `raceDistance` when fixed, else
  `max(scoringLaps, leaderLaps + 1)`.
  **Neither comes from the feed**, which states only a time cap (`LengthType: "TIME"`).
  The distance is a setting on the format group the race counts towards.
  On an open distance this value **grows during the race** — see `session.distanceOpen`.
  Markers are positioned as a fraction of it, so they all shift left together in the frame
  it grows. That single jump is accepted rather than animated: it reads as the bar
  lengthening, not as the pilots losing ground.
- `derived.sectorBoard`: `{ sectorCount, countKnown, byPilot: { [pilotId]: { currentSectorIdx,
  currentLapIdx, latestSectorIdx, sectors: [{ idx, sectorTimeMs, lapIdx, isCurrent, status }]
  } } }` — the sector band, published ready to render. The overlays format `sectorTimeMs`
  themselves; a timing system's own text for it is never passed on.
  `latestSectorIdx` is the sector of the pilot's freshest split (null before their first),
  the one time a compact band shows when there are too many sectors for a time each.
  `status` is the split's tone, decided here so overlays only map it to a colour:
  `event-record` (the event's fastest split for that sector: `standings.bestSectors` plus
  this race, the same rule as the lap record), `pilot-best` (the pilot's own best this race),
  `regular`, or null when there is no time. Splits from an in-progress lap count, so tones
  move at each sector timer rather than at the lap line.
  Sectors are continuous: with N sectors there are N timing points and one of them **is**
  the start/finish line, so crossing it ends sector N of lap L and starts sector 1 of lap L+1
  in the same instant. A pilot on track is therefore always inside exactly one sector.
  Each row carries the freshest time recorded for **that sector**, which may come from an
  earlier lap, except the sector currently being flown, whose `sectorTimeMs` is null so the
  overlay shows `-`. A running pilot thus shows N-1 times and one dash, and the dash says
  where they are on track. When the session is finished no sector is current and the full
  set stays visible.
  Do not rebuild this from `laps` in an overlay — it needs the sector-wrapping rule, and two
  overlays already consume it. `sectorCount` is 0 when the event has no sector timing, and
  overlays hide the band entirely.
  **Count discovery:** how many sectors a track has is not stated anywhere in the feed, so it
  is learned, and only a *completed* lap proves it — two splits mid-way through the
  very first lap is indistinguishable from a two-sector track. Until some lap finishes the
  count is provisional (`countKnown` false) and the wrap back to sector 1 is suppressed,
  otherwise lap 1 wraps early and the board claims the pilot has started lap 2 while they
  are still on lap 1.
- `derived.hasProgressByPilot`: `{ [pilotId]: bool }` — whether a pilot has registered any
  timing progress yet. Until it flips true a pilot's race gaps read `-` and they are in no
  battle; a missing entry is treated as `false`. (The position badge keys on
  `positionByPilot.racePosition` being set instead.)
  Set it true once the pilot has completed a lap **or** banked at least one sector
  split, so positions can appear at the first split rather than only after a full
  lap.
- `raceFlags`: `{ state: idle|arming|racing|finished|abort, message? }`
- `announcements`: `[{ severity: info|warn|error, message, timestamp }]`

## Requirements vs Optional
- Required: `source`, `status`, `session`, `pilots`, `laps` (may be empty array), `raceFlags` (state), `capabilities`.
- Optional: everything else; included when the source provides it.

## Sources and the race frame
Every race system states its race as a **race frame** and hands it to the frame ingest
(`server/services/adapters/frameIngest.js`). Nothing after the frame reads a source's own
fields. The frame ingest's cross-reference (`adapters/crossReference.js`) works out what the
frame means in our terms, as a **resolved race** (below); the race ingest
(`server/services/raceIngest.js`) records that (`raceStore/heats.js`), works out every figure on
this page (`normalizeRace.js`, below) and publishes the feed. Another timing system's races
arrive as frames it (or a bridge written for it) writes, read by the race-frame sources below;
the mock (`adapters/mockAdapter.js`) is a simulated timing system that produces them; a RotorHazard
adapter would be a producer too. A source's own display strings go no further than its adapter:
the overlays show only figures we work out and format ourselves, and "-" where
one can't be. The mock is a
source like any other, on the far side of the frame, which happens to take its line-ups from our
running order; it works out none of the figures. The frame is a race system's account of its race,
for what the timing plan calls delegated timing. Our own race control (direct timing) sends no
frames: it hands the race ingest resolved races directly, as it already holds our pilots and the
race's slot ([`design/timing-paths.md`](design/timing-paths.md);
[`design/race-control.md`](design/race-control.md), "As a source").

A frame is the whole race so far, sent each time it changes, so recording one twice does no
harm and a restart loses nothing:

```
source     { kind }                 the source's name ("mock"); sets the marker trail until one is measured
race
  ref      { round, heat }          as the source numbers the race; either may be null
  label                             the source's name for it ("Heat 3/6", "Bracket (Winners) 1-1")
  className                         "Pro"
  state                             idle, staging, arming, racing or finished
  startedAtMs                       the common start, when the source states one
entrants[]
  ref                               the source's id for the pilot
  callsign                          what pilot matching goes by, and the name shown until matched
  name                              shown only when there is no callsign
  number                            shown, and kept with the pilot's alias
  frequencyMhz
  position                          the source's own order, for ties our figures can't break
  startedAtMs                       the pilot's own first crossing, where each starts separately
  scoredLaps                        the source's own lap count, which may credit or void laps
  totalSeconds                      the completed laps' total, from the common start if there is one
  didNotStart
  laps[]        { number, seconds, counts, sectors[{ number, seconds }] }
  speedTraps[]  { number, lapStart, lapFinish, kph }
  pitStops[]    { number, lapStart, lapFinish, seconds }
```

- **Durations are in seconds, instants in ms since 1970**, and each field names its unit.
  Seconds, as timing systems send them and the database stores lap times, because the round trip
  to ms isn't exact in floating point; only the figures and recording convert.
- **Laps are numbered from 1, and a lap's time is how long it took.** A source with a lap 0 (a
  holeshot) translates: with separate starts it becomes the pilot's `startedAtMs`; with a common
  start the run from the grid is part of lap 1, as timing systems count it.
- **The last lap may be the one in progress**: `seconds` null, `counts` false, and the sectors
  banked so far. The figures place the pilot by it and count it in no total; recording saves it
  once it has a time. The mock sends one.
- **A list the source doesn't give is null, not empty**, so "said nothing" and "none" stay
  apart: recording follows an empty lap list and leaves the saved laps alone without one, and
  likewise speed traps and pit stops.
- **Our ids never appear in a frame.** `ref` is the source's id, and the cross-reference's
  matching turns it into ours. (The mock's pilot list is our running order, so its refs happen to
  be our ids.)
- **`counts` says whether a lap scores**, so a source that flags laps and one that only gives a
  count both fit. Nothing reads it yet: the figures score from `scoredLaps`, as a feed that only
  gives a count can't say which laps it voided.
- **`state` drives recording.** A frame going to `racing` starts a run of the race (one that
  already has laps is the cross-reference joining part way through); laps follow the source while
  it is `racing` or `finished`; a `finished` frame records the result, once for each distinct
  `contentKey` the producer passes with it.
- **A source that works out its own running order** (the mock) must rank by *when* a pilot
  reached a timing boundary, not by how long they have been in the current lap. See the mock's
  `runningOrder` and the ordering invariant in `server/tests/mockAdapter.test.js`.

Not in the frame until something reads it: crossing instants alongside lap times, a race's
finish time, and each pilot's own finish.

What a producer does with the ingest (`createFrameIngest`): `frame(raceFrame, { contentKey,
lastUpdateMs, isActive, adapterMeta })` for each frame (null when the source is on no race),
then `publish(status)`; `heartbeat(status)` for a poll that found nothing new; `setStatus()` for
connecting, stale and error, with `lastError` on failure; and `stop()`. `adapterMeta` carries
diagnostics (the file or URL polled).

### The race-frame sources

How another timing system feeds the app: it writes its race as a frame, the JSON above, and one
of three sources reads it (`server/services/adapters/raceFrameAdapter.js` and
`raceFrameReplay.js`), chosen on the Timing page.

- **`race-frame-file`**: a file the timing system (or a bridge for it) rewrites as the race goes,
  read every `raceFramePollMs` (1000 by default; 0 reads fast during a race and every 10 s
  between). A frame unchanged since the last read is a heartbeat, not a new frame.
- **`race-frame-url`**: the same served over HTTP, polled every `raceFrameUrlPollMs`. A request
  unanswered after five polls' worth of time is abandoned and reported.
- **`race-frame-replay`**: a recorded event, an NDJSON file of frames, one played every
  `replayPollMs`. A line is a bare frame, or a polling logger's record wrapping one as
  `{ index, timestamp, status, ok, body }`; a record with `ok: false`, a body that isn't JSON or
  a truncated line is skipped. A record says when it was taken, so its frame's instants
  (`race.startedAtMs`, `entrants[].startedAtMs`) move to the present, keeping every elapsed
  time: the `stale` rule and the marker curve measure against now. A bare frame is played as
  written.

Every source checks a frame as it arrives (`readRaceFrame` in `adapters/raceFrame.js`): a field
of the wrong type becomes null and an unknown `state` idle, a frame with `race` null says the
source is on no race, and anything that isn't a frame (no `race` object, or `entrants` not a
list) is refused with the reason, which the Timing page shows. A frame that names no source is
`race-frame`.

### The resolved race

What the race ingest takes from every source: the frame's content in our terms. The
cross-reference makes one from each frame; race control makes its own on every change of its
status (`server/services/timing/resolvedRace.js`).

```
source     { kind }                 a frame's kind, or raceControl
race
  heatId                            our heat: the run being raced; null while staging, or with no active session
  sessionId                         the heat's session
  slotKey                           the format slot the race fills; from the cross-reference on the frame that
                                    records the finish, from race control from staging on
  roundNumber, heatInRound          the race's numbers, which the overlays show
  label, className, state, startedAtMs   as in the frame
  timingPoints                      from race control: the track map's timing point each split timer stands at,
                                    by id in course order, null for one with none
entrants[]
  pilotId                           ours; null for an entrant nobody matched
  ref                               the source's id, kept only on an unmatched entrant, whom the figures name by it
  laps[].sectors[].intoLapSeconds   from race control: how far into the lap the sector ended, known after a
                                    missed split too
  workingSplits                     from race control: the split timers, by number, that can say where this
                                    pilot is now
                                    the rest as in the frame
```

- **The cross-reference makes every inference** the frame needs, each from the source's own
  names and numbers: entrants matched to our pilots by callsign, then by an alias settled by hand
  (when the race changes, and on every frame that records, so an alias settled mid-race counts
  from the next frame); the heat found by the race's start, then its round and heat numbers, a
  green flag's leading edge starting, re-arming or re-running one (`startHeatRun`); and, on the
  frame that records the finish, the slot: the one the heat already fills, the race before's when
  this is its re-run, or the race still to run, in any session, whose line-up is the pilots who
  flew (`slotForFeedRace`,
  which places the race being flown the same way, so it is scored live in that slot).
- **The race ingest records by our ids only**: the laps of each matched entrant while the race is
  under way (`recordRaceProgress`), and with `finishing` the result, which also fills `slotKey`
  and freezes its line-up as raced (`recordRaceFinish`). An unmatched entrant is shown but never
  recorded, until someone settles their alias.
- **Race control infers nothing.** It staged the race from the running order, so its resolved
  race carries the slot, the session, the race's numbers and the line-up's pilots from the start,
  and the heat once the first tone has made its row. Its laps come from race control's score: a
  pilot's first pass (the holeshot) ends no lap, and lap n ends at the nth pass after it. Lap 1
  runs from the tone in a heads-up race, so the holeshot is part of it, as timing systems count it,
  and from the pilot's first pass otherwise, which is then their `startedAtMs`. Every lap
  `counts`, a hand-timed one included. With split timers a lap has its sectors, and the lap in progress is
  listed with those flown so far (`server/services/timing/lapSectors.js`); there are no speed traps or
  pit stops yet. An
  ended race is `finished`, with its laps and order as they ended, but its result is recorded only
  at Finalise ([`design/race-control.md`](design/race-control.md), "Running a race").
- **The race ingest's API** (`createRaceIngest`) is the frame ingest's, with `race(resolved, {
  finishing, lastUpdateMs, isActive, adapterMeta })` in place of `frame`: `finishing` records the
  result. The frame ingest sets it once for each distinct `contentKey`, and race control at
  Finalise.

## Working out the figures
The rules `normalizeRace.js` and the modules it calls keep. Every source's figures come from
here, so a rule kept here holds for all of them.

- `normalizedStore.setState()` **recursively merges** the patch; it does not replace.
  A key the figures never emit keeps whatever it held before — for a `derived.*` map
  that means it silently stays at its initial `{}` forever rather than erroring or
  going `undefined`. Emit every `derived` key on every frame. This is easy to
  miss because the overlay just renders an empty/idle state instead of failing loudly.
- **Exception: snapshot paths are replaced, not merged.** The per-pilot maps
  (`totalsByPilot`, `lastLapsByPilot`, `derived.pilotBest`, `derived.gapsByPilot`, and
  the rest — the authoritative list is `SNAPSHOT_PATHS` in `normalizedStore.js`) are
  full snapshots of the current race, so a patch containing one replaces it outright.
  Without that, data leaks across a heat boundary in two ways: a pilot who is not in
  the new heat keeps their totals and appears as a ghost tile on the pilot grid, and a
  pilot who *advances into* the new heat (knockout brackets) inherits their previous
  heat's bests and deltas — showing a 1-lap delta of `0.000` in the event-best tone
  before flying.
  So a snapshot map must be emitted **complete** on every frame where it applies at
  all — never a partial one expecting the rest to survive.
  Containers above these paths (`derived` itself, `standings`) still merge, so partial
  patches like the judging-queue sync remain valid. Add a path to `SNAPSHOT_PATHS` only
  when its producer rebuilds the whole value each time.
- **"Consecutive" laps are adjacent by lap NUMBER, not by array position.**
  `bestConsecutive()` in `raceDeltas.js` is the single implementation, used by the live
  figures and by the event-wide standings alike. A missing lap breaks the run: if lap 7 is
  gone, laps 6 and 8 do not form a pair. Summing across a gap produces a best-N nobody
  flew, and it is always too fast, so it always wins — which is the worst way to be wrong.
  Laps with no usable number fall back to array order so unnumbered sources still score.
- **Bests, deltas and gaps come from `server/services/raceDeltas.js`, never from a
  source.** `toneLaps()` the laps' tones, `computeSectorBoard()` the sector band and its
  tones; `computeRaceDeltas()` and `computeRaceGaps()` produce the rest. A figure skipped
  silently renders an idle state under the merge rule above. Regression guard: "mock adapter
  publishes every derived key the overlays read" in `server/tests/mockAdapter.test.js`,
  which asserts through a real store rather than a stub precisely so "never emitted" is
  distinguishable from "emitted as default".
- **Lap grouping and crossings come from `server/services/lapModel.js`.** `groupLapsByPilot()`
  owns the shape and the ordering `bestConsecutive()` depends on; `buildCrossings()` owns the
  cumulative-time maths that gaps and the live graphics both read. A completed lap's last split
  is crossed at the lap's own time: splits can sum a float step past it, which read as a split
  into the next lap. `crossingTimesFromLaps()` in raceDeltas.js is a thin wrapper over it.
- **Pass `crossingTimesByPilot` to `computeRaceGaps()`.** With it, two pilots are compared
  at the last boundary they have BOTH crossed, which is a real "how long after them did I
  reach the same point". Without it the function silently falls back to differencing
  `totals.totalTimeMs`, a difference between two unrelated points on track — and both look
  plausible.

## Event & Session Hierarchy Notes (from race format)
- The DB hierarchy is **event → session → heat**. Rounds are not a table: a round only
  ever carried a name and an order number, so that identity now rides on the heat as
  `roundName` / `roundNumber` (populated from the feed, display-only). The feed's
  `RoundType` / `RoundOrderNumber` no longer create or pick a session.
- **Exactly one session per event is active** (`sessions.isActive`, partial unique index,
  same pattern as `events.isActive`). Every event is created with one active default
  session; feed-started heats attach to whichever session is active. The operator switches
  by activating a different one — `POST /api/sessions/{id}/activate`. How a session's races
  are scored comes from the event's format.
- `session.round` / `session.heat` in the normalized payload still come straight from the
  timing feed (`Race.RoundOrderNumber` / `Race.OrderNumber`) for the overlay title block;
  they are not read from the DB. `session.sessionName` is the opposite — the DB's active
  session name, pushed on change. The `round-heat` widget shows the feed's pair; the title
  block's detail line shows both together.
- `session.heatId` can carry the canonical heat identity.

## Ranking/Scoring Examples to Support
- **Qualifying** (`rankingMode: consecutive`) — a timed window per heat, pilots launch when
  they choose, ranked on the best `scoringLaps` laps flown back to back across any round.
  N is a plain integer, so 1 (fastest single lap), 2 and 3 are all just values of it.
  **Implemented.** The scoring window is independent of how many laps are flown: a heat may
  cap the distance at exactly N, or leave it open and let pilots fly five or six.
  - Sum of fastest N-consecutive from the best X% of rounds. *Not yet implemented.*
- **Heads-up finals** (`rankingMode: race_result`) — standing grid, common start tone,
  first to `raceDistance` laps within a time cap. Ranked by total race time
  (`derived.totalRaceTimeByPilot`); non-finishers below all finishers, by laps then time.
  **Implemented.** A feed's own `position` usually matches this, and breaks only the ties our
  figures can't.
- **Finals (points-driven)** — multiple rounds of a final with a points scale (e.g. 10-7-5)
  per round; total points across rounds rank it. **Implemented** as a format group that combines
  its runs on points; its board carries `points` on each row. See
  [`design/format-graph.md`](design/format-graph.md).

## Example feed payload (from a race-frame source)
```json
{
  "source": { "id": "race-frame-url", "type": "race-frame-url" },
  "status": { "state": "connected", "lastUpdateMs": 1732531205123 },
  "clock": { "now": 1732531205123 },
  "capabilities": { "laps": true, "rounds": true, "teams": false, "channels": true, "sectors": false, "judging": false },
  "event": { "name": "Club Race", "organiser": "Example FPV", "location": "Somewhere", "judgingEnabled": false, "track": null, "logo": null, "sponsors": [], "hasFormat": true, "id": 1, "overlayTheme": "default", "overlayThemeValues": {} },
  "pilots": [
    { "id": "p1", "name": "Pilot One", "number": 11, "videoFrequency": 5658, "color": "#ff8800" },
    { "id": "p2", "name": "Pilot Two", "number": 22, "videoFrequency": 5732, "color": "#00aaff" }
  ],
  "session": { "id": "3-2", "startTime": 1732531180000, "inProgress": true, "finished": false },
  "laps": [
    { "pilotId": "p1", "idx": 1, "lapTimeMs": 34123, "valid": true },
    { "pilotId": "p2", "idx": 1, "lapTimeMs": 35200, "valid": true }
  ],
  "lastLapsByPilot": {
    "p1": { "idx": 1, "lapTimeMs": 34123 },
    "p2": { "idx": 1, "lapTimeMs": 35200 }
  },
  "totalsByPilot": {
    "p1": { "laps": 1, "bestLapMs": 34123, "avgLapMs": 34123, "position": 1 },
    "p2": { "laps": 1, "bestLapMs": 35200, "avgLapMs": 35200, "position": 2 }
  },
  "raceFlags": { "state": "racing" },
  "announcements": [],
  "meta": { "adapterMeta": { "url": "http://192.168.1.20:8080/race-frame.json" } }
}
```

## Notes
- Keep timestamps in ms since epoch; avoid mixing Date objects across process boundaries.
- Color is optional; when absent, overlays should fall back to a palette.
- Use `source.type` to drive adapter-specific diagnostics; overlays should not branch on it.
