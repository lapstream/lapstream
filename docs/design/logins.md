# Logins

Agreed and built, the flag buttons' route included. What waits for
button hardware is in [`TODO.md`](../../TODO.md) under Judging ("Flag buttons: the hardware
and what's left"). Working with logins day to day is in [`dev-notes.md`](../dev-notes.md),
"Signing in".

Without logins, anyone who could reach the server could change anything, and any judge could
see the head judge's queue. Logins limit what the server will do according to who is asking.
The overlays stay open, so OBS and spectators need nothing.

## Levels

| Level | Who | Pages |
|---|---|---|
| Open | OBS, spectators, anyone who can reach the server | The overlays |
| Judge | Judges, and flag buttons | Judge Panel (Judging's tab opens it) |
| Head judge | The head judge | Judging's queue, and the Judge Panel for a one-judge event |
| Admin | The organiser, the race director | Every page |

Each level can do everything the levels above it in the table can. So an admin can stand in for
the head judge, and a head judge can flag from the Judge Panel.

"Open" means open to anyone on the network the server is on. At an event that is everyone on
the event's Wi-Fi. If the server is ever reachable from the internet, the overlays are too.

## Signing in

- **One password per level, not one per person.** The admin sets the head judge and judge
  passwords. Judges all share theirs.
- **Your sign-in sits in the page header,** as a menu under your name, kept small so the
  status readings stay on one line. It says your level and signs you out. The admin's also
  opens a Passwords dialog for setting the head judge and judge passwords and changing the
  admin's own. There is no nav page for this: it's set once per event, and the Timing page is
  for the timing source.
- **Signing in asks for a name and a password.** The password decides the level, so no two
  levels may have the same password.
- **The session is the identity, not the name.** Each sign-in is its own session. A judge's
  "own" flags are the ones raised from their session, and the duplicate-flag window is per
  session. The name is a label for people to read, on a flag or a decision. Nothing relies on
  it being unique.
  - So a judge who signs out, or signs in again on another device, no longer sees their
    earlier flags and can't withdraw them. That's acceptable: a flag is about a moment in one
    race.
- **A session is a random token.** A browser carries it as a cookie; a device sends it in an
  `Authorization: Bearer` header. Sessions are stored in the database, so restarting the
  server or the app signs nobody out. Changing a level's password ends every session at
  that level, which is also how to sign everyone out.
- **A session ends after 6 hours without activity**. That is long enough to
  outlast weather delays and lunch, so one sign-in covers a race day, and the next day needs
  another. An open page or a connected button counts as activity. Otherwise a judge who
  flags nothing all afternoon could find they'd been signed out at the moment they press.
- **Wrong passwords**: after 5 from one device, it waits before each further try, from 5 seconds up to a
  minute, until it has made none for 15 minutes (`server/services/signInLimit.js`). It is per device, never
  per level, so nobody can lock the race director out by guessing badly. Signing in doesn't clear the count, or a
  judge could sign in between guesses at the admin's password. The pages' server tells the API which device is asking.
- **Passwords are stored hashed**, with Node's built-in scrypt, in the database, so the
  hashes go wherever the database is copied.
- **Default deny:** a route that hasn't been given a level is admin-only. A new route stays
  closed until someone opens it on purpose.

## The first admin password, and resetting it

- A new install has no passwords. Until the admin password is set, only the open routes work,
  and the admin pages show a set-up screen.
- Setting it needs a one-time setup code, so nobody else on the network can set it first. The
  code appears only on the machine running the server: the server prints it to its console,
  and the Electron launcher shows it in its window.
- If it's forgotten at an event, "Reset admin password" in the launcher (or
  `npm --prefix server run reset-admin` in development) clears it, ends the admin sessions and
  shows a new setup code. Whoever has the server machine is effectively the admin anyway, so
  that is the way back in.
- There is no "trust requests from this machine" shortcut: the server's computer is where an admin may
  sign in (next section), never a way past the password.

## Where an admin may sign in

By default an admin can sign in only on the computer the server runs on. Most race directors use one computer,
and everyone else who signs in is a judge, so this costs them nothing, and an admin password or session read off
the network is no use from another device. "Let an admin sign in from other devices", in the Passwords dialog,
allows it for an event that needs a second admin.

- **It covers sessions as well as signing in.** An admin's session sent from another device counts as nobody's,
  on every request and on every live feed message, so unticking it takes effect at once.
- **The server's computer** is one asking from a loopback address or any of the server's own addresses, so the
  network's link works there too (`server/services/serverComputer.js`).
- **Only the server's computer can change it.** From elsewhere, an admin could lock themselves out.
- **Unticked until someone ticks it**, on installs that had a password before the setting existed too. Resetting the
  password leaves it as it was. The first password can't be set from another device either.
- **It is worded as a permission, and never as "this computer" or "admin only here"**: those mean a different
  computer depending on where they are read, and the refusal is read on the other device.
- **Judges are unaffected.** They use their own devices, so their password can still be read off a shared network.
  With it, someone can raise flags as a judge, or decide them as the head judge, but not reach the admin's pages.

## Reaching the API from the pages

The admin pages are served on port 3000 and the API on 3001, which the browser treats as
different origins. That is why Basic Auth failed when it was tried: the browser never sent the login to
3001. So the UI server passes `/api` through to the API, and the pages only ever talk to their
own origin. That happens in two places: Vite's `server.proxy` in development, and
`server/staticServer.js` in the packaged app. `frontend/lib/api.js` calls `/api` on the page's
own origin, and `serverOrigin()` is left for media. The API sends no CORS headers, since no
page needs them any more.

Passing a request on, it says which device sent it (`X-Forwarded-For`), in place of anything the
device said itself. The API believes that only from its own computer.

The WebSocket and `/media` can stay on 3001. Cookies ignore the port (RFC 6265, section 8.5),
so a session cookie set through 3000 is also sent with the WebSocket handshake and media
requests to 3001.

## What each level can call

The routes' levels are the table in `server/routes/access.js`.

**Open**
- The live feed (WebSocket), without the judging queue or race control's status (see "The
  live feed"). It names the categories, and a connection can ask for any one's leaderboards (`?category=`), which shows
  who in it is racing. Who is in each otherwise takes an admin ([why](../ideas/entrants.md#not-chosen)).
- `GET /healthz`, `/api/status`, `/api/events/active`, `/api/teams`, `/api/overlay-order`. Status leaves out
  what may name a file, a race feed's address or a pilot, which only an admin gets.
- `GET /media/headshot`, `/media/teamLogo`, `/media/eventLogo`, `/media/sponsorLogo`, `/media/eventScene`, `/media/overlayCss`.
- The speech feed, for a voice program, which signs in no more than OBS does:
  `GET /api/speech/stream` and `POST /api/speech/:id/done`. The most a stranger can do with
  "done" is quicken the pace.
- Signing in: `GET /api/auth/session`, and `POST` to `/api/auth/sign-in`, `/sign-out` and
  `/setup`.

**Judge**
- `POST /api/judging/flags`. The server records the session and its name, and ignores any
  `source`, `judgeId` or `createdBy` sent in the body.
- `POST /api/judging/button-press`, a flag button's press (see "Flag buttons").
- `POST /api/judging/flags/:id/withdraw`, refused (403) unless the flag was raised from the
  same session (`judging_events.createdBySessionId`). A flag from before logins has no
  session, so nobody can withdraw it; the head judge can still reject it.
- Their own flags, live.

**Head judge**
- The whole judging queue, live.
- `PATCH /api/judging/flags/:id`: reject, reopen, add a note, mark the clip viewed. The server
  records who rejected it from the session. So do a penalty (`decidedBy`) and a relay stint
  (`createdBy`).
- `POST /api/judging/flags/:id/penalty`, `POST /api/penalties/:id/withdraw`,
  `GET /api/penalties`.
- `GET /api/heats/:id/results` and `GET /api/events/:id/penalty-types`, which the decision
  panel reads.
- `GET /api/recordings`, `/api/recordings/:id`, `/media/race-recordings/...`.
- `GET` and `POST /api/judging/relay`. Setting relay stints is the head judge's job in the
  [judging design](judging-system.md).

**Admin:** everything else. That includes:
- every other read: pilots, events, formats, settings, scraping. It also
  includes `GET /api/feed`, which returns the whole state, judging queue and all, and
  `GET /api/network-addresses`.
- every other write, including the event's penalty list (`/api/penalty-types`) and
  `POST /api/penalties/:id/entered`, where the race director ticks off advisory penalties
  under a race's results on Race control.
- the Passwords dialog's `GET /api/auth/passwords`, `PUT /api/auth/passwords/:level`, and `GET` and `PUT
  /api/auth/admin-from-other-devices`.

## The overlays' index

`/overlay/` lists every overlay with its options and its address to copy, and needs no sign-in, though it looks like
an admin page and shows the same launchers as Broadcast's Graphics. It is open on purpose:

- **It is for whoever sets up OBS on another computer.** An admin can't sign in there by default (above), and an
  address copied on the server's computer starts with `localhost`, which means the wrong computer. The race
  director gives them this one address, and every address it writes starts with it.
- **It opens nothing.** The overlays are open already, and it reads only the live feed they read. It can't change
  anything: overlay options live in the address, never on the server.
- **Not a sign-in level of its own for OBS.** That would be another password to give out, for what anyone can open,
  and each level can do all that the one below can, where this one would fit nowhere. Reconsider it if whoever runs
  OBS needs to change something in Lapstream, such as the video wall's video slots, which stay on the Broadcast page.

So don't move its route behind `SessionGate`, and keep any call that needs a sign-in, or changes something, out of
`GraphicsPanel` and the configurators. Nor does it belong with the other overlay pages in `OverlayRoutes.jsx`: that
loads the overlays' stylesheet, whose element defaults override the admin's look.
`e2e/broadcast.spec.js` checks all of this.

## The live feed

Each connection gets the judging queue (`derived.judgingQueueAll`) as its sign-in may see it
(`server/services/feedView.js`), so an overlay URL can't show the flags:
- Open connections (overlays, OBS) get no queue.
- A judge's connection gets only the flags its sign-in raised.
- The head judge's and an admin's get every flag.

Each flag a signed-in connection gets is marked `mine` when its own sign-in raised it, which is
what the Judge Panel lists (a head judge flagging at a one-judge event sees only their own
there). The session is looked up from the cookie the page sends with the handshake, on every
message, so a sign-in that ends stops seeing the queue at the next one. `derived.underReview`
goes to everyone, because the overlays show it.

Race control's status (`raceControl`, for the race bar) goes to every sign-in and to no open
connection. Its buttons are admin routes, so a judge sees the race bar without them.

Only an admin's connection gets the text of the source's and the recorder's errors, and the paths of the race-frame
file and the speech file, as they can name this computer's files or hold a race feed's key. Everyone's still says that something failed.

Pilots' full names stay on the open feed. Most people at a race know them already, and they are public on results
and league websites.

The header's judging reading shows only at a judged event; its count of flags only to the head
judge and admin, as a judge's feed holds just their own flags.

## Flag buttons

- **A button has a judge's access**. A button with more keys, such as a track
  marshal's with a withdraw key, can then do what a judge can. What a button actually does is
  limited by its hardware.
- **A button signs in like a judge**: the judge password plus a name such as "Button R1". It
  then sends its session as a bearer header. Each button is therefore its own source, with its
  own flags and its own duplicate window.
- **A button is bound to a channel (the pilot's seat)**, set in its firmware and labelled to
  match. A flag names the channel by its frequency in MHz, and the server flags the pilot on
  that frequency in the race that is running.
  - It uses the frequency rather than a band label because the frequency is what the feed
    carries, and two labels can share one frequency (R7 and F8 are both 5880 MHz).
  - The flag is refused if nobody is on that channel, or if the feed gives no frequencies for
    the race.
- **A press only counts from the green flag until 10 seconds after the checkered** (the race's
  checkered, not a pilot's finish). Anything outside that is a fumble and is
  refused. The Judge Panel follows the same rule (`server/services/flagWindow.js`).
  - Whether a press falls inside that window is decided by when the button was pressed, not
    when the message arrived. Otherwise a retry after a Wi-Fi or radio dropout that lands
    just after the window closes would be thrown away. The press time is when the message
    arrived, less the age the button reports (`ageMs`).
  - The race director often loads the next race within those 10 seconds, and the feed then
    lists the next race's pilots. A press in the grace period is therefore matched against
    the finished race's channels, not the feed's. Frequencies aren't saved with a race, so
    the server keeps the finished race's channel list in memory for the 10 seconds.
- **Over a radio link** (LoRa is being considered), a receiver at the server end makes the API
  calls. It signs in once for each button it hears from, so each button stays its own source.

### The route

What a button's firmware is written against. To try it without hardware, `npm --prefix server
run press` acts as a button ([`dev-notes.md`](../dev-notes.md), "Signing in").

1. **Sign in once**, and again whenever an answer is 401:
   `POST /api/auth/sign-in` `{ "name": "Button R1", "password": "<judge password>", "device": true }`
   answers `{ data: { token } }`. Send `Authorization: Bearer <token>` with every press. The
   sign-in ends after 6 hours with no request, so a button that checks in now and then stays
   signed in.
2. **Each press:** `POST /api/judging/button-press`
   `{ "frequency": 5740, "pressId": "<unique per press>", "ageMs": 0 }`.
   - `frequency`: the button's channel in whole MHz.
   - `pressId` (optional): unique for each press, for example the boot count and a press
     counter. A retry with the same id gets the first answer's flag back with `repeat: true`,
     so retrying is always safe. Ids are kept 5 minutes and are per sign-in.
   - `ageMs` (optional, 0 if left out): how long ago the button was pressed. Send it on a
     retry, so the press counts when it happened.
   - Two presses on the same pilot from the same sign-in within 200ms are one press, whatever
     their ids: the second gets the first flag back with `repeat: true`. That covers switch
     bounce, and a Stream Deck key, which sends the same request every time.
3. **The answer drives the LED:**
   - 200 `{ data: { flag, repeat } }`: logged.
   - 409, `error.code` saying why: `NO_RACE` (no race running, or more than 10 seconds after
     the checkered), `NOT_JUDGED`, `NO_PILOT_ON_CHANNEL`, `CHANNEL_SHARED` (two pilots on one
     frequency, which isn't guessed between), `NO_CHANNELS` (the timing feed gives none).
   - 401: sign in again. 400: the request is malformed (a firmware bug). No answer: the
     server is unreachable.

## What this protects against

Logins keep out curious spectators and prevent mistakes. Without HTTPS, passwords and session tokens cross the
event network unencrypted, so someone determined, on the same network, can read them.

**There is no HTTPS, while Lapstream is used on a local network.** No public authority gives a certificate for a
local address, so every judge's phone and OBS would need one installed by hand or show a warning, and a flag
button's ESP32 would need TLS. Two simpler things cover most of the risk:
- an admin's sign-in is no use from another device (above);
- the guide has the race on a network of its own (`guide/event/network.md`), which also protects the timers and
  lights. HTTPS wouldn't, as they have no sign-in.

Look at this again if Lapstream is to be used over the internet, by remote judges or commentators say. HTTPS is
needed then, and a server with a public name can have an ordinary certificate.

## Where it lives

- `server/services/auth.js`: passwords, sessions and the setup code.
- `server/routes/access.js`: the level each route needs, and the gate that checks it.
  `server/routes/auth.js`: signing in and out, set-up, and the Passwords dialog's routes.
- `server/services/signInLimit.js`: the wait after wrong passwords.
- `server/services/serverComputer.js`: whether a request came from the server's computer.
- `server/services/feedView.js`: the live feed as each connection may see it.
- `server/services/flagWindow.js`: when a flag counts. The button route is in
  `server/routes/judging.js`.
- `server/bin/resetAdmin.js` (`reset-admin`) and `server/bin/pressButton.js` (`press`).
- `frontend/components/auth/`: the sign-in and set-up screens, the header's menu and the
  Passwords dialog. `frontend/lib/access.js`: which pages each level is shown.
- The Electron launcher (`electron/main.js`, `electron/ui.js`): the set-up code and the reset
  button.
