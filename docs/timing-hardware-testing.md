# Bringing up new timing hardware

How to take a timer the app hasn't used before (a LapRF V2, FPVGate, RotorHazard's receivers, or
anything else) from first contact to timing races under race control. It is drawn from bringing up
the club's LapRF 8-Way, a V1, at home over a week; what that timer did at each stage is
in [`timers/laprf.md`](timers/laprf.md), and is quoted below as a warning of what to look for.
Beside it is what FPVGate did in the steps it has been through, on a test timer (firmware
1.9.1-rc.1 with an ESP32-C5 receiver) taken through them by its capture tool's guided run.

The stages run in order, and each can be on a different day:

| Stage | What it settles | Needs |
|---|---|---|
| 1. Talk to it | The protocol, the clock, what the timer forgets, and its limits | The timer and a capture tool |
| 2. Timer slots and backgrounds | What each timer slot reads with nothing on, and what disturbs it | Every transmitter off |
| 3. Signal at event distances | Whether a drone on the pads shows, and how far one channel bleeds into another | Two transmitters |
| 4. Flown at race pace | Real signal shapes and laps in sequence, and a first threshold | Room to fly |
| 5. Race control on the timer | The driver end to end, including the faults an event will bring | A driver |

Stages 1 to 4 need no driver and decide how it is written. Stage 5 checks the driver.

## Before you start

- **The network.** Connect the timer the way it will be at an event: a cable straight to the
  laptop, or through a small router, never a venue's network. Give the laptop a fixed address on
  the timer's network, and set the timer's own address on the timer if it can be, so it keeps it.
- **Two video transmitters on channels well apart,** such as R1 (5658 MHz) and R4 (5769 MHz), each
  on a drone with its radio off so it stays on its channel. Note which is which.
- **Let the transmitters cool.** A transmitter sitting still, or carried slowly, has little air
  over it and gets very hot. Unplug them between steps, and cool them under a fan between blocks.
  A hot transmitter may not put out what a cool one does.
- **A capture tool** for stages 1 to 4: a small program that connects to the timer, writes every
  byte it receives to a file with our clock's time, sends a request when one is typed, and saves
  anything else typed as a note with the time. For the LapRF it is `server/bin/laprfCapture.js`,
  and for FPVGate, on the timing API of firmware 1.9.1, `server/bin/fpvgateCapture.js` (run
  them with `node`, not `npm`, as PowerShell drops the options npm needs). For a new timer,
  write its equivalent first: it is small, and every recording it makes becomes test data.
  - **Run one copy only.** A timer may serve only its newest connection, so a second copy can
    take the timer from the first without either saying so.
  - **Have it beep when the timer goes quiet** for a few seconds. On a walk away from the screen
    it is the only way to notice.
  - **On Windows, untick QuickEdit Mode** in the console window's properties. Otherwise a click
    in the window pauses the tool until a key is pressed, which looks like the timer going quiet.
  - **FPVGate's tool guides the run.** It asks first whether drones are to hand. With the timer
    alone, it takes the steps of stages 1 and 2 that need no transmitter one at a time, each
    started with Enter: it makes the step's changes and measurements itself, says what it found,
    and puts the timer's setup back after each step that changes it. With drones, it takes stage
    1's steps 7 and 8, stage 2's step 5, and stages 3 and 4 the same way. It checks first that
    timer slots 1 and 4 are on the drones' channels, R1 and R4, and waits for Enter each time a
    drone is to be moved, plugged in or unplugged, so a measurement starts once that is done.
    A walk or a flight ends only at your Enter once you are back, not after a number of passes,
    as lifting a drone near the timer sets off passes too.
    Stage 3 is a step at each of 2, 5 and 10 metres, so a distance there's no room for can be
    skipped. The tool holds what to do, and this doc why each step matters and what other timers
    did, under the same step numbers.
- **Notes.** At the start of each step, type its name into the tool (such as `2.3`) so the
  recording carries it with the time; a guided run records its steps itself. Type anything
  surprising the same way, at once.
- **Keep every recording,** in a folder of the timer's own outside the repo (the capture tools
  write to `data/laprf-captures` and `data/fpvgate-captures`, and race control's logs from
  stage 5 to `data/race-logs`; git ignores all three). Copy the ones worth keeping out before cleaning up.
