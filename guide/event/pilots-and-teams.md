# Pilots and teams

Pilots belong to Lapstream and not to one event. You add someone once, and they can fly in every event after that. This page shows how to add them, what each detail is used for, and how to put them in teams.

Everything here is on the **Roster** page, which has four tabs: **Pilots**, **Teams**, **Aliases** and **Categories**.

## Adding a pilot {#add}

1. Click **Roster** in the top bar, then **Add pilot**.
2. Type their **Full name**. This is the only detail that you have to give.
3. Fill in the others if you have them. The table below says what they are for.
4. Click **Save**.

![A pilot's details: full name, nickname, short code, how to say it, team, usual class and headshot](/images/pilot-details.png){width=690}

| Detail | What it is for |
|---|---|
| **Nickname** | The name they race under. Lapstream uses it nearly everywhere, and most overlays let you choose between it and the full name. |
| **Short code** | Three letters, such as `HAV` for Havoc, for overlays with no room for a whole name. No two pilots can have the same one. |
| **Say it as** | How the [commentary](../broadcast/commentary) voice should say their name, if it gets it wrong. Spell it as it sounds, such as `Super Nova` for SUP3RN0VA. |
| **Team** | The team they fly for, if they have one. See [Teams](#teams). |
| **Usual class** | The [class](#classes) they usually fly in, such as Pro or Sport. It saves choosing it again at each event. |
| **Categories** | The groups they are in, such as Club Members. See [Categories](#categories). |

Pilots are added one at a time, so it is worth doing before the day if you have a lot of new ones. You only do it once for each person.

::: tip Check before you add
Someone may already be in the list from an earlier event. Type part of their name, nickname or code in the search box first. If the same person is in the list twice, their results are split between the two.
:::

## Adding a photo {#headshot}

A headshot appears on the pilot grid and on other overlays that introduce the pilots. You can add one once the pilot has been saved:

1. Click the pilot in the list to open their details.
2. Click the picture beside their name, and choose a photo.
3. Move and resize the square until it fits their face, and save it.

Use a photo with some space around the head. Ask before you put anyone's photo on a stream, especially if they are under 18.

## Putting pilots in an event {#enter}

Adding a pilot to the Roster doesn't enter them in anything. You choose who is flying on the event's **Entrants** tab:

1. Click **Events** in the top bar, and open the **Entrants** tab. For an event that isn't the active one, open it from [All events](./events#all-events) first.
2. Click **Add pilots**.
3. Tick the pilots who are flying. Type part of a name to find someone, or click **Tick all shown**. If you type a name that nobody has, you can add them as a new pilot.
4. Click **Add**.

If you use [categories](#categories), the list beside the search box shows one at a time. To enter a whole club, choose its category and click **Tick all shown**.

![An event's Entrants tab, listing each pilot with the disciplines they fly in and their class](/images/entrants.png){width=690}

Changes save straight away. To take a pilot out, click the cross on their row. If you did it by mistake, click **Undo** in the message that appears. A pilot who has raced can't be taken out, but you can
[withdraw them](../reference/format#draw-hand-changes) from the races they have left.

You can enter pilots before or after you [build the format](./choosing-a-format#build), and in an event that isn't active yet.

### Pilots who arrive late {#late}

You can still add a pilot once racing has started. Nobody else is moved, so Lapstream asks you to choose their heat:

1. Add them on the **Entrants** tab.
2. On the **Format** page, open the **Preview** tab, and click the draw that says a pilot is not in a line-up. The late pilot is under **Not in a line-up**, below the heats.
3. Click their name, and use **Move to** to choose a heat. It can be one that has already raced.

They have no result for the rounds they missed, and they are ranked on the ones they fly.

### Pilots who don't turn up {#no-show}

**If nobody has raced yet,** click the cross on their row in the **Entrants** tab. The heats are made again without them.

**If racing has started,** the cross still works for someone who hasn't raced. If they might still arrive, take them out of their heat instead:

1. On the **Format** page, open the **Preview** tab, and click the draw that their heat is in.
2. Click their name, then **Withdraw**.

Nobody else is moved, and their seat stays empty. If they turn up after all, click their name again, then **Put back where the rule puts them**.

### More than one kind of drone {#disciplines}

If some pilots are flying drones that can't race each other, such as Tinywhoops and 5-inch drones, give each kind a **discipline**. Each one is a competition of its own, with its own heats, finals and winner.

1. On the **Entrants** tab, click **Add a discipline**.
2. Type what everyone entered so far is flying, and what else is being flown. Click **Add**.
3. Tick what each pilot flies in. A pilot can be in more than one.

Each discipline then has [a format of its own](./choosing-a-format#names). They run one after another, unless you set them to [take turns](../reference/format#taking-turns).

### Pro and Sport {#classes}

A **class** says how good a pilot is, so that newcomers don't have to race the fastest pilots for the same prize. It isn't for the kind of drone. A pilot has one class for the whole event, the same in every
discipline they fly in.

An event starts as **Open**, which means that everyone races together. To change that:

1. On the **Entrants** tab, click **Split into classes**.
2. Name the first two, such as Pro and Sport, and click **Split**. You can add more afterwards.
3. Choose a class for each pilot in the list. To take it away again, click it a second time. To put everyone who is left in the same one, use the button on the right.

If a pilot has a **Usual class** on the [Roster](#add), and your event has a class of that name, they are put in it for you, both when you split the event and when you enter them later. You can still change it in the list, for this event
alone. Changing their usual class on the Roster doesn't change any event that they are already in.

Classes only change the racing if the format uses them, as [Qualifying split by class](./choosing-a-format#classes) and [Separate qualifying for each class](./choosing-a-format#class-qualifying) do. To remove a class, click the cross beside it. When there are only two, removing either one puts everyone back in Open. If you did it by mistake, click **Undo**.

## Teams {#teams}

You only need teams if you want to show them on the overlays, or [rank them against each other](./choosing-a-format#teams).

1. On the **Roster** page, open the **Teams** tab.
2. Click **Add Team**, and give it a name, a colour and a logo. A square logo works best.
3. Open each pilot in the **Pilots** tab, and choose the team under **Team**.

A pilot can be in one team at a time. If they move to another, the change shows everywhere, including in events that have already been flown.

A team can't be deleted, but it does no harm to leave one that isn't used. You can also rename it and use it again.

## Categories {#categories}

A **category** is a label that you give to pilots, such as Club Members, Over 40 or Beginner. You choose the names, and a pilot can be in as many as you like. Use them to find pilots, and to give a group a leaderboard of its own.

1. On the **Roster** page, open the **Categories** tab.
2. Click **Add a category**, and type its name.
3. Tick the pilots who are in it. To see only the pilots in one category, or those in none, use the list above the ticks.

![The Categories tab, with a tick for each category a pilot is in, and the list of categories beside them](/images/categories.png){width=690}

You can also tick a pilot's categories, or add a new one, in their details on the **Pilots** tab.

Categories never change who races whom. That is what [classes](#classes) are for. Once you have some, you can:

- **enter a whole group in an event** from the [Add pilots](#enter) panel
- **see their places** on the [Format](../reference/format#board) page. Click a board or a ranking, and choose the category beside **Pilots**
- **put their leaderboard on your stream**, such as one for your own club. Choose the category in the [overlay's options](../broadcast/overlays#shared-options)

::: tip Think about the names you choose
An overlay shows the category's name in its title, so choose names you would be happy for viewers to see.
:::

## If a pilot turns up under another name {#aliases}

This only matters if [another timing system](../timer/other-system) runs your races. That system sends a pilot's name with each race, and Lapstream has to know who it belongs to. If the name doesn't match a nickname in
the Roster, it waits on the **Aliases** tab until you say whose it is. [When a pilot isn't recognised](../timer/other-system#pilots) shows what to do.

An **alias** is another name for the same pilot. You can see a pilot's aliases in their details, and you never need to add them for races that Lapstream times itself.

## Removing a pilot {#delete}

Open the pilot and click **Delete**. This deletes their laps and results from **every** event they have flown in, and you can't undo it, so only use it for someone who was added by mistake.

If someone has stopped racing, leave them in the list. They don't appear in an event unless you enter them. A pilot who is an entrant in any event can't be deleted.
