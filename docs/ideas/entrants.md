# Entrants belong to the event

**Status:** nothing here is built. The direction is agreed, and what is still open is [at the end](#to-settle).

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
- A pilot has one class at an event, so nobody can fly in both Open and Pro Spec on the same day, unless the format
  is given two Entrants nodes and each pilot is ticked in both.

## What is agreed

1. **The event has the entrants:** who is entered, the [classes](#classes) each one flies in and the order they were
   entered. Entering a pilot is no longer a change to the format.
2. **They are edited on the Events page,** in a view beside Details and Images, for any event, active or not. The
   Roster stays the list of everyone known.
3. **A format names nobody.** The Entrants node stays as where the wires start, and means whoever is entered in
   the event. A format can be built, opened and saved with nobody entered. It has one Entrants node, as the event
   has one list, with an output for everyone and one for each class.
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

In [open practice](open-practice.md) the entrants are who is here. The list can start empty and grow, and
who is flying is chosen from it, not from the whole Roster.

## Classes

**A class is a competition a pilot enters,** such as Open, Pro Spec or Tiny Trainer. An event names its own, there is
one sign-up list, and each pilot is ticked for every class they fly in, which can be more than one.

- **Each class has its own path** from its output on the Entrants node: its own heats, scoring, finals and board, and
  it can be started from a template of its own. To the user that is a format for each class. It is stored as one, so
  that the classes can share a running order and a combined table.
- **A pilot in two classes goes down both paths,** so Lapstream never has to choose between them.
- **Everyone's output is for classes that fly together first,** such as one qualifying and then finals for each class.
  A Class filter splits them after it, as now.
- **An overall winner across the classes** comes from the Combined points node, which exists: each class's ranking has
  a points scale of its own, the same or different, and the totals make a ranking with its own board.
- **Flying in more classes earns more points overall, and that is intended.** With 6 pilots in Open and 4 in Pro Spec,
  the winner of Open alone can finish behind someone who flew both. Nothing evens it out. An organiser who doesn't want
  it leaves the combined table out.

**Usual classes:** a pilot's edit page can hold the classes they usually fly in. Entering them in an event fills these
in, to be changed for that event alone. Changing them on the pilot later changes no event they are already entered in,
as that could change its results.

## Tags

**A tag is something true about a pilot,** such as Club members or Over 18s. It isn't a competition and nobody enters
it. A pilot has as many as apply, ticked on their edit page from one list that the user names. A tag is for:

- **a leaderboard of its own,** such as the club members' places in the event result
- **entering a whole group at once,** such as everyone in Club members

A tag is only ever a yes or a no. Lapstream doesn't store a date of birth for Over 18s, and tags are read only by someone
signed in as an admin, as they can be personal, unless the organiser publishes a leaderboard of one. How a pilot did, such as the top qualifiers, is neither a tag nor a
class: it is a result, and a ranking's outputs already send the top places one way and the rest another.

## Not chosen

- **Copying the entrants into the format when the event is finalised or its first race is staged.** Late pilots
  would miss it, a final's pilots aren't known until qualifying is over, and the format would hold names again.
  Line-ups already stop changing one at a time, as each is locked or first raced
  ([`format-graph.md`](../design/format-graph.md), "Line-ups are live until locked").
- **A minimum and maximum number of pilots as a rule of the format.** How many it suits follows from its rules, and
  line-ups can already [fit the number who come](../design/lineups-that-fit.md).
- **Entrants described by a rule in the format,** such as club members or a series' winners. A [tag](#tags) enters a
  group in the event's list instead, so who comes stays out of the format.
- **A separate event or format for each class.** Races can't take turns across two events, as the timing has to stop
  to change event, and a combined table needs both classes' results in one place.
- **One class for each pilot.** It would let a class always decide which way a pilot goes, but people do fly in two.
- **One idea for classes and tags.** Being in Pro Spec decides which races a pilot flies; being a club member doesn't.
- **Having no active event.** It was wanted only as a way to reach templates, which 7 gives.

## The order to build it

1. The entrants and [classes](#classes) move to the event (1 to 3), with several classes to a pilot from the start, so
   the storage changes once. Open practice needs this, and it fixes going back a version for them.
2. Hand changes move to the event, and are made on Preview (4 and 5).
3. Opening other events' formats and templates (7), once its screen is settled, and trying two turnouts (6). Neither
   depends on the other.
4. Usual classes, then [tags](#tags). Nothing else waits for them.

## To settle

- **The classes a template names.** Its Entrants node has outputs for classes that the next event may not have, or may
  call something else.
- **The event result when the classes are separate competitions.** The checks expect every entrant to reach one event
  result, once each. With no overall winner, each class wants a result of its own.
- **Races of different classes taking turns.** Groups in one session can already, for a set number of rounds. Open
  rounds, brackets and groups in different sessions can't. This wants a design of its own. A pilot in both classes
  can then fly two races in a row, which the checks already warn about within a session.
- **A pilot in two classes at a Class filter.** Going to the ticked classes if any of theirs is ticked keeps them out of
  the other finals they entered.
- **The screen for opening another event's format or a template** (7), including how it is made plain that it isn't
  the active event's. The server already serves a format by its event, but the Format page only asks for the
  active one, and a template can't be opened at all.
- **Upgrading a format with more than one Entrants node,** which the graph allows now, each with pilots of its own.
  None of the built-in formats has one. Joining the nodes would send everyone down every wire. Making each old node a
  class, with its pilots in it, keeps them apart.
- **Undoing a hand change,** which is done now by going back a version of the format.
