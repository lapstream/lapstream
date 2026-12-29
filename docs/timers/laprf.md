# ImmersionRC LapRF

Research, checked against a V1 at home over a week of sessions ("The evidence, session by
session", at the end). Race control runs races on it through the LapRF driver
([`../design/race-log.md`](../design/race-log.md)); this is what is known about the timer, and
the evidence behind the driver's choices. The club's timers are **LapRF 8-Ways**, mostly V1 with
some V2. Large events power
them over Ethernet (PoE), saving cable runs and batteries on the track; small events are a mix.
A V1 has no PoE of its own, so it takes power from a splitter at the timer: PoE cable in, plain
Ethernet and DC power out.

At events others run, their timing program drives the LapRF, and the app can read its races as
race frames. At our own, race control talks to it directly.

## What the LapRF is, compared with our other sources

Race systems such as RotorHazard know about heats, pilots, starts and finishes, and we read their
view of the race. The LapRF is **timing hardware**. It has eight timer
slots, each tuned to a video frequency, and it reports "slot N passed the timer at time T". It
knows nothing about races, pilots or heats. Whoever connects to it supplies all of that. In the
timing plan's terms ([`../design/timing-paths.md`](../design/timing-paths.md)) it is for
direct timing: a driver hands its passings to our race control through the driver interface
([`../design/race-log.md`](../design/race-log.md)).

The 8-Way connects over Ethernet; the V2 also takes Power over Ethernet, has Bluetooth for
ImmersionRC's phone apps, and a GPS receiver for its clock. The LapRF Personal connects over USB
serial, and speaks the same protocol.

## What is known, in short

From a V1 on firmware 6.0.0.1, with the session that showed each in brackets.

**Talking to it**

- It serves only its newest connection, and never tells the old one (first capture). A regular record that stops
  arriving is the sign it has gone.
- It takes only the first of several records that arrive together, and changes sent as fast as it answers them hung it.
  A quarter of a second apart, all were taken (block E).
- Setting its clock to 0 hung it, so it is only ever read (block 2b). A power cycle brings it back (block 2c).
- What it is sent lasts until it is switched off, not per connection (block 2d).

**Passings**

- Each is numbered from power-on, and missed ones come again when asked for by number (blocks 2b and E).
- They arrive once the signal has fallen, 0.1 to 0.6 seconds after the peak at race pace, and can be out of order
  between timer slots, so crossings are ordered by the timer's own time (first capture, block D).
- Times are whole milliseconds through a 32-bit float, so the error grows with how long it has been on: up to half a
  millisecond after 2.4 hours, and 2 ms after 9.5 (first capture). Its clock and ours drift about 80 ms an
  hour (block 2b).
- Its own minimum lap is 1500 ms, set to 1 ms so race control's does the filtering (block 2d).

**Signal and levels**

- The threshold is almost certainly a height above the timer slot's background, not a fixed level (block 2c).
- A background belongs to the detector circuit, not the frequency, and gain doesn't move it (blocks 2d, A and B).
- Switching a timer slot off moves the backgrounds of those above it, so one out of use is parked on 5945 MHz instead
  (blocks A and B).
- A transmitter on R1 also raises R6, so a threshold has to clear the bleed as well as the noise (first capture,
  blocks 2c and D).
- A drone on the pads shows at 2 metres and barely registers at 10 (blocks 2d, A and B).

## Sources

ImmersionRC publishes the protocol in its own demo code, LapRFUtilities (below), and in a
two-page protocol sheet ("ImmersionRC LapRF Interface Protocol", version 1.2, Aug 2017), whose
example request matches our encoder byte for byte, which confirms the framing, the escaping and
the CRC below. The code shows how the protocol is used:

| Source | What it is | Licence |
|---|---|---|
| [ImmersionRC/LapRFUtilities](https://github.com/ImmersionRC/LapRFUtilities) | ImmersionRC's own C# demo. `Shared/LapRFProtocol.cs` (encode and decode), `Shared/CRCCalc.cs`, `Shared/PassingRecord.cs`; the demo app in `LapRFCSharpDemo/` | GPL-3.0 |
| [@fpvcult/laprf](https://www.npmjs.com/package/@fpvcult/laprf) | A TypeScript encode/decode library, based on LapRFUtilities and IRCSwiftyLapRF (Swift) | GPL-3.0 |
| [chibaron/laprf_gateway](https://github.com/chibaron/laprf_gateway) | A Raspberry Pi bridge from a LapRF Personal's USB to timing software over Ethernet; proof the protocol is workable from these sources | — |

**Code from either GPL source may now be used.** While the app was under its own evaluation
licence, GPL code was incompatible with it, so the driver was written from the published protocol
with these only read. Now the app is under AGPL-3.0-or-later (`NOTICE.md`), and GPL-3.0 code
may be combined with it (section 13 of each licence): copying from them, or depending on
`@fpvcult/laprf`, is allowed, with their copyright notices kept. Nothing in the driver needs
changing for it.

## The protocol

From the sheet, with `LapRFProtocol.cs` and `LapRFDemoForm.cs` where it is silent.

### Transport

- **Ethernet: TCP port 5403** ("standard port number for the LapRF" in the demo). The timer is
  the server; we connect to it. The timer's default IP address is not in the code: read it off
  the timer or its manual at the club.
- **USB: serial (CDC).** The demo's `USBCDCInterface.cs` holds the settings; not needed for the
  8-Way.
- Nothing is sent automatically on connect. The demo asks for things when buttons are pressed.

### Framing

Each record is:

```
0x5A | length (u16) | CRC (u16) | record type (u16) | fields ... | 0x5B
```

- Numbers are **little-endian**. `length` is the whole unescaped record, start and end bytes
  included. The demo rejects records of 1024 bytes or more.
- **Escaping:** a `0x5A`, `0x5B` or `0x5C` inside the record is sent as `0x5C` followed by the
  byte plus `0x40` (so `0x5A` becomes `0x5C 0x9A`). The leading `0x5A` and trailing `0x5B` are
  not escaped. Unescape before checking the length or the CRC.
- **Fields:** `signature (1 byte) | size (1 byte) | data (size bytes)`, repeated.
- **CRC:** CRC-16 over the whole unescaped record with the CRC field set to zero. Polynomial
  `0x8005`, initial value 0, input and output bit-reflected, no final XOR. By those parameters
  it is the standard CRC-16/ARC; the sheet's example checks out against it.

### Record types

The sheet marks some as essential (green) and the rest as unused or in development (red).
Sizes are in bytes; "u" is unsigned, little-endian.

| Type | Name | Fields (signature: meaning, size) |
|---|---|---|
| Any | Common | `0x01` slot, 1; `0x02` time in microseconds, 8; `0x03` status flags, 2 |
| `0xDA09` | Passing (essential) | Slot, time; `0x20` decoder id, 4 (not the slot); `0x21` passing number, 4, counting every passing; `0x22` peak height, 2, the signal's highest reading in the status record's units; `0x23` flags, 2 ("resent": 255 on a passing sent again, 0 otherwise) |
| `0xDA02` | RF setup (essential) | Slot; `0x20` enabled, 2; `0x21` channel and `0x22` band, 2 each, kept for the client and unused by the timer; `0x23` threshold, a 4-byte float in ADC codes (typically 1000, at most about 3000); `0x24` gain, 2 (0 is the lowest, 31.5 dB of attenuation; 63 the highest); `0x25` frequency in MHz, 2 |
| `0xDA0A` | Status (essential) | Slot, time; `0x21` input voltage in mV, 2; `0x22` instantaneous RSSI, a float in ADC codes (about 950 with no signal, about 3500 at most); `0x23` gate state, 1; `0x24` detection count, 4, "to detect a communications lapse". One record carries every slot, as slot and RSSI pairs |
| `0xDA07` | Settings (essential) | `0x20` name, 10; `0x22` status interval in ms, 2; `0x25` save the settings to the timer's memory, 1; `0x26` minimum lap time in ms, 4, in firmware after Aug 2017; `0x27` modules on or off, 1, in development |
| `0xDA08` | Descriptor (essential) | Sent "on empty message": `0x20` firmware version, 4 bytes read as `a.b.c.d`; `0x21` protocol version, 1 |
| `0xDA0C` | Time | `0x02`, 8: sent with size 0 it asks for the timer's clock; with a value it sets it. Microseconds since 1 Jan 1970 here, by the sheet; an unset timer answers with its time since power-on, and adds a `0x20` of the same. Setting a V1's clock to 0 hung it |
| `0xDA0B` | Detection count | `0x20` the current count, `0x21` from and `0x22` until, 4 each: ask for passings by number, which is how missed ones are sent again |
| `0xDA0D` | Network | `0x20` ping, 4: the timer sends the number straight back |
| `0xDA01` | RSSI statistics | "For debug": `0x24` on or off, 1; `0x25` interval in ms, 4; `0x20` min, `0x21` max, `0x22` mean and `0x26` standard deviation, floats; `0x23` sample count, 4. One record per slot; its numbers made no sense after the first |
| `0xDA04` | State control | `0x20` race: 1 start, 0 stop, 0xFE reset, **0xFF shut down**; `0x21` dynamic calibration; `0x22` data dump; `0x23` static calibration. The sheet says start and stop "currently do nothing, handle on client side" |
| `0xDA05`, `0xDA06` | Data dump, calibration logs | Unused, and calibration's peak heights and baseline |
| `0xFFFF` | Error | Named by the demo; not on the sheet |

A passing record is complete when its time field arrives; the demo then queues it. The demo's
decoder doesn't skip a field it doesn't know, so it misreads whatever follows one. Ours always
skips by the field's size, and keeps the field.

### Requests

What the capture tool can send (`requests` in `server/services/laprf/protocol.js`). A read names
what it wants and carries no values. It never sends state control, whose race field includes
reset and shut down, nor sets the clock, which hung the timer ("What block 2b showed").

| Request | Record | Fields |
|---|---|---|
| The firmware and protocol versions | Descriptor (`0xDA08`) | None: an empty descriptor record, which the timer answers |
| The timer's clock | Time (`0xDA0C`) | `0x02` with size 0 |
| A round trip | Network (`0xDA0D`) | `0x20` ping (u32) |
| Every slot's setup | RF setup (`0xDA02`) | `0x01` slot (u8), once for each of slots 1-8; the sheet's own example asks for slot 1 alone |
| A slot's frequency (a write) | RF setup | `0x01` slot (u8), `0x20` enabled (u16, 1), `0x25` frequency in MHz (u16), as the demo writes it |
| A slot's threshold (a write) | RF setup | `0x01` slot (u8), `0x23` threshold (f32). The timer answers with the slot's new setup |
| A slot's gain (a write) | RF setup | `0x01` slot (u8), `0x24` gain (u16, 0 to 63). The timer answers with the slot's new setup |
| A slot switched off (a write) | RF setup | `0x01` slot (u8), `0x20` enabled (u16, 0), and `0x25` frequency (u16) if given, as the demo sends it switching on. The slot alone is enough: the timer answers with enabled 0, and the slot's signal then reads 0 |
| Status every N ms | Settings (`0xDA07`) | `0x22` interval (u16). Down to 50 ms works |
| The settings | Settings | `0x20`, `0x22` and `0x26` with size 0, as the time is asked for. Only the name comes back; `0x26` alone gets no answer |
| The minimum lap time (a write) | Settings | `0x26` in ms (u32). A write gets no answer; 0 gets the current value back instead of setting it. A V1 keeps any value from 1 ms up |
| Passings again, by number | Detection count (`0xDA0B`) | `0x21` from and `0x22` until (u32). They come back at once, flagged |
| RSSI statistics every N ms, or off | RSSI (`0xDA01`) | `0x24` on (u8, 1 or 0), `0x25` interval (u32; the demo sends 1000 when off) |

## Calibration, to explore

Calibration is ours to work out, rather than copying another program's, which nobody here knows.
Neither way below is built. Each timer slot's threshold has to sit above the bleed other transmitters cause
on it and below its own pilot's weakest pass. The race timeline already shows both, and the race
director sets thresholds there by eye. Two ways the app could help, which work together:

- **Suggested thresholds from a race just flown,** practice or real: for each timer slot, its own
  pilot's lowest counted peak against the highest bump from other channels, with the threshold
  suggested between them, and a warning where the two overlap.
- **A calibration pass before racing, optional, for a casual event:** a proper race allows no
  flying before it starts. Each pilot past the timer once on their channel while every timer slot
  is recorded, the same comparison from that pass alone. Its thresholds are a starting point:
  one pass before racing may not be how pilots fly a race, so the suggestions from races flown
  still apply after it.

**The suggestions do the guiding.** A guided setup, the gate kept clear for a few seconds and then
each pilot flown through it a few times, can't run at a proper race, as it allows no flying
before the start. So the suggested thresholds
carry the guiding instead, from the first race flown and every one after, with a calibration pass
or without: easy to take or adjust, each with its recommendation and the reason for it, they do
as well as a guided setup would.

Both need numbers of how far apart own passes and bleed sit, flown and walked. Blocks D and E
gave the first (below); outdoor numbers at race pace are still to come.

**Presets for the timer's setup**, not built yet (`TODO.md`). A choice such as
"Indoor micro" or "Outdoor full size" fills in every receiver's gain and every timer slot's
starting threshold. The numbers stay editable timer slot by timer slot, and fine-tuning as the
event goes is editing them, as now. Nothing records which preset was used, so the numbers on the
panel are the only truth.

- **Their numbers start as a guess.** Every class runs the same 25 mW. What differs is the
  hardware, a little better on larger drones though damaged antennas are common, and how close a
  drone passes the timer, whoops much closer. There is no outdoor data at race pace and none due
  soon, which doesn't hold the presets up. Block D's whoop is the only flown figure (its weakest
  pass 885 over background, its worst bleed 346), and one whoop's transmitter says little about
  the next one's.
- **A whoop never gets far from the timer.** The far side of a track is something like 6 metres
  away at a whoop event and 70 outdoors. Outdoors a drone's signal falls back to
  about background between passes; in an open hall a whoop's stays raised all lap, so an indoor
  threshold has to clear that as well as the bleed. Block D can't show it: each lap went from
  one room, down the hallway past the timer and into another, and with walls in between the
  whoop fell to within about 60 of background away from the timer.
- **Detection settings never belong to a pilot.** Nearly every pilot brings several drones to an
  event, so a threshold can't follow a pilot from race to race; settings belong to timer slots.
  Whether a race director's change during a race can be kept as its timer slot's starting value is
  open. Today it lasts that race only.

## Still to find out

- **Whether the timer's race state does anything.** The sheet says start and stop "currently do
  nothing, handle on client side", and passings arrive without a start. Block 7 shows whether
  other timing software sends them; until then race control's LapRF driver sends neither.
- **Whether the timer ever resends by itself.**
- **How other timing software handles the clock** and the rounding, and what minimum lap and
  thresholds it sets (block 7).
- **Whether a V2 speaks the same protocol;** the club has some. Also whether its GPS clock
  replaces the time since power-on, and whether its passings still go through a 32-bit float,
  which a time since 1970 couldn't survive.
- **What the gate state and status flags mean,** and whether DHCP is an option.
- **Whether the 8-Way's 16-pilot half-precision mode** is worth supporting.

## What it means for the app

With a LapRF there is no other system, so race control does everything another timing program
does at events others run: which pilot is on which slot and its frequency, the race's state, start instant and
tone, the lap rules, the finish, corrections, and the timer's clock measured against ours and
never set ([`../design/race-control.md`](../design/race-control.md),
[`../design/race-log.md`](../design/race-log.md)).

**Speed.** Crossings arrive as they happen, without the 2.5-4 s an outside system's feed cost
the track map. The map's trail is measured from how late crossings arrive, so it would follow a
faster source by itself; measure the real delay, then review the track map's timing
([`track-map-calculations.md`](../track-map-calculations.md), "Why the trail is measured").

## Listening beside another timing program

The timer serves only its newest connection, so a second client beside another timing
program would take the timer from it. Listening needs a copy of that program's conversation
instead. This is
possible because **nothing is encrypted**: the records are plain binary over ordinary TCP, with
no login or handshake. The CRC catches transmission errors; it protects nothing. Anyone who sees
the bytes can decode them.

Plugging a laptop into the same switch is not enough. A switch sends each packet only to the port
it is addressed to, so the laptop never sees the timer talking to the timing program. Something has to copy
the traffic to us on purpose. Two ways:

### 1. Passive copy (recommended for events)

- **Port mirroring.** A managed switch copies everything on the timer's port (or the timing
  PC's) to the port our laptop is on. Cheap "smart" switches can do it; check the model lists
  port mirroring. At PoE events it must also be a PoE switch, or the mirroring happens on a
  switch beside the PoE one, upstream of the timer. If the event's own PoE switch is managed, it
  may already mirror.
- **A network tap.** A small inline box that does the same. On a V1, put it between the splitter
  and the timer, where the cable carries no power, and any tap will do. On a V2, or on the switch
  side of a splitter, it must pass power through.
- **Capture on the timing PC.** Wireshark or our own capture program sees that machine's
  traffic. Nothing extra to buy, but it means installing software on someone else's timing PC.

Neither the timer nor the timing program can tell, and we send nothing, so it cannot break a
race. The cost is that we only listen: we cannot ask the timer for its clock time, and see only
what the program asks for. That is useful in itself, since it shows how that program drives the
timer (frequencies,
starts, clock sync): the race-director behaviour we would otherwise guess at. A capture sees TCP
segments, not records, so the decoder reassembles the stream before unframing.

### 2. A relay (club, or at home)

Our program connects to the timer, the timing program is pointed at our program's address
instead of the timer's, and every byte passes through unchanged both ways while we keep a copy. Easy to build, no
hardware, negligible delay on a local network; `laprf_gateway` works this way. The cost is that
we sit in the timing path: if the relay dies mid-race, the timing program loses the timer. It would be a
small separate program, never the main server (the reason is the same as for video recording in
`TODO.md`).

### Not this

Tricking the network into routing the timer's traffic through our laptop (ARP spoofing) is
fragile, can disrupt everything else on a venue network, and is invisible to whoever runs it.
We control neither the network nor the timing PC.

## The capture tool

`node server/bin/laprfCapture.js` connects to TCP 5403, writes every byte received
to an NDJSON file with our clock's receive time, and sends requests as they are typed. It decodes
as it runs, so a fault shows while the timer is to hand. Its relay mode is the relay above. The
recordings are kept outside the repo; those the tests read are in `server/tests/fixtures/laprf/`.

Still to capture: another timing program driving the timer while it runs a race, to see what it
sends, through the relay or a mirroring switch, never a second connection, as at an event.

## The evidence, session by session

### What the first capture showed

A session at home, block 2 of the session plan: a V1 at 192.168.1.10, one drone's video
transmitter on R1 (5658 MHz) carried past by hand. Both drones used in these blocks have an
HDZero Race transmitter, which is digital, and the same antennas. Two recordings, now test fixtures in `server/tests/fixtures/laprf/`
(`laprf-direct-2026-11-15T10-19-19` and `-10-26-47`); every record had a good length and CRC.

- **Versions:** firmware 6.0.0.1, protocol version 2. An empty descriptor record asks for them.
- **One clock, from power-on, in whole milliseconds.** The time record gave the time since the
  timer was switched on, not since 1970, as nothing had set it, and passings are on the same
  clock. Times are sent in microseconds but are always whole milliseconds. Against our clock the
  offset held to the millisecond over 35 seconds, and a ping came back in about 1 ms.
- **Passing times go through a 32-bit float.** All 19 are exactly a whole-millisecond value
  rounded to a 32-bit float, which the timer then sends as an integer. While the timer has been on
  for under about 2.4 hours that keeps every millisecond. After that each time is out by up to
  half a millisecond, after about 4.8 hours by up to 1 ms and after about 9.5 hours by up to 2 ms,
  and a lap, the difference of two times, by up to twice that. Block 2b saw it happen, and
  setting the clock to get round it hung the timer.
- **Status is one record for all eight slots:** the supply voltage, the gate state (1
  throughout), the number of passings so far, and each slot's signal. Every 2 seconds by default;
  `status 1000` made it every second, and the timer kept that for the next connection. With
  nothing on, the slots sat between 808 and 1006 (the sheet says about 950).
- **The signal-strength statistics are no use.** One record per slot per interval, but after the
  first the mean read about 1.2 and the highest and lowest never moved, while the sample count rose
  by 100 a second. The sheet calls the record debug and unused. The status record's signal is the
  one to use, and it can come every 50 ms (block 2b).
- **A passing is reported once the signal has fallen**: 0.07 to 1.4 seconds after its peak here,
  at walking pace, so less at racing speed. Passings on different slots can arrive out of order:
  number 5 (slot 6) peaked before number 4 (slot 1). So crossings are ordered by the timer's time,
  never by passing number. Flags were 0 on all 19, and the decoder id was the same throughout.
- **One transmitter set off two slots.** Every pass on R1 also gave a weaker passing on slot 6 (R6,
  5843 MHz): peaks of 1779 to 1935 against slot 1's 1820 to 2622, with slot 6's signal rising from
  about 960 to about 1700. The explanation: a video transmitter also puts out a weaker signal
  elsewhere in the band (a spurious emission). At an event that is a false lap for whoever flies
  R6, so each slot's threshold has to sit above other transmitters' spurious signals as well as
  the noise. The numbers fit the threshold being a peak height above each slot's background,
  rather than a fixed level: slot 6's background (963) plus its threshold (800) is 1763, just
  under its passings' peaks. Blocks 2b and 2c fit that; see "What block 2c showed".
- **Walking past usually gave two passings on slot 1**, 2 to 3 seconds apart: the signal stayed
  high for about 5 seconds with a dip in the middle. That is the double crossing lap rules exist
  for, and expected at walking pace. The closest two on one slot were 1.54 seconds apart, so any
  minimum lap time on the timer is below that, or off. Two passes under a second apart can't be
  made reliably by hand; block 2c instead set a minimum lap longer than that double passing.
- **The timer serves only its newest connection.** A second client was accepted, and from that
  moment everything went to it alone. The first stayed connected but received nothing, not even
  after the second had closed, and neither saw an error. So connecting beside another timing
  program would cut it off without a word ("Listening beside another timing program", above), and a driver can't wait for the
  connection to close: a status record that doesn't arrive is the sign it has lost the timer.

### What block 2b showed

The same timer two hours later, with two drones: one on R1 and one on R4 (5769 MHz). One
recording, `laprf-direct-2026-11-15T12-37-08`. Steps 2b.1 to 2b.5 ran; then setting the clock
stopped the timer, so the minimum lap time and the power cycle moved to block 2c.

- **Setting the clock to 0 hung the timer.** Status records stopped at that moment, the time
  asked for 4 seconds later got no answer, and 21 seconds later the timer reset the connection.
  From then on nothing at its address answered, not even a ping. The request was the sheet's: a
  time record whose `0x02` held 0 microseconds. So a driver never sets a V1's clock: it reads it
  and keeps an offset. Setting it to now wasn't tried and would be no use: through a 32-bit float,
  a time since 1970 is good to about two minutes. The capture tool no longer sets the clock.
  A power cycle brought it back (block 2c).
- **Passing times are now out by up to half a millisecond,** as block 2 predicted. The timer had
  been on for 2 hours 25 minutes to 2 hours 36 minutes, and every passing time was still a whole
  millisecond rounded to a 32-bit float, which now steps by 1.024 ms (8901655552 µs, for one).
  As the clock can't be reset, the error grows with the time the timer has been on; switching it
  on shortly before racing keeps it small for the first 2.4 hours. Block 7 may show how other
  timing software copes.
- **The two clocks drift apart:** 14 ms between the two time records 10 minutes apart, about 23
  parts per million, or 80 ms an hour. Block 2's 35 seconds were too short to show it. So the
  driver keeps re-measuring the offset, not once per connection. If the drift is the timer's, a
  30-second lap timed on its clock is out by under a millisecond.
- **Status can come every 50 ms:** `status 250` gave exactly 4 a second and `status 50` 19.6 a
  second (records 50 to 52 ms apart), enough for a signal graph. 100 ms wasn't sent (typed as
  `status status 100`, so saved as a note), and nothing under 50 ms was tried.
- **Asking for the settings returns only the name,** "RaceTime": not the status interval or the
  minimum lap time, so both stay unknown.
- **Passings asked for again come back at once, flagged.** `resend 1 5` returned block 2's first
  five passings, from two hours before, within 50 ms: same times and peak heights, flags 255
  (0 live). The timer keeps every passing since power-on (55 by then), numbered across
  connections. So a driver that loses the connection can ask for what it missed by number.
- **Two transmitters together worked cleanly.** Carried past together, each drone gave its own
  slot's passings on every walk, with nothing between slots 1 and 4, and passings again arrived
  out of order across slots. The R4 drone set off no other slot. The R1 drone set off slot 6 on 2
  of its 7 walks at threshold 800, against every walk in block 2. Whether that is this drone's
  transmitter or any transmitter on R1: block 2c found the other drone does it too.
- **A higher threshold kept slot 6 quiet:** at 1100, five R1 walks gave slot 1 every walk and slot
  6 nothing. That fits the threshold being a height above the slot's background (963 + 1100 =
  2063, above slot 6's peaks so far), but doesn't prove it, as slot 6 fired less often this time
  anyway. Peak heights are the signal's own readings, in the status record's units, not heights
  above the background: slot 4's highest status reading was 2526 and its highest peak 2601.
  Block 2c raised slot 1's threshold instead.
- **Otherwise as block 2:** passings reported 0.05 to 1.3 seconds after their peak, the closest
  two on one slot 1.52 seconds apart, and walking past often giving two.

### What block 2c showed

Straight after 2b, with the same two drones. One recording, `laprf-direct-2026-11-15T13-13-40`;
every step ran, and the timer never went quiet.

- **A power cycle brings the timer back from the hang,** at the same address, and starts it
  afresh: its clock from 0, passing numbers from 1, and status every 2 seconds again. The
  1-second interval set in 2b was gone, so anything not saved to the timer's memory goes when it
  is switched off. A driver sets the timer up on every connection.
- **The threshold is almost certainly a height above the slot's background.** A fixed level of
  800 would sit below every slot's quiet reading (810 to 1000), so the signal would never fall
  back below it between passings. And the weakest passing seen sits just above background plus
  threshold: slot 6's lowest in all three blocks is 1779, against 963 + 800 = 1763, and slot 1's
  at 1500 was 2404, against about 840 + 1500 = 2340. 2c.2 alone didn't separate the two readings:
  all five walks were seen, but each peaked above 2400, high enough for either.
- **A higher threshold makes passings arrive later.** At 1500, slot 1's passings came 1.5 to 2.5
  seconds after their peak, against 0.1 to 0.9 seconds for the same drone at 800, and 0.3 to 0.9
  seconds for slot 6's in the same walks.
- **The minimum lap time seems to filter, slot by slot.** `minlap 5000` got no answer, but in the
  ten walks after it no slot gave two passings in one walk, against about two walks in five
  before. Slots 1 and 6 still each gave a passing within 2 seconds of each other, so the filter,
  if that is what it is, works per slot. Suggestive rather than proven: no walks were made at the
  timer's own setting in the same session to compare.
- **`minlap 0` got the current value back, 5000, within 2 ms,** where writing 5000 had got no
  answer. So 0 seems to read the value rather than set it, and the timer was probably still at
  5000 when the session ended; switching it off and on puts its own value back, as with the
  status interval. That value is probably 1500 ms: a short recording straight after switching it
  off and on (`laprf-direct-2026-11-15T13-29-19`, with nothing counted yet) read it with `minlap 0`.
  Block 2d confirmed it.
- **It isn't one transmitter that sets off slot 6.** The other drone, set to R1, set off slot 6
  on all five walks, at peaks of 2150 to 2255 (the first drone's 1816 to 2031). The first drone
  did so on every walk here, as in block 2: both times soon after the timer was switched on,
  where 2b's 2 in 7 came after two and a half hours. Both are HDZero Race transmitters. In
  practice a little emission on other channels is extremely common, so calibration has to allow for it
  whatever the cause, and finding the cause isn't worth it.

### What block 2d showed

Two recordings: `laprf-direct-2026-11-20T21-09-51` (2d.1 to 2d.6's first drone) and
`laprf-direct-2026-11-20T21-31-58` (the rest of 2d.6). 2d.7 wasn't run; it became block D of
a shorter script, with the tests these results called for (its stages are now
[`../timing-hardware-testing.md`](../timing-hardware-testing.md)).

- **The timer's own minimum lap is 1500 ms,** read straight after switching it on, as in the first capture.
  It kept every value written, down to 1 ms, each read back with `minlap 0`. At 1 ms, four of
  five walks gave slot 1 two or three passings, 0.65 to 1.44 seconds apart, while slot 6 gave one
  a walk. So race control's own minimum lap does that filtering, as planned. Firmware 6.0.0.1,
  protocol 2.
- **Switching slot 1 off moved every other slot's background up a place.** Slot 2 read slot 1's
  usual 837, slot 3 read slot 2's 962, and so on up to slot 8, which read slot 7's 1011. Slot 8's
  own 948 showed nowhere. Switching slot 1 back on put them all back. The raw records carry these
  numbers, and a drone's signal still showed on the slot tuned to it (slot 6 picked up the R1
  drone at up to 1847), so the slots are labelled right and only the backgrounds moved. One
  guess: the timer hands its eight detector circuits to the slots that are on, in order. The
  timer's own detection seems to follow the shift. Slot 6's passing at 1753 sits below its usual
  background plus threshold (966 + 800) but above the shifted one (853 + 800). Our measured
  backgrounds would be wrong for every seated timer slot above one switched off, and race control
  switched off every timer slot without a seat. It was to be tested properly before deciding,
  and block A of the new script confirmed it (below).
- **A slot switched off reads 0 and gives no passings;** `freq` switches it back on.
- **Gain doesn't move the background.** Slot 3 read 925 at gain 0, 63 and 59, and slot 1 read
  its usual 837 at 47. Twelve steps less gain on slot 1 lowered its walk peaks from about 2450 to
  about 2100, while slot 6, left at 59, stayed at about 2000 on the same walks. So nothing needs
  measuring again after a gain change.
- **The background is steady.** Over a minute with every transmitter off, a single reading
  strayed up to 37 from the minute's mean, a 1-second average 15, a 5-second average 5 and a
  10-second average 3. Over the half-hour the backgrounds drifted by up to 10. Five seconds is
  enough for the Timing page's "Measure backgrounds".
- **A drone on the pads 10 metres away barely registers indoors.** The R1 drone raised slot 1 by
  12 to 25, the R4 drone raised slot 4 by 20 to 40, and the two side by side read the same as
  each alone, with nothing on the other's timer slot. At 5 metres the R1 drone raised slot 1 by
  about 260. That is normal, as the timer's patch antennas are highly directional, to
  narrow its detection window. Outdoor pads are 20 to 30 metres away or more, and whoop pads can
  be as close as 2 metres. A home test is indoors, with more noise and more reflections than
  outdoors. The HDZero transmitters don't drop power when idle, but take a few seconds to come on.
  So the guessed 200 can't work for outdoor pads. Blocks B and C of the new script measure 2
  metres and outdoors.
- **A transmitter switched on beside the timer sets off several slots at once.** The analogue
  transmitter, powered up beside the timer to set its channel, gave passings on slots 3 to 8
  within 150 ms. It then gave more on each channel it stepped through on the way to R2. At 10
  metres on R2 it raised slot 2 not at all.
- **Settings last until the timer is switched off, not per connection.** The second recording
  never asked for status every 50 ms and still got a record every 51 ms. (Asking for 50 always
  gives 51.)
- **Smaller things.** Seven passings were counted before the tool started, 7.5 minutes after the
  timer was switched on, with nothing meant to be near it; their cause is unknown. The voltage
  reading flips between about 11.7 and 12.5 V from one record to the next. Twice, status records
  stopped and then arrived all together, once 149 of them after 7.6 seconds. That was the console
  window pausing the tool (QuickEdit), not the timer.

### What blocks A and B showed

Blocks A and B of the home session script, in one recording,
`laprf-direct-2026-11-21T09-44-12`. A6's put-back went in a different order (one `freq` was
typed without its space), which added four patterns. B4 was dropped: the timer's
antennas point upwards, so it has no back.

- **The slots that are on take the timer's circuits in order.** Each circuit keeps the
  background it has with all eight on. Thirteen setups fit this to within about 10, which is the
  backgrounds' own drift through the morning (slot 4 crept from 887 to 898):
  - slot 1 off, as in 2d;
  - slot 8 off, which moved nothing else;
  - slot 4 off, which left slots 1 to 3 alone and moved 5 to 8;
  - slots 2 and 5 off;
  - every slot but 1 and 4 off, as for a race whose seats 2 and 3 are empty. Slot 4 read 960
    there, slot 2's background, against its own 899;
  - from A6's put-back: slots 3, 5, 6, 7 and 8 off, then 3, 7 and 8, then 3 and 8, then 3 alone.
- **A background belongs to the circuit, not the frequency.** Slot 1 moved to 5945 kept its
  838. Slots 1 and 7 swapped frequencies, and each kept its own background (839 and 1006). So a
  spare retuned to a pilot's channel keeps its own.
- **Parking timer slots keeps every background.** Six slots parked together on 5945 (which the
  timer accepts) all kept theirs. Over six walks, three with each drone, the parked slots rose
  together by up to about 570, as they share a frequency, but gave no passings. Slot 6, parked,
  didn't fire on the R1 drone, as it does on 5843.
- **At a minimum lap of 1 ms, every walk gave its own slot two to four passings.**
- **A drone on the pads 2 metres away shows plainly, and bleeds:**
  - the R1 drone stood 560 to 720 above slot 1's background;
  - the R4 drone stood 220 to 560 above slot 4's, wandering over the minute;
  - side by side, the two stood 480 to 670 above;
  - the R1 drone also raised slot 6 by up to 350 alone, and by about 100 with the R4 drone beside
    it. That is as much as the R4 drone's own weakest rise.
- **Unplugging a drone 2 metres away set off a passing** in B1 and B3, at peaks of 1713 to 1839,
  above background plus threshold: handling it lifted the signal. At a proper event nobody
  picks up a drone while a race is live, but at a casual whoop practice they may. Whoop events,
  indoors and smaller, will need more from the race director, who corrects such passings by
  hand; race control doesn't try to spot them.
- **Outdoors, a drone on the pads won't register.** Block C was dropped: at an outdoor
  event's 20 to 30 metres, a drone barely registers and can't easily be told from the
  background.

**Decided: a timer slot out of use is parked, not switched off,** on 5945 MHz
(`PARKED_MHZ` in `laprf/driver.js`). An unused timer slot is ignored either way. Switching off
moves only the timer slots above it, so it matters when the timer slot out of use sits below seated
ones: an empty seat mid-line-up, and above all a faulty timer slot taken out of use, whose faulty
circuit switching off would hand to the next pilot up. The full reasoning is in
[`design/race-control.md`](../design/race-control.md), "A timer slot out of use is parked".
**Seen on the pads becomes an opt-in on the event's setup, off by default**, for
the reasons above; see the same doc, "Whether each pilot is seen on their channel".

### What block D showed

Block D of the home session script, recording
`laprf-direct-2026-11-21T18-19-45`: an analogue whoop on R1 (5658 MHz) flown from one room, down
the hallway past the timer and into another, with every slot at threshold 800 and the minimum
lap at 1 ms. 14 laps were flown, and one got stuck behind furniture on one. With walls between the
rooms and the timer, the whoop's signal fell to within about 60 of background away from it, which
an open hall wouldn't give.

- **Every lap was counted once, and nothing else was.** 15 passings, all on slot 1, one for each
  pass. Walking past gave two to four (block A); flying past at pace gave exactly one, even with
  the minimum lap at 1 ms. The laps were 4.67 to 6.69 seconds, plus 8.95, 10.19 and 25.15 behind
  the furniture. Slot 1's signal never came near its trigger level inside those three, so they
  were slow laps, not missed passes.
- **Slot 1's passes peaked 885 to 1442 above its background of 830** (peak heights 1715 to
  2272). The weakest, the first after take-off, was only 85 over background plus threshold
  (1630); the next weakest was 186 over. So at 800 this whoop had little to spare.
- **The bleed was on slot 6 again, and smaller.** As the whoop passed, slot 6 (5843 MHz) rose up
  to 346 above its background, and every other slot under 100. The R1 drone walked past on 15
  Nov lifted slot 6 by about 740, enough to fire it at 800. These are status readings, one every
  51 ms, so the true tops may be a little higher. For this whoop in this house, a threshold
  around 600 would sit midway between its weakest pass and the worst bleed; one drone on one
  evening, so a race's own numbers decide ("Calibration, to explore",
  above). Whoop video
  transmitters are notoriously poor. A board that fits in the hand, under 16 g without its
  battery, has no room to keep the transmitter apart from everything else or to filter its
  power, so one whoop's bleed and signal say little about the next one's.
- **A passing arrives 0.1 to 0.6 seconds after its peak** at race pace (0.07 to 1.4 walking).
  Laps worked out from when passings arrived differ from the timer's own clock by up to 0.3
  seconds, which is why crossings are timed by the timer's clock.
- **Sitting powered on before take-off,** the whoop stood 300 to 440 above slot 1's background
  and didn't raise slot 6.
- **One near-double:** straight after the pass at 18:22:29, a second rise reached 1649, 19 over
  the trigger level, with no second passing. Too close to the line to read anything into.

### What block E showed

Steps E1 to E4 of the home session script (stage 5 of
[`../timing-hardware-testing.md`](../timing-hardware-testing.md)), the driver on the
V1 for the first time, from race control's logs of the five races staged (`2026-11-22T08-*` and
`T09-01-44`), and E1 to E8 run again (`T11-*` and `T12-*`). The logs are kept outside the repo, as race logs
aren't committed.

