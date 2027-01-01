# Lapstream developer docs

Timing, race administration and broadcast overlays for FPV racing. An Express server (port 3001)
takes timing from race control (its own, on a timer such as a LapRF), another system's race frames or a mock, calculates
everything, and serves a Vite/React admin UI and overlay pages (port 3000); Electron wraps both.

## Docs

| Doc | Read it for |
|---|---|
| [`architecture.md`](architecture.md) | How the parts fit, where calculations live, config and endpoints |
| [`overlays.md`](overlays.md) | Overlay routes and widgets, tile ordering, pilot-grid geometry and OBS transforms |
| [`normalized-schema.md`](normalized-schema.md) | The race frame a race system hands in, the resolved race every source ends at, and the feed contract to the overlays, field by field |
| [`dev-notes.md`](dev-notes.md) | Gotchas: the database and settings, test isolation, writing tests, the store merge trap, CSS traps |
| [`../guide/reference/glossary.md`](../guide/reference/glossary.md) | The one word the app uses for each idea, in the user guide; code and docs use the same words |
| [`openapi.yaml`](openapi.yaml) | HTTP API reference (browse via [`api.html`](api.html)) |
| [`README-TESTERS.md`](README-TESTERS.md) | Guide for people testing an installed build |
| [`timing-hardware-testing.md`](timing-hardware-testing.md) | Bringing up a new timer, from first contact to races under race control |
| [`connecting-a-timer.md`](connecting-a-timer.md) | For the maker of a timer or race software: the two ways in, what Lapstream needs, and what to send |
| [`design/`](design/) | Why built features work the way they do: [ranking modes](design/ranking-modes.md) and [ranking groups](design/ranking-groups.md); [race formats and the running order](design/format-graph.md), with [who flies on which channel](design/channels.md), [a slot's races](design/slot-races.md) and [line-ups that fit the number of pilots](design/lineups-that-fit.md); [the Dashboard and the navigation](design/dashboard-and-navigation.md); [logins](design/logins.md); [judging](design/judging-system.md) and its [modes and penalties](design/judging-penalties.md); the [race commentary](design/race-commentary.md) with its [log and ticker](design/race-commentary-log.md) and its [speech feed and voice](design/speech-feed.md); [direct and delegated timing](design/timing-paths.md) and [the Timing page](design/timing-page.md) where it is chosen, [the Track page](design/track-page.md), the course and the lights on it, and [race control](design/race-control.md), our own timing, with the [driver interface and race log](design/race-log.md) it runs on, the [race situations](design/race-situations.md) its rules come from, [scoring a flown race again](design/scoring-again.md), and [split timing](design/split-timing.md), more than one timer in a race. |
| [`timers/`](timers/) | What is known about each timer, and what is left to find out: the [LapRF](timers/laprf.md); [RotorHazard](timers/rotorhazard.md), with [the test run](timers/rotorhazard-test-run.md) for a borrowed one; [FPVGate](timers/fpvgate.md); [NaeTime](timers/naetime.md) |
| [`ideas/`](ideas/) | What isn't built yet, whether or not it is decided: [running our own timing](ideas/timing-system.md), why the app does it and what is still to come; [open practice](ideas/open-practice.md), flying with no heats; [entrants](ideas/entrants.md), kept with the event and not in its format, with disciplines, classes and categories; [timer profiles](ideas/timer-profiles.md), levels kept for each venue and for each pilot, built, with one thing left to settle; [a handheld for spotters and practice](ideas/handheld.md); [LED gates and other lights](ideas/led-gates.md); [sharing results, tracks and more](ideas/sharing.md); the [user guide and in-app help](ideas/user-guide.md), what is left and how it is written; [automatic checks, builds and Windows signing](ideas/builds-and-signing.md) |
| `plans/` | A build plan while its work is in progress: [finding tracks and formats](plans/finding-tracks-and-formats.md), a page for all of each and menus in the navigation. A plan is deleted once built, its decisions moved into `design/` |
| [`track-map-calculations.md`](track-map-calculations.md) | The authoritative maths for the track map |
| [`../TODO.md`](../TODO.md) | Open bugs, gaps and ideas, prioritized |

## Runtime

Node 22.19.x (`.nvmrc`) runs the server in dev and in its tests; Electron 45.x (Node 24) runs it
in the packaged app. `better-sqlite3` is built on Node-API, so the same addon loads in both;
`npm run dist` stages a copy of the server without its dev dependencies
(`electron/scripts/stageServer.js`) and checks that Electron can open a database with it.

## Install

From the repo root on a fresh clone:
```
npm install
npm --prefix server install
npm --prefix electron install
npm --prefix frontend install
npm --prefix guide install
```

Environment: `frontend/.env.development` / `.env.production` (from their `.example` files) only
hold an optional `VITE_SERVER_PORT` override. Server variables are in [`architecture.md`](architecture.md#config-and-endpoints).

## Run (dev)

- `npm run dev` — backend on 3001, UI on 3000, in a normal browser. The default. It also starts
  the user guide's own server on 3200, which the UI passes `/guide` to, as the packaged app
  serves the built guide there.
- `npm run dev:electron` — only when checking Electron itself (launcher, links, start/stop).
- One half only: `npm --prefix server run dev` or `npm --prefix frontend run dev`.

Pick a source on the Timing page: race control (on the virtual LapRF, with no hardware, or a real
one), race frames from another timing system's file or URL, a replay of a recorded event, or
the mock race. Race control and the mock
race the active session's running order, so the event needs a format first; the Dashboard's "Try
the demo" sets one up.

## Tests

- `npm run test:all` — server unit + HTTP integration tests + frontend unit tests.
- `npm --prefix server test` — server only (`node --test`, HTTP via supertest).
- `npm --prefix frontend test` — frontend only (Vitest, on `frontend/lib/`; tests in
  `frontend/tests/`).
- `npm run test:e2e` — Playwright overlay tests (needs the app running).

Server tests can write to this machine's `data/db.sqlite` and `server/config.json`; run them
against scratch copies — see [`dev-notes.md`](dev-notes.md#working-with-the-database-and-config).

## Build and package

- Backend: `npm --prefix server run start` (env: `DB_PATH`, which media sits beside, and adapter options).
- Frontend static server: `npm --prefix server run serve:frontend` (`FRONTEND_PORT`,
  `FRONTEND_DIST`, and `WS_PORT` for the API it passes `/api` to); build with `npm run build`,
  which builds the frontend and then the user guide into its `guide/` folder (in that order, as
  the frontend's build empties the folder). A missing guide page gets the guide's own 404 page.
  The guide builds through `guide/build.mjs` rather than `vitepress build`: VitePress fails on
  Windows when started from a folder whose drive letter is lower case, as VS Code's terminal gives.
  `guide/package.json` overrides VitePress's own Vite with a newer one, as VitePress 1 asks for
  Vite 5, whose dev server lets a request run code on the computer, and `npm run dev` puts the
  guide's dev server on the network through the frontend's `/guide`. Take the override out once
  VitePress asks for a Vite without that hole (GHSA-p4f5-76q4-ffq7).
- `electron/package.json` runs electron-builder as `node node_modules/electron-builder/cli.js`,
  not by its name: cmd looks in the current folder before the PATH, and there the name finds
  the config, `electron-builder.js`, which Windows runs with Script Host (`.JS` is in
  `PATHEXT`), stopping the build with a "Script error" box and nothing in the terminal.
- Installer: `npm run dist`; output in `electron/dist/`. It builds the frontend and the guide, collects the
  dependencies' licences, and stages the server without its dev dependencies; staging fails
  unless Electron can open a database with it, and stops if a dependency's licence isn't one the AGPL can include (the list is in
  `electron/scripts/thirdPartyNotices.js`). The installer opens on the licence (`LICENSE`, the GNU
  AGPL); it, `NOTICE.md` (the copyright and the licence's additional terms) and the third-party
  notices are copied to the app's `resources` folder.
  Uninstalling asks whether to delete the app's data folder as well, defaulting to No
  (`electron/nsis/installer.nsh`); upgrades and silent (`/S`) uninstalls keep it without asking.
  It also deletes the copy of the installer that every install leaves in
  `%LOCALAPPDATA%\lapstream-electron-updater` (for auto-updates, which the app does not use).
- On Linux `npm run dist` builds an AppImage instead, `electron/dist/Lapstream-<version>.AppImage`,
  with the runtime that needs no FUSE 2 installed (`toolsets` in `electron/electron-builder.js`;
  electron-builder calls it a beta). Each system builds its own package.
- Version: the app has one, `version` in the root `package.json`; the other packages carry
  none. About, in the account menu, and the control window show it, and the installer is stamped
  with it by electron-builder's configuration, `electron/electron-builder.js`. For a release,
  first bring Electron up to date (`npm --prefix electron update electron`), as it carries Chromium's security fixes; then
  `npm version <x.y.z>` at the root sets it, commits the change and tags the commit `v<x.y.z>`.
- `npm run test:packaged` starts the packaged servers from `electron/dist/win-unpacked` (on Linux,
  `linux-unpacked`) on a scratch data folder and checks the API and the UI answer, then tries the
  launcher's window the same way, on ports 3000 and 3001, so stop `npm run dev` first. `npm --prefix electron run dist -- --dir`
  builds just that folder (after `npm run build:frontend`), without the installer
  or AppImage.
- The packaged app keeps its database and settings in `%APPDATA%\lapstream-electron\data`, and on
  Linux in `~/.config/lapstream-electron/data`.

If a new build misbehaves, uninstall "Lapstream", answer Yes to deleting its data, and
delete `%LOCALAPPDATA%\Programs\lapstream-electron` if it is still there.

## Troubleshooting

- A race-frame file's ENOENT: fix the path on the Timing page or `raceFramePath` in
  `server/config.json`.
- Overlays show placeholder data after a restart: no source is running (sources wait
  for Start, except after a crash).
