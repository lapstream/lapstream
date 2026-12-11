# Speech feed and the voice

Built: the voice of [`race-commentary.md`](race-commentary.md) ("The voice"), on top
of the commentary log, its panel on the Broadcast page, the phrase library and the ticker
([`race-commentary-log.md`](race-commentary-log.md)). Setting the voice up is
[`../../voice/README.md`](../../voice/README.md).

## What it is

The commentary log writes every moment. A voice cannot say every moment: a scrappy lap can
produce several lines a second, and each takes two or three seconds to say. The speech feed
is the app's half of the voice. It takes the lines as the commentary writes them, and hands
out one line at a time:

- **chosen**: the most important line still worth saying (a lead change before a pass for
  4th), with stale ones dropped (a lap-2 call once lap 3 has started);
- **paced**: the next line only once the last has been spoken;
- **written for the ear**: names as they are said, times and race names as words.

The voice itself is a **separate program**, never packaged with the app, so
any text-to-speech model can be used and swapped as new ones appear. Any tool can read the
feed; this repo ships one voice program of its own, in `voice/`.

## Decisions so far

- **Text out, voice separate**. The app does no audio.
- **The first voice is Kyutai's Pocket TTS, voice "alba" or "anna"**. The
  ranking after listening to two replayed Dr Ox races: Pocket TTS (100M) first, its 18M
  model second, Kokoro's British "Emma" third, Pocket's 7M last. Chatterbox Turbo sounded
  little better than Pocket and is too slow on CPU. The samples
  and notes from that comparison aren't in the repo.
- **Runs on CPU.** The race-day laptop runs the app and the overlays, and plays judging
  video clips; it has an RTX 5050, which some models' pinned PyTorch is too old for. The
  OBS PC's hardware varies. Pocket TTS (100M) spoke at 2.1x real time on two threads of a
  2015 i5, about a quarter of one core averaged over a race.
- **Both ways of pacing**: a voice that says when it has finished a line gets the
  next straight away; one that can't (a streaming tool watching a file) gets it after an
  estimated speaking time.
- **The voice program lives in this repo**, in its own folder with its own Python setup,
  outside the app's install.
- **Into the stream through a browser source**: the voice program serves a page
  that plays each line; OBS adds it like an overlay and mixes its audio. The same laptop's
  audio out can feed a sound desk where the venue has one. One person runs a small event,
  so the default setup is one machine.

## How it fits together

```
commentary service ──lines──▶ speech feed (server) ──one line at a time──▶ open route
  (writes the log)            chooses, paces,           │                    text file
                              words for the ear         ◀── "done" ──────────┘
                                                                  │
                                              voice/ (separate program, any model)
                                              speaks it ──▶ laptop audio out (sound desk)
                                                       └──▶ browser-source page (OBS)
```

## Server

### Words for the ear

The written line and the spoken line come from **the same template**, so what is heard is
what the ticker shows, said aloud. The phrasebook already picks the template; it then fills
it twice, with the language's written formats and with its spoken ones, and the commentary
service stores both: the line keeps `text`, and gains `spoken` (a new column on
`commentary_lines`, migration 56). Filling at write time, not at speaking time, is what lets
both use one pick: the pick depends on the lines before it, and parts (a qualifier's entry
in a result) pick their own.

English spoken formats, a first set to tune by listening (built, `phrases.js`):

- `time`: "1 minute 30.4" for "1:30.4"; "28 seconds" for "28.0 seconds" (no trailing zeros,
  to as many places as the written line).
