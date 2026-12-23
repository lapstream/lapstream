# User guide and in-app help

The first work goes on its own `user-guide` branch, as the commentary did on
`race-commentary`.

**Status:** the VitePress site exists in `guide/` (VitePress 1.6.4). Written: the two tutorials, setting up an
event (events, pilots and teams, choosing a format), the timer pages, running a race, fixing laps and when
something goes wrong, the broadcast (OBS, each overlay, the pilots' video, the overlays' look, the commentary),
the Format and Race control pages' reference, the glossary and how a format works. Judging waits until
the judging itself is further along (`TODO.md`, "Judging"). Run it with `npm --prefix guide run dev` (port 3200; 3100 is the full
e2e run's). It builds into `frontend/dist/guide`, and the app's static server serves it at
`/guide/`. Links end in `.html` (`cleanUrls: false`) so plain `express.static` can serve them.

**Phase 1 done** (the guide ships inside the app rather than hosted: venues
often have no internet, and it matches the installed version). The top bar's Guide link opens it
in a new tab; `npm run build` (and so `npm run dist`) builds it after the frontend; a missing
guide page gets the guide's own 404; `npm run dev` starts its dev server and Vite passes `/guide`
to it; and its licence (CC BY 4.0, `guide/LICENSE`) shows under every page and ships beside the
app. Its licence notices list only what the built pages ship: the build records the packages in
the browser bundle (`guide/.vitepress/shipped-packages.json`) and
`electron/scripts/thirdPartyNotices.js` reads that list. The packaged smoke test checks the guide,
a page of it and its 404. The guide builds through `guide/build.mjs`, since `vitepress build`
fails on Windows from a folder whose drive letter is lower case.

## Why

Since the format editor arrived, the app does more than its labels can explain. Testing it
showed that even its maintainer didn't know parts of it well enough. Three causes: too little time
using it, some odd terminology, and concepts too complex for the space beside a setting.

The docs in `docs/` don't help here. They are written for developers working on the code. Nothing
explains the app to the person running an event, apart from the short tester guide.

## The goal: four kinds of writing

The long-term goal is a guide covering all four parts of the [Diátaxis](https://diataxis.fr/)
scheme. Each part answers a different need, which is why one long manual tends to serve people
badly:

| Part | The reader is saying | Example here |
|---|---|---|
| **Tutorial** | "Teach me." | Run a complete practice event on Mock Race |
| **How-to guide** | "Help me do this job." | Set up a MultiGP double elimination |
| **Reference** | "What does this setting do?" | Every setting on the Format page |
| **Explanation** | "Why does it work like this?" | Why Program and the format are separate |

We may never finish all four, and that is fine. Every phase below is useful if the work stops
after it, so there is no half-built state to carry.

## The menu

The four parts say what kind of page to write. They don't make the menu: someone with a timer in
front of them doesn't know whether the page they need is a how-to or an explanation, and a menu by
part left its sections nearly empty. The menu follows the event, in the order it is set up and run:

1. **Start here:** the tutorials.
2. **Set up your event:** events, pilots and teams, choosing a format.
3. **Set up your timer:** choosing one, a page for each, and setting its levels.
4. **Race day:** running a race, fixing laps, when something goes wrong, judging.
5. **The broadcast:** OBS, each overlay, themes, commentary.
6. **Look it up:** the settings of each page, the keys, the glossary.
7. **How it works:** the reasoning.

A page joins the menu when it is written, and a section with its first page. Nothing is listed as
"not written yet": a reader looking for help gains nothing from it, and the list of what is left is
here. `tutorial/`, `reference/` and `explanation/` keep their folders, as the app and the docs link
into them; other pages are in their section's folder (`event/`, `timer/`, `broadcast/`).

## Pictures

`npm run guide:images` takes the guide's pictures of the app, with the dev server up, into
`guide/public/images/` (`e2e/renderGuideImages.js`). They are drawn from the specs' made-up timers and
races, at a width that stays readable in the guide's column. Run it after changing how a page in
one looks. An out-of-date picture fails no test. The README shows two of them,
`overlay-leaderboard.jpg` and `overlay-race-recap.jpg`. The pilot grid's (`overlay-pilot-grid.jpg`) is the first frame of the README's
`docs/screenshots/overlay-scene.webp`, scaled down. `threshold.svg` beside them is drawn by hand.

## How help is layered

Each layer handles what the one before cannot:

1. **The name.** A setting that explains itself needs no help, so fix a bad name before writing
   around it.
2. **The hint.** The always-visible line under a field, which the Format page already has.
3. **The help bubble.** A short explanation and a "read more" link, opened with a click. For
   concepts that don't fit in a hint. A bubble must not repeat its hint.
4. **The guide.** The full explanation, reached from a bubble, a page's "?" or the top bar.

## Decisions

- **VitePress.** It already runs another guide we know, it builds with Vite, and its local search works
  offline. The guide's own pages use Vue at runtime, but they are a separate site that shares no
  components with the React app.
- **`guide/` is a new top-level folder**, with its own `package.json`, like `frontend/` and
  `voice/`. It stays apart from `docs/` because the readers differ: `docs/` is for developers,
  `guide/` is for people running events.
- **The guide ships inside the app.** Venue internet can't be relied on, and a bundled guide
  always matches the installed version.
- **Bubbles open on click, not hover.** Hover does not work on the phones and tablets that use the
  app.
- **Only hard settings get a bubble.** A "?" on every field soon gets ignored.
- **The guide is written from the running app.** Each statement is checked by trying it, on a
  scratch database ([`dev-notes.md`](../dev-notes.md), "Working with the database and config").
  Bugs found along the way go in `TODO.md`.
- **On-hold features stay out.** Video recording is left out of the guide until it comes off hold.

## How the guide is written

The guide is a document to read, not a set of notes. A review of the first draft of the Format
reference found it too terse to follow, so these apply to every page:

- **Say why, with an example.** Explain what a setting is for and when you would use it, using a
  concrete case such as Pro and Sport classes. Stating only what it does assumes the reader already
  understands it.
- **Write full sentences, and don't use shorthand.** "Goes one way" and "the rest go on" mean nothing to a
  newcomer. Name the actual thing: "leaves by the output called Other classes".
- **Never explain by pointing elsewhere.** "As for Change classes" sends the reader round in circles.
  Say what happens in place, and link only for more depth. One section, "Changing things during an
  event", may hold what is common to many settings, because it is complete in itself.
- **Give "During an event" its own paragraph,** so it can be found and isn't read as part of the description.
- **Depth, but no padding.** Simple settings stay short. A reader should get the idea without having to
  wade through it.
- **Check each new claim against the code or the running app,** as with everything else in the guide.

## The branch

Phases 1 to 3 go on `user-guide`, branched from master, and merge when the Format page is fully
covered. Merge master into it regularly, since the naming work in phase 2 may touch files that
other work is changing. A wide rename is its own commit (`AGENTS.md`, "Refactoring").

Phases 4 onwards are mostly writing, and can land in small pieces without a long-lived branch.

## Phase 1: the site, shipped in the app

Done; what was built is in the status note at the top.

## Phase 2: the Format page in depth

The Format page is the most complex part of the app and the one that prompted this, so it comes
first. Writing it also tests whether the approach works.

1. **Name review.** Done, and the changes it agreed made. "Rounds" and
   "Repeats" were settled before it, so the guide explains them as they are.
2. **Glossary.** Done: `guide/reference/glossary.md`. One agreed word per concept, matching
   the labels in the app exactly.
3. **Reference.** Written: `guide/reference/format.md`, its mid-event effects tried on real
   races over the API. Every node type and each of its settings: what it does, what its options mean,
   and what happens to races already run if it is changed mid-event. Give each setting a fixed
   anchor (`## Knockout places {#knockout-places}`), so a heading can be reworded without
   breaking links into it.
4. **Explanation, the essentials only.** Written: `guide/explanation/how-a-format-works.md`.
   How pilots move through a graph, and how a round, a
   repeat, a line-up, a race and a session relate. Just enough to make the reference readable.

**Done when:** someone can use the Format page with only the guide open, and has noted where they
still got stuck.

## Phase 3: help in the app, starting with Format

- **A popover component** in `frontend/components/ui/`, built on the dark tokens, and a `help`
  prop on `Field`.
- **One catalogue** of help entries, each holding the short text and its guide page and anchor. The
  text lives in one place, so a bubble can't disagree with another copy of itself.
- **A Vitest test** that fails if a catalogue entry points at a missing page or anchor. VitePress
  already fails its build on dead links between guide pages, but it can't see links from the app.
- **A "?" in the Format page's header** that opens the guide at that page's section.

**Done when:** the hard settings from phase 2 have bubbles, and the link test is in
`npm run test:all`. **Merge `user-guide` to master here.** At the same time, propose a rule for
`AGENTS.md`: changing a setting means updating its guide entry and its help text. Without that rule
the guide will drift out of date.

## Phase 4: reference for every page (Reference complete)

Cover the rest of the admin pages in the same way: Dashboard, Timing, Events, Program, Overlays,
Pilots, Aliases, Teams, and Judging's queue, Judge Panel and setup. Each overlay gets a section with its options and where
it fits in an OBS scene. Add bubbles as the writing shows where they are needed.

Add each page's pictures to the script (above, "Pictures").

## Phase 5: how-to guides

Short pages for one job each, for someone who already knows what they want to do.

- **One per built-in format**, starting from its preset and saying why each node is set as it is:
  FAI, MultiGP, one final, tiered finals, tiered finals with teams, heads-up knockout and class
  split.
- **Race-day jobs,** such as recovering after a restart. Take the final list from what phase 4 turns up.
- **One page per role:** head judge and judge need one page each, not the whole manual. The overlay
  operator gets one too.
- **A printable race-day checklist.**

## Phase 6: the tutorial

Written ahead of phases 3 to 5, as the getting-started guide the release needed, and
each step checked on a scratch database. The Dashboard's "Try the demo" is the one-click event
this phase wanted, so the tutorial starts from it rather than from Mock Race:
`guide/tutorial/index.md` races a heat of the demo under race control, fixes a missed lap, looks
at the format, puts an overlay in OBS and reads the results; `guide/tutorial/your-own-event.md`
then sets up an event of its own on the Practice preset, following the Dashboard's Getting ready
steps. `docs/README-TESTERS.md` points to it for installing and running, and keeps only what to
test, troubleshooting and the feedback to send, so there aren't two copies of the instructions.

## Phase 7: explanation (the full scheme)

The reasoning behind how the app works, rewritten from `docs/design/` for someone running events
and not working on the code:

- Why Program and the format are separate questions.
- How the ranking modes differ, and when each suits.
- Bracket seeding and how pilots knocked out at the same stage are placed.
- Why the timing feed has the final say on laps while a race is on it, and why hand edits come after.
- How advisory and judged judging differ.
- Why the overlays run a few seconds behind the track.

## Side tracks, any time after phase 3

- **Nodes that explain themselves.** A format node states what it will do with its current
  settings, for example "The top 8 by best 3 consecutive laps go to Winners, the rest to Losers."
  Static pages can't speak to one specific graph, so this may be worth more than any single page.
  `combineTip` and `repeatsTip` in `GroupSettings.jsx` already do a little of this. The server
  writes the sentence, because it already evaluates the graph, and the page only shows it. This
  needs the names from phase 2 to have settled.
- **A "What's new" page.** Dated, in plain words, for anyone returning after a gap. It shows what
  changed and links to the page explaining it.

## Open questions

- **Side panel (after phase 3):** whether to show a guide page beside the format graph, in a panel
  inside the app, so someone can read while looking at their graph. Worth trying only if opening a
  new tab proves awkward in use.

## Left out deliberately

- **Step-by-step overlay tours:** they break whenever the UI changes, and the tutorial does the
  same job.
- **Video:** it goes stale quickly and can't be searched.
- **An AI help assistant:** it needs internet and an API key, a poor fit at a venue, and it could
  only be as good as this guide.
