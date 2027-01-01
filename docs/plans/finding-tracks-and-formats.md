# Finding tracks and formats

**Status:** not started. Both pages and the menus that lead to them are settled on a clickable mock-up, which the built pages
are to match.

## The problem

- **Saved tracks is a short list in a window.** It has names in alphabetical order, with no search and no dates, and an
  event's track that nobody saved by name isn't in it. A club that draws a track for each event will have a hundred.
- **The format library is hard to find.** It opens from a button in the menu under the event's name, and importing a file is
  inside it.

## Settled

### All tracks

- **All tracks is a page of its own,** one level above the event's track. Every track is a picture in one grid, with the
  chosen one large beside it, the events that flew it, and a button to use it at this event.
  - *A track nobody saved by name is listed too,* under the event it was drawn for, so drawing one is enough to find it again.
  - *The search takes a name, an event, a place or a month,* as "the one from last March" is how a track is remembered.
  - *It is in the order the tracks were last flown,* not grouped by month, as most months have only one or two and the rows
    were left mostly empty.
  - *A new event opens on it,* to choose a track or draw a new one.

### All formats

- **All formats is a page too, but a list of names with one large picture,** not a grid. A track is known by its shape, and formats
  look alike when they are small. It takes the place of the library window, and of the menu under the event's name on the Format
  page, which becomes a plain title with Save by name among the buttons under it ([`entrants.md`](../ideas/entrants.md#opening-other-formats)).
  - *The user's own come first, by when they were last used,* then the built-in ones, then those changed at one event and never saved
    by name. For that the app has to keep which format an event's was built from, which is only in a version's note today.
  - *Import a file is always in view,* beside the page's title. What the file holds is shown before it is added, as now.
  - *The Pilots box says how many races each format makes* for that many pilots, or that it has too few or no room for them. That and
    the time it takes are what an organiser chooses by, and only the user guide had it.
  - *A new event opens on it,* to choose a format.
- **An event can change to another format until its first race,** after a question. Everyone stays entered, and the old format stays in
  its versions. Until now the only way was to make a new event.

### The way to them

- **Format and Track have a menu in the navigation,** of this event's and all of them. Resting the mouse on the word opens it, and
  a click on the word still goes to this event's, which is where most visits are for. On a touch screen a tap opens it.
  - *Only these two have one.* An earlier menu held Pilots, Teams and Aliases, which are the same kind of thing and became tabs on
    the Roster. An event's track and every track are not: one belongs to the event and the other doesn't.

### Dates

- **A track was last flown, and a format last used, on the day its event's last race finished.** An event has no date of its own, only
  when it was made, and every race keeps when it finished. Nobody has to type anything, and it works for the events there
  are now. An event with no races hasn't flown its track.
  - *By when a race finished, not when it started,* as the start can come from another timing system's clock. A race marked Not a race
    doesn't count.
  - *A date on each event* was the other way. It would have been empty on every event there is now, and can still be added
    if something else needs it.

### Words

- **"Saved format" takes the place of "template",** to go with "saved track". The pages say Yours and Save by name, for both. Template and
  Format library leave the glossary, and the code is renamed in a commit of its own.

## What the mock-up doesn't show

- **Which event a page is for.** A track is often drawn before its event is active, so "Use at" has to name the event the user
  came from, not always the active one. The address keeps it (`/track/all?event=<id>`), and the menu passes it on.
- **A format that asks something first,** about classes and disciplines. The questions go above the Use button, as in the library now.
- **Starting a second discipline** uses the library window too. It becomes the same page, headed "Choose a format for Tinywhoop"
  (`/format/all?discipline=<key>`), so that the window can go.
- **Saving changes back to a saved track.** The Saved tracks window says when the two are no longer the same and has a button for it.
  Both move into Save by name.
- **The race bar,** which is above both pages while there is a timer. They have to fit a laptop's screen with it there.
- **Below `lg`,** where the navigation is a drawer, both places are listed under Format and Track with nothing to open.

## Along with it

- **The Track page opens on the 3D view,** as it shows a track at its best. One with no real size yet, which 3D has to ask for, or
  with nothing drawn opens in 2D, so that a new track doesn't start with a question.

## The steps

Each is finished by itself, with its tests, its part of the user guide and `docs/openapi.yaml`.

### 1. All tracks

1. **The server lists every track** (`GET /api/tracks`, admin only): the saved ones, and each event's own that was never saved. Each has
   its line, its obstacles, the length of a lap, and the events with it: their name, place, last race, and whether the track
   was changed there.
   - *The lines can't be worked out on every request.* A hundred of them took a third of a second, and the same server
     times the race. Each is worked out once and kept until its track changes, a few at a time.
2. **The page,** at `/track/all`: the search, Show, Sort by, the grid, the chosen track, Use, rename, delete and Save by name.
   - *Using one asks first,* in the words it has now: that changes not in the saved track would be lost, and that sectors may start new
     records.
   - *The Track page saves a moment after the last change,* so leaving it has to save at once. Otherwise a late save could
     land on top of a track just chosen.
3. **Track's menu,** in the bar and the drawer, usable by mouse, touch and keyboard.
4. **The Track page:** Save by name takes the place of Saved tracks, and an event with no track opens on the chooser.
   - *Only when the page is opened.* Clearing a course, or undoing back to an empty one, stays on the map.
5. **What it replaces goes:** the Saved tracks window, the old list's route, and whatever in `SavedList.jsx` only it used. Light looks keep
   the rest.

### 2. All formats

1. **Template becomes saved format,** in a commit with no other change.
2. **Each version of an event's format keeps what it was built from,** a saved format or a built-in one, so that going back a version
   goes back to that too. A migration fills it in from the versions' notes ("Built from ..."). Where a note doesn't say, or the
   event has several disciplines, the format is listed as the event's own.
   - *Changed at one event* means it has been edited since it was built. Comparing the two wouldn't do, as the line-ups are
     fitted to the entrants when it is built.
3. **The page,** at `/format/all`, from the library's parts: the list, the picture, the questions, import, export, describe and delete.
4. **Format's menu, and the Format page's side column:** the event's name as a title, and Save by name among the buttons.
5. **What it replaces goes:** the library window, the menu under the event's name, and the start page of an event with no format.

### 3. Another format before the first race

The server can already build a format over another as a new version, and refuses one that would change a line-up that has raced.
To add:

- the question, and the reason where races have been run
- removing the sessions the old format leaves empty, as a new one only takes over those with the same names
- saying that every discipline's races go, where there are several

### 4. The Pilots box

The turnouts check (`turnouts.js`) already counts a format's races for a number of pilots, and its empty line-ups. To add: how many
pilots it has no room for.

- **One format at a time, each kept once counted.** Each takes about 20 ms, so thirty at once would hold up the timing for
  over half a second, on every change of the number.
- It starts at the number entered, or 24 with nobody entered.

### When it is built

The decisions move to [`track-page.md`](../design/track-page.md) (10), [`format-graph.md`](../design/format-graph.md) and
[`dashboard-and-navigation.md`](../design/dashboard-and-navigation.md), what [`entrants.md`](../ideas/entrants.md) says of the library is
put right, and this plan is deleted.

**Checks:** the server's and the frontend's tests and the browser tests of the pages touched at each step, and every browser test once at
the end. Most of the browser tests to change are in `trackEditor`, `formatLibrary`, `formatOpening`, `formatStart` and `navigation`. The
guide's pictures of both pages are taken again.

## Not chosen

- **A Library entry in the navigation,** for tracks, formats and light looks together. It cut across three pages that have
  entries of their own, and made the bar longer.
- **A tab beside Canvas and Preview.** Tabs switch between views of one thing, and the library isn't a view of this event's format.
- **A button beside the event's name as the only way in.** It hid an important page.
- **Track opening on All tracks.** It costs a click on every visit to the event's own, and Format, on race day, more still.
