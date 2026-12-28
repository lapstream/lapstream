# Sharing results, tracks and more

Ways for what is in Lapstream to reach people who aren't at the laptop: pilots, clubs and followers,
before, during and after an event. **Only sharing a track with pilots is built**
([`../design/track-page.md`](../design/track-page.md), 16 and 17); nothing else here is decided.

## What there is to share

| What | Who wants it | When |
|---|---|---|
| **Results:** the final places, each session's boards, the bracket, lap times | Pilots, clubs, followers | During and after |
| **Line-ups and channels** | Pilots | Just before and during |
| **A track,** to learn it in 3D (built) | Pilots | Before |
| **Tracks, looks and formats,** to use at another event | Other organisers | Any time |

## Ways to share it

| Way | Good for | What it needs |
|---|---|---|
| **PDF** | Printing at the venue, sending round, keeping | Nothing else: it works with no internet |
| **A file** | Tracks, looks and formats for another Lapstream | Nothing else |
| **A Discord webhook** | Posting results to a club's channel as they happen | Internet, and an address the club makes in its Discord settings |
| **A Discord bot** | Answering questions, such as "when do I fly?" | Something running all the time, and somebody to run it |
| **A page on the website** | One link for everything | Depends on the page (below) |

- **Work the results out once.** The server would put together one set of results for an event, and the
  PDF, the Discord post and the web page would each only lay it out. Otherwise they come to disagree.
- **Start with a webhook rather than a bot.** Lapstream posts to it directly, with nothing to host. Its
  address lets anyone post to the channel, so it is kept as a password is.

## The website

Two very different sizes of job:

- **A page that shows what it is given.** It opens a file, or a link that carries the track inside it, and
  draws it in the visitor's browser. Nothing is stored, so there are no accounts and nothing to look
  after. A track in 3D is shown this way.
  - *As a QR code* the link can be shown or printed at the venue, for pilots to scan with their own mobile
    data. The race laptop can make it with no internet.
  - *How big a track fits:* a code holds 2,953 characters at most. With the track compressed, 20 obstacles
    take about 460, 40 about 830, 80 about 1,480 and 160 about 2,780. What gives out first is a camera's
    view of such a fine code. In simulated photos, codes filling half the picture read up to 60 obstacles,
    and codes filling most of it up to 80. Not tried on a real phone.
  - *An old link shows the old track.* After a change to the course it has to be shared again.
- **A place that keeps things.** Results at a lasting address, a club's past events, a library of tracks.
  This is a service: accounts, storage, backups, running costs, and somebody to deal with requests to
  take things down.

A club with a website of its own may only want a page to put on it, which is a third way: Lapstream saves
the results as a web page and the club puts it where it likes.

## To be careful of

- **Pilots' names go public.** Some pilots are children. Publishing would be off until the organiser turns
  it on, with a choice of callsigns only.
- **Results change after a race,** with a penalty or a corrected lap. Whatever was sent has to be put
  right or marked provisional, and nothing in Lapstream says yet that a result is final
  ([`../../TODO.md`](../../TODO.md), "A race's result is never declared final").
- **Venues often have no internet.** Nothing can depend on it, and anything waiting to be sent has to wait
  without holding up the race.

## Open questions

- Which do clubs want first: something to print, something in Discord, or a page to link to?
- Is keeping other people's results something the project wants to take on?
- How much should go out: the places alone, or every lap?
- Do organisers already have to send results somewhere, in a set form?