- `race`: the race in full, as the server names it ([`slot-races.md`](slot-races.md), "What a
  race is called"), with "/" as "of" ("Heat 3 of 6" for a feed's "Heat 3/6") and no brackets
  ("Bracket Winners 1-3"). Heard aloud, "1-3" sounds fine as it is.
- `name`: the pilot's "say it as" spelling where one is set (step 5); otherwise the name with
  underscores and brackets as spaces ("Moxie_FPV" as "Moxie FPV"). `text` (a ranking's
  name) loses its brackets too.
- `ordinal`, and the places in `ordinals` and `places`: as words ("second",
  "twenty-first") up to 99th.

To hear before settling (step 4): "1 minute 2.9" may sound like two numbers; names such as
"ZO - ZO" and "SuPeRNoVa" are for "say it as".

First heard on the Dr Ox Sunday brackets replayed live, Pocket TTS "alba" on
the dev PC, about 0.6 s from a line arriving to its sound. "Sounds good enough for now." Seen
then and in the replays, for step 4:

- **A race start lived 10 seconds**, too short behind a 7-second result: a start, a call-back
  and the restart written close together lost both starts and kept the call-back. Done: a
  start lives 15 seconds, and a call-back drops a waiting start (the restart's is said).
- **The win and the best-three-laps record said the same time** one after the other ("home in
  1 minute 34.2", then "1 minute 34.2 over 3 laps in a row"). Done: the record reads on from
  the win without its time (race-commentary-log.md, "So does the best consecutive laps").
- **A qualifying result is long spoken**: about 20 seconds for four pilots with times and
  board places, which holds up everything behind it. Left until it is heard on a real
  qualifying replay.
- **An off-pace call just before the line delays the winner** by up to its own length; nothing
  cuts a line short. Left: a few seconds late now and then is acceptable.
- **"Bracket Winners 1-2" and "1 minute 34.2"** sound fine as they are.
- **Replaying a capture squeezes the time between races**: the capture logger saved a frame
  only when something changed, and the NDJSON adapter plays one a second, so minutes of
  staging pass in seconds and between-race lines bunch up more than live. Racing plays in
  real time.
- **"Up next" needs an event with a format**: a capture replayed on a bare event has no
  running order, so nothing is said between a result and the next start.

**Say it as** (built, step 5). Pilots have an optional `spokenName` (migration 57, typed in
the Roster's pilot dialog, on the pilot routes). Moments carry names, not ids, so the spoken
formats get a map from name to spoken name, built when a line is written: from each pilot's
stored name and nickname, and from the name the live state gives their id, since the feed
names a pilot by the timing system's callsign. The event's name, organiser and location have
their own (`spokenName`, `spokenOrganiser`, `spokenLocation`, migration 59, in the event's Details
on the Events page), carried with the words on the welcome line itself rather than through that map, so a
pilot sharing a name with a town can't take its spelling.

### The speech feed

`server/services/commentary/speechFeed.js` (built). The commentary service hands it each
batch of lines it writes. It keeps a queue in memory, and releases one line at a time:

- **When the voice is free**: with a voice on the stream that says "done" (`?done=1`), on its
  "done" for the line before, waiting at most the line's estimated speaking time plus 10
  seconds; with none, once the estimate has passed (words / 2.5 a second, plus half a
  second). Not "whichever is first", as first planned: a voice slower than the estimate would
  then be handed lines while still speaking, and they would queue in the voice, where nothing
  drops a stale one.
- **The most important line still worth saying**, from a table by kind (`RULES`):
  - **priority**: first corrections, results, the winner, a final decided, a race start or
    call-back and the final lap; then lead changes, records, where bracket pilots go, the
    board at a round's end and up next; last passes, lap ends, gaps, lapping and off-pace.
    Lines of a rank go in the order written.
  - **expiry**: how long after it was written a line is still worth saying. 6 to 10 seconds
    for an in-race call; 20 for the winner, 30 for a record; two minutes for a result; five
    for up next and where pilots go.
  - **superseded**: an in-race call is dropped when a newer one of its group is written (two
    lap ends: only the newer is said; the final lap's call ends the lap ends). A race starting
    drops a waiting "up next", its stakes and "on to round 2": what they said was coming is
    here (the mock event raced a heat before its "up next" had been said).

  The table is code, worked out from the line's kind when it is queued, and starts as a
  first guess to tune by listening, as the moments were.
- **Every decision is reported** (`onDecision`: said, stale, superseded, cleared), for the
  replay log, and the latest 40 kept, with the lines still waiting and how many voices are
  listening, for the Commentary panel (`status()`, published as `derived.speech`, at most once per
  change: one line can decide several).

A new event clears the queue. The source starting or stopping does not, as first planned: the
lines are about the event, and the ones a session ends with (where everyone goes) are those a
source is most likely to be stopped or switched after. In the mock event they were all lost
that way.

### Handing it out

- **`GET /api/speech/stream`**: Server-Sent Events, one event per released line:
  `{ id, kind, spoken, text, atMs }`. Open (docs/design/logins.md, `routes/access.js`):
  the voice program does not sign in, as OBS does not. `?done=1` is a voice that will say
  "done", so that opening the stream in a browser to look at it doesn't slow the pace.
- **`POST /api/speech/:id/done`**: the voice has finished that line. Open too: the worst a
  stranger on the venue network can do is make the pace a little quicker.
- **A text file**, `speech.txt` in the app's data folder (beside the database), overwritten
  with each released line's spoken text, for tools that watch a file (Streamer.bot's file
  watcher into Speaker.bot, OBS plugins). Its path is on the Broadcast page's Commentary panel, to copy. These tools
  can't say "done", so they get the estimate.

**On the Broadcast page** (step 6; it was on the Dashboard before), the Commentary panel says whether a voice is listening and
where the speech file is (with a Copy button), and under each recent line what the voice did:
"said 0.4s after", "not said: too old by its turn", "not said: a newer call replaced it",
"not said: a new event" or "waiting to be said". Older lines, from the whole log, have no note.

Both routes go in `openapi.yaml`.

## The voice program (`voice/`)

Python, in its own virtual environment, never installed by the app. Built (step 3); how to set
it up and run it is [`voice/README.md`](../../voice/README.md).

- **Engines behind one call**, `speak(text) -> audio`, chosen in its config file. Pocket TTS
  first, with its voice ("alba") and model size; Kokoro beside it as the second, to prove the
  swap. A new model is a new engine file.
- **Reads the stream**, speaks each line, sends "done". Reconnects when the app restarts.
- **Plays to an audio output** chosen in its config (none, the default device, or a named
  one), and/or **serves a page** for an OBS browser source that plays each line as it
  arrives. On one machine use one or the other, or the line is heard twice.
- **Starts with a check**: the engine loads, the app is reachable, a test phrase plays.

As built: reading the stream and saying "done" are standard library only, so its tests run
without a model. A line plays as the model makes it, after half a second of lead so a model
only a little faster than real time doesn't break the line up; each line opens and closes the
sound device, as closing is what waits for the last of it to be heard.

**The browser-source page** (step 6, `voice/page.py`, `page.html`): with the output `page`,
the voice serves a page on port 3020, on every network address since OBS often runs on
another PC. The page reads a stream of each line's audio as it is made (16-bit samples,
base64, over Server-Sent Events), schedules the chunks back to back with Web Audio, and posts
`/ended/<n>` when the line's last chunk has played; the voice then says "done" to the app. It
waits for the page at most the line's length and 3 seconds, and with no page open, the line's
length. The page shows nothing; in an ordinary browser, which holds sound until a click, it
shows a button. Checked with headless Chromium on the Dr Ox replay: each line done
0.4-0.9 s after its length.

## Developing against real races

- **`replay:ingest -- log --speech`**: the log as now, plus the speech feed's decisions
  beside each line (spoken, and when; dropped as stale or superseded), on the replay's own
  clock with estimated speaking times. Tuning priorities and expiry against the Dr Ox
  captures needs no audio.
- **Listening**: a scratch server playing a capture as its live source (the
  `race-frame-replay` source replays at capture speed) on an event whose format scores races
  on finishing order, with the voice program pointed at it. It is heard as it would sound
  live.

## Tests

- Spoken formats: each type, and that a line's spoken text uses the same template as its
  written text (phrase tests).
- The speech feed, pure: priority order, expiry, supersession, pacing by "done" and by
  estimate, the queue cleared on a new event (unit tests with a fake clock).
- The routes on the real server: the stream sends a released line, "done" releases the
  next, both open, the file written (service tests, as `commentaryService.test.js`).
- The voice program: an engine stub, the stream read and "done" sent (its own tests, run
  from its folder).

## Gotchas

- **Pocket TTS's voice cloning is gated**: its weights need Kyutai's terms accepted on
  Hugging Face and a login. The stock voices need neither.
- **A model's PyTorch pin can predate the laptop's GPU** (Chatterbox pins 2.6; an RTX 50
  card needs 2.7 or later). The voice program runs on CPU by default.
- **Two engines in one environment can fight over versions** (Chatterbox and Pocket TTS want
  different PyTorch builds). If a second engine needs it, it gets its own environment.
- **An outside timing system's feed ran 1-4 s behind the track**, and speaking adds a second
  or two. Delaying the video in OBS to match is the organiser's call, as the idea doc says.
