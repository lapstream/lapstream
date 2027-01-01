# The Track page: the course, its lights, and showing it to pilots

One page for a course: drawing it, saying what the LED lights on it do at an event, and giving
pilots a way to learn it. Settled on a clickable mock-up. The reasons for LED lights, and the ideas
not taken up yet, are in [`../ideas/led-gates.md`](../ideas/led-gates.md). What is built is in "The
order to build it in".

## Decided

### The page

1. **Track is a page of its own,** between Format and Timing: the course is drawn, then timers go on its
   timing points. It isn't on Race control, which is for managing the racing, nor on Broadcast, which
   is about the OBS streams.
   - *It opens any track,* to look round or to change: the active event's at `/track`, another event's at
     `/track?event=<id>`, as a track is often chosen before its event is active, and one by itself at `/track?track=<id>`.
     Another event's says that the overlays aren't showing it. A page for looking only was turned down: it would be this one
     with the buttons taken off, and somebody who wants to draw a new track from an old one starts by looking at the old one.
2. **The track's heading is outside the panel, and the tabs head the panel.** The heading has the name,
   the facts about the track, and what is done to it as a whole (saving, sharing). The tabs,
   Layout and Lights, switch the map and the side column under them and share their row with nothing. A track opened by
   itself has no tabs, as lights belong to an event.
   - *It fits a laptop's screen* without scrolling the page: the map runs to the panel's edges with no
     border, and only the side column scrolls.
   - *The buttons that change the view* (2D, 3D and Preview, Undo, the camera, day and night) sit over the map.
3. **Designing the track and setting up its lights are kept apart.** The course is only edited on Layout.
   Which light is on which gate is only chosen on Lights. Layout shows an LED icon on a gate that has a
   light, for looking at.

### Layout

4. **The side column is the course in flying order,** an accordion with one obstacle open at a time.
   - *Up and down arrows* on each closed row change the order.
   - *One Add button* holds every kind of obstacle, as there will be more: a gate, two or three stacked, a
     flag, a tunnel, a dive gate. The line is then clicked where it goes.
   - *A control point is a place the line goes through with nothing there,* and is in the list with the rest: it is part of
     how the lap is flown, and has a height to set. One thing shapes the line, both sideways and up and down, and not a
     bend for the one and a height for the other. It has no number, as the numbers count what pilots fly through.
   - *Add puts one thing down* and opens it to be set, as most changes to a track are one thing. *Keep adding* is a tick
     beside it, for drawing a whole lap, and lasts until Done or Escape. A click on the line puts the thing there, on a
     control point puts it in that one's place, and anywhere else adds it to the end of the lap.
   - *A control point can go on an obstacle,* as going over a gate starts above it. It goes in just before that obstacle.
     Off the line it goes after what is open in the list, as it is there to shape that part of the lap, and the end of a
     long lap is many presses of an arrow away.
   - *A new obstacle turns to face the lap,* and goes on turning as the course is drawn round it, until someone
     turns it by hand.
   - *The starting grid is where the drones take off,* and has a row of its own above the lap, as it is flown from once and is
     no part of any lap. A track has one at most. It is drawn as four launch stands however many pilots race, with an arrow
     the way the drones face, and turns to face the way the lap starts until someone turns it. Which way it faces is for
     pilots to see, and doesn't change the line.
   - *The layout image can be faded until it is gone,* as an almost finished course is easier to judge without it.
   - *The start stays where it is.* The arrows never move it, and removing the gate there leaves a control point, as
     every sector is measured from it.
5. **One course, seen two ways.** 2D is the plan from above; 3D is the same course to turn round. A
   gate moved in one has moved in the other. The 3D library loads with the first 3D view, so a page that
   never shows one goes without.
   - *The page opens in 3D,* as it shows a track at its best. A track with no real size, which 3D has to ask for, or
     with nothing drawn opens in 2D, and so does every track in a browser that can't do 3D.
   - *A press on something moves it, and on the ground turns the view.* The camera also has three places to go
     back to: Corner, Side and Above.
   - *2D zooms and moves too:* scrolling or pinching zooms to the pointer, as in 3D, and dragging empty ground moves the map.
     The marks grow with it and the line and the numbers don't, so a crowded corner opens out. What is selected stays so
     through a drag, and only a click on empty ground lets go of it.
   - *It draws only when something changes,* so a 3D view left open costs a laptop nothing.
   - *It has a day mode,* for a screen out of doors. Neither that nor the view is saved.
