# Choosing a format

A **format** is the plan for the racing: how pilots qualify, who meets whom afterwards, and how the winner is decided. Lapstream comes with eight ready-made
formats. This page helps you to pick one, and to change it to fit the number of pilots you have.

You don't need to understand every part of a format to use one. If you would like to know how the pieces work together, read [How a format
works](../explanation/how-a-format-works).

## Which one suits your event? {#which-one}

| What you want | Choose | Pilots | Races, as it comes |
|---|---|---|---|
| Everyone gets a final | [Qualifying into tiered finals](#tiered-finals) | 7 to 24 | 30 or fewer, with 3 rounds of qualifying |
| A short event with one big final | [Qualifying into one final](#one-final) | 6 to 36 | 21, with 3 rounds of qualifying |
| A double elimination to MultiGP's rules | [MultiGP](#multigp) | 10 to 24 | About 35, with 3 rounds of qualifying |
| A double elimination to FAI's rules | [FAI](#fai) | 22 to 32 | 54 |
| Two pilots at a time, and no qualifying | [Heads-up knockout](#heads-up) | 12 to 16 | 30 |
| Teams as well as pilots | [Tiered finals with team standings](#teams) | 7 to 24 | 30 or fewer, with 3 rounds of qualifying |
| Two classes of drone, each with its own winner | [Qualifying split by class](#classes) | 8 to 24 | 30 or fewer, with 3 rounds of qualifying |
| Flying for fun, with no result | [Practice](#practice) | Up to 8 | As many as you like |

The number of pilots is what suits each format before you change anything. Most of them can be made to fit fewer pilots or more, which
[Making it fit your pilots](#fit) explains.

### Have you got time for it? {#time}

Multiply the number of races by the time from the start of one race to the start of the next. That is usually much longer than the race itself, because pilots
have to land, fetch their drones and get the next group ready.

For example, 30 races at 5 minutes each take two and a half hours. FAI's 54 races would take four and a half. Leave some time over for lunch, repairs and races that
have to be flown again.

In most of the formats, qualifying is **open**, which means that you decide on the day how many rounds to fly. That makes it the easiest place to save time. If you
are running late, [stop after the round being flown](../reference/race-control#stopping) and go straight to the finals.

## Building it {#build}

1. Make sure that the event is the [active one](./events#active) and that its pilots are [in the Roster](./pilots-and-teams).
2. Click **Format** in the top bar. If the event has no format yet, the page says **Choose a format to start from**.
3. Click the format you want.
4. Under **Entrants**, tick the pilots who are flying. **Select all shown** ticks everyone in the list, or everyone who matches what you have typed in **Filter**.
5. Click **Build the format**.

![The eight ready-made formats, each on a card with a short description](/images/choose-a-format.png){width=690}

You only get this choice once for each event. Afterwards you can change anything in the format, but to start again from a different ready-made one, make a new event.

## The formats {#formats}

### Qualifying into tiered finals {#tiered-finals}

Everyone flies the same number of qualifying rounds, and pilots are ranked on their best 3 consecutive laps. The fastest six go into the A Final, the next six into the B
Final, and so on down to the D Final. Each final is three races, with 10 points for a win, then 7, 5, 3, 1 and 0. The finals take turns, with the lowest first, so the
A Final ends the day.

This is a good choice for most club events. Nobody is knocked out, everyone flies a final against pilots of about their own speed, and one bad race doesn't end
anyone's day.

There are 24 places in the finals. If you have more pilots than that, the rest are placed by their qualifying. If you have fewer, there are
[fewer finals](#small-finals).

### Qualifying into one final {#one-final}

The same qualifying, followed by a single A Final for the fastest six. It is flown three times on points, and everyone else is placed by their qualifying.

It suits a club evening, when there isn't time for more. Most of the pilots are finished once qualifying ends, so plan plenty of rounds. The three final races also come one after
another, so give those pilots time to change batteries.

You can add more finals to it. Click **Edit**, then the **Finals seeding** node, then **Add a line-up**. The new line-up is called B Final, and the **Finals** group gets it too.
The B Final then flies before the A Final in each round, which also gives the pilots in the A Final a rest.

### MultiGP {#multigp}

Open qualifying with four pilots in a race, then the top 16 go into a double elimination that follows MultiGP's rule book. In a **double elimination**, a pilot is out
only when they have missed out twice. The final is **Chase the Ace**: it is flown again and again until one pilot has won two races.

It is best with at least 10 pilots, so that there is somebody in every race of the bracket. The qualifying has room for 24, and pilots below the top 16 are placed by their qualifying.

### FAI {#fai}

Three rounds of qualifying with four pilots in a race, then the top 32 go into FAI's double elimination. Choose it if your event has to follow the FAI rules, or if you have a
large field and a full day.

It is a long format, with 24 qualifying races and 30 in the bracket. For a smaller event, [change the bracket](#bracket-size) to the one for 16 pilots, which has 14 races.

### Heads-up knockout {#heads-up}

Two pilots in each race, in a double elimination, with no qualifying. It is simple to follow and good to watch, and it also works when only two pilots can fly at once.

Because there is no qualifying, the bracket is seeded in the order the pilots were entered, which is alphabetical if you tick them all at the start. Seeds 1 and 2 are kept
apart until late on, so if you know who your fastest pilots are, it is fairer to have some qualifying first.

The bracket holds 16 pilots, and anyone after the 16th doesn't race. With 6 to 11 pilots, [change it](#bracket-size) to the bracket for 8. That holds only 8, so with 9 to 11 pilots a
format with qualifying is a better choice.

### Tiered finals with team standings {#teams}

The same as [tiered finals](#tiered-finals), with a second table that ranks the teams. A team's score is the places of its best three pilots added together, and the lowest score
wins. If a team's pilots finish 2nd, 5th and 9th, for example, the team scores 16.

Only the best three count, so a large team has no unfair advantage. Every pilot needs to be [in a team](./pilots-and-teams#teams) to score for one.

### Qualifying split by class {#classes}

For an event with two kinds of drone, such as a spec class where everyone flies the same equipment, and an open class for anything else. Everyone qualifies together. Then each class
has its own A and B Finals, and its own results.

Lapstream needs to know who is in which class:

1. On the **Format** page, click **Edit**, then click the **Entrants** node.
2. Click **Change classes**.
3. Type `Spec`, with a capital S, beside each pilot in the spec class. Leave the others blank, and they fly in Open.
4. Click **Save classes**.

A class with 6 pilots or fewer has only an A Final, as nobody is left for its B Final. Lapstream can't show how many pilots each final has until qualifying has started, so there is a dash under
**Pilots** before that.

### Practice {#practice}

Up to 8 pilots in one group, flown again and again until you stop. Each race lasts until you click **End Race**, and there are no finals. The first pilot is on Raceband 1, the second on
Raceband 2, and so on.

## Making it fit your pilots {#fit}

The ready-made formats are starting points. It takes a few minutes to change one to suit the number of pilots you have. Do it **before the first race**, because
a group of pilots that has raced can't be changed.

Click **Edit** on the Format page first. Each change saves as you make it. If something goes wrong, open the list of [versions](../reference/format#version) and go back to an earlier one.

### Change the number of heats {#heats}

Most of the formats share the pilots between six qualifying heats. With 12 pilots, that is only two in each, which makes for dull racing and a long day. With three heats
there would be four in each, and a round would take half as long.

1. Click the **Qualifying draw** node.
2. Under its line-ups, remove the heats you don't need with the **×** beside each one, or click **Add a line-up** if you need more.
3. If fewer pilots can fly at once, change the number of **seats** in each heat as well.

The qualifying races change to match, and the pilots are shared out again.

Don't set more seats than your pilots have video channels, or than your timer can follow. Six is common, and four gives everyone more room.

### Finals with few pilots, or none {#small-finals}

Tiered finals have places for 24 pilots. If you have fewer, **a final with nobody in it isn't flown**. You don't need to remove it: Lapstream marks it **Not needed** and goes on to the next one. If more pilots
enter before racing starts, it comes back by itself.

What is worth checking is whether the last final has only one or two pilots in it. Click the **Finals seeding** node and look under **Pilots**. Here there are 13 pilots, so somebody would fly the C Final
alone, and the D Final has nobody in it.

![The line-ups of the finals, with 6 seats each. Under Pilots, the A and B Finals have 6, the C Final has 1 and the D Final has 0](/images/finals-pilots.png){width=430}

There are two ways to avoid a lonely final:

- **Have fewer seats in every final.** Change the number beside **All line-ups**. With 5 seats, 13 pilots make finals of five, five and three.
- **Do without that final.** Click the **C Final** node, then click **Remove C Final**. Then click **Finals seeding** again, and remove the **C Final** line-up with the **×** beside it. Do the same for any
  finals below it, here the D Final, or the pilot will move down into the next one. The pilots who would have been in them are placed by their qualifying.

### Change the size of a bracket {#bracket-size}

Click the bracket's node and choose another under **Bracket**. A bracket works with empty places, and a race with nobody in it isn't flown. But if there are too many empty places, some pilots fly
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

### Check that everyone gets a result {#check}

When you have finished, look at the top of the Format page. **Checks pass** means that Lapstream found nothing wrong. Otherwise it lists what it found. These are the ones you are most likely to see:

| What the check says | What to do |
|---|---|
| **no pilots arrive, so it won't run** | Nothing, if you expected it. It means that [you don't have enough pilots](#small-finals) for that final, or for that race of the bracket. |
| Some pilots **go nowhere**, or don't **reach the event result** | There are more pilots than places. [Add a heat](#heats) to the qualifying draw. |
| A group **runs twice in a row**, or somebody **flies again straight away** | The same pilots fly one race straight after another. That may be what you want, as long as they have time to change batteries. |

### Try it before the day {#dry-run}

A **dry run** plays the whole event with made-up results, in a few seconds, and saves nothing. It is the best way to find out if a format works, and how many races it has.

1. Click **Dry run** on the Format page.
2. If you don't have your pilots yet, type how many you expect in **Field size**. In the format split by class, the made-up pilots all fly in Open, because they have no class.
3. Set **Open rounds stop after** to the number of qualifying rounds you plan to fly.
4. Click **Play to the end**.

The bar at the top says how many races were played, and which was the last. That should be your A Final, or the final of your bracket. Click **End dry run** when you have finished. The [Format page's reference](../reference/format#dry-run) explains the rest of it.

## Using the same format next time {#next-time}

There are two ways to use a format again once it is how you like it:

- **For the next event of the same kind**, [copy the whole event](./events#duplicate). The copy has the format, the entrants, the track map, the logo and the colours.
- **To have it ready for any event**, click **Save as template** on the Format page. It then appears under the ready-made formats when you build a new one. A template doesn't include
  the entrants, because those change from one event to the next.
