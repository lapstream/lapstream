# LED gates and other lights: what isn't built

Lights that follow the race are built: finding them, saved looks, matching them to gates and following the
leader, along with saved tracks, the 3D view and the pilots' link. How those work is in
[`../design/track-page.md`](../design/track-page.md). This doc keeps the ideas not taken up yet.

The lights run on [WLED](https://kno.wled.ge/), open-source software for LED controllers that takes commands over
the network and is used almost everywhere.

## Effects round the course

A sweep from gate to gate in flying order, where today every gate plays a moment's effect together. It needs the
lights matched to their gates, which is built. It waits for a try with around twenty real lights, as each gets a
message of its own over Wi-Fi and they won't all arrive evenly.

## In time trials

There is no leader to follow, as pilots start when they choose and the first on track isn't who is winning. A new
fastest lap might be the moment to light instead.

## Lights that aren't gates

A light is told only where it is: a gate, the launch stands, along the floor, or not in use. All of them play the
look's effect. Clubs add all sorts, and each kind could have a job of its own:

| Kind | What it could do |
|---|---|
| **Strips along the floor** | Show the direction of travel. The strip's own moving effect does that, so the race might only change its colour, or leave it alone. |
| **Launch stands** | Each shows its pilot's channel colour, so pilots know where to put their drone, then follows the start. Each has to be matched to a seat. |
| **Start lights** | A set in front of the launch stands, as traffic lights: get ready, then go. |
| **Tunnels and other unusual obstacles** | Something of their own, as they can have many strips on one controller. |

- **Start lights mustn't replace the tone, or give it away.** The tone starts the race. A light told over Wi-Fi
  comes on slightly after it, by an amount that varies, and with "starting on the tone in less than five" the
  lights can't count down to a moment the pilots aren't meant to know.
- **A complex obstacle may be better set up in WLED.** One tunnel's effect, made once as a preset on its own
  controller, isn't the chore that twenty gates' presets would be. Lapstream would only say which preset plays when.
  That is an exception kept with the light, so looks still name no light.
- **A kind the look says nothing about** needs a rule: play what the gates play, or be left alone.

## Lights that don't run WLED

Left out for now. Some clubs' gates run software written for them, and each would need work of its own. If the
race's state and laps are ever sent out for outside hardware ([`../../TODO.md`](../../TODO.md), "Race events out"),
such lights could follow the race by themselves.

## The course on the stream

- **The track map could look more solid:** at a tilt with the gates standing up, drawn once, with only the pilots'
  markers moving. That should cost the laptop about what the map does now (not measured).
- **Parked: the 3D view in breaks,** as one of a set of screens that take turns when nothing is being raced: the
  course flown round slowly, then the standings, the fastest laps, who is next. It could be drawn live, as no race is
  running, or saved as a short video for OBS to loop, which costs the laptop least.

## Sharing with other clubs

Tracks and looks would each save to a file, to send to another club or keep (other ways to share are in
[`sharing.md`](sharing.md)). The lights and which gate each is on would stay behind, as they are one club's
controllers and their addresses. So a file from someone else opens as a course with no lights on it yet, and
never sends anything to a stranger's addresses.

## Open questions

- Which effects do pilots and spectators like most on real LED gates, and what do they miss?
- Which kinds of light are worth supporting first, after gates?
- Small halls may only suit one timer: with gates close together and the course crossing itself, a split timer could
  pick up drones flying past as well as through. Not tried.