- **The timer takes only the first of several records that arrive together.** The driver sent
  each batch at once: its setup on connecting, and ten changes at each staging (six timer slots
  parked, two given their channel and threshold).
  - **On connecting, of 14 records only the first was taken.** Status went to every 50 ms at
    once, but the descriptor and the clock weren't sent back, and no timer slot change was answered.
  - **At each staging, only 3 to 5 of the changes were answered.** The first two, timer slots 3 and
    4 parked, were answered every time; which others were varied (8; then 7 and 1; then 7, 1 and
    2), as how the bytes split into packets would.
  - **Every change left unanswered hadn't been made.** Timer slot 6, never parked, stayed on R6 and
    gave a passing on most of the R1 drone's walks. Timer slot 2 stayed on R2 through E3, so the R4
    drone raised it by 10 on the pads and 73 on its walks, and none of its four passes counted.
  - **After the power cycle in E4, nothing was answered.** The timer stayed as it comes up: the
    R4 drone's passings came on timer slot 4, still on R4, and receiver 1 stayed at gain 59.
  - **It wasn't still starting up.** Status went to every 50 ms from the first reading after
    reconnecting, so the first record was taken at once.

  Every capture-tool session sent one record per typed command, so none showed this, and the
  virtual LapRF took everything. **Fixed the same day:** the driver sends one record at a time,
  waiting for each change's answer, and sends a change again once before reporting it
  ([`design/race-log.md`](../design/race-log.md), "What race control sends the timer"). The
  virtual LapRF now drops all but the first of what arrives together, so the tests fail if a
  driver sends in a batch.