6. **An obstacle and a pass through it are two things.** A gate stands in one place, faces one way
   (Orientation), and is one, two or three high. Each pass through it is an entry in the course, with its level
   and which way it is flown, so a lap can go through a gate one way and come back through it the other.
   - *A gate is described by its entry and its exit,* as a course is taught on a track walk: a reverse entry on the left, a
     split-S entry, a reverse exit, a reverse split-S exit over the top. A tight group of gates is a list of them. Control points alone could make all of these, but took two of them and some care at each gate. They are
     still there for anything else.
   - *Both are automatic until someone sets one,* and say what the lap needs there. Setting one says which side the pilot
     comes from or goes to, and so which way the gate is flown.
   - *Left and right are the pilot's.* A reverse entry on the left passes the gate's left side, as they see it when they
     arrive, and turns right to come back through it. A reverse exit on the left turns left out of the gate.
   - *One gate of a stack and then the other, back the other way, is a half loop* up or down in front of them.
   - *A dive gate is an obstacle of its own,* as its opening is flat or sloped and up on legs: dropped down through, or for a
     reverse dive flown up out of. It is one gate of the lap, and its exit is part of it, not a second obstacle to line up
     with the first. The side it is left through, or entered by flown up, is any or a certain one. Sloped, that starts as the
     one straight on under the high side, as it nearly always is.
   - *Which side that is, is a place on the gate,* and the page's words for it, "On your left", go by where the lap comes
     from. Kept as the words, it would be another side of the gate once something before it was moved.
   - *Left back the way the lap came, the line crosses over the top first* and turns, as it has to fly under the edge it came
     over.
   - *Which way through comes from the lap:* from the side of what is before it to the side of what is next. A gate that kept
     the way it was first put down had the line go through it, turn, and come back through it once a control point was put on
     its far side, which nobody could fly. Where the lap leaves it open, as in a hairpin, its entry says.
   - *The line never goes back through the gate it has just flown.* Where what is next is behind the gate, it goes round
     the outside, or over the top if its exit says so.
   - *A flag is kept on the pilot's right or left.* Its angle takes no part in it: a side worked out from the angle
     turned the line about when the flag was turned a little. Which way a flag in the lap leans is worked out from the line.
   - *A loop round a flag is a tick,* as nothing about where the flag stands says so: a pilot takes the shortest way
     unless they are told to go round. Ticked, the line goes round once and on until it can leave for what is next, and
     never once more than that. It is called a loop as it is often less than a whole turn: each end of a Dutch 8 is
     about three quarters, and "all the way round" had someone untick it there. Beside a gate it winds in to the gate. Where that is more than a whole turn it starts near
     the flag's top and comes down, so that it is above the gates it goes over before it comes back through them.
   - *How far from a flag the line goes is a slider.* Until it is moved, the line keeps out of the way of what is next
     to the flag.
   - *An obstacle can have no pass at all.* It stands on the track, listed under the lap as "Not part of the lap", and the
     line takes no notice of it: a flag that marks the way, say. It can still have a light. Put back into the lap, it
     goes in where the line runs nearest to it.
7. **A track drawn before there were obstacles still works as it is.** Its points become control points, its layout image stays under
   the map, and its timing points keep their ids, so the timers and the sector records there are
   unchanged ([`split-timing.md`](split-timing.md), 9 and 11).
   - *An obstacle can hold a timing point,* "A split timer can stand here", which moves with it. One
     between two gates is still placed on the line by itself.
   - *Moving a gate races have been timed at* asks whether the timer has moved too, as dragging its
     timing point does now.
8. **The line is worked out from the course in one place,** `server/shared/trackLine.mjs`, which the server and the
   Track page both use, so the line drawn on is the line on air. The overlay is sent the line's points and knows
   nothing of gates.
   - *It is as smooth as a drone flies:* straight through the middle of each gate, and bending one way only between two that
     stand round a curve, with no bulge at a gate or wobble on a straight. A control point is gone through on the way from
     the place before it to the one after.
   - *A timing point is sent as how far round the lap it is,* and not as a spot on the map. A lap can go through one
     gate twice, and a spot there is on the line in two places.
