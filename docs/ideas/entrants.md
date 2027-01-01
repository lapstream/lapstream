# Entrants belong to the event

**Status:** built ([the order](#the-order-to-build-it)). Entrants are stored with the
event and entered on the Events page, with or without a format, before racing starts or after, and the event's disciplines
and classes are set there too. An event can have several results, and a
saved format's disciplines and classes are matched to the event's. Changes made to line-ups by hand are the event's as well, and
are made on Preview, with an Undo.
Any event's format, a saved one or a built-in one can be opened, and pilots can have a usual class and categories. Sessions can
[take turns](#taking-turns).

## The problem

A format is a set of rules: how pilots are dealt into line-ups, how races are scored, who goes through. Who has
come to fly is a fact about one event. They were stored as one thing, with the entrants and their classes
on the format's Entrants node, and hand changes to line-ups on its Draw nodes. So:

- **Going back a version of the format brought back that version's entrants and hand changes,** undoing an entry
  made since along with the rule it was meant to undo. It was refused only where it would change a line-up that
  has raced.
- Entering a late pilot saved a new version of the format, though no rule changed.
- Saving a format by name and dry-running a made-up field both had to take the pilots out first.
- A format couldn't be built on the Format page until a pilot was ticked, and pilots couldn't be entered for an event
  that isn't active.
- Open practice has no list to give: people turn up all evening.
- Nothing said which kinds of racing a pilot has entered, such as 5-inch and Tinywhoop on the same day. The format
  had to be given an Entrants node for each, and a pilot flying both was ticked in both.

## What is agreed

1. **The event has the entrants:** who is entered, the [disciplines](#disciplines) each one flies in, their
   [class](#classes) and the order they were entered. Entering a pilot is no longer a change to the format.
2. **They are edited on the Events page,** in a view beside Details and Images, for any event, active or not
   ([below](#the-entrants-view)). The Roster stays the list of everyone known.
3. **A format names nobody.** The Entrants node stays as where the wires start, and means whoever is entered in
   the event. A format can be built, opened and saved with nobody entered. It has one Entrants node, as the event
   has one list, with an output for each discipline.
4. **Hand changes belong to the event too:** pilots placed, moved or withdrawn by hand. The format keeps only the
   rule, such as "3 heats of 4, drawn by hand". When a line-up goes from the format, the hand changes that name it
   go as well, and the user is told. Line-up locks are already kept outside the format and tidied this way.
   **Preview has an Undo that steps back one hand change at a time,** as they are no longer in the format's versions. The
   steps are kept with the event, so it works after a reload or on another computer, and it can't change a line-up that has
   raced. Clear hand changes, which puts every pilot in a draw back, is one step, so a line-up drawn by hand can't be lost
   by accident.
5. **Canvas is for the rules and Preview for the line-ups.** Preview shows what the rules make of the event's
   entrants, or of made-up pilots, and is where pilots are moved.
6. **A format can be tried at a smallest and a largest turnout,** side by side: how many races each takes, which
   line-ups stay empty, and which checks fail at only one of them. It builds on the dry run's Field size, and is
   offered where nobody is entered. The two numbers are only for trying it out: they aren't saved in the format,
   and never refuse a pilot or raise a check.
7. **Any event's format, and any saved format, can be opened and edited without making an event active.** Racing still
   follows the one active event, so that results and overlays can't go to the wrong place. How is
   [below](#opening-other-formats).

8. **Someone who turns up late can fly in any heat,** one that has already raced included, and has no result for the
   rounds already flown. Nobody else changes heat.

In [open practice](open-practice.md) the entrants are who is here. The list can start empty and grow, and
who is flying is chosen from it, not from the whole Roster.

## The Entrants view

The look is settled in a clickable mock-up.

- **One table for every event:** the pilot, their team and a button to take them out. An event with more than one discipline
  has a column of ticks for each, and one split into classes has a column for the class. Someone who has raced can't be
  taken out, and says so there.
- **One Add pilots button,** whose panel reads in the order it is used: find, pick, what they will fly in, add. A name that
  nobody has can be added as a new pilot.
- **Disciplines and classes are in a narrow column beside it,** so the list isn't pushed down. An event with one discipline
  doesn't name it: both are named when a second is added.
- **Changes save as they are made,** with an Undo.

## Three ways to group pilots

Each answers a different question:

| | Examples | For each pilot | What it decides |
|---|---|---|---|
| [Discipline](#disciplines) | Tinywhoop, 5-inch, 7-inch | One or more | Which competitions they are in |
| [Class](#classes) | Pro, Sport | One | Who they race within a competition, wherever its format separates the classes |
| [Category](#categories) | Beginner, Junior, Club Members, Over 40 | Any number | Which leaderboards and graphs they are in, never who they race |

### Disciplines

**A discipline is a competition of its own within the event,** for drones that can't race each other fairly, as a
Tinywhoop can't race a 7-inch. It is like the 100 m and the marathon at one athletics meeting. An event names its own,
there is one sign-up list, and each pilot is ticked for every discipline they fly in.

- **Each has its own path** from its output on the Entrants node: its own heats, scoring, finals and board, and
  it can be started from a saved format of its own. To the user that is a format for each discipline. It is stored as one, so
  that they can share a running order and a combined table.
- **A pilot in two disciplines goes down both paths.** Disciplines never fly together, so nothing has to split them later.
- **The best all-rounder** comes from the Combined points node, which exists: each discipline's ranking has
  a points scale of its own, the same or different, and the totals make a ranking with its own board.
- **Flying in more disciplines earns more points overall, and that is intended.** With 6 pilots in 5-inch and 4 in
  Tinywhoop, the winner of 5-inch alone can finish behind someone who flew both. Nothing evens it out. An organiser who
  doesn't want it leaves the combined table out.

### Classes

**A class is a pilot's general ability,** such as Pro or Sport. A pilot has one for the whole event, the same in every
discipline they fly in. The core skills carry over from one drone to another: a top 5-inch pilot beats most Tinywhoop
pilots after a few races, so putting them in the lower class there would be unfair to those who are new.

Pilots also say "class" for a kind of drone, as in a spec class, so the setting needs a line saying it is about ability.

**Every event has classes, so every pilot has one.** An event starts with a single class, Open, and everyone entered
goes into it. While it is the only one, results and overlays needn't show it. An organiser who wants more splits the
event into classes they name, such as Pro and Sport, or Elite, Pro and Sport:

- **Splitting replaces Open.** Each pilot's usual class is filled in where it is one of the event's, and the rest are
  listed as needing one. Removing one of the last two goes back to Open, as
  one class alone is everyone together.
- **Nobody is guessed into a class.** A check names any pilot still without one, a late entry included. A Class
  filter sends them out by Other classes, which can put them in the Sport finals.

A Class filter separates the classes, as now, and where it goes is the organiser's choice for each discipline:

- **After qualifying,** everyone qualifies together and each class has its own finals.
- **Straight after the Entrants node,** each class has its own qualifying as well as its own finals.

**The built-in format "Qualifying split by class" has Pro and Sport,** with a result for each. It had Spec and
Open, described as two kinds of drone, stacked in one event result. An event already built from that has its own
copy and keeps it. Organisers name classes as they like, so Spec and Open drones can still qualify together.

**Usual class:** a pilot's edit page can hold the class they usually fly in. Entering them in an event fills it
in, to be changed for that event alone, and so does splitting an event they are in or adding the class to it. Changing it on the pilot later changes no event they are already entered in,
as that could change its results.

### Results

**An event has as many results as it needs,** normally one for each class in each discipline: with Pro and Sport, 5-inch
and Tinywhoop, that is four, each with its own 1st place. An organiser can have fewer, such as one Tinywhoop
result when only 5 pilots enter it, by leaving the Class filter out of that discipline.

- **In each discipline a pilot entered, they reach exactly one result, once.** The check says so for each
  discipline, and catches a final that nobody wired up.
- **Results no longer have to be stacked.** Stacked in one as tiers, with 16 Pros the Sport winner
  is 17th.
- **The all-rounder table is an optional extra,** made from whichever results the organiser wants to count.

### Starting from a saved format

A saved format names no pilots, but its Class filters name classes, and one saved from an event with several disciplines
names those. **They are matched to the event's when the saved format is used.** The same names pair up by themselves, and
the user is asked only about the rest:

- **A class of the event's that the saved format doesn't have:** which of the saved format's classes its pilots go with. For an
  event with Elite, Pro and Sport and a saved format with Pro and Sport, that is one question, where Elite goes. It also says that Elite can
  have races of their own, added on the canvas once the format is built.
- **An event that is still Open for everyone** takes the saved format's classes, and its pilots then need sorting into them.
- **A discipline of the saved format's that the event doesn't have:** which of the event's it is, or whether to add it. An
  event with one discipline takes the saved format's names, and everyone entered so far is in the first of them.
- **A saved format with no classes** asks nothing. Everyone races together and keeps their class.
- **A saved format for one discipline** needn't name it: the user chooses which of the event's disciplines it is for, so one
  saved format can run both 5-inch and Tinywhoop.

### Categories

**A category is a label on a pilot,** such as Club Members or Over 40, for finding pilots and for giving a group a
leaderboard of its own. It isn't a competition and nobody enters it. A pilot has as many as apply. The user names them, on
the Roster's Categories tab or in a pilot's details, and ticks the pilots in each. It is for:

- **splitting up the results,** into leaderboards and graphs of its pilots alone, on the Format page and on overlays, such
  as the hosting club's own leaderboard on the stream. Places and gaps are worked out among those pilots
- **entering a whole group at once,** such as everyone in Club Members

It is only ever a yes or a no, so Lapstream doesn't store a date of birth for Over 40. How a pilot did, such as the top
qualifiers, is neither a category nor a class: it is a result, and a ranking's outputs already send the top places one way
and the rest another.

## Opening other formats

Everything opens in the one Format page. The look is settled in a clickable mock-up.

- **The event's name, at the top of the side column, is a menu** of the events, the active one first, with a search box.
  Under them are buttons for the format library and for saving this format to it. The Events page has a Format button for
  each event. Format in the main navigation always opens the active event's.
- **What isn't the active event's is marked without taking up room:** a coloured frame round the canvas or Preview, and
  a label beside the name (Not active, Saved format or Built-in). For another event, a line says which event the races and
  overlays use, with a button to go to it.
- **The side column gets shorter, not longer.** The version is one line, Save by name moves into the menu, and the
  checks are plain rows, not a card each.
- **A saved format has a version history,** as an event's format has. Its changes save as they are made, and today nothing
  could take one back.
- **A built-in format opens but can't be changed.** Saving a copy makes one to edit.

### The format library

**The library is the user's own saved formats and the built-in formats,** kept on their computer. It opens over the page,
as Saved tracks does on Track: the names down one side, and beside them the chosen one's picture and what it is for.

- **An event with no format starts from the same library,** in place of the cards there now. Nobody has to be ticked first.
- **A saved format can have a short description,** as a name such as "Club night" says little once formats come from others.
- **Export puts one in a file,** which names no pilots.
- **Import shows what a file holds before adding it.** Where the name is taken, the user keeps both or replaces their
  own. A file from a newer Lapstream is refused, with the reason.

An online library, to browse and add to, would be a service that somebody has to host and look after
([`sharing.md`](sharing.md)). These files would work with one.

## Taking turns

**Sessions run one after another, unless the organiser sets some to take turns.** Which suits depends on the event:
a Tinywhoop and a 7-inch won't share a track, so they are flown in blocks, but a 5-inch and a 7-inch could, and so
could Pro and Sport. Alternating gives pilots time between races to charge batteries and make repairs.

- **The organiser picks the sessions that take turns,** two or more, in a session's side panel, which spells out the order
  that makes. Round by round is the default: all of Pro's heats, then all of Sport's. A bracket's stages are its rounds.
- **Race by race keeps the rounds in step.** Where one session has more heats, the extra ones end the round, so everyone has
  flown as many rounds as each other.
- **They are active together,** and Race control runs them in one mixed order. The alternative was one active session,
  changed at every turn, which would have the overlays and the stop buttons saying the other had finished.
- **Qualifying and the finals are set separately.** Finals run one after another unless they are set to take turns too. The
  session at the top goes first, so the headline final goes at the bottom to be the last race of the day.
- **Each keeps its own rules, results and stop button.** When one finishes or is stopped, the others carry on.
  One stopped part-way through a round still flies its turn in it.
- **An overlay for each leaderboard, rather than one that switches.** A stream shows Pro, Sport and everyone combined, each
  on a Board of its own, the combined one from a Pooled ranking. So a leaderboard, form chart or pace spread set to a
  named board says which in its heading ("Leaderboard: Pro Qualifying"). "What's racing now" stays as it is.
- **A built-in format has it set up for classes:** Pro and Sport qualifying taking turns round by round, finals for each as in
  Qualifying split by class, one after the other with Pro last, and boards for Pro, Sport and combined qualifying and for each result. By
  hand that is a class filter, two of everything and a pooled ranking. Disciplines need none, as each is already
  [started from a format of its own](../design/format-graph.md), which leaves one tick.
- **Groups in one session still take turns as they do now:** round by round, with a set number of rounds or with open
  ones. One session can't mix the two, its open rounds all stop together, and each bracket runs as one block. Sessions
  taking turns have none of those limits.

- **A pilot who flies twice in a row across them is a warning, and nobody is moved.** It is to be expected of someone in two
  disciplines: with three heats in each, about 2 in 9 of them round by round, and 2 in 3 race by race. The check names the pilot
  and both races, and opens the draw on Preview to move them. The draw keeping shared pilots apart was left out: it can't
  always, the heats would no longer be a plain random draw, and a final's pilots are decided by qualifying.
- **A race from another timing system is placed as now, by its pilots,** wherever in the event their line-up is still to fly
  ([`slot-races.md`](../design/slot-races.md), "A race from another timing system"). The check that a race was flown under another
  session isn't raised between those taking turns.

## Upgrading old formats

The graph used to allow more than one Entrants node, each with pilots of its own. None of the built-in formats had one, but
somebody's own might have. **Each becomes a discipline, named after its node,** with its pilots in it. Everyone stays in the
races they were in, and finished results don't change. Where a pilot has a different class on each node, the one
Lapstream already goes by is kept.

Two nodes may have been Pro and Sport entered separately, which would then be called disciplines. The name is wrong but the
racing is the same, and it can be reorganised for the next event.

## Not chosen

- **Loosening what one session can hold,** such as two brackets that alternate, in place of sessions taking turns. Pro and
  Sport would still share one stop button and one set of locked results.
- **A bar across the top of the page saying it isn't the active event's.** It would push the canvas down.
- **A page of its own for saved formats and other events' formats.** That makes two places to edit a format, to be kept the same.
- **"Race type" for a discipline.** It is already a session's setting, for individual or team races.
- **"Drone type" for a discipline.** Two competitions can be flown with the same drone.
- **Copying the entrants into the format when the event is finalised or its first race is staged.** Late pilots
  would miss it, a final's pilots aren't known until qualifying is over, and the format would hold names again.
  Line-ups already stop changing one at a time, as each is locked or first raced
  ([`format-graph.md`](../design/format-graph.md), "Line-ups are live until locked").
- **A minimum and maximum number of pilots as a rule of the format.** How many it suits follows from its rules, and
  line-ups can already [fit the number who come](../design/lineups-that-fit.md).
- **Entrants described by a rule in the format,** such as club members or a series' winners. A [category](#categories)
  enters a group in the event's list instead, so who comes stays out of the format.
- **A grid of names for a simple event and a table for the rest.** One layout is easier to learn.
- **A box to add one pilot by name beside a button to add several.** They did the same job, and the disciplines beside them
  read as belonging to neither.
- **A separate event or format for each discipline.** Races can't take turns across two events, as the timing has to stop
  to change event, and a combined table needs every discipline's results in one place.
- **A class for each discipline,** such as Pro in 5-inch and Sport in Tinywhoop. A class is general ability, which
  carries over ([above](#classes)).
- **Making the all-rounder table the event's one result.** Every event with two disciplines would need a points table,
  even where the organiser only wants a winner of each.
- **Events with no classes, and pilots with none.** Open for everyone does the same job, is a term racers know from
  other systems, and leaves no pilot without a class to explain.
- **A saved format's classes replacing the event's, or loading as they are for the checks to flag.** The first throws away
  classes already given to pilots. The second leaves the user to work out why every pilot left by Other classes.
- **Joining an old format's Entrants nodes into one list, or asking about them during the upgrade.** The first sends
  everyone down every wire. The second is a screen hardly anyone would see.
- **A full history of hand changes,** to go back to any point in. It would be a second history beside the format's, with
  nothing to say which to use.
- **Keeping categories private until the organiser allows each on overlays.** Picking one for an overlay is already a
  choice to show it, and a second question would be in the way each time. The leaderboard's names are on the stream anyway.
- **One idea for all three groupings.** A pilot can fly in several disciplines but has one class, and a category never
  changes who races whom.
- **Having no active event.** It was wanted only as a way to reach saved formats, which 7 gives.

## The order to build it

1. The entrants, their [disciplines](#disciplines) and their [class](#classes) move to the event (1 to 3 and 8). Open
   practice needs this, and it fixes going back a version for them. In parts, each leaving the app working:
   1. The storage, all of it together so that it changes once, and the [upgrade](#upgrading-old-formats). **Built**
      (`server/services/entrants.js`, migration 100).
   2. [The Entrants view](#the-entrants-view), and formats built with nobody entered. **Built**
      (`frontend/components/events/EntrantsView.jsx`).
   3. Late entries. **Built** ([`format-graph.md`](../design/format-graph.md), "Once a draw is under way"). With it, one
      who never flew can be taken out, and a heat added, without moving anyone.
   4. Adding, renaming and removing disciplines. **Built** (`frontend/components/events/Disciplines.jsx`). A change
      says what to do and not what the whole list should be, so two people editing can't undo each other. One that the
      format has wired can't be removed until those wires are cut, as its races would lose their pilots without a word
      on the Format page. Going back to a version that wired one removed since leaves those wires out.
   5. Open, splitting into classes, and the check that names a pilot without one. **Built**
      (`frontend/components/events/Classes.jsx`). An event has two classes or more, or none, which is Open, as one class
      alone says nothing. A usual class to fill in came with step 4.
   6. The [results](#results), and the built-in format's classes. **Built** ([`format-graph.md`](../design/format-graph.md),
      "An event has as many results as it needs").
   7. Matching a [saved format's](#starting-from-a-saved-format) classes and disciplines. **Built**
      (`server/services/formatMatch.js`).
   8. Starting each discipline after the first from a saved format of its own. **Built** ([`format-graph.md`](../design/format-graph.md),
      "Each discipline can start from a format of its own").
2. Hand changes move to the event, and are made on Preview (4 and 5). **Built** ([`format-graph.md`](../design/format-graph.md),
   "Changes made by hand belong to the event", `server/services/handEdits.js`, migration 103).
3. [Opening other events' formats and saved ones](#opening-other-formats) (7), with the format library, and trying two
   turnouts (6). In parts:
   1. Opening any event's format, and the shorter side column. **Built** ([`format-graph.md`](../design/format-graph.md),
      "Any event's format can be opened").
   2. Opening saved and built-in formats, with [the library](#the-format-library) and a saved format's versions. **Built**
      ([`format-graph.md`](../design/format-graph.md), "Saved and built-in formats open on the same page").
   3. Import and export. **Built** ([`format-graph.md`](../design/format-graph.md), "A saved format can be sent as a file").
   4. The two turnouts. **Built** ([`format-graph.md`](../design/format-graph.md), "A format can be tried at two turnouts").
4. Usual classes, then [categories](#categories). Nothing else waits for them. Usual classes are **built** (`giveUsualClasses` in
   `server/services/entrantGroups.js`, migration 105): matched by name, whatever the capitals, and never in place of a class already given
   in the event. What Undo puts back comes back as it was, without them. Categories are **built** (`services/categoryBoards.js`,
   migration 106). An overlay asks for one's leaderboards by `?category=`, an id that is never used again, so an address in OBS
   can't come to mean another ([`overlays.md`](../overlays.md)).
5. Sessions [taking turns](#taking-turns):
   1. Which sessions take turns and how, kept in the format; the mixed running order; and those sessions active together, for
      race control, another timing system's races and the feed. **Built**
      ([`format-graph.md`](../design/format-graph.md), "Sessions that take turns").
   2. The checks: a pilot flying twice in a row across them, and no other-session check between them. **Built**
      ([`format-graph.md`](../design/format-graph.md), "Checks run before anyone flies").
   3. The Format page: Taking turns and the running order in a session's side panel, and Preview. **Built**
      (`formatEngine/turnViews.js`, `TurnsSettings.jsx`; the guide's "Taking turns").
   4. Race control: the strip, the sessions' panels with a stop each, and the race bar. **Built**
      ([`race-control.md`](../design/race-control.md), "The strip of races").
   5. A named board's title in the headings of the leaderboard, form chart and pace spread. **Built** (`boardTitle` in
      `eventBoardData.js`).
   6. The built-in format for classes. **Built** (`class-qualifying`; [`format-graph.md`](../design/format-graph.md),
      "Built-in formats").
