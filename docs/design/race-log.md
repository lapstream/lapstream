# The race log and the driver interface

Direct timing's seam ([`timing-paths.md`](timing-paths.md)): the driver interface between a timer's driver and race control, which is the driver's
lines up to race control and its commands down to the timer, and the race log, the file race
control keeps of each race. A new timer needs a driver that
speaks this and nothing else.

## The race log

- **One file per race, one JSON record per line, only ever added to.** Each line is written to
  disk as it comes (`server/services/timing/raceLog.js`), so a crash loses at most the line being
  written. `readNdjson` reports a line it can't read (`unreadable`, by line number) and reads the
  rest; a crash leaves the last line cut short, and a log opened again goes on from a new line.
- **Every line has `kind` and `atMs`.** `atMs` is when race control learnt of it, on race
  control's clock (ms since 1970). Nothing stamps a line as it is written, so a log played back
  keeps its own times.
- **Lines from a timer keep its bytes** in `raw`, in hex as sent. The LapRF's protocol isn't fully
  known yet, so keeping the bytes lets a race be decoded again later. At 20 signal readings a
  second that comes to about 20 MB for a 50-minute race.
- **Race control's own lines** are below the driver's. Playback hands on the driver's kinds and
  nothing else.
- **The files are in a `race-logs` folder beside the database,** one per race staged, named by
  when it was staged and its slot (`2026-11-16T10-00-00-000Z_group_1_0.ndjson`). A re-run is
  more lines in the same file.

## The driver's lines

| `kind` | Fields | What it is |
|---|---|---|
| `crossing` | `timerSlot`, `timerUs`, `crossedAtMs`, `peak`, `number`, `resent`, `repeat`, `raw` | A pass the timer detected. `timerUs` is the time on the timer's clock, and `crossedAtMs` is that time on ours, which the driver works out. It is `null` until the driver has read the timer's clock. `peak` is the signal's top, in the timer's units. `resent` means the timer sent it again because it was asked to; `repeat` means it had already arrived. |
| `signal` | `levels`, `raw` | Every timer slot's signal level, timer slot 1 first, in the timer's own units (ADC codes on the LapRF). It carries no time from the timer: `atMs` is when it arrived, about a millisecond after the reading. |
| `thresholds` | `values` | NaeTime only, while it sets its own levels: the level a pass now starts at on each timer slot, timer slot 1 first, null for one it said nothing of. Sent when one has moved enough to see on the race timeline, at most once a second, and again after a staging. |
| `clock` | `timerUs`, `raw` | The timer's clock, read. The driver works out `crossedAtMs` from these. |
| `health` | `event`, and more per event | See below. |
| `device` | `record`, `fields`, `raw`, and `timerSlot` for a timer slot's setup | Any other record from the timer, such as the LapRF's descriptor or its RF setup, with its fields as `[name, value]` pairs in order. |

**Order crossings by their time, never by `number` or by when they arrived.** A LapRF reports a
passing 0.07 to 2.5 seconds after its peak, and passings on different timer slots arrive out of
order.

The health events:

