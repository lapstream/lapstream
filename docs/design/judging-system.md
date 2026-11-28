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
  the race's results on the Program page.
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
