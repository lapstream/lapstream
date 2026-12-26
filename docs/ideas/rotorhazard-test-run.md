# RotorHazard: the test run

What to do with a borrowed RotorHazard timer, in order, so the loan is spent testing. Everything so
far has been tried only on RotorHazard's simulated receivers, which cross at random whatever their
channel and levels ([`rotorhazard.md`](rotorhazard.md)). This run finds what they couldn't show. It
is stages 1 to 5 of [`../timing-hardware-testing.md`](../timing-hardware-testing.md) cut down to
that, as the driver is already written. Once it has been run, its results go in `rotorhazard.md` and
this file is deleted.

**The parts are in order of what matters most,** so if time is short, stop after any of them:

| Part | What it settles | Drones on |
|---|---|---|
| 1. Before it arrives | Nothing is left to sort out while the timer is here | No |
| 2. Connect | The plugin and driver work on a real timer | No |
| 3. Levels | Each timer slot's starting enter, and exit below it | Two, one at a time |
| 4. A race | Every pass counts once, on the right pilot, soon enough | Two |
| 5. Things going wrong | A receiver, the network or RotorHazard failing mid-race | One |
| 6. Flown | The levels at race pace, indoors and outdoors | One, then two |
| 7. Give it back | The timer is as it was lent | No |

**How the steps are written:**

- **Set up** is at the computer, **Do** is away from it, and **Check** is back at it. Nothing on
  screen needs watching during **Do**.
- **A walk** is carrying a powered drone past the timer at walking pace, from well away to well away,
  then waiting 10 seconds. The number to do is given: count them.
- **Under two minutes with a drone on,** then unplug it and let it cool. Set up the next step while
  it does.
- **Write down the time each step starts,** and anything odd. The race logs have the rest: every
  crossing, every reading of the signal and everything the timer said, from when a race is staged.

## 1. Before it arrives

1. **Ask the owner:**
   - Which RotorHazard version it runs. It needs 4.4.0 or later.
   - How many receivers it has, and what they are: an Arduino for each, one board for them all (the
     S32_BPill), or USB. Part 5 depends on it.
   - Its usual enter and exit levels, and whether indoors or outdoors.
   - The Pi's sign-in, and RotorHazard's admin password.
   - **Whether it's all right** to add a plugin, and to unplug or reset a receiver while it's on. If
     not, leave out step 5.1.
2. **Have ready:** a cable from the timer to a router or the laptop, its power supply, two drones on
   R1 and R4, and a copy of the plugin (`lapstream-rotorhazard`), as a venue may have no internet.
3. **A test event** in Lapstream: two pilots, the first on R1 and the second on R4, so they are on
   timer slots 1 and 2. Set the race to 10 laps with a 3-second minimum lap, and end each race by
   hand.
4. **Rehearse part 2** on RotorHazard's simulated receivers, the week before.

## 2. Connect

1. **Copy the owner's setup first.** Stop RotorHazard (`sudo systemctl stop rotorhazard`), copy the
   whole of its data folder (usually `~/rh-data`) off the Pi, and photograph its Settings page's
   levels and frequencies.
2. **Install the plugin.** Copy `custom_plugins/lapstream` into `plugins` in the data folder, and
   start RotorHazard (`sudo systemctl start rotorhazard`). Then close its web pages, and don't use
   them again until part 7: changing a heat there can change the levels.
3. **Choose it in Lapstream.** The Timing page doesn't offer it yet, so it goes in the settings by
   hand. Stop Lapstream, open `server/config.json`, and set these two, with the timer's own address:

   ```json
   "source": "race-control",
   "raceControlTimers": [{ "type": "rotorhazard", "address": "192.168.1.20" }],
   ```

   Start Lapstream. The Timing page shows RotorHazard's receivers with that address.
4. **Set aside timer slots with no receiver.** If it has fewer than eight, untick In use for the
   rest, and Save.
5. **Start it** on the Timing page, and wait a minute.
   - *Check:* the pill on the race bar is green and stays green. Open it: each pilot's timer slot is
     on its channel, and none is listed as not taking its setup or not answering.
   - *If it can't connect,* the pill says why: the address, the plugin missing, or the plugin unable
     to get crossings from this version. For the last two, keep RotorHazard's log (`logs` in its data
     folder).
6. **Measure the backgrounds,** with every transmitter off. Do it three times, a minute apart.
   - *Check:* every timer slot in use has one, and the three are within a few levels of each other.
7. **Leave it for ten minutes** with a race staged and nothing on.
   - *Check:* the pill is still green, and no lane shows a pass. The log then has the clock's drift, how
     steady the signal is, and any reading missed.

## 3. Levels

The simulated receivers say nothing about these. The enter of 96 and exit 16% below it are the
firmware's own.

1. **One drone, walked.** *Set up:* the R1 drone, a race started. *Do:* 5 walks, about a metre from the
   timer. *Check:* the first pilot's lane. Is there one pass for each walk? Write down the top of each
   peak and the level between them, then end the race.
2. **The other drone,** the same way, on R4.
   - *Check both:* did the other pilot's lane move, and by how much? That is the bleed between
     channels, and enter has to be above it.
