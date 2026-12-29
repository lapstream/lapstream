# Judging system

Judges flag pilots during a race; the head judge decides each flag with a penalty from the
event's list, or rejects it. Set per format group, off by default (most events don't use it).
What a penalty does, and the advisory and judged modes, are in
[`judging-penalties.md`](judging-penalties.md); this page covers flagging, the queue, relay
stints and race recording. Open work and questions are in [`TODO.md`](../../TODO.md) under
Judging.

## Roles and flow

- **Judges** each watch one pilot's feed and flag an incident on the Judge Panel: a moment,
  not a lap (numpad 1-6 map to the race's pilots). A judge can withdraw their own flag while
  it waits.
- **Head judge** works the queue on the Judging page, newest first, with the race recording at
  the flag's moment. Every flag is its own incident, never merged. They give a penalty from the
  event's list, naming the lap for a "lap doesn't count" one, or reject the flag. Withdrawing a
  penalty reopens its flag. Judging never edits the timing record.
- **Race director**, at an advisory race, enters each penalty in the timing system and ticks it off under
  the race's results on Race control.
- **Relay**: the head judge sets which pilot is flying for a team (`relay_stints`); the overlays
  show the team under that pilot's name.
- Every decision is kept: who flagged and when, who decided, and withdrawn penalties.

## Feed additions

- `capabilities.judging: true` when any race of the event's format is judged.
- `derived.underReview`: the pilots with a flag waiting in the race being judged, which the
  overlays mark.
- `derived.judgingQueueAll` (oldest first), each flag with the race it was raised in
  (`heatId`). Only signed-in connections get it, as their level allows: a judge their own
  flags, the head judge and an admin every flag ([`logins.md`](logins.md)).

## API and storage

- `POST /api/judging/flags` — `{ pilotId, timestamp, reason }`, on the race running or the
  one whose checkered was at most 10 seconds ago; refused outside that, in a race that isn't
  judged, and for a pilot not in that race. A second flag on the same pilot from the same
  sign-in within 200ms is the same press (a double-click, a bouncing key) and gets the first
  back; two judges flagging one pilot is corroboration, so each gets their own. The server notes
  the lap the pilot
  was flying (`lapIdx`), and who raised it from the caller's sign-in. Every other record of who
  did something (rejected, withdrew, gave a penalty, set a relay stint) comes from the sign-in
  too, never from the request ([`logins.md`](logins.md)).
- `PATCH /api/judging/flags/{id}` — the head judge rejects or reopens it (`status`), or adds a
  note.
- `POST /api/judging/flags/{id}/withdraw` — a judge takes back a flag still waiting, only from
  the sign-in that raised it.
- `POST /api/judging/flags/{id}/penalty` — uphold it with a penalty. The penalty list and
  penalty routes are in [`openapi.yaml`](../openapi.yaml).
- `GET` / `POST /api/judging/relay` — relay stints (end derived from the next stint).
- Tables `judging_events`, `penalty_types`, `penalties` and `relay_stints`, separate from the
  program tables so program edits never wipe judge history.

## Video: one recording per race

`server/services/raceRecording.js` runs **one continuous ffmpeg capture per race**: started on
the staging flag, stopped ~10s after the checkered (the lifecycle controller in
`server/index.js`), written to `race-recordings/<eventId>/` beside the database. A judge flag is
just a timestamp offset into that race's recording (`judging_events.recordingId` /
`markerOffsetMs`), and the head-judge console shows flags as markers on a strip under the
video.

Races are only recorded at an event with **judging on** (any of its format's groups judged),
whatever the recording settings say.
Until then nothing runs ffmpeg: no encoder probe, no device detection (`/api/ffmpeg/devices`
answers 409), no recording. The recording service owns that rule; the event's flag reaches it
whenever the active event is published.

This replaced an earlier design of an always-on rolling buffer with a clip cut per flag. The
per-race file needs no per-flag ffmpeg work, so simultaneous flags cost nothing, and it is a
record worth keeping for its own sake.

- **Capture chain**: NDI → [NDI-to-webcam bridge](https://ndi.video/tools/webcam-input/) →
  ffmpeg `dshow`, recording a single pre-composited 3x2 grid.
- **Encoder**: probed once recording is on at a judging event, preferring hardware (`h264_nvenc`, `h264_qsv`, `h264_amf`),
  falling back to `libx264`. ffmpeg is user-supplied, not bundled.
- **Fragmented MP4** (`-movflags`), so a recording killed mid-race is still playable.
- Not yet run end to end on the real capture hardware (TODO P1).

### What a web page may tell ffmpeg

Recording runs a program on the race computer, so whoever chooses the program, or everything it is
told, controls that computer and not just the event. Judging's setup used to let an admin do both:
type the path to ffmpeg, and type any input arguments. With an admin password someone could have run
any program, or had ffmpeg overwrite any file. The password alone isn't protection enough for that: it crosses
the event network unencrypted ([`logins.md`](logins.md), "What this protects against"), and it is often shared.

So, for now:

- **The path to ffmpeg can't be changed from a web page.** Judging's setup shows it. It is changed in
  `config.json` on the race computer, with Lapstream closed, as the running server writes the file from memory.
  `POST /api/settings` refuses a change to it, and `POST /api/ffmpeg/devices` takes no path.
- **The input arguments may only describe a capture device** (`server/services/captureArgs.js`): a
  short list of options, a capture format, and the device last, as ffmpeg takes anything after it to be about its
  output. An unusual setup can still be put in `config.json`.

This costs little while recording is experimental and few people have changed either. It is clumsy for anyone
whose ffmpeg isn't on PATH, so it is worth another look when Judging is picked up again. Whatever replaces it has
to keep to one rule: **nothing that arrives over the network may name a program or a file for the
server to run or write.** Ways to do that:

- **A "Choose ffmpeg" button in the Lapstream window.** The window isn't reachable from the network, so what is
  picked there can be trusted. The likeliest answer, though it doesn't help a server run without the window.
- **Shipping ffmpeg with Lapstream,** so there is no path to choose. It adds to the download, and its licence
  depends on how it was built.
- **Looking for ffmpeg in the usual places** and offering only what is found there.
- **Fields for the size, frame rate and device in place of the arguments box,** with the server building the
  arguments, so there is no text to check.

HTTPS or stronger passwords would make a stolen sign-in less likely, but not less harmful, so
neither replaces the rule.
