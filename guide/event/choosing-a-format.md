# Choosing a format

A **format** is the plan for the racing: how pilots qualify, who meets whom afterwards, and how the winner is decided. Lapstream comes with nine built-in
formats. This page helps you to pick one, and to change it to fit the number of pilots you have.

You don't need to understand every part of a format to use one. If you would like to know how the pieces work together, read [How a format
works](../explanation/how-a-format-works).

## Which one suits your event? {#which-one}

| What you want | Choose | Pilots | Races for 24 pilots |
|---|---|---|---|
| Everyone gets a final | [Qualifying into tiered finals](#tiered-finals) | 7 or more | 24 |
| A short event with one big final | [Qualifying into one final](#one-final) | 6 or more | 15 |
| A double elimination to MultiGP's rules | [MultiGP](#multigp) | 10 or more | About 35 |
| A double elimination to FAI's rules | [FAI](#fai) | 22 or more | 48 |
| Two pilots at a time, and no qualifying | [Heads-up knockout](#heads-up) | 12 to 16 | 30, for 16 pilots |
| Teams as well as pilots | [Tiered finals with team standings](#teams) | 7 or more | 24 |
| Two classes of pilot, such as Pro and Sport, each with its own winner | [Qualifying split by class](#classes) | 8 or more | 24 to 27 |
| The same, but each class qualifies separately | [Separate qualifying for each class](#class-qualifying) | 8 or more | 24 to 30 |
| Flying for fun, with no result | [Practice](#practice) | Up to 8 | As many as you like |

The number of races includes 3 rounds of qualifying. To see it for another number of pilots, type how many you expect in the **Pilots** box on the [All formats](../reference/format#all-formats)
page, which does the same for the formats you have saved.

You don't have to know exactly how many pilots are coming. The formats with qualifying make enough heats for everyone you enter, and
the tiered finals make enough finals too. If somebody drops out or turns up late before racing starts, the number changes by itself.

### Have you got time for it? {#time}

Multiply the number of races by the time from the start of one race to the start of the next. That is usually much longer than the race itself, because pilots
have to land, fetch their drones and get the next group ready.

For example, 24 races at 5 minutes each take two hours. FAI with 32 pilots is 54 races, which would take four and a half. Leave some time over for lunch, repairs and races that
have to be flown again.

In most of the formats, qualifying is **open**, which means that you decide on the day how many rounds to fly. That makes it the easiest place to save time. If you
are running late, [stop after the round being flown](../reference/race-control#stopping) and go straight to the finals.

## Building it {#build}

1. Make sure that the event is the [active one](./events#active) and that its pilots are [in the Roster](./pilots-and-teams).
2. Click **Format** in the top bar. If the event has no format yet, the page says **Choose a format for** and the event's name.
3. Click a format in the list to see what it is for and what it looks like. Your own [saved formats](../reference/format#save-by-name) are listed first, then the built-in formats, then the ones that only your past events have. To find one, type its name, an event that used it, or a month, such as "March". Beside each is how many races it would be for the number in the **Pilots** box.
4. Answer any questions that appear above the picture. They are about [disciplines and classes](#names), so most events have none.
5. Click **Use at** with the event's name.

The format takes whoever is on the event's **Entrants** tab. You can [enter pilots](./pilots-and-teams#enter) before you build it or afterwards.

![The formats in a list, with the description and a picture of the chosen one beside it, and a button to use it](/images/choose-a-format.png)

Afterwards you can change anything in the format on the Format page. If the event has several [disciplines](./pilots-and-teams#disciplines), you choose a format for each.

### If you change your mind {#change}

You can change to another format until the event's first race. Rest the mouse on **Format** in the top bar and click **All formats**, choose the one you want, then click **Use at** with the event's name. For an event that isn't the active one, open the event from [All events](./events#all-events), click **Format**, and then **Use another format**.

Everyone you entered stays entered. The old format stays in the event's [list of versions](../reference/format#version), so you can go back to it, but any pilots you moved by hand go back to where the draw put them. If the event has several disciplines, the new format replaces the races of all of them.

If you have run a race only to try the timing, mark it [Not a race](../reference/race-control#races-that-ran) on the Race control page first.

### If it asks about disciplines or classes {#names}

A format can be made for certain classes, such as Pro and Sport, and one you saved can be for several disciplines. Names that match your event's are paired up for you, and Lapstream asks
about the rest:

- **Which discipline is this format for?** You see this if your event has several. Choose one now. To start the next one, click the **Entrants** node on the Format page and use the button in its
  panel.
- **Who do Elite pilots race with?** You see this if your event has a class that the format doesn't. Choose who they race with. If you want separate races for them, build the format first and then
  add those on the canvas.

If your event isn't split into classes and the format is, building it splits the event into the format's classes. Pilots with a usual class are put in it, and you then need to [give the others one](./pilots-and-teams#classes).

## The formats {#formats}

### Qualifying into tiered finals {#tiered-finals}

Everyone flies the same number of qualifying rounds, and pilots are ranked on their best 3 consecutive laps. The fastest six go into the A Final, the next six into the B
Final, and so on until everyone is in one. Each final is three races, with 10 points for a win, then 7, 5, 3, 1 and 0. The finals take turns, with the lowest first, so the
A Final ends the day.

This is a good choice for most club events. Nobody is knocked out, everyone flies a final against pilots of about their own speed, and one bad race doesn't end
anyone's day.

There are as many finals as it takes, so 12 pilots have an A and a B Final, and 30 have an A to an E Final. Each one adds three races. If you don't have
time for them all, you can [fly only the top few](#fewer-finals).

### Qualifying into one final {#one-final}

The same qualifying, followed by a single A Final for the fastest six. It is flown three times on points, and everyone else is placed by their qualifying.

It suits a club evening, when there isn't time for more. Most of the pilots are finished once qualifying ends, so plan plenty of rounds. The three final races also come one after
another, so give those pilots time to change batteries.

You can add more finals to it. Click **Edit**, then the **Finals seeding** node, then **Add a line-up**. The new line-up is called B Final, and the **Finals** group gets it too.
The B Final then flies before the A Final in each round, which also gives the pilots in the A Final a rest.

### MultiGP {#multigp}

Open qualifying with four pilots in a race, then the top 16 go into a double elimination that follows MultiGP's rule book. In a **double elimination**, a pilot is out
only when they have missed out twice. The final is **Chase the Ace**: it is flown again and again until one pilot has won two races.

It is best with at least 10 pilots, so that there is somebody in every race of the bracket. Pilots below the top 16 are placed by their qualifying.

### FAI {#fai}

Three rounds of qualifying with four pilots in a race, then the top 32 go into FAI's double elimination. Choose it if your event has to follow the FAI rules, or if you have a
large field and a full day.

It is a long format. With 32 pilots there are 24 qualifying races and 30 in the bracket. For a smaller event, [change the bracket](#bracket-size) to the one for 16 pilots, which has 14 races.

### Heads-up knockout {#heads-up}

Two pilots in each race, in a double elimination, with no qualifying. It is simple to follow and good to watch, and it also works when only two pilots can fly at once.

Because there is no qualifying, the bracket is seeded in the order the pilots were entered, which is alphabetical if you use **Tick all shown**. Seeds 1 and 2 are kept
apart until late on, so if you know who your fastest pilots are, it is fairer to have some qualifying first.

The bracket holds 16 pilots, and anyone after the 16th doesn't race. With 6 to 11 pilots, [change it](#bracket-size) to the bracket for 8. That holds only 8, so with 9 to 11 pilots a
format with qualifying is a better choice.

### Tiered finals with team standings {#teams}

The same as [tiered finals](#tiered-finals), with a second table that ranks the teams. A team's score is the places of its best three pilots added together, and the lowest score
wins. If a team's pilots finish 2nd, 5th and 9th, for example, the team scores 16.

Only the best three count, so a large team has no unfair advantage. Every pilot needs to be [in a team](./pilots-and-teams#teams) to score for one.

### Qualifying split by class {#classes}

For an event where pilots of different ability shouldn't compete for the same prize. Everyone qualifies together. Then Pro and Sport each have finals of their own, enough for everyone in the
class, and each has its own winner.

Building this format splits the event into Pro and Sport, unless you have already [set up classes](./pilots-and-teams#classes) of your own. Give each pilot their class before racing starts, so that the
right number of finals is made for each. Anyone without a class races in the Sport finals.

Each class gets a final for every six pilots in it. Lapstream can't show how many pilots each final has until qualifying has started, so there is a dash under **Pilots** before that.

### Separate qualifying for each class {#class-qualifying}

For the same kind of event, when you don't want Pro and Sport pilots in the air together. Each class has qualifying heats of its own, and they take turns: all of Pro's heats, then all of
Sport's, then Pro's second round, and so on for 3 rounds. While one class races, the other has time to charge batteries and make repairs.

The finals don't take turns. Sport flies all of its finals first, then Pro, so the Pro A Final is the last race of the day. You can
[change the order or have them take turns too](../reference/format#taking-turns).

There is a leaderboard for each class, and one with everyone's qualifying times together. To show one of them on your stream, choose it under
[Board](../broadcast/overlays#shared-options) in the overlay's options.

Give each pilot their [class](./pilots-and-teams#classes) before racing starts, as above. Anyone without a class races in Sport.

### Practice {#practice}

Up to 8 pilots in one group, flown again and again until you stop. Each race lasts until you click **End Race**, and there are no finals. The first pilot is on Raceband 1, the second on
Raceband 2, and so on.

## Making it fit your pilots {#fit}

The built-in formats already fit the number of pilots, but you may want to change how many fly together, or how many finals there are. Do it **before the first race**, because
a group of pilots that has raced can't be changed.

Click **Edit** on the Format page first. Each change saves as you make it. If something goes wrong, open the list of [versions](../reference/format#version) and go back to an earlier one.

### Change how many fly together {#heats}

Qualifying heats have 6 seats in most of the formats, and 4 in MultiGP and FAI. If fewer pilots can fly at once, change the seats, and Lapstream works out the number of heats again.

1. Click the **Qualifying draw** node.
2. In the panel on the right, click **Line-ups** to open it.
3. Change the number beside **All line-ups**.

For example, 13 pilots in heats of 6 make three heats of five, four and four. With 4 seats they make four heats, one of four and three of three. The pilots are shared out as evenly as possible, so
nobody qualifies alone.

Don't set more seats than your pilots have video channels, or than your timer can follow. Six is common, and four gives everyone more room.

The finals have their own seats, which you change in the same way on the **Finals seeding** node.

### If somebody would fly a final alone {#small-finals}

The finals fill from the top, so the A Final is always full and the last final takes whoever is left. Sometimes that is only one pilot. Click the **Finals seeding** node, open **Line-ups**, and look under **Pilots**. Here there are 13
pilots, so somebody would fly the C Final alone.

![The line-ups of the finals, with 6 seats each. Under Pilots, the A and B Finals have 6 and the C Final has 1](/images/finals-pilots.png){width=430}

There are three ways to avoid it:

- **Share the pilots out.** Change **Fill** to **Spread evenly**. 13 pilots then make finals of five, four and four. The fastest are still together in the A Final.
- **Have different seats.** Change the number beside **All line-ups**. With 7 seats, 13 pilots make finals of seven and six, if you have the channels for it. With 5 seats they make finals of five, five and three.
- **Do without the last final.** The next section explains how.

Somebody dropping out on the day can change this, so look again once qualifying is over.

### Fly fewer finals {#fewer-finals}

You may not have time for a final for everyone. To choose which finals there are:

1. Click the **Finals seeding** node, and open **Line-ups** in the panel on the right.
2. Change **Line-ups** from **Enough for everyone** to **A list you make**.
3. Remove each final you don't want with the **×** beside it, starting from the last one.

The pilots who would have been in those finals are placed below the others, in the order they qualified.

The list then stays as you made it, whoever enters. If you end up with fewer pilots than you planned for, a final with nobody in it is marked **Not needed** and isn't flown.

### Change the size of a bracket {#bracket-size}

Click the bracket's node, open **Bracket** in the panel on the right, and choose another. A bracket works with empty places, and a race with nobody in it isn't flown. But if there are too many empty places, some pilots fly
races alone, which is dull for them and for anyone watching. These are the sizes to aim for:

| Bracket | Pilots | Races in it |
|---|---|---|
| Heads-up, 8 pilots | 6 or more | 14 |
| Heads-up, 16 pilots | 12 or more | 30 |
| MultiGP, 16 pilots | 10 or more | About 15 |
| FAI, 16 pilots | 10 or more | 14 |
| FAI, 32 pilots | 22 or more | 30 |
| FAI, 64 pilots | 40 or more | 62 |

If you have fewer pilots than this, choose a smaller bracket or a different format.

## Which channel each pilot flies on {#channels}

When Lapstream times your races, it also gives each pilot their video channel. You don't have to set anything up for this. Changing channel
takes time, and a pilot who gets it wrong can spoil somebody else's video, so Lapstream asks as few pilots as possible to change.

- **In qualifying,** a pilot flies on the same channel in every round.
- **In the finals, or a bracket,** the pilots come from different heats, so two of them may have been on the same channel. The one who qualified
  higher keeps it. The other gets a free channel, as far as possible from the ones in use. Everyone else stays where they were.

For example, these six pilots meet in the A Final, and the event uses channels R1 to R6:

| Qualified | Flew qualifying on | Flies the final on | |
|---|---|---|---|
| 1st | R5 | R5 | |
| 2nd | R5 | **R2** | Changes, because 1st has R5 |
| 3rd | R1 | R1 | |
| 4th | R3 | R3 | |
| 5th | R1 | **R4** | Changes, because 3rd has R1 |
| 6th | R6 | R6 | |

Until the pilots in a final are settled, their channels can change along with the names. Once qualifying is over and pilots have had time to question it,
[lock its results](../race-day/fixing-laps#questions) to fix both, and you can then read them out.

You choose which channels your event uses on the [Events page](./events#details). If a pilot needs a different one from the one they were given,
[change it on the Race control page](../race-day/running-a-race#change-channel).

If other software times your races, it gives out the channels itself.

## Check that everyone gets a result {#check}

When you have finished, look at the top of the Format page. **Checks pass** means that Lapstream found nothing wrong. Otherwise it lists what it found. These are the ones you are most likely to see:

| What the check says | What to do |
|---|---|
| **no pilots arrive, so it won't run** | Nothing, if you expected it. It means that there aren't enough pilots for that final, or for that race of the bracket. |
| Some pilots **go nowhere**, or don't **reach an event result** | There are more pilots than places. On the draw it names, set **Line-ups** to **Enough for everyone**. |
| A group **runs twice in a row**, or somebody **flies again straight away** | The same pilots fly one race straight after another. That may be what you want, as long as they have time to change batteries. |
| Somebody **flies** one race **and then** another **straight away** | They are in two sessions that take turns, and their heats are next to each other. Click the check to move them to another heat. If there isn't a better one, tell them, so that they have a second drone or battery ready. |

## Try it before the day {#dry-run}

A **dry run** plays the whole event with made-up results, in a few seconds, and saves nothing. It is the best way to find out if a format works, and how many races it has.

1. Click **Dry run** on the Format page.
2. If you don't have your pilots yet, type how many you expect in **Field size**. The heats and finals are worked out for that many.
3. Set **Open rounds stop after** to the number of qualifying rounds you plan to fly.
4. Click **Play to the end**.

The bar at the top says how many races were played, and which was the last. That should be your A Final, or the final of your bracket. Click **End dry run** when you have finished. The [Format page's reference](../reference/format#dry-run) explains the rest of it.

If you aren't sure how many pilots will come, [try two turnouts](../reference/format#turnouts) to compare the fewest you expect with the most.

## Using the same format next time {#next-time}

There are three ways to use a format again:

- **For the next event of the same kind**, [copy the whole event](./events#duplicate). The copy has the format, the entrants, the track map, the logo and the colours.
- **For an event you make from scratch**, choose the past event's format when you [build the new one](#build). Every event's format is in the list. Type the event's name or its month to find it.
- **If you will use it often**, give it a name, so that it is at the top of the list. Click **Save by name** on the Format page. A [saved format](../reference/format#save-by-name) doesn't include the entrants, because those change from one event to
  the next. You can also [send it to somebody else](../reference/format#share-format) as a file.
