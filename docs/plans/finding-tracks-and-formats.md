# Finding tracks and formats

**Status:** All tracks (step 1) and All formats (step 2) are built, and their decisions are in
[`track-page.md`](../design/track-page.md) (10), [`format-graph.md`](../design/format-graph.md#all-formats) and
[`dashboard-and-navigation.md`](../design/dashboard-and-navigation.md). Steps 3 and 4 are not started. They are settled on the
clickable mock-up that the two pages were built to match.

## Settled

- **An event can change to another format until its first race,** after a question. Everyone stays entered, and the old format stays in
  its versions. Until now the only way was to make a new event. The button says "Use at" the event, as it does for one with
  no format.
- **The Pilots box says how many races each format makes** for that many pilots, or that it has too few or no room for them. That and
  the time it takes are what an organiser chooses by, and only the user guide had it. It stands beside the search.

## The steps

Each is finished by itself, with its tests, its part of the user guide and `docs/openapi.yaml`.

### 1. All tracks, and 2. All formats

Built.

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

The decisions move to [`format-graph.md`](../design/format-graph.md#all-formats), and this plan is deleted.

**Checks:** the server's and the frontend's tests and the browser tests of the pages touched at each step, and every browser test once at
the end. The guide's picture of All formats is taken again.
