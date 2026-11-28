# Race commentary

Idea from 25 Oct 2026; the first decisions were taken on 26 Oct (see "Decisions" below). Built
26-29 Oct and merged to master on 29 Oct, in two parts: the log, its phrase library, the
corrections, the Commentary panel on the Overlays page and the ticker ([`race-commentary-log.md`](race-commentary-log.md));
and the words for the ear, the speech feed and the voice program
([`speech-feed.md`](speech-feed.md)). What is not built yet is in [`TODO.md`](../../TODO.md),
under Overlays ("Race commentary: what is left").

At a small event the organiser often sets up one stream scene (the 4- or 6-pilot grid, say)
and leaves it running all day, with nobody commentating. The idea: the server writes a
running log of what happens, one plain sentence per moment ("KPV takes the lead on lap 2"),
and a text-to-speech program reads it out over the stream as a virtual commentator.

The log is worth having on its own, before any voice exists: a stream ticker, a race summary
after each heat, a post for the club's Discord.

## Decisions (26 Oct)

- **The log is kept** with the event, not just shown live. It can become a race report or a
  Discord post. A penalty can then be told as a correction to a line that was already said.
  And past logs show how the commentary could be improved.
- **What the first version says.** Race calls: the start, a lead change (heads-up races
  only: in qualifying, being ahead on track is not winning), the final lap, the finishing
  order, and a new record when one is set. Between races: who is up next and what the heat
  decides, and the standings after a heat. Passes further down the field, close fights and
  personal bests come later. No "the record still stands" reminders: most heats set no
  record.