| `event` | Means |
|---|---|
| `connected`, `disconnected` | The connection opened, or one that had opened closed. |
| `failed` (`message`) | A connection failed, or a try at making one did. |
| `quiet` (`lastHeardAtMs`) | Nothing from the timer for several seconds while connected. The LapRF serves only its newest connection and never closes an old one, so for it this is the only sign that another client has taken over, or that it has hung. On either timer a link that dies without closing (a cable pulled at a switch, Wi-Fi out of range) is quiet too, as the computer can take minutes to notice. After 10 seconds of silence both drivers give the connection up and connect again at once (`disconnected`, then `connected`); FPVGate's API serves more than one client, so that takes nothing from another. |
| `heard` | The timer spoke again after going quiet. |
| `slot-quiet`, `slot-heard` (`timerSlot`) | RotorHazard and NaeTime. On RotorHazard, whose receivers can fail one at a time: the timer slot's receiver has given no reading for 2 seconds while the timer itself answers, and has given one again. One the timer has no receiver for is `slot-quiet` from the start. Meanwhile its level is null, as RotorHazard would go on showing its last. NaeTime says only how many timer slots it has, so on it these are for the ones past that. |
| `missed` (`from`, `until`) | Crossings by number that haven't arrived: a gap in the numbers, a separate count running ahead of them (the LapRF's status record, FPVGate's `latestPassSeq` in its hello and every pong), or ones a restarted timer counted before it was heard. Each driver asks for them again its own way: the LapRF a ranged resend, flagged when they come back; FPVGate an open-ended replay since the last number known, ended by a `replayEnd` message; RotorHazard's plugin the crossings since a number, together in one message. The crossings a timer counted before its first connection aren't missed. |
| `restarted` | The timer was switched off and on: its numbers started again from 1, its count went down, its clock went back, or (RotorHazard, FPVGate and NaeTime) its boot id changed. Its old clock reading is forgotten, so crossings have no `crossedAtMs` until the next one. |
| `lapsed` (`fromMs`) | Passes made from `fromMs` until now are lost, with none to ask for. On FPVGate, it was out of touch for longer than its 15-second timing lease, so it timed nothing, and its count of passes hasn't moved to show it. On NaeTime, any time the connection was down, as it sends each pass once. |
| `garbled` (`raw`) | Something that wasn't a crossing or any other known record: on the LapRF, bytes with a bad CRC or length, or outside any record; on FPVGate, text that wasn't JSON, or JSON with no event name; on FPVGate and RotorHazard, a message without what race control needs of it; on any timer, a crossing number too far past the last to be one. A message with a name the reader doesn't read is a `device` record. |
| `refused` (`timerSlot`, `wanted`, `got`) | A timer slot's setup, once the timer has answered every change sent it, isn't what was sent; or, on RotorHazard, FPVGate and NaeTime, the timer refused the change, and `got` is null. |
| `unanswered` (`timerSlot`) | A change sent a timer slot got no good answer: on the LapRF, none within 2 seconds, twice (a V1 answered each within a few milliseconds); on RotorHazard, FPVGate and NaeTime, none within 3 seconds, twice, and no `slot` line confirming it either (NaeTime has none). |

## What race control sends the timer

A driver hands race control a timer object, and race control calls it
(`createRaceControl` in `server/services/timing/raceControl.js`):

| Member | What it does |
|---|---|
| `timerSlots` | How many timer slots it has. |
| `setFrequency(timerSlot, mhz)` | Tune a timer slot; `null` takes it out of use, which the LapRF driver does by parking it on 5945 MHz (not switching it off, which shifts a V1's backgrounds). At staging each seat's timer slot gets its channel and every other timer slot is taken out of use, as a LapRF comes up with all eight on Raceband. |
| `setThreshold(timerSlot, value)` | A timer slot's detection level, in the timer's units. Sent for each seat's timer slot at staging, the default or the pilot's custom one, and when that changes; never to a timer setting its own levels. |
| `setGain(receiver, gain)` | A receiver's gain (a LapRF has a receiver for each timer slot, FPVGate one for them all, and RotorHazard's and NaeTime's have none to set), from the timer's setup on the Timing page: each one's as race control starts, and one changed there at once, only between races. `null` sends nothing, leaving the timer's own; a gain sent before stays until the timer is switched off. |
| `setExitBelow(percent)` | RotorHazard's, FPVGate's and NaeTime's only, as their detection level is two numbers: the percentage each `exit` sits below its `enter`, for the whole timer ([`timing-paths.md`](timing-paths.md)), from the timer's setup. Sent as race control starts, before any threshold, which it needs, and when it changes on the Timing page, sending each `enter` again with its new `exit`. |
| `setLevelsSetBy(by)` | NaeTime's only: who sets the levels, `"timer"` as it learns them, or `"race-control"`. Sent as race control starts, and when it changes on the Timing page. |
| `start()`, `stop()` | The race starting at the tone, and ending. The LapRF driver will do nothing with them until we know what they do on a LapRF, and the virtual LapRF does nothing with them either. |
| `recall(lines)` | Before it connects: a race log's lines, for a race being picked back up ([`race-control.md`](race-control.md), "Picking a race back up"). The driver reads the timer's own `raw` in them again, handing nothing on, so it knows the timer's clock and numbering as it did then. Passings numbered since are missed like any others, and any asked for that hadn't come are asked for again. |
| `close()` | The source is stopping: send nothing more. |

**Pilots never reach the timer.** Race control puts seat n on timer slot n and keeps who is on
which. Each command goes in the race log as a `timer` line (below).

**Levels are in the device's own terms.** A LapRF has a threshold and a gain;
RotorHazard's receivers, FPVGate and NaeTime have enter and exit levels, `exit` following `enter` ([`timing-paths.md`](timing-paths.md)). Race control
sets the threshold for each pilot, in the range the timer's type gives it, and passes on the gain the
timer's setup gives each receiver, and the `exit` percentage. Each
timer slot's background isn't the timer's: it is our measurement,
kept in the timer's setup with the default thresholds (`timing/timerSetup.js`,
[`race-control.md`](race-control.md), "The timer's setup"), and goes in each line-up entry. The
timer's address is the Timing page's, so it isn't in this interface either.