9. **Sizes are in metres once the track has a real size.** A track drawn in 2D has none, only a shape, so
   its gates are drawn at a set share of the map. 3D asks how wide the plan is before it opens; 2D never
   needs it.
   - *It asks how big a gate is too,* as an indoor course's are half the size of an outdoor one's, and heights
     are worked out from it. A common size is suggested.
   - *The size never changes the line.* 2D and the overlay draw it as they did before there was one. The 3D
     view's line is the same one with heights.
   - *Heights come from the gates and the control points.* The line goes through the middle of each opening and changes
     height evenly from one to the next. A control point has a height only once someone sets it, and a flag never
     has one. A gate off the ground has a height of its
     own, and so do a tunnel and a flag. It is set in 2D as well as 3D, as someone who never opens 3D didn't find it there.
   - *Heights go in steps of half a metre,* or a tenth where gates are under a metre: finer than anyone measures a track to.
   - *What a raised obstacle is on is legs, something solid or cables from above,* and no more than that. A lorry, a roof or a
     stack of pallets is a plain block, as the page is for the course and not for building the place round it.
   - *A flag has a height to choose,* as clubs have flags of several sizes, and one that grew by itself would show pilots
     a flag that isn't there. A new flag is as tall as the last one, and one nobody has given a height is
     the size on the list nearest to twice a gate. It is how the flag looks, and doesn't change the height of the line.

### All tracks

10. **Every track is on a page of its own, All tracks,** at `/track/all`, to find one, open it or use it at an event. A
    club has a hundred before long. It was a window of names first, which can't be searched. Track's menu in the navigation
    leads to it ([`dashboard-and-navigation.md`](dashboard-and-navigation.md)).
    - *Every track is a picture in one grid,* as a track is known by its shape, with the chosen one large beside it, and
      the events that flew it. They aren't grouped by month: most months had one or two, and the rows were left mostly empty.
    - *The events that flew it are there to read,* and lead nowhere.
    - *A track was last flown on the day its event's last race finished.* An event has no date of its own. It goes by the
      finish, as the start can come from another timing system's clock, and a race marked Not a race doesn't count.
    - *The event's own track leads the list,* as it may not have been flown yet.
    - *The event it is for is in the address* (`?event=<id>`), as a track is often chosen before its event is active.
    - *An event with no track opens on it,* to choose one or draw a new one. With no tracks at all an empty map opens.
    - *The lines are worked out one at a time, and kept until their track changes.* A hundred take a third of a second, and the
      same server times the race (`server/services/trackLibrary.js`).

### Lights

11. **A look says what plays at each moment of a race,** and is saved by name: between races, getting ready,
    the countdown, the start, racing and the finish. It never names a light, so any look works on any
    track.
    - *Each moment has* an effect, one or two colours and a speed. Whether the gates do it all together or one
      after another in flying order waits for real lights ("Not decided").
    - *Choosing a moment shows it* on the course beside it, and one is always open, as the course always shows
      one.
    - *Show on your lights has the real ones follow the page,* for as long as it is on: the moment that is open, each change
      as it is made, and a sample race with its leader's colours. Trying one moment for a few seconds wasn't enough to set
      colours up by, as they look different on an LED than on a screen.
    - *It is off until someone asks,* each time the page is opened, as the lights are out on the course with people round
      them. It ends when the page is left, and it is refused while a race is on, from when its
      start is armed. That takes the lights back for good. A race that is only staged doesn't, as race control stages the
      next one by itself, so one is waiting nearly all day.
    - *A sample race plays them all in turn,* with four drones flying it from the starting grid, so that the lights can be
      seen to follow the leader. Without a grid they take off behind the start. The open moment folds away meanwhile and the
      mark goes down the list with the race: settings left open under another moment's lights would be changed by mistake.
      Choosing a moment stops the race and opens it.
    - *Each event has its own copy of a look,* and only the active event's plays.
    - *The moments follow the race's own state,* which every timing source gives, so the lights work with any of
      them. They follow and never lead: the start shows once the race has started, so no pilot can go on the
      lights before the tone. It is held for 2 seconds and the finish for 15.
    - *Blink stops at about two flashes a second.* Three or more can set off a seizure in someone with
      photosensitive epilepsy, and WLED itself goes on to twelve. One of the looks to start from never flashes.
