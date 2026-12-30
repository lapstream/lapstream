# Entrants belong to the event

**Status:** decided, not built. What is left to settle is [at the end](#to-settle).

## The problem

A format is a set of rules: how pilots are dealt into line-ups, how races are scored, who goes through. Who has
come to fly is a fact about one event. They are stored as one thing, as the entrants and their classes are kept
on the format's Entrants node, and hand changes to line-ups on its Draw nodes. So:

- **Going back a version of the format brings back that version's entrants and hand changes,** undoing an entry
  made since along with the rule it was meant to undo. It is refused only where it would change a line-up that
  has raced.
- Entering a late pilot saves a new version of the format, though no rule changed.
- Saving a template and dry-running a made-up field both have to take the pilots out first (`withoutPilots` in
  `formatService.js`).
- A format can't be built on the Format page until a pilot is ticked, and pilots can't be entered for an event
  that isn't active.
- Open practice has no list to give: people turn up all evening.

## What was decided

1. **The event has the entrants:** who is entered, each one's class and the order they were entered. Entering a
   pilot is no longer a change to the format.
2. **They are edited on the Events page,** in a view beside Details and Images, for any event, active or not. The
   Roster stays the list of everyone known.
3. **A format names nobody.** The Entrants node stays as where the wires start, and means whoever is entered in
   the event. A format can be built, opened and saved with nobody entered.
4. **Hand changes belong to the event too:** pilots placed, moved or withdrawn by hand. The format keeps only the
   rule, such as "3 heats of 4, drawn by hand". When a line-up goes from the format, the hand changes that name it
   go as well, and the user is told. Line-up locks are already kept outside the format and tidied this way.
5. **Canvas is for the rules and Preview for the line-ups.** Preview shows what the rules make of the event's
   entrants, or of made-up pilots, and is where pilots are moved. Moving them is in the Draw node's panel today,
   among the rules.
6. **A format can be tried at a smallest and a largest turnout,** side by side: how many races each takes, which
   line-ups stay empty, and which checks fail at only one of them. It builds on the dry run's Field size, and is
   offered where nobody is entered. The two numbers are only for trying it out: they aren't saved in the format,
   and never refuse a pilot or raise a check.
7. **Any event's format, and any template, can be opened and edited without making an event active.** Racing still
   follows the one active event, so that results and overlays can't go to the wrong place.

In [open practice](../ideas/open-practice.md) the entrants are who is here. The list can start empty and grow, and
who is flying is chosen from it, not from the whole Roster.

## Not chosen

- **Copying the entrants into the format when the event is finalised or its first race is staged.** Late pilots
  would miss it, a final's pilots aren't known until qualifying is over, and the format would hold names again.
  Line-ups already stop changing one at a time, as each is locked or first raced
  ([`format-graph.md`](format-graph.md), "Line-ups are live until locked").
- **A minimum and maximum number of pilots as a rule of the format.** How many it suits follows from its rules, and
  line-ups can already [fit the number who come](lineups-that-fit.md).
- **Entrants described by a rule,** such as club members or a series' winners. Lapstream has no record of either.
  It could one day be a quick way to fill the event's list.
- **Having no active event.** It was wanted only as a way to reach templates, which 7 gives.

## The order to build it

1. The entrants and classes move to the event (1 to 3). Open practice needs this, and it fixes going back a version
   for them.
2. Hand changes move to the event, and are made on Preview (4 and 5).
3. Opening other events' formats and templates (7), once its screen is settled, and trying two turnouts (6). Neither
   depends on the other.

## To settle

- **The screen for opening another event's format or a template** (7), including how it is made plain that it isn't
  the active event's. The server already serves a format by its event, but the Format page only asks for the
  active one, and a template can't be opened at all.
- **A format with more than one Entrants node.** The graph allows it, each with pilots of its own, but the event has
  one list. A class filter may cover every use of it.
- **Undoing a hand change,** which is done now by going back a version of the format.