- **A walk** is carrying a powered transmitter past the timer at walking pace, from well away to
  well away, then waiting about 10 seconds before the next. It gives passings without flying.

## 1. Talk to it

At the desk, with every transmitter off unless a step says otherwise. The aim is the protocol's
behaviour, including its limits, found where a mistake costs a power cycle rather than a race.

1. **What it is.** Ask for its firmware and protocol version, and note the model and what its own
   display shows. A V1 and a V2 of the same timer may not speak alike.
2. **Two connections.** With the tool connected, connect a second client. Does the first keep
   working, get closed, or simply stop hearing anything? *The LapRF serves only its newest
   connection and never closes the old one, so a driver can't wait for a close: silence is the
   only sign.* *FPVGate serves both: with a second connection open, each heard the full signal
   rate and neither was closed.*
3. **The clock.** Ask for the timer's time a few times, noting ours beside it. Work out its units,
   what it counts from (power-on, or a date), its resolution, and, with two readings 10 minutes
   apart, its drift against ours. **Don't set it** unless the protocol is known to take it.
   *Setting a V1's clock to 0 hung it until it was switched off and on; its clock counts from
   power-on, passings are whole milliseconds through a 32-bit float, and it drifts about 23 parts
   per million. The driver reads the clock and keeps an offset instead.* *FPVGate's clock counts
   microseconds from power-on and ran about 25 parts per million slow of ours in each of three
   runs; its driver keeps an offset from its pings.*
4. **The signal stream.** Find how often the timer reports every timer slot's signal by default, and
   the fastest it will go. The Race control page draws it, so 20 a second is the aim. *The LapRF
   sends every timer slot in one status record, every 2 seconds unless asked, and as often as every
   50 ms.* *FPVGate gives a new connection about 28 a second (its hello says 30), 19.6 when asked
   for 20, and 47 when asked for 50, its most. Asked for more, it answers `{"type":"error"}` and
   keeps the rate it had.*
5. **A timer slot's setup.** Read every timer slot's setup, then change one timer slot's frequency,
   threshold and gain in turn, reading back after each. Note whether the timer answers each
   change, and whether it takes a frequency off the usual bands, which race control needs for
   parking a timer slot out of use (stage 2). *FPVGate confirms each change it takes with a `slot`
   message before its HTTP answer, and refuses with a 400 an enter at or below exit, a frequency
   past its 5917 MHz, and a gain with no timer slot beside it. It parks a timer slot at
   frequency 0.*
6. **Changes sent together, and sent fast.** Send two changes in one go (in one network packet),
   then a run of ten changes, each as soon as the last is answered. Does the timer take every
   one, and is it still answering a minute later? Do this on purpose here. *A V1 takes only the
   first of several records that arrive together, and ten changes sent as fast as it answered
   them hung it. Its driver now sends one record at a time, a quarter of a second apart. Neither
   showed in the capture tool, which sends one record per typed command; both showed only when
   the driver first ran.* *FPVGate took two timer slots in one request, two requests at once,
   and ten in a row as fast as it answered, and still answered a minute later.*
7. **Passings.** Walk a transmitter past a few times. Note what a passing carries (timer slot, time,
   peak), how long after the peak it arrives, and whether passings are numbered, and if so whether
   missed ones can be asked for again. *A LapRF's arrive 0.05 to 2.5 seconds after the peak, are
   numbered from power-on, and come back flagged when asked for again, so a driver that loses the
   connection can fill the gap.* *FPVGate sends a pass once the crossing ends, up to 0.3 seconds
   after the signal falls below exit, so a slow walk's, 6 to 9 seconds inside, came 3 to 4
   seconds after its peak. Passes are numbered, and came back the same when asked for again. At
   its own enter of 72 and exit of 68, each walk also gave weak passes (peaks of 72 to 90, against
   167 to 180 for the walks) as the drone came into range and left it.*
8. **The minimum lap.** Read the timer's own minimum lap, then set the lowest it will take and
   walk past again. Race control applies its own minimum lap per race, so the timer's should drop
   nothing. *A LapRF comes up at 1500 ms and takes 1 ms.*
   *FPVGate reports none and showed none: weak passes came 0.8 seconds apart on one timer slot,
   and in a stronger signal under 0.1. Walked past and straight back it gave one long pass, as
   the signal never fell below exit at the turn.*
