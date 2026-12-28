# LED gates, other lights and reusable tracks

Gates with LED strips on them, and other lights round the course, could follow the race: one colour
while pilots get ready, another at the start, the leader's colour as the race goes on. This
doc gathers the ideas and the reasons for them. It covers tracks too, because the more interesting
effects depend on where the gates stand. **What has been decided, and the order it is being built in, is in
[`../design/track-page.md`](../design/track-page.md), which wins where the two differ.**

The lights run on [WLED](https://kno.wled.ge/), open-source software for LED controllers that takes
commands over the network and is used almost everywhere. Lights running anything else are
[left out for now](#lights-that-dont-run-wled).

## Terms

Working names for this doc. A name users will see goes in the
[glossary](../../guide/reference/glossary.md) first.

| Term | Meaning |
|---|---|
| **Light** | Anything with LEDs and a WLED controller: a gate, a flag, a tunnel, a launch stand, a strip along the floor. |
| **LED gate** | A light that is a gate. |
| **Kind** | What a light is on: a gate, a flag, a launch stand and so on. It follows from where the light is, so nobody sets it separately. |
| **Look** | What the lights do at each moment of a race: colours, effects and speeds, saved under a name. |
| **Course list** | The gates and other obstacles of a track, in the order they are flown. |
| **Placement** | Which light stands at which place in the course list. |

## What Lapstream already has

- **The race's state.** The server announces every change of it (staging, arming, racing, finished),
  and the commentary and the recorder already listen. Lights would be one more listener, so they
  would work with any source of timing.
- **Who is first on track** at each timing point, split timers included
  (`derived.positionByPilot`, [`../normalized-schema.md`](../normalized-schema.md)).
- **Each channel's LED colour** (`ledHex` in `server/services/channelColor.js`), beside the softer one
  the overlays draw.
- **A track map** for each event: a line and its timing points. It has no gates.

## Four parts, kept apart

| Part | Kept as | Holds |
|---|---|---|
| **Track** | Saved and reused; an event takes a copy, as it does of a format template | The line, the timing points and the course list. Any of them can be left out |
| **Lights** | One shared list, as pilots and teams are | The lights a club owns, and how to reach each one's controller |
| **Look** | Saved by name; an event picks one | What plays at each moment, and whether the gates play together or in order round the course |
| **Placement** | Set on the day | Which light stands where |

- **A look never names a light.** It says "sweep round the course", not "gate 7, then gate 8", so any
  look works on any track with any number of gates, and swapping a gate doesn't touch it. It could say
  something different for each kind ([below](#lights-that-arent-gates)).
- **Placement is optional.** Without it, all the gates play together. Lights off the course only
  need to say what they are on, such as the launch stands.
- **Why save tracks:** some clubs fly the same few layouts again and again. Today a track belongs to
  one event, and the only way to reuse it is to duplicate the event.
- **Why several looks:** people have their own preferences, and one event may want something
  different from the next.

## The course list

A row of the gates and obstacles in the order a pilot meets them, much like the Timing page's strip of
timers:

    Start/finish (timer) > Gate 2 > Flag > Gate 4 (timing point 1) > Tunnel > Gate 6 > back to the start

- **It needs no map.** Sweeps and following the leader only need the order and where the timers are,
  so someone who never traces a track can still have them.
- **An entry can be marked as a timing point**, which says a split timer can stand there. It is the
  same timing point the track map has, not a second one. The timer itself is still chosen on the Timing
  page, and fills the points in order: naming timers on the track was turned down for the track map, as
  the course is often drawn before anyone knows which timers will turn up
  ([`../design/split-timing.md`](../design/split-timing.md), 9).
- **A timing point between two gates** is an entry of its own.
- **A gate flown twice in a lap** is in the list twice, with the same light. It shows whichever pass was
  latest.
- **Stacked gates** are an entry for each level, wherever in the lap each is flown.
- **Orientation belongs to the gate, direction flown to the entry.** A gate faces one way, but a lap can
  go through it one way and later come back the other.
- **Filling in the lights could be quick:** Lapstream flashes one light at a time and you click where it
  is in the list. Swapping a gate changes the light on its entry.

## Effects

From the simplest to the most involved:

1. **All gates together** for each moment: staging, start, racing, finish. Needs no track.
2. **Effects within a gate**, such as a rainbow or a chase round its own LEDs. WLED plays these by
   itself once told which.
3. **Effects round the course**, such as a sweep from gate to gate. Needs placement.
4. **Following the leader** (next). Needs placement, and gets more detailed with each timer.

An effect can use two colours, such as a fade from one to the other, or a chase with a second colour
behind it. With black as the second, the light goes off in between.

### Following the leader

Each gate holds the colour of the last leader to come through, so the leader leaves a trail of their
colour round the course. When the lead changes, the gates turn the new leader's colour from the next
timer on. Only the pilot furthest on changes a gate; a lapped pilot doesn't.

- **A colour that stays, rather than a flash.** A timer reports a pass just after it happens: a LapRF
  took 0.05 to 2.5 seconds at walking pace, and takes less at racing speed. A flash would often come
  after the drone had gone.
- **Gates without a timer join in** when the leader reaches the next timer: every gate since the last
  one turns their colour. That is known, not estimated, as they have flown that stretch. Lighting an
  untimed gate as the drone passes it would be an estimate.
- **A timer needn't be at a gate.** A timing point can already be anywhere on the line, between two
  gates included. Nothing here depends on it: a pass there still turns every gate since the last timer.
- **With one timer** the whole course changes once a lap. Two split timers make it three stretches.
- **A missed pass** at a split timer gives second place the colour until the leader reaches the next
  timer.
- **Not in time trials.** Pilots start when they choose, so the first on track isn't who is winning.
  A new fastest lap might be the moment to light instead.
- **Small halls may only suit one timer.** With gates close together and the course crossing itself, a
  split timer could pick up drones flying past as well as through. Not tried.
- **Split timing hasn't been tried on real timers yet** ([`../design/split-timing.md`](../design/split-timing.md)).

## Lights that aren't gates

Clubs add all sorts, and each kind has its own job:

| Kind | What it could do |
|---|---|
| **Flags** | The same as the gates. |
| **Strips along the floor** | Show the direction of travel. The strip's own moving effect does that, so the race might only change its colour, or leave it alone. |
| **Launch stands** | Each shows its pilot's channel colour, so pilots know where to put their drone, then follows the start. Each has to be matched to a seat. |
| **Start lights** | A set in front of the launch stands, as traffic lights: get ready, then go. |
| **Tunnels and other unusual obstacles** | Something of their own, as they can have many strips on one controller. |

- **Start lights mustn't replace the tone, or give it away.** The tone starts the race. A light told
  over Wi-Fi comes on slightly after it, by an amount that varies, and with "starting on the tone in
  less than five" the lights can't count down to a moment the pilots aren't meant to know.
- **A complex obstacle may be better set up in WLED.** One tunnel's effect, made once as a preset on
  its own controller, isn't the chore that 20 gates' presets would be. Lapstream would only say which
  preset plays when. That is an exception kept with the light, so looks still name no light.
- **A kind the look says nothing about** needs a rule: play what the gates play, or be left alone.

## Lights that don't run WLED

Left out for now. Some clubs' gates run software written for them, and each would need work of its own.
If the race's state and laps are ever sent out for outside hardware
([`../../TODO.md`](../../TODO.md), "Race events out"), such lights could follow the race by themselves.

## The LED gates themselves

- **Looks are chosen in Lapstream**, and each message carries its colour, effect and speed. Making
  them as presets in WLED was considered: every gate would need the same presets put on it, and again
  after each change, which is too fiddly with 20 gates.
- **A gate needs setting up once**, away from the event: the venue's Wi-Fi, and its LED type and count,
  in WLED. Lapstream leaves the count alone, so gates of different sizes can be mixed.
- **A network scan finds them.** Typing in 20 addresses is as fiddly as the presets.
- **Each is known by its hardware ID, not its address**, which the router can change. WLED reports it.
- **"Flash this one"** shows which gate is which.
- **Swapping one mid-event:** power up the spare, scan, flash it to check, add it. It is sent what the
  others are showing. If placement is in use, it also takes over the old gate's place.
- **Lights never hold up a race.** Messages are sent without waiting, and a gate that doesn't answer is
  shown as not answering, on the Dashboard as well.

## A track with gates on it

- **Keep the quick trace.** A track is a couple of dozen clicks over the layout image, and setup speed
  matters. Gates would be optional: click the line to add one, facing along it at a standard size.
- **Gates get stacked**, two or three high, and a lap can go through each level at a different point.
  Seen from above they are one spot, so a gate needs a level as well as a place.
- **Two modes for the designer, Simple and 3D.** Simple is the trace as it is now, for anyone who wants
  to be done in a couple of minutes. 3D is for those who enjoy building the course: gates with real
  sizes, heights and angles, to turn round and perhaps fly through.
  - *One track, two ways of seeing it.* The gates in both are the course list's, so starting in Simple
    and going on in 3D loses nothing. A gate moved in Simple keeps the height and angle it was given in 3D.
  - *The laptop only pays for 3D while it is open.* The 3D library would load with that mode, and
    building a course is mostly done before race day. The overlay stays as light as it is now.
  - *3D needs a real size.* The trace has none, so one distance would have to be given.
  - *It is the largest piece here,* and nothing about the lights waits for it. A view for learning the
    track (below) is smaller, and could come before a 3D mode for building one.
- **The overlay could look more solid too:** the map at a tilt with the gates standing up, drawn once,
  with only the pilots' markers moving. That should cost the laptop about what the map does now (not
  measured).
- **Parked: the 3D view in breaks on the stream,** as one of a set of screens that take turns when nothing
  is being raced: the course flown round slowly, then the standings, the fastest laps, who is next. It
  could be drawn live, as no race is running, or saved as a short video for OBS to loop, which costs the
  laptop least. A 3D scene on air during a race would be redrawn constantly beside OBS.

### Learning the track

Pilots who arrive at a race and have never seen the course find a 3D view of it useful for learning it.
That may be the best reason to have one, and it changes who it is for: everyone flying, not only
whoever draws the course.

- **Looking is separate from building.** Pilots need to turn the course round and fly a lap of it, and
  nothing else. A course drawn in Simple could be shown this way too, with standard gates.
- **On the pilot's own phone,** ideally, so the work of drawing it isn't the race laptop's.
- **Over the pilot's own mobile data.** Most pilots at an event aren't given the organisers' network, so it
  can't be a page the race laptop serves. A link with the track inside it would do
  ([`sharing.md`](sharing.md)), and can go out before the day too.
- **Readable by day and by night.** Glowing gates on black suit a dark hall, and can hardly be seen on a
  phone in sunlight. Outdoors it needs dark gates on a light ground.
- **It has to say how each gate is flown:** which way through, over, under or down into it. A course
  that shows this wrongly is worse than none.

## Sharing

Tracks and looks would each save to a file, to send to another club or keep (other ways to share are in
[`sharing.md`](sharing.md)). The lights and the
placement would stay behind, as they are one club's controllers and their addresses. So a file from
someone else opens as a course with no lights on it yet, and never sends anything to a stranger's
addresses.

## Open questions

- Which effects do pilots and spectators like most on real LED gates, and what do they miss?
- Which kinds of light are worth supporting first, after gates?
- Is a sweep from gate to gate smooth enough over Wi-Fi? Each gate gets its own message, and they won't
  all arrive evenly. Try it on real gates before designing around it.
- Does an event pick the look, or does the track carry one with it?
- If an event takes a copy of a saved track, how does a correction made on the day get back to the
  saved one?
- If a track has both a map and a course list, does every gate have to be on the map?
- Do people want ready-made looks to start from, including a calm one with no flashing?
- Would this be built on the race events for outside hardware
  ([`../../TODO.md`](../../TODO.md), "Race events out"), or beside them?