Four real drivers implement it, each over the network: the LapRF driver
(`server/services/laprf/driver.js`, `createLaprfDriver`), with the reading half
(`createLaprfReader`) making the driver's lines from the timer's bytes; the FPVGate driver
(`server/services/fpvgate/driver.js`, `createFpvgateDriver`, with its own reading half
`createFpvgateReader`), built the same way against the timer's WebSocket API, and checked on a
real timer, a drone's passes included
([`../timers/fpvgate.md`](../timers/fpvgate.md)); the RotorHazard driver
(`server/services/rotorhazard/driver.js`, `createRotorhazardDriver` and
`createRotorhazardReader`), against our own plugin on the timer, and never yet on a real one; and the NaeTime
driver (`server/services/naetime/driver.js`, `createNaetimeDriver` and `createNaetimeReader`), never yet on
a timer either. The clock-offset and numbered-crossing bookkeeping they share is in `server/services/driverSync.js`.

`timing/virtualTimer.js` is the virtual LapRF (below), in process, standing in for any timer with
no hardware at all: race control's own tests, and the Dashboard's demo. It doesn't need an
FPVGate equivalent to cover that story for FPVGate owners too, since trying race control with no
hardware isn't about which real timer you'd eventually connect. A second, FPVGate-flavoured
virtual timer would only be worth building to exercise the driver's own network code without a
timer, which `server/tests/fpvgateDriver.test.js`'s stand-in timer already does, as a test fixture
with no call to appear on the Timing page.

The LapRF driver:

