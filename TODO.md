# Roadmap and known issues

Lapstream's open work: where it is heading, the known bugs, and the ideas, grouped by area. An
item is deleted when it is done; git history is the changelog. What finishing it taught goes in
[`docs/dev-notes.md`](docs/dev-notes.md) or the doc it concerns, not here.

## Where it is heading

**Timing is where Lapstream grows.** First, hardening the LapRF support, the standard timer at any
sizeable event: outdoor testing, a V2, setup presets, and trying a race's recovery after a crash.
Then RotorHazard and FPVGate, the timers clubs can afford, and a couple of other timers worth
adding. Any other timing system can feed the app race frames from a file or a URL, through a
bridge written for it. Judging is deprioritized.

Any event may send sectors, speed traps or pit stops, so the overlays have to be right with and
without each.

## Reading this file

**Priority:** **P1** a real bug or risk for users · **P2** a real gap, planned soon · **P3**
polish, ideas, deferred.

**Markers:** **Next**, what is being worked on now. **Needs a decision**: the item is researched
and waits only on a maintainer's call. **Needs data**: waiting on something from outside (a
capture, a timer, a rule book). **On hold**: don't start it without asking a maintainer first.

**Picking something up:** read [AGENTS.md](AGENTS.md), then open an issue saying which item you
are taking, so two people don't build the same thing.

---

## After the open-source release
Follow-ups to the pre-alpha release on GitHub.
- **A fuller CONTRIBUTING guide, shortly:** `CONTRIBUTING.md` covers only the sign-off. Still to
  write: setting up, running the tests, and the conventions, which today live in AGENTS.md for
  coding agents.
- **A GitHub Actions check** running lint and the unit tests on each pull request, then one that builds
  each release ([`docs/ideas/builds-and-signing.md`](docs/ideas/builds-and-signing.md)).
- **Signing the Windows installer,** so SmartScreen can come to trust it. It needs the release build
  first, and is probably too early; the options are in the same doc.
- **A code of conduct and a form for suggesting a feature, shortly after:** GitHub's community files. The form for
  reporting a problem is there (`.github/ISSUE_TEMPLATE/bug.yml`).
- **A security pass:** what a stranger on a venue's network could do with the open routes the
  overlays read, the first sign-in that sets the admin password, and the server's reachability.
- **Development on macOS:** check that `npm run dev` and the tests work there, as they do on Linux,
  or say it is untried.
- **A Linux package, as an AppImage:** `npm run dist` on Linux builds it. It has timed a real
  drone on a LapRF. Before it joins a release, settle the overlays' typeface (next) and have someone
  who uses OBS on Linux try them; then say in the README, the guide and the website that there is
  one. Race recording there (V4L2 capture) has never been tried, and waits for Judging.
- **The overlays' typeface depends on the computer:** `--overlay-font` is the system's own, Segoe UI
  on Windows and Noto Sans on Mint. Noto Sans is wider, so the race recap's lap times and the narrow
  timing tower's "POINTS" run over their boxes, and three browser tests fail there
  (`raceRecap.spec.js`, `pilotGridScenes.spec.js`). Bundling one typeface would make them alike
  everywhere but change how they look on Windows. The golden images are Windows ones only.
- **A help manual or GitHub wiki,** building on the user guide (below, "User guide").
- **Outdoor testing** of race control on the LapRF.
- **A V2 LapRF,** brought up with [`docs/timing-hardware-testing.md`](docs/timing-hardware-testing.md).
- **A real-world trial at a race.**
- **Program folding into Format:** Format's views as Canvas first and Preview, which only shows,
  with the running controls on Race control (step 6 of
  [`docs/plans/program-into-format.md`](docs/plans/program-into-format.md)).
- **Moira 2025 and Abu Dhabi 2025,** the two events in the maintainer's database from before
  formats: given formats or deleted. Program, the only page that showed an event's races without
  a format, is gone.

---

## Ranking & scoring
- **P2** — **A running race whose slot can't be found still takes the next slot's rules.** A race
  in no slot has no ranking (`docs/design/format-graph.md`, "A race in no slot has no ranking"),
  but a race on the feed that fits no slot while it runs, such as one whose pilots match no
  line-up, is still scored live on the rules of its session's next slot (`liveScoring`, falling
  back to `liveSlotOf`). The rules also decide what the overlays show mid-race: the live board,
  the finish ("Finished 4th", only in a race-result race) and judging. **Decided:** such a race
  has no rules, so it has no ranking: the overlays show position on track, which they have
  anyway, it joins no board and gets no finish place, and it isn't judged. Looking to the
  session for rules was set aside as more work for a case that should be rare.
- **P3** — **Team relays in the format graph: needed before the next relay event.** Every race
  is meant to run under a format, but the graph has no race whose entrants are teams. In a relay
  the feed sends one row per team, so fitting a race to a slot by its line-up, and ranking it,
  both need team line-ups (`docs/design/format-graph.md`, "Team relays"). Relay events come about
  every two years, so this waits until one is announced and doesn't hold up removing
  Program ([`docs/ideas/program-into-format.md`](docs/ideas/program-into-format.md)). Until
  then a relay session still runs live (race type is a session setting), but its races count
  nowhere: on record and viewable, with no standings. The Abu Dhabi 2025 relay brackets get their
  format once this exists. Wants its own ideas doc, as judging had.
