# User guide and in-app help

How the guide is planned and written, and what is left. The guide is a VitePress site in `guide/`, shipped inside
the app at `/guide/` and opened from the top bar's Guide link. How it is built is in
[`../README.md`](../README.md), "Build and package"; run it alone with `npm --prefix guide run dev` (port 3200).

**Written:** the tutorials, setting up an event, the timer pages, race day, the broadcast, the reference for the
Format and Race control pages, the glossary, and how a format works. **Left:** see "What is left", below. Judging
waits until the judging itself is further along ([`TODO.md`](../../TODO.md), "Judging").

## Why

Since the format editor arrived, the app does more than its labels can explain. Testing it
showed that even its maintainer didn't know parts of it well enough. Three causes: too little time
using it, some odd terminology, and concepts too complex for the space beside a setting.

The docs in `docs/` don't help here. They are written for developers working on the code, not for
the person running an event.

## The goal: four kinds of writing

The long-term goal is a guide covering all four parts of the [Diátaxis](https://diataxis.fr/)
scheme. Each part answers a different need, which is why one long manual tends to serve people
badly:

| Part | The reader is saying | Example here |
|---|---|---|
| **Tutorial** | "Teach me." | Run a heat of the demo event |
| **How-to guide** | "Help me do this job." | Set up a MultiGP double elimination |
| **Reference** | "What does this setting do?" | Every setting on the Format page |
| **Explanation** | "Why does it work like this?" | How pilots move through a format |

We may never finish all four, and that is fine.

## The menu

The four parts say what kind of page to write. They don't make the menu: someone with a timer in
front of them doesn't know whether the page they need is a how-to or an explanation, and a menu by
part left its sections nearly empty. The menu follows the event, in the order it is set up and run:

1. **Start here:** the tutorials.
2. **Set up your event:** events, pilots and teams, choosing a format, the track, lights, the network and
   passwords.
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

## What is left

In a suggested order. Each is useful if the work stops after it.

**Help in the app, starting with Format.** The help bubble is built (`frontend/components/ui/help-tip.jsx`) and used
on a few settings, each holding its own text. Left:

- *One catalogue* of help entries, each with the short text and its guide page and anchor, so a bubble can't
  disagree with another copy of itself, and can offer "read more".
- *A test* that fails if an entry points at a missing page or anchor. VitePress fails its build on dead links
  between guide pages, but can't see links from the app.
- *A "?" in the Format page's header* that opens the guide at that page's section.
- *A rule for `AGENTS.md`:* changing a setting means updating its guide entry and its help text.

**Reference for the other admin pages:** Dashboard, Events, Roster, Track, Timing, Broadcast, and Judging when it
is ready. Give each setting a fixed anchor (`## Knockout places {#knockout-places}`), so a heading can be reworded
without breaking links into it.

**How-to guides,** short pages for one job each, for someone who already knows what they want to do:

- one per built-in format, starting from its preset and saying why each node is set as it is;
- one page per role: head judge, judge and overlay operator;
- a printable race-day checklist.

**Explanation,** rewritten from `docs/design/` for someone running events and not working on the code:

- how the ranking modes differ, and when each suits;
- bracket seeding, and how pilots knocked out at the same stage are placed;
- under another timing system, why its record of the laps is never changed and hand edits go on top;
- how advisory and judged judging differ;
- why the track map runs a little behind the drones.

## Side tracks

- **Nodes that explain themselves.** A format node states what it will do with its current
  settings, for example "The top 8 by best 3 consecutive laps go to Winners, the rest to Losers."
  Static pages can't speak to one specific graph, so this may be worth more than any single page.
  The server would write the sentence, because it already evaluates the graph, and the page only show it.
  `combineTip` and `repeatsTip` in `GroupSettings.jsx` already do a little of this.
- **A "What's new" page.** Dated, in plain words, for anyone returning after a gap. It shows what
  changed and links to the page explaining it.

## Open questions

- **Side panel:** whether to show a guide page beside the format graph, in a panel
  inside the app, so someone can read while looking at their graph. Worth trying only if opening a
  new tab proves awkward in use.

## Left out deliberately

- **Step-by-step overlay tours:** they break whenever the UI changes, and the tutorial does the
  same job.
- **Video:** it goes stale quickly and can't be searched.
- **An AI help assistant:** it needs internet and an API key, a poor fit at a venue, and it could
  only be as good as this guide.