12. **When a pilot leads,** the gates turn the leader's channel colour as they go round, or all at once each
    lap, or never. In time trials there is no leader, so it isn't used. The choice is part of the look.
    - *Only what a timer has seen counts, and nothing is estimated.* When the leader passes a timer, every gate since the
      last one turns at once, so with one timer the whole course does, once a lap, and each split timer makes it finer.
    - *A gate keeps its colour until another leader comes through it,* so after a change at the front the two
      colours show how far round the new leader is.
    - *It is a steady colour, during Racing only,* and only on lights on the course. Those not matched to a gate
      keep to Racing's own effect. "Each lap" lasts 3 seconds and needs no matching.
13. **"Where it is" is all a light needs to be told:** a gate, the launch stands, along the floor, or not in
    use. What kind of light it is follows from that, so nobody sets it.
    - *The lights are the club's,* one list for every event, each known by its hardware address. The router can give
      a light another network address, and the next search finds it there.
    - *A search is only made when asked for:* it tries every address beside the computer's own, on private networks
      only. One light can be asked for by its address instead.
    - *How bright a light is, and how many LEDs it has,* are set in WLED and never touched. A gate on a battery may
      have been turned down to last the day.
    - *One not in use is left alone,* once it has been turned off.
    - *Each light is sent one message at a time, and always the latest.* A controller asked too much at once stops
      answering. Every message says how far through the effect it should be, so one that joins late is in step.
    - *Each is asked every 5 seconds how it is,* so one that was off or has restarted is told again, and the
      Dashboard can say when one doesn't answer.
14. **Lights are matched by flashing them** one at a time and clicking the gate that flashes. One that stops
    answering is named, with a way to swap in a spare, which takes over its place.
    - *Which gate a light is on belongs to the event,* as the lights
      are put out afresh at each. Copying an event copies it, and the track doesn't have it (18).
    - *A light goes on an opening, and an opening has one light,* so each level of a stacked gate can have its own, and
      so can the top of a dive gate and the side it has to be left through. Many are wired to one controller, so in the picture
      a side with no light of its own shows what the top does.
      A light whose gate has gone from the course counts as not matched.
    - *Only one flashes at a time.* The page keeps it flashing, so it stops by itself if the page is closed.
    - *Once any light is matched,* the picture lights only the gates that have one.
15. **The lights' settings are three sections, one open at a time,** with all three headings always in view:
    What the lights do, When a pilot leads, and Your lights.
    - *The course beside them is always in 3D and at night,* as the lights are what it is there to show, from the same
      place and to the same scale as on Layout. Each strip is one unbroken light, with a faint reflection on the ground,
      and only its thickness has a least size, to show on a wide field. It keeps moving, so it draws less often on a computer that is
      slow at it, and holds still for someone who has asked their computer for less movement.

### Showing the course to pilots

16. **Pilots see it on their own phone, over their own mobile data.** Most aren't given the organisers'
    network, so it can't be a page the race laptop serves.
    - *The whole track is inside the link,* and a page on the website draws it: no tracks are stored, and there is no
      sign-in. It is after the `?`, so GitHub, which hosts the website, is sent it when the link is opened. It was after
      the `#`, which a browser never sends, but Discord drops that part from the link in its preview, which then opened a
      page with no track. A track too long for an address still goes there, and links made that way still open.
    - *A QR code* holds the same link, compressed. How big a track fits is in
      [`../ideas/sharing.md`](../ideas/sharing.md). For one too big, the link is offered without a code.
    - *A link shows the track as it was when it was made,* so it is shared again after a change.
    - *The page is the app's own,* `frontend/viewer/`, which the website takes from the release as it does the user
      guide. The app has it too, at `/pilot-view`, so an organiser can look at it first with no internet.
    - *The layout image and the timing points are left out:* the image wouldn't fit, and a pilot needs neither.
    - *What is packed has a version,* its first character. Links are printed and kept, so a page goes on
      reading every version there has been, and one that is given a newer link says that it is out of date.
    - *Anyone can write a link,* so everything in one is checked, and its names are only ever shown as text.
    - *It needs the track's real size,* and asks for it as 3D does.