- **P3** — **Flag a qualifying ranking wired into a Standings node that never reads it.** The node reads
  that wire only when its rule uses qualifying (not Tie) and at least one tier is Knocked out together
  (`standings` in `evaluate.js`). Otherwise the wire changes nothing, but it is drawn like one that
  matters, and its socket vanishes once it is cut, so wiring it straight back lands on the tier row
  beside it. That happened with the 2026 Northern European Regional Finals: its Pro and Sport
  Class Results both had such a wire (probably left by an earlier migration, which wired a Standings node's
  qualifying ranking whether or not anything read it), and rewiring Sport's dropped all 30 qualifiers
  into its Not in the bracket tier, so 60 of 30 entrants reached the event result. A check should say
  the wire is unused, and why.
- **P3** — **Idea: reorder a bracket's races.** Organisers sometimes change a bracket's race order at the
  last minute. For now a bracket's races run in its chart's order and move as one block in a session's
  running order; the server refuses anything else (`misorderedBracket`). The hard
  part is codifying which orders are safe. A swap that keeps each race after its feeders works, but
  moving, say, Losers round 1 ahead of Winners round 1 leaves it waiting for pilots who can't be known:
  the running order stops there and nothing after it runs, with no check to say why. Allowing it needs
  one of a check, a refusal of just the unsafe orders, or the running order passing over a race that is
  waiting.
- **P3** — **Laps counted shouldn't be an event-wide setting**: it limits the format
  graph, whose flexibility is a core feature. It is event-wide so a fastest-laps board can run
  across several sessions (qualifying plus finals), and that approach needs rethinking before it can
  move. Today the event's figure is used by every ranking group whose own Laps counted is blank, by
  every heads-up group (which has no field of its own, so the event's figure is its yardstick for
  personal bests and records), and by any race outside the format. Format has no place for a setting
  covering the whole format. It stays in the event dialog until then.
  Meanwhile, **changing it skips the format's safety check.** The same change on a ranking group is
  refused once a line-up it feeds has raced. In the event dialog it is accepted, the ranking moves,
  and the raced line-up shows Changed. No pilots move, so nothing is lost, but it should behave one
  way.
- **P3** — **No triple elimination.** The aim is to support as many formats as possible.
  MultiGP's Pro Spec (7.9.3) is "triple elimination"; a bracket is single or double today.
  A bracket is a table in `formatEngine/brackets.js` (races as `[number, side, round, seats]`,
  the final, the `places` table), but `bracketBoards.js` and `BracketWidget.jsx` lay out at
  most a winners' side over a losers' side, so a third side needs both. **Needs data:** the
  chart. Check whether the 2026 rule book (linked from multigp.com/organizer-resources/rule-book/;
  its Google Doc exports as greppable text) draws one, or only describes it. MultiGP's Championship bump-ups are dropped: nothing concrete
  is published.
- **P3** — **Qualifying carried on in a new session: check it at an event.** The Pooled ranking
  makes it possible (docs/design/format-graph.md, "Qualifying across sessions"), but two things
  are only known from the code: that the new session's races fill their slots, and that
  a feed's round numbers still match, since heat identity is round + heat number.

## Overlays
- **P2** — **The Quad Scene's fourth quarter is a placeholder.** It reads "Bottom right"
  (`frontend/src/pages/overlay/quad.jsx`), on a scene offered on the Broadcast page. Decide what goes there, or
  let the organiser choose each quarter. The guide says it isn't finished until then.
- **P3** — **Race Recap breaks a long callsign mid-word.** The winner's name is 62px and wraps anywhere, so a
  ten-letter one splits ("NINE_LI / VES"). It should shrink to fit instead.