9. **Switched off and on.** Set the status rate and a timer slot's setup, switch the timer off for
   10 seconds and on again, and read everything back. Whatever it forgets, the driver has to set
   on every connection. Don't save anything to the timer's memory if it also goes to events run
   on other software. *A LapRF forgets everything not saved, its clock starts again from 0 and
   its passing numbers from 1.* *FPVGate comes back with a new boot id, its clock and pass
   numbers from 0, and its saved setup: a change not saved is gone, and a new connection's
   signal rate is 30 again.*
10. **A hang.** If the timer stops answering at any point, note what brings it back. *A hung V1
    goes silent, drops the connection about 20 seconds later, and then answers nothing, not even
    a ping, until it is switched off and on.*

## 2. Timer slots and backgrounds

At the desk, with every transmitter off. A timer slot's **background** is what it reads with nothing
on; race control judges a drone on the pads, and a pass, against it.

1. **A minute of quiet.** Leave everything off for a minute. How much does each timer slot's reading
   wander, and how long an average is steady? *On the LapRF a 5-second average was within 5 of
   the minute's, so "Measure backgrounds" takes 5 seconds.* *FPVGate's backgrounds at gain 30
   were 31 to 35, each reading wandering by 3 to 5, and a 5-second average was within 0.4 of
   the minute's.*
2. **One timer slot switched off.** Switch one timer slot off for 30 seconds, then on. Do the
   others' readings move? Then try the first, the last and one in the middle. *On a V1 every
   timer slot above one switched off read the background of the one below it, as if the timer
   handed its circuits to the timer slots that are on, in order. So race control never switches a
   timer slot off.*
   *On FPVGate, switching a timer slot off is parking it, at frequency 0, so this step and the
   next are one. A parked timer slot reads 0, and parking one or six moved the others by less
   than a level. The C5's scan rate rose as timer slots were parked: about 1040 records a second
   with none parked, 1180 with one, 3880 with six.*
3. **Parked on a frequency nobody uses.** Move one timer slot, then six, to a frequency off the
   racing bands, and back. Do the backgrounds hold, and does a parked timer slot give passings when
   a drone walks past? *On a V1, parking on 5945 MHz kept every background, and parked timer slots
   rose together when a drone passed but gave no passings. Race control parks every timer slot
   without a pilot there.*
4. **Two timer slots swap frequencies.** Swap the timer slots with the lowest and highest
   backgrounds, wait, and swap back. Does a background belong to the timer slot or to the frequency?
   *On a V1 it belongs to the timer slot, so a spare retuned to a pilot's channel keeps its
   own.* *On FPVGate it belongs to the frequency, in each of three runs, as its one receiver
   reads every timer slot's frequency in turn: a timer slot retuned takes on its new channel's
   background.*
5. **Gain.** Change one receiver's gain, then walk a drone past on its channel. Does its background
   move, and how much do its peaks fall? *On a V1 gain left the background alone and lowered the
   peaks, so nothing needs measuring again after a gain change.* *FPVGate's backgrounds moved a
   few levels between gain 0 and 45. At 89, its highest, the receiver was swamped with nothing
   on, differently in each of four runs: some or all timer slots read 80 to 140 and sat inside
   a crossing, setting off passes up to 12 seconds long, and in two runs the rest read 0. A
   walk peaked at 61 at gain 0, below enter, so with no pass; at 168 at gain 30; and at 228 at
   45, where the timer slot of the next channel, 37 MHz away, read up to 86 and gave four false
   passes, against 39 at gain 30.*

## 3. Signal at event distances

How far above its background a drone on the pads stands decides whether race control can tell that
a pilot's transmitter is on before the start. How far one channel bleeds into another decides how
high a threshold must be.

1. **On the pads.** Put one drone where the pads will be, at each distance that matters: about 2
   metres at a whoop event, then 5, then 10. Plug it in, wait 40 seconds, unplug it. Repeat with
   the other drone, then both side by side. Do the same outdoors at 20 to 30 metres if outdoor
   events matter. Note the distance and how the drone sits each time.
2. **Bleed.** In every reading above, and on every walk, note what each transmitter does to the
   other timer slots, not just its own.
3. **Switching on and handling.** Plug a transmitter in beside the timer, and unplug a drone on the
   pads. Does either set off passings?

