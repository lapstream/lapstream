# Finding tracks and formats

**Status:** All tracks (step 1), All formats (step 2) and changing an event's format (step 3) are built, and their decisions are in
[`track-page.md`](../design/track-page.md) (10), [`format-graph.md`](../design/format-graph.md#all-formats) and
[`dashboard-and-navigation.md`](../design/dashboard-and-navigation.md). Step 4 is not started. It is settled on the clickable mock-up that
the two pages were built to match.

## Settled

- **The Pilots box says how many races each format makes** for that many pilots, or that it has too few or no room for them. That and
  the time it takes are what an organiser chooses by, and only the user guide had it. It stands beside the search.

## The steps

Each is finished by itself, with its tests, its part of the user guide and `docs/openapi.yaml`.

### 1. All tracks, 2. All formats, and 3. Another format before the first race

Built.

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