- **Only what the timing shows.** No crashes, "back in the air" or missed gates: the feed
  cannot see them, and a wrong guess on air is worse than silence. What the timing does show
  is a pilot off their usual pace, graded off, far off or way off. In a heads-up race it is
  measured live, the way the track map decides to grey a marker, and way off is the point
  it greys ([`../track-map-calculations.md`](../track-map-calculations.md), "Overrun, crashes
  and missing detections"). In qualifying it is the lap they have just completed, so a
  pilot who has landed is never called, and every slow lap is said, even at the same grade
  as the one before. The wording must not claim a crash, since a missed
  detection looks the same.
- **The result is stated straight away, then corrected if a penalty changes it** (it
  keeps things flowing). With judging off it is stated plainly. With judging on
  it carries "provisional", or "pending review" when a flag is waiting on the head judge. A
  result still becomes final at some point: deciding
  flags and reviewing video can take 5 to 10 minutes, and appeals can come after the finish.
  - A judged race is final when the head judge signs it off.
  - An advisory race, or one with judging off, is final when the next race starts. In
    advisory mode that also needs every flag decided and every confirmed penalty entered in
    the timing system.

  That status is for graphics and the record, not a line of its own. See
  [`race-commentary-log.md`](race-commentary-log.md), "New derived
  values".
- **Where pilots go next**: the next match in a bracket, and who goes from qualifying into
  which final. When qualifying is complete, the whole field is run down, not only the last
  heat's pilots. **No channel information**: that is the race director's job,
  not the commentator's.
- **Say it as.** Pilots get a new field with a phonetic spelling. The event name, location
  and organiser have the same, read out in the welcome to the event: at the first staging of
  the day, and very occasionally after that (built 31 Oct).
- **Default lines.** Generic lines in the style of race commentary are good enough to start
  with. They get refined over time.
- **Not for the first version:**
  - A setting for how chatty the log is. Add one only once the log has been heard at an
    event.
  - Checks that a value is believable before it is read out. A spurious reading on air is not
    a big problem.
  - Lining up the commentary with the video. That is the organiser's job in OBS.
- **The organiser does not add lines of their own**, such as "lunch break, back at 1:30".
  There is no need for it.
- **A team race calls teams or pilots depending on the context**, as both are useful. Not built: lines name the entrant the feed names.

## Why it fits

The server already works out almost everything a commentator says. A moment is a change
between one tick of the store and the next, so the log is a comparison of two states, not a
new calculation. That keeps the architecture rule: the server decides what happened and
writes the sentence; any overlay that shows or plays it only presents it.

| Moment | Read from |
|---|---|
| Race staging, start, finish, abort | `raceFlags.state` |
| Position change, lead change | `derived.positionByPilot`, `totalsByPilot[].position` |
| Close fight ("half a second between second and third") | `derived.battles` |
| Lap record, personal best | `derived.eventRecords`, `derived.pilotDelta[].pbStatus` |
| Sector record | `derived.sectorRecords` |
| Final lap | `derived.raceLap` |
| Finishing places, DNF | `derived.finishByPilot` |
| Leaderboard movement after a heat | `derived.liveBoard` (`placesGained`, `enteredBoard`) |
| Up next, and what it decides | `derived.nextHeat` (`pilots`, `stakes`) |
| Penalties | judging state, when judging is on |
| Speed trap, pit stop | `laps[].speedTraps`, `laps[].pitStops`, where the timing sends them |

Positions are known only when a pilot crosses a timing point (the line or a sector timer),
so a "pass" is a change in order between two crossings, not something seen on track. That is
the same rule the position badges follow, and it is fine for commentary.

## The hard part: deciding what to say

Detecting moments is straightforward. Choosing which ones to speak is the real design work.

- **Too much happens at once.** A scrappy first lap in a 6-pilot heat can produce a dozen
  position changes in a few seconds, and each spoken sentence takes about 2 seconds. The log
  can record everything, but the spoken version needs a queue that ranks moments by importance
  (lead change above a pass for fifth) and drops ones that have gone stale: a pass that has
  already been reversed, or a lap-2 position read out during lap 3.
- **Most of the day is between races.** That is where a human commentator does most of the
  talking: who is up next, what this heat decides, the standings, the fastest lap so far, who
  needs a result. Filler material for the gaps probably matters more than the race calls.
- **Results change after the fact.** A judged penalty can reorder a result that has already
  been announced. The log should say so ("after a penalty, the win goes to ..."), not quietly
  rewrite an earlier line.

A sensible split: the server writes every moment to the log; whatever speaks it ranks the
lines, takes the top one still valid and skips the rest. The priority and expiry are worked
out from each line's kind and values when it is spoken, not stored with it, so retuning them
applies to old logs too (27 Oct). Built that way: the speech feed
([`speech-feed.md`](speech-feed.md)).

## Timing and sync with the video

An outside timing system's feed ran 1-4 s behind the track at club events, and turning text
into speech adds a second or two. "X takes the lead" would land around 4 s after viewers saw
it. The simplest fix is in OBS: delay the video by about the same amount. Viewers of a
stream do not notice a few seconds' delay, but they do notice commentary that is out of
sync. The app leaves this to the organiser. A faster timing source (a LapRF direct, see `laprf.md`) would shrink the delay.

## Writing the sentences

- **Fixed templates** ("{pilot} takes the lead on lap {lap}"): instant, free, offline (event
  wifi is unreliable), and cannot say anything untrue.
- **An AI language model rewriting the lines:** more variety and colour, but adds delay,
  cost, an internet dependency and the risk of a confident wrong statement on air.

Start with templates. A model could later be an optional layer that rewrites template lines,
never one that decides what happened.

### The phrase library

The templates live in a library the organiser can edit, not in code:

- **Each entry is keyed to a moment type** (`lead-change`, `lap-record`, `final-lap`, ...)
  and holds a sentence with named placeholders: `{pilot}`, `{lap}`, `{place}`, `{time}`.
- **A moment type can have many entries.** One is picked at random each time, skipping the
  one used last, so the same event never sounds the same twice running.
- **Organisers can change, add or remove lines**, to match their club's tone or in-jokes.
  A built-in default set ships with the app so it works out of the box.
- **Languages are a second library**, keyed the same way. The server fills placeholders
  with values already formatted for speech, so watch for anything that differs between
  languages: ordinals ("2nd"), number and time formats ("34.1 seconds"), plurals ("1 lap",
  "2 laps").

A plain text file is easy to share between clubs and keep under version control. The
database could be edited from an admin page, per event. A default file shipped with the
app plus per-event overrides in the database would allow both. Start with the file; the
overrides can wait. Built: the file, in English
(`server/services/commentary/phrases/en.txt`).

### Finding good lines

Real commentary is the best source for the default set. Download old race streams that have
commentary and transcribe the audio to text with a speech-to-text model (Whisper, an
open-source model from OpenAI, runs locally). Then mine the transcripts for:

- **Lines worth adapting** into templates, grouped by moment type.
- **Which moments commentators actually call**, and how often. That sets the priorities in
  the speech queue better than guessing does.
- **What fills the gaps between races**, which is where most of the talking happens.

Rewrite what is found into templates rather than copying long passages word for word: the
commentary belongs to whoever made the stream. Club or event streams whose owners agree are
the safest source. Expect FPV jargon and callsigns to transcribe badly, so the transcripts
will need a read-through.

## The voice

**Recommended: the app produces text only.** It hands out the lines to speak, and something
outside the app turns them into audio: a text-to-speech plugin or tool for OBS, a streaming
tool, or a person reading them. This keeps the app out of the audio business and avoids
relying on how OBS's built-in browser handles sound. It also leaves the organiser free to
use any voice they like, including ones the app has never heard of.

What the app must still do, because an outside tool cannot:

- **Edit, not just log.** An outside reader speaks every line it is given, so it cannot drop
  a stale pass or skip a minor one. The app publishes a **speech feed** separate from the
  full log: one line at a time, already chosen by priority and expiry, paced so a line is
  not sent while the last one is still being spoken. Speaking time can be estimated from
  the word count (roughly 2.5 words a second).
- **Write for the ear.** The speech feed uses the "say it as" spelling of each pilot, the
  event name, the location and the organiser. For pilots it is an optional field beside the
  display name and nickname ("KPV" and similar get mangled otherwise). The feed also
  writes times and numbers out the way they are said. The ticker keeps the written form.
- **Be easy to pick up.** An open read route for the current line, and probably a plain text
  file the app keeps updated, since many streaming tools can watch a file for changes.

**As built (29 Oct):** the app still does no audio. Beside it, never packaged with it, is a
voice program of its own (`voice/`, Python), so any model can be used and swapped as new ones
appear: it reads the speech feed, speaks each line with a local model on the CPU (Kyutai's
Pocket TTS by default, Kokoro beside it, one adapter per engine), and plays it to a sound
device or through a page OBS adds as a browser source. The pick after listening to
samples: Pocket TTS, voice "alba" or "anna". Outside tools can still read the same stream, or
watch the speech file.