- **Sent as fast as it answered them, changes hung the timer** (E1 run again, 11:56 and 11:57,
  each time soon after switching it on). It answered the clock and the descriptor, then all 11
  timer slot changes the first time and 6 the second, each within a few milliseconds of the last,
  and went silent: status stopped at once, and nothing at its address answered until it was switched
  off and on, as when its clock was set (block 2b). It had come through 5 changes that quick at
  each staging, never more, and every capture-tool session sent one per typed command, seconds
  apart. Not known yet: whether the speed or the number in a row did it, and whether the minimum
  lap of 1 ms, reaching the timer on connecting for the first time, plays a part (block 2d had it
  at 1 ms with changes typed by hand). **The driver now leaves a quarter of a second** after each
  record, or after its answer, and that held (below); nothing shorter was tried. Were it ever not
  to, ImmersionRC's demo sends all eight slots in one record, each with its slot, enabled,
  threshold, gain and frequency (`LapRFDemoForm.cs`, "Send settings"). That is untried here, and
  would send every timer slot's setup again for a change to one.
- **A quarter of a second apart, every change was taken** (E1 to E7 run again, 12:11 to 12:44):
  about 110 changes, none refused or left unanswered, and the timer never hung. One, the first of
  E6's Undo, got no answer, and was answered when sent again 2 seconds later.