17. **They can fly a lap of it,** stop at each obstacle to read how it is flown, or look at the whole course. It
    has a day mode, as glowing gates on black can't be seen in sunlight.
    - *It opens on the whole course,* so a pilot sees where the lap goes first, and by day or night as their phone
      is set.
    - *It is flown slowly, at one of three speeds,* all far slower than a race, as it is for learning the way round.
    - *A stop is a few gate widths before its obstacle,* which is in its own colour, on the line a pilot flies in on.
      It faces the obstacle, not along the line, which on a tight turn can lead right out of sight of it. Where the
      line goes over a gate to come back through it, the stop is nearer, or it would be right above it.

### Tracks and events

18. **A track stands by itself, and an event uses one of them.** Each has a name, and any number of events can use it.
    Each event had a copy of its own before, which then had to say whether it was still the same as the track it came from,
    and to be saved back to it, and a track drawn for an event was no track anywhere else until somebody saved it by name.
    - *A changed track saved as another is a separate track,* with nothing to join the two. Versions of one track were
      turned down: somebody who starts from an old track is often making a new one.
    - *The layout image and the timing points are part of a track.* Without its image, one couldn't be put right over the plan
      it was drawn on. Lights aren't: they are one club's hardware (13).
    - *An event changes track freely until it has raced,* and after that is asked first. The races it has run stay with the
      track they were flown on, so that track still lists the event.
    - *A timing point the event's races have been timed at,* that the other track has in another place, counts as a new
      place, so its sectors start new records ([`split-timing.md`](split-timing.md), 11). The question says so.
      Asking whether the timer has moved, as a drag does, would be a question for each of them at once. It is the track's point
      that is new, so another event still racing on that track starts new records there too. That takes two events racing by
      turns on tracks drawn one from the other.
    - *One that an event uses or has flown can't be deleted,* as it is that event's record of what was flown.

19. **Nothing is saved until somebody saves it.** The page saved by itself a moment after each change, which was safe while the
    track was one event's own copy. Now that a change shows at every event that used the track, it is asked for. The overlays
    change on a save too, and no longer while somebody is still drawing.
    - *Save asks the same thing of every track:* **Save**, over the track, or **Save as**, a separate one, with the name filled
      in ("Hall eight (2)").
    - *One that has been raced on says so,* with how many events would show the changed track too, and Save as is the button
      that stands out. Overwriting is still allowed: a gate drawn a metre out is put right for every event at once.
    - *Where the active event uses it,* Save as has a tick box to change the event to the new track. It starts unticked, as an
      event's track is never changed unless somebody asks for that. An event being got ready for later is asked about too when the
      track was opened as its track.
    - *Leaving with changes asks as well,* with the same question and a way to leave without saving. Layout and Lights are one
      page, so going between them doesn't.
    - *Undo goes back past a save,* which then has changes to save again.
    - *A new track needs only a name.* One drawn for an event is then the one it uses.

## Not decided

- **How smooth "one after another" is on real lights.** Each light gets a message of its own over Wi-Fi, and
  they won't all arrive evenly. To be tried on real gates before that part is built.
- **Whether the pilots' view shows the gates in the look's colours** or in plain ones, at night.

Parked: the course in 3D as one of a set of screens for breaks in the stream.

## The order to build it in

Each step works by itself, and nothing on the page is there before it does something.

1. The Track page, with the map editor moved to it from the Events page, unchanged. Built.
2. The course: obstacles, passes and control points in 2D, the side column, and the line worked out from them (4, 6,
   7, 8), in the page's settled layout (2). Built.
3. Tracks that stand by themselves, and All tracks (10, 18, 19). Built.
4. The 3D view of the course, and editing in it (5, 9). Built.
5. Sharing it with pilots: the link, the code and the website's page (16, 17). Built. The website's page goes live with
   the first release that has it.
6. Lights: finding them, flashing them, and looks with every gate together (11, 13, 15). No course needed. Built.
7. Matching lights to gates, and following the leader (12, 14). Built.
8. Effects in flying order (11), once they have been tried on real lights.

Two real lights have followed the page and a race, one of them unplugged and back during it. Twenty at once are
still to be tried, and step 8 waits for that.