3. **Set the levels.** Put each timer slot's enter about halfway between its background and its
   weakest peak, on the Timing page, and leave exit at 16% below. If the owner gave levels, use those
   first and see how they do.
4. **Walk both again,** 5 each.
   - *Check:* one pass for each walk and none on the other lane. **Too many** means exit is too close
     to enter: raise its percentage. **None** means enter is too high. **One long pass that never ends**
     means exit is below the background.
5. **On the pads.** *Set up:* a race staged, not started. *Do:* one drone 2 metres from the timer for
   30 seconds, then 5 metres, then 10. *Check:* how far each stood above its background. That settles
   whether the check that each pilot is seen works on this timer.

## 4. A race

1. **Two pilots.** *Set up:* sound on, both drones on the pads, and start a race. *Do:* walk the R1
   drone past 4 times, then the R4 drone 4 times. *Check:*
   - Four passes on each lane, none extra.
   - Each lap's length is about right for your walk.
   - End the race and finalise it. Its result is right, and the next race is staged.
2. **Against another timer,** if there is one to hand. Stand the FPVGate beside it with
   `node server/bin/fpvgateCapture.js` recording on this computer, and do 5 walks. The two recordings
   are on the same clock, so the lap times can be compared.
3. **How late a pass arrives** needs nothing more from you: the log has when each happened and when it
   came. A pass ends only when the signal falls below exit, so a walk's comes later than a flight's.

## 5. Things going wrong

One drone for all of these: R1, the first pilot. End and finalise each race before the next step.

1. **A receiver failing. Only with the owner's agreement.**
   - *USB receivers:* start a race and do 1 walk, then pull out the R4 receiver, the one with no drone.
     Count to 20, plug it in, count to 20 and do 2 more walks.
   - *One board for them all:* the same, but press its reset button in place of pulling and plugging.
     Every timer slot is lost and set up again together.
   - *An Arduino for each, in sockets:* press the reset button of the R4 one. **Don't pull one out while
     the power is on.**
   - *Check:* the R4 lane has a gap, not a flat line; the race bar said that timer slot wasn't
     answering, and has stopped saying so; the walks after it all counted; and **no pass appeared on R4
     as it came back.** Did the R1 lane go ragged while the other was out?
2. **The network cable.** *Do:* start a race, 1 walk, pull the timer's network cable, 2 walks, wait 15
   seconds, plug it in, wait 15 seconds, 1 walk. *Check:* all 4 passes are there, the middle two at
   their own times.
3. **RotorHazard restarting.** *Set up:* on the Pi, type `sleep 40 && sudo systemctl restart
   rotorhazard`, start a race, and press Enter on the Pi. *Do:* 1 walk within the 40 seconds, then wait
   two minutes with the drone unplugged, then 2 walks. *Check:* the pill is green again by itself, the
   timer slots are on their channels, and the last 2 walks counted. Any pass while it was restarting is
   lost, and the pill, opened, says it stopped timing for part of the race.
4. **Lapstream crashing.** *Set up:* start a race, then run this in PowerShell, which ends the server
   after 30 seconds:

   ```powershell
   Start-Sleep 30; Stop-Process -Force -Id (Get-NetTCPConnection -LocalPort 3001 -State Listen | Select-Object -Unique -ExpandProperty OwningProcess)
   ```

   *Do:* 4 walks. *Check:* all 4 are there. The installed app starts its server again by itself; in
   development nothing does, so stop `npm run dev` and start it again first.
5. **A pilot moved while staged.** *Set up:* with a race staged, move the first pilot to a spare timer
   slot, then start. *Do:* 2 walks. *Check:* both are on the lane, now on the spare. The log shows
   whether tuning one receiver held up the others.

## 6. Flown

1. **Ten laps with one drone,** at race pace.
   - *Check:* ten passes and none extra. The lowest peak against the highest bleed gives the starting
     enter.
2. **Two drones at once,** if there's a second person to fly.
3. **Outdoors,** at the distance a gate would be, if there's anywhere to do it: the walks of part 3,
   then ten laps. If the levels are far from indoors', that's the case for starting levels for each.

## 7. Give it back

1. **Keep the evidence:** copy `data/race-logs` for these races, and RotorHazard's own `logs` folder, to
   a folder outside the repository.
2. **Put it back.** Stop RotorHazard, delete `plugins/lapstream` from its data folder, start it, and
   check its frequencies and levels against the photographs. If anything differs, put back the copy
   from step 2.1.
3. **Put Lapstream back** to its usual timer, on the Timing page.

## What the results decide

| From | Decides |
|---|---|
| Parts 3 and 6 | The starting enter and exit, and whether indoors and outdoors need their own (`ROTORHAZARD_SHAPE` in `server/services/timing/timerSetup.js`) |
| Step 2.7 | Whether 2 seconds without a reading is the right point to call a receiver silent |
| Step 3.5 | How far above its background a drone has to stand to be seen (`seenAbove`) |
| Parts 3 and 4 | Whether the timed peaks and dips draw a true picture of a pass, for the magnet |
| Part 5 | Whether RotorHazard can be offered on the Timing page |
