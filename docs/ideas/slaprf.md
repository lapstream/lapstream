# SlapRF

Research only. Nothing for SlapRF is built, and none of this has been tried on a SlapRF timer.
Read on 24 December 2026 against SlapRF 0.4.0 (commit `6ce0ad9`, 20 December 2026). The source is
[github.com/kaack/SlapRF](https://github.com/kaack/SlapRF); clone it beside this repo to follow
the file references below. The project is young and moving fast: the repository was created on
7 November 2026, and GitHub lists five releases between 14 and 20 December. Check what has
changed before building on this.

SlapRF is lap-timing software with its own low-cost receivers: ESP32-C5 boards flashed from its
website. The boards only measure signal. Its app, on a phone or computer, finds the crossings and
runs the race. The app also takes FPVGate, RotorHazard and LapRF timers.

## The short answer

- **It can be done as direct timing, straight to the hardware**, over the network, with SlapRF's
  app not involved. The protocol is mostly documented and simple.
- **We would have to find the crossings ourselves.** No timer we drive needs that today. It is
  the main piece of new work and the main risk.
- **A dropped connection loses passes for good.** The boards don't number passes or keep them.
- **RotorHazard probably comes first.** It is already planned as P2 ([`TODO.md`](../../TODO.md)),
  probably has far more users, and does its own detection. Decide the order before starting
  here.

## Not through its app

Two ways in need SlapRF's app running beside Lapstream. Neither is offered: a club wants one
race program, and SlapRF's app already covers much of what race control does. It is the same
objection as two race programs with RotorHazard ([`rotorhazard.md`](rotorhazard.md)).

**Its LapRF emulator.** The app can pose as a LapRF 8-Way on TCP port 5403
(`internal/laprf/server.go`). Our real LapRF driver was run against a stand-in written from that
source; the app itself was not run. All 8 test passes arrived in both runs, within about 3 ms,
but the rest fits badly:

- Its answers to an RF setup request hold all eight timer slots and no threshold. Our driver
  reads slot 8 and reports slots 1 to 7 as unanswered: about 8.5 s a pilot, over a minute for
  eight.
- With SlapRF's own timing off, the status count stays at 0 while passes are numbered, so every
  pass looks like a restarted timer.
- A descriptor request is answered with a status. Thresholds are on a different scale. Status
  comes at a fixed 10 a second.
- SlapRF drops passes inside its own minimum lap (5 s by default, 1 s at the lowest), so they
  never reach our race log.
- Start and finish only, no splits.

**Its REST and WebSocket API** (port 8090, `/v1/ws/stream`). From reading the source, it appears
to need a session running in the app.

## The hardware

- **Boards:** the Seeed XIAO ESP32-C5 is the one its docs recommend, about $7. An FPVGate built
  on the same board could be reflashed, but would then stop being an FPVGate.
- **Hub and Spokes:** one Hub at start/finish and up to six Spokes for splits, which reach the
  Hub over 2.4 GHz ESP-NOW. We talk only to the Hub.
- **Wired:** a Waveshare P4 board with PoE ($25 to $29) bridges a Hub's USB to Ethernet.
- **Frequencies:** eight timer slots, 5180 to 5917 MHz, or `0` for off. Our 5945 MHz parking
  frequency is out of range; `0` does that job.

## Talking to it

Described in `docs/usb-hub-protocol.md` and `docs/poe-bridge-protocol.md`. The firmware is on
`WIRE_PROTO_VER` 4 where the USB doc still says 3, so check the doc against `firmware/`.

| Connection | How | Notes |
|---|---|---|
| **Wi-Fi Hub** | UDP 5480, on the Hub's own hotspot or a network it joins | Described only in the source: `firmware/slaprf_xiao_c5_wifi/main/wifi_net.h` |
| **PoE bridge** | TCP 5480 carries the Hub's serial stream; UDP 5480 answers `DISCOVER?` | One client. Steadier than Wi-Fi, so the one to recommend for events |
| **USB** | Serial, 115200 | Needs a serial package, which the server doesn't have. DTR and RTS must be off before opening |
| **Bluetooth** | Paired and claimed | Skip |

**Commands** are lines of text: `STATUS?`, `NETCHANNELS` with all eight frequencies, `NETGAINS`
(12 to 68, 64 by default). Replies are a line of JSON after an `@`.

**Signal** arrives as binary records: `0x1E`, a length, then a frame that starts `0xC5` and ends
with an XOR checksum.

- `0x5A`, hello: which timer it is, its label and its sweep rate.
- `0x60`, window: battery, noise floor, and several sweeps of eight signal strengths, each
  sweep with an 8-bit number. Windows overlap, so drop repeats by that number.
- Strength in dBm is −127.5 + 0.5 × the code; code 0 means off.

**The Wi-Fi Hub** sends to one client, which holds its place with `SUB <nonce>`. The place
lapses after 5 s without a refresh, and anyone else is told it is busy. Commands go as
`CMD <seq> <command>`. Each telemetry datagram (`SRW1`) carries a sequence number, the Hub's
clock in µs, and the last three groups of sweeps, so about 60 ms of loss is covered.

## Against the driver interface

The table in [`../design/timing-paths.md`](../design/timing-paths.md), "The driver interface and
the race log", for this device:

| Driver interface | SlapRF |
|---|---|
| A crossing | None. The driver finds it in the signal and hands it over like any other. No number, nothing to ask for again |
| Signal strength | Every timer slot, 100 times a second, in 0.5 dB steps |
| Clock | On Wi-Fi, the Hub's µs clock in each datagram. Over PoE or USB, no clock: only the sweep number, which wraps every 2.56 s, and the time of arrival |
| Frequencies and levels | `NETCHANNELS` and `NETGAINS`. Detection levels are ours, never sent |
| What the device is | Hello and `STATUS?` |

What is different from the LapRF and FPVGate:

- **Lost passes stay lost.** Both of those number their passes, so a missed one can be asked for
  again. Here, any gap longer than the 60 ms above, or a restart of Lapstream mid-race, is a
  hole in the signal. A gap must be shown to the race director, not smoothed over.
- **Detection runs on the laptop**, so a stalled server delays or loses crossings.
- **Fewer samples.** 100 sweeps a second, against about 1000 readings a second for each pilot on
  FPVGate. That is a scan rate, not an accuracy figure.

## Finding the crossings

`timing-paths.md` already gives the shape: a device that sends only signal gets a detector in its
driver, and hands over crossings like any other. SlapRF's app uses either enter and exit levels
or a neural network.

### What a desk test showed

SlapRF publishes [four recordings](https://huggingface.co/datasets/kaack/slaprf-gatecam-benchmarks)
(CC BY 4.0) of signal against a high-speed camera: 32 passes and 28 laps, two runs indoors with
a tiny whoop and two outdoors with a 5-inch. Simple detectors were run over them and each lap
compared with the camera's. The spread (one standard deviation) and the worst lap, in ms:

| Method | Indoor 1 | Indoor 2 | Outdoor 1 | Outdoor 2 | All 28 laps | Worst lap |
|---|---|---|---|---|---|---|
| SlapRF's own times | 37.8 | 25.5 | 29.7 | 39.7 | 32.2 | 54 |
| Strongest sample | 9.2 | 31.9 | 53.7 | 45.4 | 37.6 | 86 |
| Peak after 40 ms smoothing | 15.0 | 19.3 | 46.2 | 38.6 | 30.8 | 75 |
| **Peak after 80 ms smoothing** | 37.9 | 24.1 | 31.9 | 34.5 | **30.5** | **53** |
| Middle of the pass, 3 dB down | 87.4 | 25.0 | 26.8 | 34.5 | 42.4 | 126 |
| Middle of the pass, 6 dB down | 85.3 | 39.2 | 44.3 | 38.7 | 48.0 | 115 |

At 10 dB down the middle of the pass was useless (224 ms). Smoothing is Gaussian, by its standard
deviation.

So on these recordings **a smoothed peak times laps about as well as SlapRF does**, with no
neural network. An enter and exit level counted exactly one pass in 31 of the 32 windows, and two
in the other.

### What it didn't show

- **Missed or false passes.** Each recording is 5 s around a pass SlapRF had already found, and
  the levels were chosen knowing each run's peaks.
- **More than one pilot.** One drone flew at a time, so there was no bleed between channels.
- **Today's sweep rate.** The recordings are at 50 a second, and the outdoor ones went over
  Bluetooth.
- **An exact yardstick.** 8 of the 16 outdoor passes were marked on the video by hand.
- **How it compares with other timers.** There are no matching figures for the LapRF or FPVGate.
- **SlapRF's "2 to 3 ms"** is the average error of the two indoor runs, where early and late laps
  cancel out. The spread is the figure for a single lap.

## Suggested order

If it goes ahead:

1. **Decode and connect:** the binary records, then Wi-Fi (UDP) and the PoE bridge (TCP). Add a
   virtual SlapRF that sends signal, as the virtual LapRF does passes.
2. **The detector,** one per timer slot, in the driver: enter and exit levels, timed at the
   smoothed peak. Test it on made-up signal with bleed, noise and gaps, not only on the
   recordings.
3. **The timer's setup:** a shape in dBm with thresholds and one gain, on the Timing page.
4. **A real board,** through the stages in
   [`../timing-hardware-testing.md`](../timing-hardware-testing.md). Get one early: a single
   board costs little and answers most of the questions below. Several pilots at once is the
   test that decides whether this is worth finishing.
5. **A guide page,** saying what is untested.
6. **Splits from Spokes,** once Lapstream takes more than one timer
   ([`timing-system.md`](timing-system.md), "The jobs, in full").

**Licence.** SlapRF is offered under GPL-3.0 or the Fair Source License 0.9, our choice. Write the
driver from its protocol, not by copying its code.

## Open questions

- Does a simple detector hold up with several pilots in the air, with bleed, and with digital
  video as well as analogue?
- How many passes are missed or false, against a LapRF or FPVGate at the same gate?
- How much does a Wi-Fi Hub lose at an event, with a crowd's phones on 2.4 GHz?
- How well can a crossing be timed over PoE or USB, with no clock in the stream?
- How stable is the protocol? The Wi-Fi format isn't documented, so it can change unannounced.
- Would SlapRF's author number and keep recent signal on the Hub, or document the Wi-Fi format?
  Either would remove a large part of the risk ([`../connecting-a-timer.md`](../connecting-a-timer.md),
  "What makes a timer easy to drive").
