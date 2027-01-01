<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/lapstream-logo-on-dark.svg">
    <img alt="Lapstream" src="brand/lapstream-logo-on-light.svg" width="320">
  </picture>
</p>

<h3 align="center">Timing, formats and broadcast graphics for drone-racing events.</h3>

<p align="center">
  Run the race, run the format, and put it all on the stream, from one laptop at the side of the track.
</p>

<p align="center">
  <a href="#notes"><img alt="Status: beta" src="https://img.shields.io/badge/status-beta-FF5CA8?style=flat-square"></a>
  <img alt="Windows and Linux" src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-35D0E5?style=flat-square">
  <img alt="License: AGPL-3.0-or-later" src="https://img.shields.io/badge/license-AGPL--3.0--or--later-FFB547?style=flat-square">
</p>

![The six-pilot overlay scene over race video, turning through the three built-in themes (default navy, green and gold, light): each pilot's tile with their place, laps and gap, the race's progress and status along the top, and the fastest laps, a battle and the sponsors along the foot](docs/screenshots/overlay-scene.webp)

<p align="center">
  <a href="#what-it-does">What it does</a> ·
  <a href="#status">Status</a> ·
  <a href="#install">Install</a> ·
  <a href="#run-from-source">Run from source</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="#licence-and-credits">Licence</a>
</p>

## What it does

Lapstream is built for the people running a drone-racing event: the race director, the person
on the stream, and the organiser putting the results together afterwards.

### Timing

Lapstream times races itself with **race control**: staging, start tones and crossings, with
each pilot's signal drawn on a timeline.[\*](#notes) It points out laps that look wrong, and putting one right never
changes the timer's own data, so every correction can be undone. If Lapstream stops in the middle of a
race, start it again and the race carries on with its laps kept.

