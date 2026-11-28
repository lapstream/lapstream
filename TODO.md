# Roadmap and known issues

Lapstream's open work: where it is heading, the known bugs, and the ideas, grouped by area. An
item is deleted when it is done; git history is the changelog. What finishing it taught goes in
[`docs/dev-notes.md`](docs/dev-notes.md) or the doc it concerns, not here.

## Where it is heading

**Timing is where Lapstream grows.** First, hardening the LapRF support, the standard timer at any
sizeable event: outdoor testing, a V2, setup presets, and race control in a process of its own.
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

## Open-source release

The app goes on GitHub as a pre-alpha. This line splits what has to be done before that from what
can follow it. The aim: it looks decent and does its basic jobs well enough, without putting off
anyone who might contribute.

### Before release
- **Licence: AGPL-3.0-or-later**, in place of the evaluation licence, with
  the installer and the licence notices brought in line. Why: open source that carries
  attribution forward. Commercial use stays allowed, since a non-commercial licence isn't open
  source and would shut out event companies such as the one that tested the app. The GPL was
  nearly enough, as race-day timing can't be hosted far from the timer, but the app could be
  split into a local part and a hosted half (results, spectator pages, league tables, remote
  overlays); the GPL would let a modified hosted half stay closed, the AGPL doesn't.
  Decided 24 Nov:
  - **Or-later**, so the project can take up a later AGPL without asking every contributor, which
    matters with a sign-off (DCO) rather than a contributor agreement.
  - **The copyright holder:** "Karl Payne and contributors", from 2025.
  - **A credit line under 7(b), on the app's own screens only**: in the control window and on the
    About page (off the top bar since 28 Nov, where it crowded the navigation), never on the
    overlays (requiring it on stream goes beyond 7(b), so it could be removed as a further
    restriction). Its wording waits
    for the name (Branding). Beside it a Source link, which must be a setting, since a modified
    version has to link its own source (section 13).
  - **7(c) and 7(e):** a modified version must be marked as changed, and the project's name and
    logo may not be used for it.
  - **Contributions by sign-off (DCO)**: `Signed-off-by` on each commit, checked by a bot; each
    contributor keeps the copyright on their changes. Not a contributor agreement (CLA), whose
    one gain, selling exceptions to the AGPL, isn't wanted, and which puts some contributors off.
    Review load is handled by co-maintainers, required checks and CODEOWNERS, not by either.
  - **The docs by audience:** the user guide (`guide/`) under CC BY 4.0, so clubs can copy and
    adapt it with credit (the AGPL's copyleft would reach into their handbooks); its code
    snippets CC0; the developer docs (`docs/`) under the AGPL with the code they describe.

  Built 24 Nov: `LICENSE` (the AGPL) and `guide/LICENSE` (CC BY 4.0); `NOTICE.md` with the
  copyright, the grant and the additional terms, shipped beside the licence and shown by About in
  the account menu; each package's licence field; the sign-off check
  (`.github/workflows/dco.yml`) and `CONTRIBUTING.md`; and `npm run dist` refusing a dependency
  licence the AGPL can't include. Still to do:
  - **On GitHub, after the first push:** make the Sign-off check required on master (a branch
    ruleset, with repository admins able to bypass it). GitHub only offers a check once it has
    run, and it runs on pull requests, so open a small test pull request first.
  - **On GitHub, after the first push:** the website (`https://lapstream.org`) and topics in the
    repository's About box, which an empty repository doesn't show.

### After release
- **A professional opinion on the trademark** before ever registering Lapstream as a mark, since an
  application may draw an opposition. The UK, EU and US registers had no exact match (25 Nov); the
  nearest is Amazon's AppStream (classes 9, 35 and 42), judged not a blocker. The name, the
  `lapstream.org` domain, the GitHub and npm organisations and the logo
  ([`brand/`](brand/README.md)) are all in place.
- **A CONTRIBUTING guide, shortly after:** setting up, running the tests, and the conventions,
  which today live in AGENTS.md for coding agents.
- **A GitHub Actions check** running lint and the unit tests on each pull request.
- **A code-signing certificate** for the Windows installer, so SmartScreen stops warning.
- **Report a problem, shortly after** (moved here 24 Nov): where the logs are, and a way in the
  account menu to copy the version and recent logs into a GitHub issue.
- **A code of conduct and issue templates, shortly after:** GitHub's community files, for how to
  report a bug or suggest a feature.
- **A security pass:** what a stranger on a venue's network could do with the open routes the
  overlays read, the first sign-in that sets the admin password, and the server's reachability.
- **Development on macOS and Linux:** check that `npm run dev` and the tests work there, or say
  they are Windows-only for now; the installer is Windows-only.
- **A help manual or GitHub wiki,** building on the user guide (below, "User guide").
- **Outdoor testing** of race control on the LapRF.
- **A V2 LapRF,** brought up with [`docs/timing-hardware-testing.md`](docs/timing-hardware-testing.md).
- **A website,** perhaps on GitHub Pages.
- **A real-world trial at a race.**
- **Program folding into Format:** sessions edited only on Format, a race's results and the races
  that count nowhere opened from Format, race type in Format's session settings, then Program
  gone (steps 3 and 4 of
  [`docs/ideas/program-into-format.md`](docs/ideas/program-into-format.md)). Moved after
  the release on 24 Nov: until then Program is the third of Format's tabs, beside Sessions and
  Canvas.

Everything else in this file comes after release unless it is moved up here.

---

## Ranking & scoring
- **P2** — **Review how pilots get their channels over an event, above all from qualifying into
  finals.** Today a channel belongs to a seat, not a pilot: each ranking group and bracket lists a
  channel per seat (`channelsMhz`), and the Draw that seats a line-up decides who sits where. So a
  pilot keeps one channel through a group's rounds (the line-ups are fixed), but when the next
  session's Draw re-seats them, their channel follows the new seat. The rule books have rules about
  this that the format doesn't know yet, especially at the move from qualifying to finals. The Format page picks a group's channels as toggles and keeps them lowest first, so seat
  1 always takes the lowest (21 Nov); a rule needing another order changes that too. **Needs a
  decision:** the rules to be set out, then check the Draw, the seat channels and race control
  against them.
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
  beside it. That happened on 4 Nov: the 2026 Northern European Regional Finals' Pro and Sport Class
  Results both had such a wire (probably left by 582d69e's migration, which wired a Standings node's
  qualifying ranking whether or not anything read it), and rewiring Sport's dropped all 30 qualifiers
  into its Not in the bracket tier, so 60 of 30 entrants reached the event result. A check should say
  the wire is unused, and why.
- **P3** — **Idea: reorder a bracket's races.** Organisers sometimes change a bracket's race order at the
  last minute. For now a bracket's races run in its chart's order and move as one block in a session's
  running order; the server refuses anything else (`misorderedBracket`, 4 Nov). The hard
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
- **P3** — **Race commentary: what is left.** Built and merged 29 Oct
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
- **P3** — **An alternate overlay stylesheet**, to show a different visual style is possible.
  The mechanism exists: an overlay URL with `?theme=<key>` loads
  `data/overlay-css/overlays-<key>.css` over the default (`OverlayCanvas.jsx`,
  `/media/overlayCss`). Without one, it loads the active event's sheet, which the Overlays page
  edits. Tokens must be set on `.overlay-root` (`docs/overlays.md`, "Styling"), so a second
  style is mostly a sheet of tokens. **On hold**: two pieces of his own come
  first. A review of the stylesheet, so an organiser with moderate CSS can find and change
  what they need; and research into design styles different enough to show the sheet carries
  wildly different brands. The alternate sheets follow from that research. The review is a
  few hours' read of the current CSS, waiting for the time to do it (25 Oct). He expects
  it to need changing: he is after a specific balance of complexity, flexibility and ease
  of editing, so don't reshape the sheet before that review.

## Data model & ingest
- **P3** — **Fitting a feed's races to slots, and a final's runs** (decided 7 Nov,
  [`docs/ideas/program-into-format.md`](docs/ideas/program-into-format.md), steps 1 and 2): the
  check on a final's re-runs, then one rule fitting another timing system's races to slots, pilots
  first. Results already hang off the slot
  ([`docs/design/results-on-slots.md`](docs/design/results-on-slots.md)).
- **P2** — **Next** — **Running our own timing** (the focus since 14 Nov;
  [`docs/ideas/timing-system.md`](docs/ideas/timing-system.md)). The app as the timing system at
  club events, and race frames from another system for events others run. Step 1, the race frame, is built and
  merged. Step 3, race control ([`docs/design/race-control.md`](docs/design/race-control.md)),
  and step 4, the LapRF driver ([`docs/design/race-log.md`](docs/design/race-log.md)), are built
  and merged (24 Nov); the driver was checked on a V1 on 22 Nov
  (`docs/ideas/laprf.md`, "What block E showed"). A new timer is brought up by
  [`docs/timing-hardware-testing.md`](docs/timing-hardware-testing.md). Still to build, in the
  doc's order:
  - **Presets for the LapRF's setup**: "Indoor micro" or "Outdoor full size"
    fills in every receiver's gain and starting threshold, still editable. The numbers are a
    guess for now; what is known is in `docs/ideas/laprf.md`, "Calibration, to explore". Block E
    found the pads check's margin of 200 failed more often than it passed with drones on the pads
    5 metres away indoors, so the margin wants deciding with them.
  - **A pits board, later**: a page or overlay listing the session's line-ups with
    each pilot's channel, so pilots can check for themselves rather than ask the race director.
    Line-ups are fixed for a session, so it holds all session.
  - **Step 5, race control in a process of its own,** with recovery after a crash, before any
    live use.
  - **Step 6, re-scoring a finalised race** with its group's rules as they are now. A change
    after the race uses the rules it was run with.

  Ask a maintainer about any other screens and tools before proposing them.
- **P3** — **Deleting a heat leaves its `heat_versions` row.** `deleteHeat`
  (`server/services/raceStore/heats.js`) clears every table that names the heat except
  `heat_versions` (migration 37, no foreign key), so each deleted heat leaves a row behind.
  Harmless (heat ids are never reused) but junk; found deleting a 40-heat event, 29 Oct.
- **P3** — **A pilot's own finish in a timed race isn't read.** The race frame has no pilot's
  finish yet, though a timing system may know it: a pilot counts
  as finished only on reaching the format's lap count. In a heads-up race on an open distance
  (a time cap alone), every pilot who lands after the time is up goes on as if still flying:
  their marker greys and the commentary calls them off the pace, three lines each. Found
  replaying the Dr Ox brackets with no lap count (28 Oct); with the 3 laps they ran it doesn't
  arise. An ingest change: check it with `replay:ingest` record and diff.

## Judging (deprioritized)
Design: [`docs/design/judging-penalties.md`](docs/design/judging-penalties.md) (modes and penalties,
agreed 10 Oct) and [`docs/design/judging-system.md`](docs/design/judging-system.md) (flagging,
recording, relay stints); who may judge is [`docs/design/logins.md`](docs/design/logins.md).
- **P1 (needs hardware)** — Race recording not yet run end to end against the real NDI capture
  (NDI → webcam bridge → ffmpeg dshow). Confirm a full race records, a hard `kill()` leaves a
  playable file (the fragmented-MP4 `-movflags` choice), and back-to-back heats cut the first
  short rather than losing the second. **On hold**: recording made the main
  process unreliable at an event, and its future is undecided.
- **P3 (needs hardware)** — **Flag buttons: the hardware and what's left.** A one-button
  device per spotter (battery, LED), or Stream Deck keys for a commentator, race director or
  judge whose screens are full. The route is built (12 Oct, before any hardware):
  `POST /api/judging/button-press` flags whoever is on the button's channel, counted when it
  was pressed, safe to retry, with a code for the LED. Its contract is in
  [`docs/design/logins.md`](docs/design/logins.md), "Flag buttons". Still to do:
  - Choose the hardware. Wi-Fi to a router near the spotters, or a radio link (LoRa at
    868 MHz is being considered), which needs a receiver at the server end to make the API
    calls, signing in once per button it hears.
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
  without ffmpeg (found 25 Nov, after the folder rename took ffmpeg off PATH).

## Live track map
Design: [`docs/track-map-calculations.md`](docs/track-map-calculations.md) (authoritative),
[`docs/plans/live-track-map.md`](docs/plans/live-track-map.md) (SVG and editor only).
- **P3** — **Review the marker motion some time.** Done 19 Oct (a reasonable
  improvement, limited by one timing point per lap). Markers still slow, greyed, into the line
  on most laps; see the calculations doc's figures. Revisit with a faster source; sector timers
  are used where placed, and the trail is measured (calculations doc, "Why the trail is
  measured": through an outside system's API the map ran 2.5-4 s behind).

## Code structure
Found by the code-health review (2 Oct 2026). `eslint-suppressions.json` lists every function
still over a size or complexity limit and `jscpd` lists every known copy; these are the ones
worth planning. See [`docs/dev-notes.md`](docs/dev-notes.md), "Code health".
- **P3** — **The Judging page is one big component** (178 lines, from 535; ESLint's count of
  the page component, 17 Oct), so any change means reading all of it. What's left in it is the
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
  Phase 1 is done (24 Nov): the guide ships inside the app at `/guide/`, opened from the top bar's
  Guide link, with its CC BY 4.0 licence under every page. The tutorial is written (28 Nov), ahead
  of its phase. An online copy can follow with the website (after release).

## Build, packaging & tests
- **P3** — **The penalty-chip tests on the 4- and 6-pilot grids failed once in a full run**
  (24 Nov, `e2e/penaltyGraphics.spec.js`, "penalty chips sit beside the lap counter"), then passed
  when the spec ran alone. Nothing in that change touched the overlays, so most likely timing
  under the full run's load. If it happens again, keep the trace (`.playwright/`, cleared by the
  next run) and look at what the geometry check measured.
- **P2** — RotorHazard adapter is a deliberate stub (a reminder to stay source-agnostic).
  Research, the recommended route and open questions are in
  [`docs/ideas/rotorhazard.md`](docs/ideas/rotorhazard.md). The race frame it needed is built
  (14 Nov), so for delegated timing it is one more frame producer; that doc maps RotorHazard onto
  the frame ("What it means for the app's structure"). Listing its deleted laps as not counting
  would first need the figures to read a lap's `counts`, which nothing does yet.
- **P2** — **FPVGate**, a home-built timer whose developer approached the project (Nov). For direct
  timing it needs only a driver for the interface it already serves; questions for its developer
  are in [`docs/ideas/timing-system.md`](docs/ideas/timing-system.md), "FPVGate". Waits for its
  developer's answers; then bring it up with
  [`docs/timing-hardware-testing.md`](docs/timing-hardware-testing.md).
- **P3** — **The LapRF: what is left to capture** (`docs/ideas/laprf.md`). Race control times races
  on the club's V1. Still to capture: another timing program driving the timer, through the relay or a mirrored
  port, as the timer serves only its newest connection;
  and a V2, brought up with
  [`docs/timing-hardware-testing.md`](docs/timing-hardware-testing.md). Then measure the real
  delay of crossings under race control and review the track map's timing
  (`docs/track-map-calculations.md`, "Why the trail is measured"): the measured trail follows a
  faster source by itself, but other choices made around an outside system's 2.5-4 s may no longer hold.