- **`connect({ host, port })`** starts it connecting (a LapRF's port is 5403), and it keeps
  connecting until `close()`. A try that fails is a `failed` line that says what to check (the
  address, the cable, a fixed address for the laptop on the timer's network), and is tried again
  3 seconds later. At events the timer is on a cable straight to the laptop, sometimes through a
  small router, never the venue's network, and its address is set on its own screen, so it keeps
  the same one.
- **Every connection sets the timer up afresh,** as a LapRF forgets its setup when switched off:
  its clock read, status every 50 ms, its descriptor, its minimum lap as low as it goes, then each
  receiver's gain if the setup gives one, and the channels and thresholds race control last sent,
  even those sent before it was connected. The same again when the timer is found to have
  restarted.
- **It sends one record at a time, a quarter of a second apart,** as a V1 takes only the first
  of several that arrive together, and changes sent as fast as it answered them hung it
  ([`timers/laprf.md`](../timers/laprf.md), "What block E showed"). A record the timer answers (a
  change to a timer slot, the clock, the descriptor) waits for its answer, and is sent again if
  none comes within 2 seconds; a change still unanswered is reported. Then, or straight after a
  record it doesn't answer (the status interval, the minimum lap, passings asked for again), a
  quarter of a second passes before the next. So setting up on connecting takes about 4
  seconds, and a staging's ten changes about 3. Nagle's algorithm is off on the connection, so a
  record held back isn't sent with the next.
- **It asks for missed passings again,** and reads the timer's clock every 10 seconds.
- **After 10 seconds without a word it connects again,** at once, as a timer serving a newer
  connection or one that has hung never closes the old one, and a hung V1 needs switching off and
  on anyway. At our own events nothing else connects to the timer; the cost is at home, where the
  capture tool and race control can't share one.
- **It checks every change** against the timer's answer (`refused`, `unanswered`).
- **It never saves to the timer's memory, sets its clock or sends state control**, so `start()` and `stop()` do nothing. The club's timers go to events timed by other software too, and
  what isn't saved goes when the timer is switched off, so one moved to another event comes up
  with its own setup. Setting a V1's clock hung it (`timers/laprf.md`, block 2b), and state
  control's race values include shutdown and reset.

`server/tests/laprfDriverConnection.test.js` checks it against the virtual LapRF on a port.

The FPVGate driver, over its WebSocket API (a timer's own port is 80 unless told otherwise):

- **`connect({ host, port })`** subscribes to `pass`, `rssi` and `slot` events and starts a ping
  every few seconds, which both keeps the timer's timing lease alive and is the
  driver's only clock reading (a round trip's midpoint), in place of the unused
  `/api/v1/clock`. A connection that never opens times out and is tried again 3 seconds later.
- **Every connection sends what race control has set every timer slot to again,** as 1.9.1's
  API doc says a reboot restores the timer's saved profile over whatever RAM-only change we last
  made. A plain drop and reconnect may not have lost anything, so this is a safe superset
  rather than something only done after a detected restart.
- **Changes go together, one `POST /api/v1/slots` at a time** (`server/services/slotWriter.js`). A staging's
  14, each sent as its own `POST` at once, left some unanswered after 3 seconds; sent as one, the test
  timer confirmed every timer slot of a six, a seven and an eight-pilot staging within 0.12 seconds.
  What changes while one is on its way goes in the next, only the newest value of each, so an older
  one can't land last.
  - *A `POST` with no answer is sent again,* once, for the timer slots no `slot` line has
    confirmed.
  - *One refused is sent again a timer slot at a time,* as the timer refuses the whole of a batch for one
    bad entry: a channel it can't tune to would leave every pilot's timer slot as it was.
  - *Each timer slot is checked* against the `slot` line the timer sends as it takes a change.
- **It asks for missed passes again** with `{"op":"replay","since":N}`, flagging what comes back
  until the timer's `replayEnd` says the replay is over. A gap in the passes' numbers shows
  some were missed, and so does the timer's count of them (`latestPassSeq`) in its hello and
  every pong running ahead of the passes heard, so passes made while the connection was down
  are asked for as soon as it is back, with no later pass needed to show the gap.
- **After 10 seconds without a word it connects again,** at once, as the LapRF driver does: a
  cable pulled at a switch or a Wi-Fi link out of range closes nothing, and the computer can take
  minutes to notice. FPVGate serves more than one client, so unlike a LapRF's, this connection
  takes nothing from another.
- **It says when the timer stopped timing** (`lapsed`). FPVGate times only for a client it has heard
  from in the last 15 seconds: connecting starts that lease, each ping renews it, and once it has run out no
  pass is made at all. The driver knows when the last one ran out, and reads it from the race's log
  after a restart (`recall`). Lapstream crashing is back well inside it; Stop, or a cable out for
  longer, isn't.
- **It never sends `/api/v1/race/start` or `/stop`,** so `start()` and `stop()` do nothing: a
  pass arrives whether or not the timer's own race is running.

`server/tests/fpvgateDriver.test.js` checks the reading half against messages shaped as the API
doc describes them and against a recording of the test timer (Playback, below), and the
driver's connection and writes against a stand-in timer (a plain WebSocket and HTTP server, not
a simulation of a real one's quirks). It has run short races on the test timer, with a drone walked past
([`timing-hardware-testing.md`](../timing-hardware-testing.md), stage 5).

The RotorHazard driver, over Socket.IO (RotorHazard's own port is 5000) to Lapstream's plugin on the
timer. The plugin is in a repository of its own, whose `docs/messages.md` defines the messages, and
why it is built this way is in [`../timers/rotorhazard.md`](../timers/rotorhazard.md):

- **It is connected once the plugin has said hello,** not once the connection opens, as RotorHazard
  without the plugin opens one too. Until then, and whenever the plugin can't give crossings, it is
  `failed`, with what to do about it: the plugin isn't installed, is the wrong version, or can't get
  crossings from this version of RotorHazard.
- **It asks for the timer's clock every 5 seconds,** taken at the round trip's midpoint. That also
  tells the plugin Lapstream is there: it stops sending the signal 15 seconds after the last word.
- **Changes go together, one at a time,** by the same `slotWriter.js` as FPVGate's, and each
  connection sends them all again, as a restarted RotorHazard comes back with the club's own setup.
- **A timer slot out of use is parked on 5945 MHz,** as on a LapRF. At 0 MHz, RotorHazard's own way,
  its receiver isn't read, so its background couldn't be measured.
- **It takes the timer to have as many timer slots as it has receivers.** Those past them aren't
  sent anything unless a pilot is on one, which is then `refused`, and are reported as `slot-quiet`.
- **`setGain`, `start` and `stop` do nothing:** an RX5808 has no gain to set, and crossings come with
  no race run on the timer.

`server/tests/rotorhazardDriver.test.js` checks it against a stand-in for the plugin.

The NaeTime driver, over TCP (its port is 5005), written from its firmware's source
([`../timers/naetime.md`](../timers/naetime.md)):

- **It is connected once the timer has given its detection settings,** which only firmware we can use
  does. Until then it is `failed`, with why: the firmware is too old, or the timer took the connection and
  hung up, as it does while another program is connected.
- **Every connection switches each timer slot on, asks for 20 signal readings a second** and sends what race
  control has set again. The timer sends nothing for a timer slot that is off, so one out of use is
  parked on 5945 MHz, as on a LapRF.
- **It tunes at every staging, and not on a connection made again.** Tuning makes the timer forget the
  levels it learned: wanted between pilots, and not mid-race.
- **Who sets the levels is one setting for the timer.** The driver changes only that, leaving
  the rest of each timer slot's detection settings as the club has them.
- **Each change is answered with itself,** taken or refused, so each is checked, and sent once more if there
  is no answer within 3 seconds.
- **It reads the timer's clock every 5 seconds,** at the round trip's midpoint. A request carries a number the timer
  sends back: our clock's, so a reading in a race log can be placed again (`recall`).
- **It can't ask for a pass again,** so every break in the connection is `lapsed`. After 10 seconds without a word it
  connects again, as the others do.
- **A peak the timer didn't count is kept in the log** as a `device` line, `rejected`, with why, and so is
  what its detection is working from, once a second.
- **`setGain`, `start` and `stop` do nothing,** as on RotorHazard.

`server/tests/naetimeDriver.test.js` checks it against a stand-in timer (`naetimeStandIn.js`).

## Race control's lines

Race control (`server/services/timing/raceControl.js`, [`race-control.md`](race-control.md))
writes these among the driver's, in the order things happen:

| `kind` | Fields | What it is |
|---|---|---|
| `race` | `race` | The first line: the race as staged, with its id, line-up (each pilot's timer slot, channel, threshold, and its receiver's gain and its background from the timer's setup), its spares (the timer slots in use with no seat, each with its receiver's gain and its background), rules, countdown, whether its event checks the pads, its pilots' `customThresholds` (`{ pilotId, ofDefault, on }`, [`race-control.md`](race-control.md), "Custom thresholds"), the `timer` it is run on (the key its setup is kept under, as a race can only be picked back up on the same one; in a log from before timers had names, its type and address), its name (`timerName`), the name of the `profile` its levels are from (none in a log from before profiles), and its `levels`, which the Race control page draws it with ([`race-control.md`](race-control.md), "The timer's setup"), and its `splits`, each split timer's `split` number, `key`, `name`, `lineup` and `levels`, and the id of the `timingPoint` it stands at, or null. A race line written before races kept their levels reads with a LapRF's, as race control ran on nothing else then. |
| `seat` | `pilotId`, `timerSlot` | A pilot on a timer slot: one for each as staged, and another for each moved to a spare before the start. The latest for a pilot is where they are. |
| `timer` | `command`, and `timerSlot` with `mhz` or `value` | What race control sent the timer: `frequency`, `threshold`, `start` or `stop`; at staging, and again for the timer slots a move changes. |
| `channel` | `pilotId`, `frequencyMhz` | A pilot put on another channel before the start ([`channels.md`](channels.md)). The latest for a pilot replaces the one in the `race` line. |
| `custom-threshold` | `pilotId`, `custom` | A pilot's custom threshold changed: `{ pilotId, ofDefault, on }`, or null once removed. The latest for a pilot replaces theirs in the `race` line. What it came to on each timer is in the `timer` lines after it. |
| `levels` | `slots`, and `profile` | A race being re-run put on the levels its timer has now: each of its timer slots' `timerSlot`, `threshold` (the default), `gain` and `background`. The latest replaces those in the `race` line. A split timer's has its `split` and no `profile`. |
| `state` | `state`, `attempt`, and `toneAtMs` or `endedBy` | The race's state changing. A re-run is the next attempt, on the same seats. |
| `sound` | `sound`, and `pilotId` for `done` | A sound race control played. |
| `resumed` | `state`, `attempt` | Race control picked the race back up, in the state the log ended in. The timer is told its channels and thresholds again after it. |
| `change` | `attempt`, `by`, and `ops` or `undo` | One of the race director's changes, or an undo ([`race-control.md`](race-control.md)). |
| `split` | `split`, `state`, `fromMs` | A split timer now `working`, `quiet` (nothing from it for 15 seconds, or since it was started) or `stopped` by itself, and since when: for `quiet`, its last word. Each is `working` as a race is staged unless this says otherwise. |
| `finalised` | | The race was handed over. Only changes made after the race come after it. |

**A split timer's lines say which it is.** Every line from the first split timer, or sent to it, has
`split: 1`, the second's `split: 2`, and so on; the start/finish timer's have none, so a log from before
there were split timers reads as it did. Whatever reads a log takes one timer's lines
(`raceLog.linesOf`), as crossings, clock readings and thresholds each mean something only on their own timer.

A crossing's id in race control is its place among its timer's crossings in the log, counting from 1 and
leaving out repeats, so the log gives each crossing the same id when it is read again.

Logs from v0.2.0 and before can have a `move` among a change's `ops`: a pilot moved to a spare timer
slot while racing. Such a log reads with the pilot on the timer slot they finished on for the whole
attempt, with their crossings, thresholds and signal from the other brought to it
(`server/services/timing/movedMidRace.js`), so correcting the race keeps all their laps. The file
isn't changed.

## Clocks

Drivers, playback and race control take their time from a clock they are given, `now()` and
`schedule(fn, ms) -> cancel` (`server/services/clock.js`), never from the computer directly:

- `realClock` is the computer's own.
- `manualClock(startMs)` is moved by hand with `runUntil(ms)`, which fires each timer at its own
  time. Tests use it, and the replay tool's `manualTimers` is the same thing.
- `pace(clock, { speed })` moves a manual clock along with real time, `speed` times as fast. This
  is how a race plays back faster than real time inside the server, with race control's timers
  on the same clock.

The LapRF driver converts the timer's clock to ours from its time records: the latest record's
offset, corrected for the drift between the first and the latest once they are a minute apart
(the clocks drift about 80 ms an hour). A single reading can be tens of milliseconds out, most of all just after
connecting, when the timer or the computer is busy. So a reading more than 5 ms from the middle one
of the last five isn't used, and nor is one that far from the middle of the first five
(`soundest` in `driverSync.js`, for both drivers). It never sets the timer's clock, because setting a V1's
hung it.

## Playback

`server/services/timing/playback.js` plays a recording back as if the timer were sending it:

- **`playCapture(lines, { onLine })`** plays a LapRF capture (what `server/bin/laprfCapture.js`
  writes) through the LapRF driver's reading half (`server/services/laprf/driver.js`), from the
  timer's own bytes. When the capture tool stops, its connection closes, so the reader is told
  the connection closed.
- **`playFpvgateCapture(lines, { onLine })`** plays an FPVGate capture (what
  `server/bin/fpvgateCapture.js` writes) through the FPVGate driver's reading half
  (`server/services/fpvgate/driver.js`), as the driver would hear it on its one connection: the
  tool's second connection is left out, and so are the events it subscribes to that the driver
  doesn't.
- **`playRaceLog(lines, { onLine })`** hands on a race log's driver lines exactly as stored,
  each at its `atMs`. It works nothing out again.

Each returns `{ clock, stop }`: a manual clock that starts at the recording's start, and a way to
stop the playing. `clock.runUntil(Infinity)` plays it all at once; `pace(clock, { speed })` plays
it in real time or faster. `playCapture` and `playFpvgateCapture` can be given a `clock` to play
on instead.

Five captures from a V1 at home are in `server/tests/fixtures/laprf`, without the capture tool's
decoded records, as playback reads the bytes. `laprfDriver.test.js` checks them against
[`timers/laprf.md`](../timers/laprf.md). The guided run of the FPVGate test timer on its own is in
`server/tests/fixtures/fpvgate`, its signal thinned to a message a second and the timer's
MAC-derived ids replaced; `fpvgateDriver.test.js` checks it against what the run found
([`timing-hardware-testing.md`](../timing-hardware-testing.md)).

## Made-up races

`makeUpRace({ seed, pilots, script, troubles, timer, leadMs })`
(`server/services/timing/madeUpRace.js`) flies pilots past a virtual LapRF and returns what the
timer would send, as a capture, starting `leadMs` (10 seconds unless given) before the first
start. Playback
plays it like any other. It also returns the answer, so race control's tests can check against it:

- **`pilots`**: `{ pilotId, timerSlot, laps, holeshotMs, didNotStart, nominalLapMs }`. `laps` is
  a count, or each lap's time in ms. Laps and holeshots that aren't given are drawn as the
  mock draws them (`server/services/raceDraws.js`).
- **`script`**: `{ atMs, action: "start" | "stop" }`. From each start to the next stop is one
  flight. A false start, an abort and a restart are all starts and stops here; what they mean is
  up to race control.
- **`troubles`**: `bleed` (another timer slot, `onto`, set off on one lap, or every lap if no `lap`
  is given), `over-the-top` (a pass below the threshold), `dies` (no signal from that lap on) and
  `double` (a second crossing `gapMs` later). Each can name a `flight`; the default is 1.
- **`truth`**:
  - `flights`: each flight's start, its stop, and each pilot's plan (holeshot and laps flown);
  - `passes`: every time a pilot passed the line, with pass 0 the holeshot and `seen` saying
    whether a passing came of it;
  - `passings`: every passing the timer reported, by number, with `what` it was (`pass`,
    `double` or `bleed`).

## The demo's recorded races

A new user's first look at Lapstream should be an event part-way through, with real history to look back at. So the demo's first
round is two recorded races, shipped as their race logs in `server/assets/demo-races/`, gzipped. They are our own: race control ran
them at normal speed on the virtual LapRF, with the demo's made-up pilots. "Try the demo" copies them in (`services/demoEvent.js`):

- each pilot's id, which in the recording is their place in the roster, becomes the one they have here;
- every time moves by the same amount, so that the round finished a few minutes ago;
- the result is read from the log, as it is after any correction, so they can be corrected and scored again like any other race.

Rejected: made-up laps with no log, which left nothing to look at; and race control flying the round on a sped-up clock as the demo is
made, which takes seconds, could give another result whenever race control or the made-up pilots change, and puts a way to run
races at speed in the app.

An old recording is read as any old race log is, so a change to the log's format needs no new one. To record them again: on a
new install, whose pilots are then 1 to 12 in roster order, try the demo, make the first round's races "not a race", run
both, check there is nothing to put right, finalise them, and gzip their logs from `race-logs`. The guide's tutorial
says who leads after them.

## The virtual LapRF

`createVirtualLaprf` (`server/services/timing/virtualLaprf.js`) times races as they are flown,
from the same plan (`planRace`) and records as made-up races, rather than as a capture made in
advance, so a threshold sent mid-race can count from that moment. It runs in process
(`timing/virtualTimer.js`, [`race-control.md`](race-control.md)), and on a local
port (`createVirtualLaprfServer`) behind the real LapRF driver, so the Timing page's virtual LapRF
runs the driver's own code and the tests can switch a timer off and on.

**It times the made-up pilots** (`timing/madeUpPilots.js`): each a video transmitter on a
channel, on the pads until the tone, then flying. They are moved as real pilots are, by the race
staged (onto its channels) and its tone (flying), never by the timer's commands, as a LapRF is
never told to start and its driver tunes it again on every connection. Each timer slot sees the
transmitters on the frequency it is tuned to, so a spare timer slot tuned to a pilot's channel
times them. A timer slot switched off reads 0 and moves every timer slot above it down a circuit, to
the background of the one below, as a V1 does.

**Virtual split timers watch the same pilots.** One behind a virtual start/finish timer sees each of
them once a lap, about its share of the way round, give or take 3% of the lap, and misses three passes
in a hundred. A virtual timer after a real one is refused, as nobody flies past it.

**It answers as the club's V1 answered in the home captures:** its descriptor (firmware
6.0.0.1, protocol 2), its clock, a ping, every timer slot's setup in turn 41 ms apart, a change to a
timer slot with that timer slot's new setup, a minimum lap of 0 with the one in force, and passings
asked for again, flagged. A status interval or a minimum lap with a value sets it, unanswered.
It doesn't answer the settings' name, and does nothing with state control, saving or the signal
statistics, which we never send. Gain is kept and changes nothing, until block 2d shows what it
does.

**On a port** it serves only its newest connection: an older one stays open and hears nothing.
Of the records that arrive together it takes only the first, as a V1 does (block E), so a driver
that sends a batch at once fails its tests.
Switched off and on (`restart`), it drops every connection, refuses new ones for a few seconds,
and comes up as a V1 does. Hung (`hang`), it stays connected and says nothing. Its tests are
`virtualLaprf.test.js`, and in process `virtualTimer.test.js`.

**It is our model of the LapRF, not the LapRF.** It is taken from the home captures:

- Each timer slot sits at the V1's measured background, with about 8 codes of noise.
- A pass is a bell-shaped bump in the signal. A bump rising more than the threshold (800 by
  default) above the background is a passing, timed at its top.
- A passing is reported 70 to 1,400 ms after its top, block 2's range at walking pace. Why the
  timer takes that long isn't known: a higher threshold made it longer, which isn't what
  "reported once the signal falls back below the threshold" would do. So a race that needs
  another range sets `reportAfterMs`.
- The timer's clock starts 20 minutes before the race and drifts 23 parts per million. Passing
  times go through a 32-bit float, as a V1's do.
- It comes up as a V1 did: every timer slot on Raceband at gain 59 and threshold 800, a status
  record every 2 seconds, and a minimum lap of 1500 ms, within which a passing on the same
  timer slot is dropped, as block 2c suggested. The virtual LapRF sets it up as a driver would:
  status every 50 ms, no minimum lap, a timer slot out of use parked where the driver parks one,
  and its clock read every 10 seconds.
- When its network drops (about one race in ten, for 4 to 10 seconds;
  [`race-control.md`](race-control.md)), it holds the passings and sends them once it's back,
  and the status records sent meanwhile are lost.
- Bumps on one timer slot are taken as separate passings, so a double crossing less than four bump
  widths apart is refused rather than made wrong.