A pilot who is hard to detect can have a threshold of their own, which follows them from race to race.[\*](#notes) Profiles keep
a set of levels for each place you fly, so you don't type them in again.

It's built for four kinds of timer,[\*](#notes) and a virtual one lets you try everything with no hardware:

<table>
  <tr>
    <td align="center" width="200"><img alt="A drawing of a LapRF 8-Way" src="frontend/public/assets/timers/laprf.svg" height="80"></td>
    <td align="center" width="200"><img alt="A drawing of a RotorHazard timer" src="frontend/public/assets/timers/rotorhazard.svg" height="80"></td>
    <td align="center" width="200"><img alt="A drawing of an FPVGate" src="frontend/public/assets/timers/fpvgate.svg" height="80"></td>
    <td align="center" width="200"><img alt="A drawing of a NaeTime timer" src="frontend/public/assets/timers/naetime.svg" height="80"></td>
    <td align="center" width="200"><img alt="A dashed outline of a LapRF, for the virtual one" src="frontend/public/assets/timers/virtual-laprf.svg" height="80"></td>
  </tr>
  <tr>
    <td align="center"><b>LapRF 8-Way</b></td>
    <td align="center"><b>RotorHazard</b></td>
    <td align="center"><b>FPVGate</b></td>
    <td align="center"><b>NaeTime</b></td>
    <td align="center"><b>Virtual LapRF</b></td>
  </tr>
</table>

![The Race control page during a race: each pilot's signal and laps on a timeline, with the passes at two split timers between them, and the checks, the order on track and the next race beside it](docs/screenshots/race-control.png)

### Split timing

Put more timers part of the way round the course, and the overlays show each pilot's
time in every sector as well as their lap times.[\*](#notes) You can mix types, so a club can use its best timer on
the start/finish line and cheaper ones round the lap. Results only ever come from the start/finish line,
so a split timer that misses a drone or stops working never changes one.

![The Timing page with a LapRF on the start/finish line, an FPVGate at the first timing point, a RotorHazard timer at the third, the second still free to add one, and the LapRF's settings beside them](docs/screenshots/timing.png)

### Fair results

If a setting was wrong, such as a minimum lap that threw away good laps, Lapstream
lists the races that would come out differently and scores the ones you choose again. Once pilots
have had time to query their results, lock them and nothing can change them by accident.

### Alongside another timing system

Events that already run another timing system can use Lapstream
for formats and overlays: a small bridge writes that system's races as **race frames**, a short JSON
format, to a file or a URL, and Lapstream reads them. A recorded event replays the same way.

### Pilots, classes and disciplines

Enter pilots in an event before or after you build its format, and add the ones who turn up late. An event can be
open to everyone or split into classes, such as Pro and Sport, and can have several disciplines, such as 5-inch and
Tinywhoop, each with a format and a winner of its own. Categories, such as club members or over 40s, have leaderboards
of their own without changing who races whom.

![An event's Entrants tab: each pilot with the disciplines they fly in and their class](guide/public/images/entrants.png)

### Formats, nearly any you can think of

Most race software offers a list of formats to pick from.
Lapstream has nine to start from, and lets you draw your own: a graph of building blocks, such as qualifying rounds, ranking groups,
brackets and finals, wired together however your event runs.[\*](#notes) For example, you can:

- seed a bracket from several qualifying groups
- run classes side by side, or have them take turns, so one charges batteries while the other flies[\*](#notes)
- carry qualifying on into a later session
- follow a rule book exactly, with the FAI and MultiGP double-elimination brackets built in.

Races fill the format's slots as they're run, so the standings, the next heat's line-up and each pilot's
route through the event are always current.

A **dry run** plays the whole event through with made-up results, so you can check a format before anyone
flies, and compare the smallest and largest turnout you expect. Save a format you like to your library, and share it with another club as a file.

![The Format page's canvas: twelve pilots drawn into three qualifying heats, then MultiGP's double elimination and the event result, played through by a dry run](docs/screenshots/format-canvas.png)

### A track builder, in 3D

Draw the course over a plan of your venue, or from nothing: gates, dive gates, flags, tunnels and the
line between them, with split-S turns and stacked gates at their real heights. Save a track to use it again at
another event. Then share it as a link or a printed code, so pilots can learn it on their phones before they fly it, with
no app or account. [Fly the demo track](https://lapstream.org/track/?t=2ZVNBbtswEPyK4fNU4M5yueS96Kmn5kjo4LZBazSNi0T5f0HKikIbOhAYzs7M7or1-Pnx7-WwvJx-_DlCYAEyZdSqoBGeFAGCgONxRg2wEOCuELcVflhOL8vhy_n5_Pp7pSQpcBYoh8qUFEkJ-hX-dnl7_nn6fnlbDrJS3AoSC7LdMdgYRCoBSR1i9xQ9wlYZjYieoNwy_ns6L4eHq0RoXSok2B6P0FKglsG8pUacrF-xOFgUojdXAfQIDQ7q0KtSQdc-zd0iSgabhY-wE0yEhAE2Omjllm05rOzRMXnpYWS0TKXlE6S75B4KtGnYuF8lIgsYBzhmRbS866xtBke8j8jssEhIvmETSXXQaL9DQYoOids6sE5dPcIK9y1u61VrS7R3na-n1-Xw67Q8blMmXBJEh_16dMTisBGViGgJHMmq1hvTkc0sfQofGptRq0AgMwhFRG0VnFE_CZI5khp0khk19Zr2xRnVd5qFgqgKnVEzpJ-lXTdVCRBBFV75oleGxA2xDdkdVg9pJu0BhylobkD-mEEKGHoCzexvQqcmyN7Quwq56lNRGbdcvYwRSRJ06ryeoxVOQTmDCZU9wTzP_wE).

### Lights on the gates

If your gates have LED lights that run [WLED](https://kno.wled.ge/), Lapstream finds
them and has them follow the race: one look while pilots get ready, another at the start, and the leader's colour as they
go round.[\*](#notes) You choose the effect and colours for each moment, and see them on your track in 3D first.

| The track in 3D | The same track, with its lights on |
|---|---|
| ![The Track page: a course in 3D, with its gates, its flags and the line of the lap, and the list of them in flying order](guide/public/images/track-map-3d.png) | ![The Lights tab: the same course at night with every gate lit, and what the lights do at each moment of a race](guide/public/images/track-lights.png) |

### Broadcast graphics

Twenty-five overlays for OBS (a timing tower, leaderboards, a live track
map, gap graphs, brackets, pace cards, pilot grids over the video wall) each opened from a URL
you paste into a browser source. The server works out every figure, so all of them agree. The
look is one of three built-in themes or your own CSS, and each event brings its own logo and
sponsors.

| Leaderboard | Race recap |
|---|---|
| ![The leaderboard during qualifying, grouped by the finals each pilot is heading for](guide/public/images/overlay-leaderboard.jpg) | ![The race recap: the finishing order of the last race, with laps, times and gaps](guide/public/images/overlay-race-recap.jpg) |

### Commentary, judging and records

There's also a commentary ticker with an optional spoken voice, judging with flags and
penalties,[\*](#notes) pilot and team records, a user guide built into the app, and a Dashboard that says what is
left to set up, then shows how the day is going.

![The Dashboard on race day: the next race ready to start, the races run and still to come, the fastest lap and best three in a row, the qualifying standings, who is up next and the latest commentary](docs/screenshots/dashboard.png)

## Status

| Area | Status |
|---|---|
| Race control on a LapRF 8-Way (version 1) | ✅ tested indoors · outdoor use and version 2 untested |
| Race control on RotorHazard, 4.4.0 or later, through [Lapstream's plugin](https://github.com/lapstream/lapstream-rotorhazard) | 🚧 · built, and tested on its simulated receivers, but not tried on a real timer yet |
| Race control on an FPVGate, with its ESP32-C5 receiver | 🚧 · built, and tested with one drone walked and flown past it; no full race yet |
| Race control on a NaeTime timer | 🚧 · built, but not tried on a real timer yet |
| Split timing, with more than one timer in a race | 🚧 · built, but run only on virtual timers so far |
| Custom thresholds for a pilot, and profiles of levels | 🚧 · built, but custom thresholds tried only with one drone on a LapRF |
| Alongside another timing system, reading its race frames from a file or URL | ✅ · needs a bridge for that system |
| Replaying a recorded event | ✅ |
| Formats: qualifying, ranking groups, FAI and MultiGP double elimination, single elimination | ✅ |
| Classes, disciplines and categories, and sessions that take turns | ✅ · tried with made-up races, not at an event yet |
| A library of formats, shared as files | ✅ |
| Formats: team relays, triple elimination | ⬜ |
| Overlays for OBS, per-event styling, logos and sponsors | ✅ |
| Live track map | ✅ · with one timer, pilots' positions are corrected only once a lap |
| Course in 3D for pilots to learn on their phones, from a link or a code | ✅ · tried on one phone so far |
| LED lights on the gates that follow the race, through [WLED](https://kno.wled.ge/) | 🚧 · two lights have followed a race; a full course of them is still to be tried |
| Commentary ticker and spoken voice | ✅ · still being tuned by ear |
| Judging: flags, penalties, judges' sign-in | 🚧 · race recording on hold, results not yet signed off as final |
| User guide in the app | ✅ · except judging, which is still to be written |
| Windows installer | ✅ · not code-signed yet |
| Linux, as an AppImage | ✅ · tried on Linux Mint, with a LapRF and a real drone · its overlays not yet tested in OBS on Linux |
| macOS | ⬜ · untested |

<sub>✅ works today · 🚧 partly built · ⬜ not started</sub>

**Next:** hardening the LapRF support, the standard timer at larger events, then full races
on RotorHazard and FPVGate, so clubs can race on timers they can afford. The rest of the open work is in
[TODO.md](TODO.md).

### Notes

\* Lapstream is in beta, and these parts still need testing or finishing:

- **Timing:** race control has run whole events in rehearsal, but not a real event yet, so try it on a
  practice day first. An earlier version ran the overlays at a real event, alongside another timing system.
- **Timers:** the LapRF has been tested indoors, and the FPVGate with one drone. RotorHazard and NaeTime
  haven't timed a real drone yet.
- **Custom thresholds:** they worked on a LapRF with one drone, but haven't been used at an event or on other timers yet.
- **Split timing:** it has only run on virtual timers so far.
- **Lights:** two of them have followed a race, over Wi-Fi. Twenty or more at once are still to be tried.
- **Formats:** the aim is to run any format an organiser can describe. Team relays and triple elimination
  are still to come. Sessions that take turns haven't been used at an event yet.
- **Judging:** it's only partly built.
- **Linux:** it has been tried on Linux Mint only. The overlays work in a browser there, but nobody has
  tried them in OBS on Linux yet, or recorded a race.
- **macOS:** Lapstream may run from source, but nobody has tested it.

If anything goes wrong, please [open an issue](../../issues).

## Install

Download Lapstream from the [releases page](../../releases): the installer for Windows, or the
AppImage for Linux.[\*](#notes) Lapstream runs on the laptop at the track; the dashboard and
overlays open in a browser on that laptop or any device on the same network.

1. On **Windows**, run the installer. **Windows SmartScreen warns about an unknown publisher**,
   because the installer isn't code-signed yet: click **More info**, then **Run anyway**.

   On **Linux**, there is nothing to install. Right-click the AppImage, open **Properties**, and
   allow it to run as a program, under **Permissions**. Then double-click it.
2. Start Lapstream and click **Start**. Allow it through the firewall if asked, so other
   devices on the network can reach it.
3. Open the dashboard. The first time, set the admin password with the set-up code shown in
   the Lapstream window.
4. Click **Try the demo** on the dashboard. It makes a demo event with twelve made-up pilots in
   four teams, their first qualifying round already raced, and starts race control on the virtual
   LapRF for the next: click **Start the race** and the laps come in.

The user guide's [tutorial](guide/tutorial/index.md) (also under **Guide** in the app) walks
through racing the demo, then setting up an event of your own.

### Upgrading

Install the new version over the old one, or on Linux use the new AppImage in place of the old. The first time it starts, it saves a copy of
your event data, then upgrades it. The user guide says how to
[go back to the version you had](guide/race-day/when-something-goes-wrong.md).

## Run from source

You need [Node.js](https://nodejs.org/) 22.19 (see `.nvmrc`) and Windows or Linux.[\*](#notes)

```sh
npm install
npm --prefix server install
npm --prefix frontend install
npm --prefix electron install
npm --prefix guide install

npm run dev        # the dashboard on http://localhost:3000, the server on 3001
npm run test:all   # the server's and the frontend's tests
npm run dist       # the Windows installer, or an AppImage on Linux, into electron/dist/
```

[docs/README.md](docs/README.md) indexes the developer docs: the architecture, the overlays,
the timing feeds, and the decided designs behind each part.

## How it's built

A Node.js server (Express, WebSockets, SQLite) takes timing in from each source, turns it into
one shape of race, and calculates every figure. A React admin app and the overlays read that
over WebSockets, and Electron packages both for Windows and Linux. The user guide is VitePress, and the
commentary voice a small Python program.

## Contributing

People and coding agents work to the same rules, so read [AGENTS.md](AGENTS.md) first. The
short version:

- **The server calculates; overlays only display.** A figure worked out in an overlay will
  drift from the same figure in another.
- **No real people's data and no borrowed assets.** Test data uses made-up pilots, and every
  image or logo added says where it came from.
- **Sign off your commits** (`git commit -s`), under the
  [Developer Certificate of Origin](https://developercertificate.org/); see
  [CONTRIBUTING.md](CONTRIBUTING.md). You keep the copyright on your changes.

Building a timer or race software? [docs/connecting-a-timer.md](docs/connecting-a-timer.md)
says how to connect it to Lapstream, and what to send.

Found a bug or have an idea? Open an issue. For a security problem, see
[SECURITY.md](SECURITY.md) instead, which says how to report it privately.

## Licence and credits

Lapstream is free software under the
[GNU Affero General Public License, version 3 or later](LICENSE), with the additional terms in
[NOTICE.md](NOTICE.md): a modified version must be marked as changed, and may not use the
Lapstream name or logo. Copyright © 2025 Karl Payne and contributors. The user guide
(`guide/`) is under [CC BY 4.0](guide/LICENSE), so clubs can adapt it for their own handbooks.

The overlays' background is a photograph by Karl Payne of the quarry that hosted the British
Championships 2026. The demo event's pilots, teams and sponsors, and their pictures, are made
up. The drawings of the timers were made for Lapstream. Fonts are under the SIL Open Font License.

Thanks to **Hairy Haggis**, whose AeroTrack, a 3D track designer with lights on its gates, gave us ideas for the track
builder and the lights.

Lapstream is an independent project, not affiliated with or endorsed by ImmersionRC,
RotorHazard, FPVGate, NaeTime, MultiGP, the FAI or the OBS Project. Their names are used only to say what
Lapstream works with, and belong to their owners.