*The V1 is aimed upwards and narrowly, on purpose. Indoors a drone on the pads stood 560 to 720
above its background at 2 metres, about 260 at 5 metres (between 60 and 380 from race to race,
with the drones sat the same each time), and 12 to 40 at 10; outdoors it barely registers. So
"Check each pilot is seen on their channel" is an event setting, off by default. The R1 drone
raised slot 6 by up to 350, as much as the R4 drone's own weakest rise. A transmitter switched on
beside the timer set off passings on six timer slots within 150 ms, and unplugging a drone 2 metres
away set off one.*

*FPVGate, at gain 30, in 1-second averages above the background, over one placing alone and one
with both drones on:*

| Distance | The R1 drone | The R4 drone |
|---|---|---|
| 2 metres | 24 to 28, then 42 to 45 | 73 to 77, then 73 to 75 |
| 5 metres | 32 to 35, then 10 to 12 | 9 to 11, then 17 to 22 |
| 10 metres | 5 to 9, then 11 to 16 | 3 to 6, then 4 to 7 |

*How a drone sat mattered as much as how far away it was. No other timer slot rose by more than 1.1,
so even the weakest stood clear of the bleed. At 2 metres the R4 drone was above enter the whole
time, one crossing of up to 50 seconds whose pass came when it ended; a race started from there
could lose its holeshot in it. A drone plugged in beside the timer read 235 and put the next
channel's timer slot (94) inside a crossing too, and both passes came when it was unplugged.*

## 4. Flown at race pace

If there is room to fly. Walking can't give real signal shapes, or laps in sequence.

1. Set the fastest status rate and the lowest minimum lap (stage 1), and one timer slot to the
   drone's channel.
2. Fly ten laps past the timer at race pace, noting the start and the landing.
3. From the recording: the weakest pass on its own timer slot, the strongest bleed on the others,
   any pass seen twice, and any lap with no pass. A starting threshold sits between the first two.

*A whoop on the V1 gave one passing per lap and none on another timer slot at threshold 800; its
weakest pass was 885 above background and its worst bleed 346. That was one drone in one house,
with walls between the timer and most of the lap, so a race's own numbers decide. In an open hall
a whoop's signal stays raised all lap.*

*FPVGate, at gain 30 and its own enter of 72, was flown past by one whoop in one room, with a crash
part-way, so in two runs of four laps rather than ten. The eight passes peaked at 153 to 191 over a
background of 34, 6 to 11 seconds apart and up to 4.4 seconds from enter to exit. The signal fell to
35 or lower in every lap, and no other timer slot read above 37. Eleven weak passes came around the
eight, peaking at 72 to 93. Played back at other levels from the signal, read 47 times a second, an
enter of 100 with an exit 20% below gave the eight and two extras about 2 seconds after a real one,
120 the eight alone, and 130 an extra before a real one. Earlier attempts that day gave passes at
109 and 113, which 120 would have missed, though whether each was a clean pass isn't known. The
walks gave one pass each at 100. A second drone, and a bigger room, are still to be tried.*

## 5. Race control on the timer

Once a driver speaks the timer's protocol ([`design/race-log.md`](design/race-log.md)), run real
races through it. Before starting:

- **An event set up for testing,** with a practice line-up of two pilots whose channels are the two
  drones'. Set the race distance on the Format page (say 3 laps), or races never end by
  themselves. Tick the pads check on the event if stage 3 says it will work at your distance.
- **The timer switched off and on,** so it starts from its own setup.
- **Press Finalise after each race,** before the next step. Until then the ended race holds the race
  bar, and changes to the timer's setup wait for the next race.

1. **Connect.** Choose the timer on the Timing page, give its address and start the source. Wait 10
   seconds, then open the timer's pill on the race bar. It should be green, name the firmware,
   show the clock read, list each seat's timer slot on its channel, and name no timer slot that
   didn't take or answer its setup. Leave it 30 seconds more: it should stay green. *If it goes
   green, then red and can't reach the timer, the timer has hung: switch it off and on, and look at
   stage 1, step 6, again.*
2. **The timer's setup.** On the Timing page, measure the backgrounds with every transmitter off, and
   compare them with stage 2. Measure again while walking a drone past: it should be refused,
   keeping the first. Set one receiver's gain, save, and check the pill again.
3. **A race.** Drones on the pads: the race bar should say every pilot is seen (if the check is
   on). Start, walk each drone past for a holeshot and three laps. Every pass should count on its
   pilot, nothing on any other timer slot, and the race should end by itself. Finalise.