- **P3** — **Race commentary: what is left.** Built
  ([`docs/design/race-commentary.md`](docs/design/race-commentary.md)). Not yet:
  - The phrase library edited from the app, per-event overrides, and a second language. Fine
    for now.
  - A setting for how chatty it is, left out of the first version on purpose.
  - Hear the new moments (personal bests, sector records, speed traps, pit stops) and tune how
    often they speak. In a mock FAI qualifying and bracket event they are about 200 of 840
    lines, though the mock's pit stops and speed traps are random. No capture has speed traps or sectors, so those two have only run on the mock.
  - A spoken qualifying result runs about 20 seconds for four pilots. Hear it on a real
    qualifying replay before shortening it.
  - The welcome's 90 minutes, and whether the lower finals' cut-offs should be spoken too
    (published; only the A final's is said). Tune by ear.
  - A bump-up final's gap to the last place that moves up, once a format has bump-ups (see "No
    triple elimination"). The published gap (`derived.throughGap`) covers it from the cut.
  - A team race calls teams or pilots depending on the context, as both are useful. Which lines name which is still to work out, when a relay event is planned. Naming
    the pilot flying needs the relay stints (see "No page sets relay stints").
- **P3** — **The overlay stylesheet: themeable, with three built-in themes.** Reviewed and
  planned in [`docs/plans/overlay-styles.md`](docs/plans/overlay-styles.md): comments, names,
  three kinds of variable, `color-mix()` derivation, theming outside the CSS, then the
  built-in themes, the style guide and last a theme customiser. All eight phases are done:
  the three themes are chosen on an event's Colours view, its picked colours and its
  override CSS go on top, each theme has its own background picture, and the gallery and
  guide show how to write one. An event can upload its own picture on its Images view.
- **P3** — **Screenshots of each overlay theme for the guide?** The README's scene is re-shot
  over stills with no gate banners, an animated WebP turning through the three themes (the light
  one with the demo's logos drawn for light grounds, `docs/screenshots/demo-logos-on-light`).
  The guide has no pictures yet: decide whether
  "Choosing the overlays' look" should show one per theme.

## Data model & ingest
- **P2** — **Next** — **Running our own timing** (the current focus;
  [`docs/ideas/timing-system.md`](docs/ideas/timing-system.md)). The app as the timing system at
  club events, and race frames from another system for events others run. Step 1, the race frame, is built and
  merged. Step 3, race control ([`docs/design/race-control.md`](docs/design/race-control.md)),
  and step 4, the LapRF driver ([`docs/design/race-log.md`](docs/design/race-log.md)), are built
  and merged; the driver has been checked on a V1
  (`docs/ideas/laprf.md`, "What block E showed"). A new timer is brought up by
  [`docs/timing-hardware-testing.md`](docs/timing-hardware-testing.md). Still to build, in the
  doc's order:
  - **Presets for the LapRF's setup**: "Indoor micro" or "Outdoor full size" fills in every
    receiver's gain and every timer slot's starting threshold, still editable. The numbers are a
    guess for now; what is known is in `docs/ideas/laprf.md`, "Calibration, to explore". Block E
    found the pads check's margin of 200 failed more often than it passed with drones on the pads
    5 metres away indoors, so the margin wants deciding with them.
  - **A pits board, later**: a page or overlay listing the session's line-ups with
    each pilot's channel, so pilots can check for themselves rather than ask the race director.
    Line-ups are fixed for a session, so it holds all session.
  - **A server that hangs rather than stops.** The app starts its server again when its process ends,
    and a crash mid-race then costs under a second on a real timer. One still running but no longer
    answering is left alone. The app could ask it now and then, and start it again when
    it doesn't answer (`electron/main.js`).

  Ask a maintainer about any other screens and tools before proposing them.
- **P3** — **More than one timer in a race, for split timing, speed traps and pit stops.**
  Race control runs split timers as well as the start/finish line's, and the Timing page sets them up.
  The race frame
  and the overlays already carry sectors, speed traps and pit stops from another timing system
  ([`docs/normalized-schema.md`](docs/normalized-schema.md)); with direct timing, each needs
  timers of its own placed on the course: a timer at each sector split, two timers a known
  distance apart for a speed trap, and timers at the pit lane's entry and exit for a pit stop. Race
  control would merge every timer's crossings into one race log, on one clock, with each timer
  given its role and place in the lap. Split timing comes first, designed in
  [`docs/design/split-timing.md`](docs/design/split-timing.md), and is built, but not yet tried on real
  timers.
  - **Later, tighten up the sector times,** once split timing works well: they are taken as good to
    about ±10 ms, and less certain over Wi-Fi. First measure how far apart two types put the same
    pass, with the timers side by side and a drone carried past both.
  - **How the timers connect.** At least one wired, the start/finish line's: a LapRF there sits
    beside the race director. A computer reaches one FPVGate on USB, as every one is at
    192.168.7.1 there ([`docs/ideas/timing-system.md`](docs/ideas/timing-system.md),
    "FPVGate"), and only about 5 m from it, so a split on USB suits a small indoor track. More
    need Ethernet, and the recommendation is the Waveshare ESP32-S3-ETH build, which takes the C5
    receiver, with Waveshare's PoE module for one cable each. A small computer passing a
    USB-connected timer onto Ethernet is an alternative, set up rather than written: an OpenWrt
    travel router someone already has, or a small Linux board. Wi-Fi works for some and isn't to be
    ruled out, but it shares 2.4 GHz with the control links (not all using listen-before-talk),
    headsets and more, and the timers' small antennas reach only so far. The guide sets out the
    choices for the reader to make their own. A split dropping off the network mid-race is one
    of the open questions above.
- **P3** — **False-start detection from the launch stands.** Each launch stand has sensors that
  agree whether a drone is resting on it: a switch the drone sits on, and others such as a weight
  scale or a proximity sensor. A small single-board computer (an ESP32 or a Raspberry Pi, say)
  reads them, decides when a drone has left its stand early, and calls an API route to report the
  false start. It needn't be precise: a round trip of a second or two is fine. The same shape as
  the flag buttons ([`docs/design/logins.md`](docs/design/logins.md), "Flag buttons"): outside
  hardware signing in and calling a route, each stand bound to a channel (the pilot's seat) by
  its frequency in MHz. With direct timing, where race control knows when a race is armed and
  started; under delegated timing the other race system owns the start. Open questions:
  - How the board knows the race is armed and when it started, so it can tell a false start
    from a launch.
  - What a reported false start does: show the race director the pilot, who then ends the race
    as now (`armed` → End Race, [`docs/design/race-control.md`](docs/design/race-control.md)),
    or race control ending it by itself. What a false start costs is the rule book's call.
  - The route's access level ([AGENTS.md](AGENTS.md) rule 10), the board's firmware (outside this
    repo, as the flag buttons' is), and a check-in so the race director sees every stand is online
    before arming.
- **P3** — **Race events out, for outside hardware.** Outside hardware already calls in: the flag
  buttons ([`docs/design/logins.md`](docs/design/logins.md), "Flag buttons") and the launch
  stands' false-start boards (above). Nothing hears from Lapstream. Race control's state (staged,
  armed, the countdown, racing, ended) and each lap, sent out, would let LED gates and start
  lights follow the race. It would also answer the false-start item's first open question: how a
  board knows the race is armed and when it started. Ideas for LED gates are in
  [`docs/ideas/led-gates.md`](docs/ideas/led-gates.md). Open questions:
  - Whether Lapstream calls each listener (webhooks) or listeners subscribe to a stream, as the
    overlays do.
  - What goes out beyond the race's state and laps.
  - Under delegated timing, where the other race system runs the race: whether its races send
    events out too.
- **P3** — **Needs data** — **Open practice:** pilots fly when they like and get their times, with no heats, start or
  finish. The Practice format is one long race with fixed pilots, which isn't the same. The idea, what makes it hard and the
  questions for clubs are in [`docs/ideas/open-practice.md`](docs/ideas/open-practice.md). It waits on hearing how several
  clubs run theirs.
- **P3** — **Lap times in the pilot's goggles.** Each pilot sees their last lap on the goggles' on-screen
  display as they cross the line. It suits practice most, where it saves calling every lap over a
  loudspeaker, and it puts the times on the pilot's own recording. One likely way is an ExpressLRS
  backpack: a small radio on the race laptop sends to a matching one in the goggles. Open questions:
  - Which goggles can show it, and whether both ends can be tried here.
  - How a pilot's goggles are matched to them. The backpack uses the pilot's binding phrase, which
    is theirs to give and has to be kept private.
  - What is shown and where. It can distract while racing, so it should be small, in a corner, and each
    pilot's choice.
- **P3** — **A pilot's own finish in a timed race isn't read.** The race frame has no pilot's
  finish yet, though a timing system may know it: a pilot counts
  as finished only on reaching the format's lap count. In a heads-up race on an open distance
  (a time cap alone), every pilot who lands after the time is up goes on as if still flying:
  their marker greys and the commentary calls them off the pace, three lines each. Found
  replaying the Dr Ox brackets with no lap count; with the 3 laps they ran it doesn't
  arise. An ingest change: check it with `replay:ingest` record and diff.

## Judging (deprioritized)
Design: [`docs/design/judging-penalties.md`](docs/design/judging-penalties.md) (modes and penalties)
and [`docs/design/judging-system.md`](docs/design/judging-system.md) (flagging,
recording, relay stints); who may judge is [`docs/design/logins.md`](docs/design/logins.md).
- **P1 (needs hardware)** — Race recording not yet run end to end against the real NDI capture
  (NDI → webcam bridge → ffmpeg dshow). Confirm a full race records, a hard `kill()` leaves a
  playable file (the fragmented-MP4 `-movflags` choice), and back-to-back heats cut the first
  short rather than losing the second. **On hold**: recording made the main
  process unreliable at an event, and its future is undecided.
- **P3 (needs hardware)** — **Flag buttons: the hardware and what's left.** A one-button
  device per spotter (battery, LED), or Stream Deck keys for a commentator, race director or
  judge whose screens are full. The route is built, ahead of any hardware:
  `POST /api/judging/button-press` flags whoever is on the button's channel, counted when it
  was pressed, safe to retry, with a code for the LED. Its contract is in
  [`docs/design/logins.md`](docs/design/logins.md), "Flag buttons". Still to do:
  - Choose the hardware. A LoRa handheld is the idea being explored, as 2.4 GHz is crowded at a race. It could also
    say a pilot is ready, and change pilots in practice: [`docs/ideas/handheld.md`](docs/ideas/handheld.md).
  - The firmware, outside this repo: the channel set as a frequency in MHz and
    labelled on the button, a press id, the press's age on a retry, switch debounce, and the
    LED.
  - A check-in, so the head judge sees which buttons are online and their battery. What it
    shows depends on what the hardware reports, so it waits for the hardware.
- **P2** — **A race's result is never declared final, and nothing can be flagged after the
  finish.** Deciding flags and reviewing video takes 5 to 10 minutes, and appeals come after
  the finish. These are incidents too close to the line to flag in time, or while some
  pilots have finished and others are still flying. Two pieces:
  - **The head judge signs off a judged race**, once every flag on it is decided. That makes
    its result final and closes it to new flags.
  - **Flags and appeals on a finished race** until its result is final: until the sign-off
    when judged, and until the next race starts when advisory. Today every flag is refused
    from 10 seconds after the race stops (`server/services/flagWindow.js`). That grace exists
    so a button pressed just after the line still counts, and it can stay for presses. A
    late flag names its race instead.

  The commentary's provisional/final result needs both
  ([`docs/design/race-commentary-log.md`](docs/design/race-commentary-log.md)).
- **P3** — **No page sets relay stints.** In the judging design the head judge says which
  pilot is flying for a relay team, and at a judging event the feed and standings then show
  the team under that pilot's name (`syncRelayDisplay` in `server/services/judgingService.js`). The routes are
  built and open to the head judge (`GET`/`POST /api/judging/relay`: team, pilot, and the time
  the stint starts), but nothing calls them, so stints can only be set by hand through the API.
- **P3** — **A recording left running claims every later flag.** A race recording whose
  process stopped mid-race keeps its `recording` status, and the newest such row is taken as
  the event's live recording, so every flag raised after it is tied to it with an offset of
  weeks (the player shows 679 hours). The working database has two, for events 5 and 6. Close
  stale ones when the server starts, or tie a flag only to a recording of its own race.
  **On hold** with recording (above).
- **P3** — The marker strip under the video is custom; native players have no marker API, so
  going further means replacing the scrubber. **On hold** with recording (above).
- **P3** — **A missing ffmpeg answers with the system's error, not ours.** When ffmpeg isn't
  found, `POST /api/ffmpeg/devices` (`server/routes/health.js`) passes the spawn error to
  `fail()`, which takes its code: the reply is a 400 with code `ENOENT` and the message
  "spawn ffmpeg ENOENT", where the API answers `BAD_REQUEST` with words a person can act on
  ("ffmpeg wasn't found; set its path in Judging setup or put it on PATH").
  `server/tests/http.ffmpegDevices.test.js` expects `BAD_REQUEST`, so it fails on any machine
  without ffmpeg on PATH.

## Live track map
Design: [`docs/track-map-calculations.md`](docs/track-map-calculations.md) (authoritative),
[`docs/plans/live-track-map.md`](docs/plans/live-track-map.md) (SVG and editor only).
- **P2** — **The Track page:** the course with its gates, flags and tunnels, saved tracks, a 3D view, a link
  for pilots to learn it on their phones, and WLED lights that follow the race. Designed in
  [`docs/design/track-page.md`](docs/design/track-page.md), which has the order to build it in. Built: the
  page, the course with its obstacles, saved tracks, the 3D view, and lights that follow the race and
  the leader, and the link for pilots. The link works on a real phone; its code is still to be scanned from
  paper. Two real WLED lights have followed a race, one of them unplugged and back during it. Twenty at once over
  Wi-Fi are still to be tried, and effects that go round the gates one after another wait for that.
- **P2** — **Try a shared track's preview on Facebook:** post a track's link there. The preview should show its picture, and
  both it and the link should open the track, not a page that says there is none. It does on Discord.
- **P3** — **The course as part of the home page's animation** (`lapstream.github.io`): the line that runs down the page
  lifts off it and flies through the gates of the demo's track in 3D, lighting each one as it goes. To consider after
  the release: it means reworking the animation (`src/scripts/oneLine.ts`) and trying it on phones. The home page has a
  still course until then, which turns from day to night as it is scrolled.
- **P3** — **Review the marker motion some time.** Reviewed once (a reasonable
  improvement, limited by one timing point per lap). Markers still slow, greyed, into the line
  on most laps; see the calculations doc's figures. Revisit with a faster source; sector timers
  are used where placed, and the trail is measured (calculations doc, "Why the trail is
  measured": through an outside system's API the map ran 2.5-4 s behind).

## Admin pages
- **P2** — **The Timing page, more visual**, as groundwork for FPVGate and more than one timer:
  the two paths as the first choice, a strip of timers with their pictures, race control's timers
  kept as a list (one in use), and the demo started from a big bar on the Dashboard. Designed in
  [`docs/design/timing-page.md`](docs/design/timing-page.md) and settled on a mockup, its drawings
  included. Built: a fresh install has no events and opens on the demo bar; nothing chosen is the
  `"none"` source, and the server holds the lock; race control's timers are a list; the demo
  never overrides a timing choice; the page, with what's arriving from another timing system;
  the timer slot table, drawn from the fields the server lists for each timer's type.
  The first of three steps: this page; then FPVGate's driver, one timer on the start/finish line (the FPVGate item); then more
  than one timer in a race (the "More than one timer" item), designed first.
- **P3** — **Needs a decision** — **Sharing results, and a club's past events.** One website for everyone
  would make the project responsible for other people's results: hosting, cost, upkeep and staying online.
  The alternative is for each club to host its own, with a WordPress plugin or something similar for other
  kinds of website. Both are set out in [`docs/ideas/sharing.md`](docs/ideas/sharing.md); neither is chosen.
- **P3** — **Review the other tab rows** against the Events page's. There the tabs head the
  surface whose content they switch (`ViewSwitch`'s `attached` look), as Material's secondary
  tabs do. Broadcast, the Roster and Format match, Format split as Events is. Judging keeps its
  row as a card of its own under the race bar, leaving a gap between the tabs and what they control
  ([`docs/plans/dashboard-and-navigation.md`](docs/plans/dashboard-and-navigation.md), "An
  event's settings in one place"). Proposed for when Judging is picked up again, not decided:
  the queue and its review as one surface; Setup's two cards as headed sections that say whose
  each is (the event's penalties, this computer's recording); one Experimental tag for the area
  rather than one per card.

## Code structure
Found by a code-health review. `eslint-suppressions.json` lists every function
still over a size or complexity limit and `jscpd` lists every known copy; these are the ones
worth planning. See [`docs/dev-notes.md`](docs/dev-notes.md), "Code health".
- **P2** — **The glossary's slot words, in the app and the code.** The glossary names three slots
  in full (format slot, timer slot, video slot; `guide/reference/glossary.md`). The timing code
  and pages follow it; the rest don't yet:
  - The app's labels and the guide's Race control page say "slot" for a format slot ("In no
    slot, so not ranked", **Move…**).
  - The video wall's code calls its video slots `slot` (`VideoSlotsPanel.jsx`, the pilot grids).
- **P3** — **The Judging page is one big component** (178 lines, from 535; ESLint's count of
  the page component), so any change means reading all of it. What's left in it is the
  flag queue and the recording player, most of it the player. Split it as the other admin
  pages are (`components/events/`, `pilots/`, `program/`, `format/`; each checked by recording
  every API call while driving the page, before and after). **On hold** with recording
  (Judging).
- **P3** — **ffmpeg helpers are copied.** Judging's recording card carries a copy of
  `raceRecording.js`'s quote-aware argument splitter (`components/judging/ffmpegInputArgs.js`)
  to edit the recording args; the server should hand the page the parsed parts so the two
  parsers can't disagree. `raceRecording.js` also has its own `runFfmpeg`, the same
  spawn-and-collect as `runFfmpegCapture` in `ffmpegDevices.js` except that it rejects on a
  non-zero exit. **On hold** with recording (Judging).

## Docs
- **P3** — **Single-lap corrections for races from another timing system**. Race control keeps
  the timer's crossings and puts the race director's changes on top; a feed's races already keep
  its laps (with every later change logged), results as versions and penalties as a layer, but one
  wrong lap can only be fixed by typing in the whole result. Corrections per lap would need a lap
  identity that survives the feed renumbering its laps (its finish time from the start, say), and
  care not to repeat a fix that system's race director makes later; every reader of laps would
  read the corrected ones. Not built, as at such events their race director corrects and the
  typed-in result covers the rest; add it if an event needs it.
## User guide
- **P2** — **A user guide, and help in the app**. Nothing explains the app to the
  person running an event, and the Format page's concepts don't fit in its hints. A VitePress
  guide shipped inside the app, with help bubbles that link into it, building in phases towards
  all four parts of Diátaxis. Plan: [`docs/ideas/user-guide.md`](docs/ideas/user-guide.md).
  Phase 1 is done: the guide ships inside the app at `/guide/`, opened from the top bar's
  Guide link, with its CC BY 4.0 licence under every page. The tutorials, setting up an event (events, pilots
  and teams, choosing a format), the timer pages, race day (running a race, fixing laps, when something goes wrong)
  and the broadcast are written, ahead of their phases, and the menu follows an event from setup to the stream.
  Judging waits for its own work. The website has a copy at
  [lapstream.org/docs](https://lapstream.org/docs/).

## Build, packaging & tests
- **P2** — **Needs data** — **The ingest replay has no race frames to replay.** The recorded
  events' captures are in another timing system's own shape, which the race-frame sources don't
  read, so `replay:ingest record` races nothing, writes no race, and every diff comes out
  IDENTICAL whatever the change. It needs race-frame captures of real events, converted or
  recorded anew and kept outside the repo, and `record` should refuse a capture with no race
  frame in it rather than pass. Until then, `replay:ingest mock` races a built-in format
  through the feed ingest and commentary, with made-up races.
- **P3** — **"the demo event gets the demo's logo and sponsors" fails on a fresh scratch
  folder** (`server/tests/http.branding.test.js`): `ENOENT` opening
  `<scratch>/event-logos/2.png`, alone or in the full run, with or without other changes.
  Most likely `giveDemoLogos` writes into a folder nothing has made yet.
- **P3** — **Two absence checks still wait a fixed time, not on a barrier** ("Writing tests" in
  [`docs/dev-notes.md`](docs/dev-notes.md)). `e2e/formatCanvas.spec.js`, "a board can't be put
  in a session": a following bracket drop at the Finals box's corner didn't light the box once
  the board had been dropped there, and a draw can't join an empty session, so neither made a
  barrier. `server/tests/speechRoutes.test.js` waits 50 ms to show the voice still has only
  the first line.
- **P3** — **The penalty-chip tests on the 4- and 6-pilot grids failed once in a full run**
  (`e2e/penaltyGraphics.spec.js`, "penalty chips sit beside the lap counter"), then passed
  when the spec ran alone. Nothing in that change touched the overlays, so most likely timing
  under the full run's load. If it happens again, keep the trace (`.playwright/`, cleared by the
  next run) and look at what the geometry check measured.
- **P3** — **The ticker's clearing test races the page load** (`e2e/commentaryTicker.spec.js`,
  "nothing new clears the band after the set time"): 2 in 12 fail on the dev server, at HEAD
  as often as with a change, timing out in `openTicker`'s `waitForSelector`. The clock is
  installed running, the line is written a second before it and clears at 5 s, so a page that
  takes 4 s to load has cleared the band before the selector looks. Pause the clock until
  the line is up, then run it forward.
- **P3** — **A race recap test runs at the edge of its timeout** (`e2e/raceRecap.spec.js`, "a
  race keeps its lap times as long as they fit"): it opens the recap eight times, which took
  17 s alone one evening and 28 to 35 s on another, against Playwright's 30 s default; 5 in 6
  timed out at HEAD. Split it into one test per column set, or give it a stated timeout.
- **P2** — **RotorHazard's receivers under our race control** (direct timing), so a club with
  RotorHazard hardware runs only Lapstream. The plugin for the timer and the driver are built, and
  time whole races on RotorHazard's simulated receivers. The Timing page offers it, saying it hasn't
  been tried on a timer, which it hasn't. What is left, in order:
  - **Needs data** — **Starting levels:** the usual enter and exit levels of people who race on
    RotorHazard, indoors and outdoors. They are the receivers' firmware's own until then. If the two
    differ enough, offer an indoor and an outdoor set to start from.
  - **Needs data** — **Try it on real receivers,** on 4.5.2 or whichever version is stable by
    then: [`docs/ideas/rotorhazard-test-run.md`](docs/ideas/rotorhazard-test-run.md) has the steps.
  - **Once it has:** take "Not tried on a timer yet" off its card
    (`frontend/components/timing/timerTypes.js`), and the same from the README's status,
    `docs/openapi.yaml`, [`docs/connecting-a-timer.md`](docs/connecting-a-timer.md) and the user guide
    (`guide/timer/`), which also says which RotorHazard versions were tested.
  - **Plugin** (`lapstream-rotorhazard` repository): take the warning off its README, publish a
    release, and have it listed in RotorHazard's Community Plugins, whose checks (RHFest) can run
    there as a GitHub Action beside its own tests. Until there is a release, the guide has people
    download the repository's `master`, so what is there has to work. Decide who keeps it working as RotorHazard changes.
  - **P3** — **The magnet using the receivers' own timed peaks:** they are already in the race log,
    finer than the 10 readings a second the timeline draws, so it would work on races already run.
  - **Then reading its races** (delegated timing), when an event run on RotorHazard needs it.
    The adapter is still a deliberate stub (a reminder to stay source-agnostic); for delegated
    timing it is one more frame producer, mapped in that doc ("What it means for the app's
    structure"). Listing its deleted laps as not counting would first need the figures to read a
    lap's `counts`, which nothing does yet.
- **P2** — **Needs data** — **NaeTime under our race control** (direct timing). The driver is built and
  the Timing page offers it, saying it hasn't been tried on a timer, which it hasn't. Someone with
  timers has offered to test. [`docs/ideas/naetime.md`](docs/ideas/naetime.md) has how it works and,
  under "To find out on a timer", what to look for. Then:
  - Replace the provisional numbers in `NAETIME_SHAPE` (`server/services/timing/timerSetup.js`): the
    manual levels to start from, the rises that count as a transmitter, and the lanes' step and scale.
  - Take "Not tried on a timer yet" off its card (`frontend/components/timing/timerTypes.js`), and the
    same from the README's status, `docs/openapi.yaml`,
    [`docs/connecting-a-timer.md`](docs/connecting-a-timer.md) and the user guide (`guide/timer/`).
  - **P3** — Say so when two pilots in a race share a receiver, which the timer can be asked.
  - **P3** — Peaks the timer rejected, with why, are in the race log. Showing them in the lanes would
    say why a lap was missed on automatic.
- **P2** — **Needs data** — **FPVGate**, a home-built timer whose developer approached the
  project. Firmware 1.9.1, a release candidate when the driver was written, adds a versioned API
  meant for outside timing clients like ours, answering the questions that used to wait on its
  developer
  ([`docs/ideas/timing-system.md`](docs/ideas/timing-system.md), "FPVGate"). The driver
  (`server/services/fpvgate/driver.js`, `createFpvgateDriver`) is written against that API's own
  doc, and its reading half is tested against crafted messages and a recording of the guided run
  of the test timer on its own (`server/tests/fpvgateDriver.test.js`). Its messages and setup
  writes, and a drone's passes, are checked on that timer (a XIAO ESP32-S3 with a XIAO
  ESP32-C5, on 1.9.1-rc.1 and C5MK 1.3.1), as the top of `driver.js` says, walked and flown;
  what the runs found is in
  [`docs/timing-hardware-testing.md`](docs/timing-hardware-testing.md), beside the LapRF's.
  The Timing page's timer picker offers it, and the Timing and Race control pages take its levels.
  Still to do:
  - When 1.9.1 is released, point the links to FPVGate's docs at it: they name 1.9.1-rc.3, in
    `guide/timer/fpvgate.md` and `frontend/components/timing/timerTypes.js`.
  - Run races on a real one through race control, stage 5 of
    [`docs/timing-hardware-testing.md`](docs/timing-hardware-testing.md): only steps 8 and 9 have been.
  - Whether the 15-second timing lease can be longer, which is FPVGate's to say. Until then, laps flown while
    Lapstream is stopped, or cut off for longer, are lost.
  - Fly a second drone past it, and in a bigger room: the default `enter` of 100 and `exit` 20%
    below come from one drone in one room ([`docs/design/timing-paths.md`](docs/design/timing-paths.md)).
  - Revise the other provisional numbers in `FPVGATE_SHAPE` (`server/services/timing/timerSetup.js`)
    from what stages 3 and 4 found: the rise of 20 "Measure backgrounds" takes for a transmitter; and
    its lanes' `levels` on the Race control page, the threshold control's step of 2, the signal
    scale of 0 to 255 (fitted to the peaks, as the LapRF's is), and the magnet's
    24 over the background.
  - An event keeps a timer's setup by its address, which doesn't name an FPVGate: every one on a USB
    cable answers at 192.168.7.1, and one joining the venue's Wi-Fi gets its address from the
    router, which may change from one day to the next (fixed addresses are documented only for
    Ethernet). Its hello's `gateId` names the timer itself; keying by it needs the timer reached
    before race control starts. Wants deciding with more than one timer in a race.
  - Two things race control takes from the LapRF don't hold for FPVGate
    ([`docs/timing-hardware-testing.md`](docs/timing-hardware-testing.md), stage 2). A
    background belongs to the frequency, not the timer slot, so a spare retuned to a pilot's
    channel takes that channel's background, where race control keeps the one measured for the
    timer slot (`seating.js`). And gain moves the backgrounds (a few levels from 0 to 45), where
    race control takes a gain change to need no new measuring. Its highest gain (89) swamped the
    test timer's receiver with nothing on, so the Timing page needs to decide how it offers the
    top of the range.

  No virtual FPVGate is planned: trying race control with no hardware is already the virtual
  LapRF's job, for any timer a user would eventually connect, and a second virtual timer would
  only clutter the Timing page's picker for little gain. The narrower need, exercising the
  driver's own network code without a timer, is covered by a test fixture
  (`server/tests/fpvgateDriver.test.js`'s stand-in timer), which has no reason to be user-facing.
- **P3** — **Needs data** — **A quicker setup for the LapRF.** The driver sends a timer slot's channel and
  threshold as two records a quarter of a second apart, so a six-pilot staging's 14 changes take about
  3.5 seconds. One record can carry both, or, as ImmersionRC's demo does, all eight timer slots, which
  needs trying on a V1 first, as records sent too fast hung it (`docs/ideas/laprf.md`, "What
  block E showed").
- **P3** — **The LapRF: what is left to capture** (`docs/ideas/laprf.md`). Race control times races
  on the club's V1. Still to capture: another timing program driving the timer, through the relay or a mirrored
  port, as the timer serves only its newest connection;
  and a V2, brought up with
  [`docs/timing-hardware-testing.md`](docs/timing-hardware-testing.md). Then measure the real
  delay of crossings under race control and review the track map's timing
  (`docs/track-map-calculations.md`, "Why the trail is measured"): the measured trail follows a
  faster source by itself, but other choices made around an outside system's 2.5-4 s may no longer hold.
- **P2** — **Soon: electron-builder's own dependencies, and what holds them back.** `npm audit` in
  `electron/` reports `tar` (high: symlink escapes on extraction, among others) and `minimatch`
  (moderate, GHSA-g3hv-75wg-m249) inside electron-builder 26's chain. Build tooling on our own
  machine, not shipped (`npm audit --omit=dev` is clean), but electron-builder is already its
  latest 26.x and `npm audit fix --force` would drop it to 24. Karl remembers a newer version
  once not working with something else early on, details lost: find what that was, then try
  npm `overrides` for `tar` and `minimatch`, or whatever electron-builder's next release brings,
  and check `npm run dist` and `npm run test:packaged` still pass.