- **Switched off mid-race and with the cable pulled, nothing was lost** (E4 and E5, run again).
  Switched off, the timer was connected to again 15 seconds after it went quiet, set up again
  with receiver 1 at gain 55, and every pass after counted. With the cable out for a pass, the
  connection came back within 8 seconds of the cable, the passing was found missing from the
  timer's count, asked for by number, and arrived flagged as sent again, at its own time.
- **Seats skipped a timer slot set aside** (E7): with timer slot 1 out of use the two pilots were
  seated on timer slots 2 and 3, and each pass came on its pilot's timer slot.
- **Undoing a move mid-race dropped the passes made on the spare** (E6). Undo takes a move back as
  if it never happened, so the two passes on timer slot 3 stopped counting, though timer slot 1 was
  parked while the move was in force and those passes were the pilot's. A pilot is now moved only
  before the start, so no attempt has a pilot on two timer slots
  ([`design/race-control.md`](../design/race-control.md), "Moving a pilot to a spare timer slot").
- **Backgrounds measured before anything was parked still held.** E2.1 measured them with every
  timer slot on Raceband, and each read within about 15 of its background through the races that
  followed, parked or tuned. That fits a background belonging to the circuit (blocks A and B).
- **A measurement with a drone carried past was refused** (E2.2): the backgrounds kept their time,
  and the race wasn't staged again, as a measurement that succeeds stages it.
- **At gain 55, the R1 drone on the pads at 5 metres stood about 216 above its background,**
  against about 260 at the timer's own 59 in block 2d. That is just over the 200 the pads check
  asks for.
- **On the pads, the drones' rise varied from race to race,** though they sat the same each time.
  Averaged over the 15 seconds before the tone (E5's over the 4 it was staged), R1 on
  timer slot 1 and R4 on timer slot 2 stood 281 and 380 above background before E3, 82 and 122
  before E4, 142 and 290 before E5, and 76 and 60 before E6, when the race bar said neither pilot
  was seen. Within a race each held steady once plugged in, so it changed between plug-ins, not as
  they sat. So the check's 200 failed more often than it passed at 5 metres indoors.
- **Parked timer slots rose by up to about 660 as the R4 drone passed** (570 in blocks A and B),
  still with no passings at 800.