4. **The timer switched off mid-race.** Start, walk one pass, switch the timer off for 10 seconds
   and on. The pill should go red, then green within about 20 seconds; the timer is set up again,
   the gain from step 2 included, and the passes after it count.
5. **The cable pulled mid-race.** Start, walk one pass, pull the network cable, walk another, wait
   15 seconds and plug it back in. The pill goes green within about 10 seconds, and the pass made
   with the cable out appears, asked for again by number, at its own time.
6. **A pilot moved to a spare timer slot.** With the race staged, choose a spare in the list beside a
   pilot's channel on the Race control page ("TS 2", say). Start, walk the holeshot and a lap, end the
   race and run it again: they should still be on the spare, and every pass should count there.
7. **A timer slot set aside.** On the Timing page's timer setup, untick a seat's timer slot's In use
   and save. The next race seats the pilots on the timer slots still in use. Run it, then tick it
   again.
8. **Lapstream crashing mid-race.** Start, walk two passes, end the server's process, not the app's
   window, walk three more. The app starts the server again by itself, and every pass should be there,
   at its own time.
9. **The timing stopped mid-race.** Start, walk two passes, click Stop on the Timing page, walk three
   more over about a minute, and click Start. A timer that times by itself has kept them. One that times
   only for a client it can hear hasn't, and the race bar should say laps may be missing.
10. **Finish.** Stop the source on the Timing page, and switch the timer off and on, so it goes back to
    its own setup.

*What steps 8 and 9 showed, with one whoop walked past. LapRF V1: after the crash the server was
back in 0.9 seconds, and all 10 passes of the race were there. Stopped for 62 seconds, all 3 passes
walked meanwhile arrived about 5 seconds after Start. FPVGate: after the crash, back in 0.8 seconds with all 5
passes, and one false detection of 104 against a threshold of 100 (the real ones peaked at 189 to
208). Stopped for 64 seconds, none of the 3 came, and its count of passes hadn't moved, as its 15-second
timing lease had run out. A clock reading soon after connecting again was sometimes out, and moved
the crossings worked out from it by up to 46 ms. The drivers now leave such a reading out
(`driverSync.js`).*

## Reading the results

Each race race control staged has its own race log in `data/race-logs`, one JSON line per event
([`design/race-log.md`](design/race-log.md)). Read them rather than trusting the screen alone:
several of the V1's problems showed only there.

- **Health lines:** `connected`, `quiet`, `heard`, `disconnected`, `failed` (with the reason),
  `restarted`, `lapsed`, `missed`, `refused` and `unanswered`. A `quiet` that isn't a test step, or a change
  `refused` or `unanswered`, wants explaining.
- **The timer's answers** (`device` lines): one for every change race control sent (`timer`
  lines), and how far apart they arrive.
- **Crossings** per timer slot, against what was walked or flown, and the `signal` levels for the
  backgrounds, the pads and the bleed.

Write what each stage showed into the timer's own notes in `docs/ideas/`, as "What stage N showed",
with the evidence; the LapRF's are the pattern. Then write each decision it leads to into the
design docs with its reason ([`design/race-log.md`](design/race-log.md),
[`design/race-control.md`](design/race-control.md)).

## Making the tests catch it

Everything the timer did that a driver has to cope with goes into a virtual version of it that the
tests run the real driver against, on a local port, so a later change that forgets it fails
there rather than at an event. The virtual LapRF ([`design/race-log.md`](design/race-log.md),
"The virtual LapRF") answers as the V1 did, serves only its newest connection, can be switched off
and on or hung, and takes only the first of several records that arrive together.

## What a driver has to do

From the LapRF's driver ([`design/race-log.md`](design/race-log.md), "What race control sends the
timer"), as a checklist for the next one:

- connect, and connect again after a few seconds of silence, as a timer may never close a
  connection it has stopped serving;
- set the timer up on every connection, since it forgets when switched off, and again when it is
  found to have restarted;
- read the timer's clock and keep an offset, measured again every few seconds, never setting it;
- ask for passings it missed, if the timer numbers them;
- send one record at a time, at a pace the timer keeps up with, and check each change against the
  timer's answer;
- park a timer slot out of use rather than switching it off, if switching off disturbs the others;
- report its health as lines, so the race bar's pill and the race log show what happened.
