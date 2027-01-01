# Lights on the course

If your gates have LED lights on them, Lapstream can run them. They show pilots and spectators what is happening: one colour while the pilots get ready, another when the race starts, and so on.

It works with any light that runs [WLED](https://kno.wled.ge/), free software that is on most hobby LED controllers. The lights can be on gates and flags, at the launch stands, along the floor, or anywhere else. You can skip this page if you don't have any.

You find it all on the **Lights** tab of the **Track** page.

![The Lights tab: a course at night with its gates lit, and what the lights do at each moment beside it](/images/track-lights.png)

## Before you start {#before}

Set each light up in its own WLED app or web page, at home rather than at the event:

- **Connect it to your network.** It has to be the one that the race laptop is on.
- **Give it a name** you will recognise, such as the number painted on the gate. Lapstream shows the same name.
- **Set how many LEDs it has**, and **how bright it is**. Lapstream never changes either of them. If a light runs on a battery, its brightness decides how long that lasts.

## Finding your lights {#find}

1. Open **Track** and click the **Lights** tab, then **Your lights**.
2. Click **Find lights**. It takes a few seconds.
3. To see which light is which, click **Flash it** beside one. It flashes for 3 seconds.
4. Click **Add** beside each light that you want to use, or **Add them all**.

You only do this once. Lapstream remembers your lights, and uses them at every event.

If a light isn't found, check that it is on, and connected to the same network as the laptop. If it is and still doesn't show, click **A light wasn't found?** and type its network address, which the light's WLED app shows.

Click a light in the list to say where it is, to flash it again, to [replace it](#replace), or to remove it. If you choose **Not in use**, the light goes off, and Lapstream leaves it alone until you use it again.

## Matching lights to gates {#match}

If Lapstream knows which gate each light is on, the lights can [follow the leader](#leader) round the course. Without that, every light on the course does the same as the others, so you can leave this out.

You need the event's [track](./track#draw) drawn and saved first, with its gates. Then, once the gates are standing:

1. Open **Your lights** and click **Match lights to gates**. One of your lights starts flashing.
2. Look for it on the course, then click the same gate in the picture. You can choose it from a list instead.
3. The next light starts flashing. Carry on until you have done them all.

Click **Skip this light** if you can't see the one that is flashing. You can click **Stop matching** at any time, and the ones you have done are kept.

A gate that is two or three high can have a light on each level. A [dive gate](./track#dive-gates) that has to be left by a certain side can have one on its top and another on its exit. If one controller runs both, match it to the top. Each event has its own matching, as the gates stand somewhere else each time.

![Matching lights to gates: one light is flashing, and the gates already matched are lit in the picture](/images/track-lights-match.png)

### If a light fails {#replace}

You can put a spare in its place. Turn the spare on, click the light that failed in the list, then click **Replace it**. If the spare isn't shown, click **Find lights**. Click **Use this one** beside it, and it takes over the other one's gate.

## Choosing what they do {#look}

What the lights do during a race is called a [look](../reference/glossary#look). Open **What the lights do** and choose one from the list. There are three to start with. **Calm, no flashing** is a good choice for somewhere that flashing lights would be a problem.

To change a look, click one of its moments. The course beside it shows you how it looks as you change it. To see it on your real lights as well, click **Show on your lights**.

| Moment | When it is |
|---|---|
| **Between races** | While no race is staged |
| **Getting ready** | From when a race is staged |
| **Countdown** | From when the start is armed, until the tone |
| **Start** | For 2 seconds after the tone |
| **Racing** | Until the race ends |
| **Finish** | For 15 seconds after the race ends |

Each moment has an effect, up to two colours, and a speed. **Blink** never goes faster than about two flashes a second, as faster flashing can cause seizures in people with photosensitive epilepsy.

- **To see a whole race**, click **Play a sample race**. Four drones fly the course, and the list shows which moment it has got to. Click a moment to stop the race and change that one.
- **To see it all on your real lights**, click **Show on your lights** above the picture. They then do whatever the picture does, with your changes as you make them, until you click it again or leave the page. You can do this at any time except during a race, and you don't need to have a race set up. When a race's start is armed, the lights go back to following the race.

Your changes belong to this event. To use the same look at another one, click **Saved looks**, type a name and click **Save**. You can then choose it from the list at any event.

## Following the leader {#leader}

The lights can show who is leading, in the colour of that pilot's video channel. Open **When a pilot leads** and choose one:

- **Each gate, as the leader goes past.** A gate turns the leader's colour once they have flown it, and keeps it until another leader comes through. When the lead changes, you see the new colour spread round the course. The lights have to be [matched to gates](#match).
- **All of them, at the end of each lap.** Every light on the course turns the leader's colour for 3 seconds.
- **Nothing.** The lights keep to what you chose for **Racing**.

Lapstream only knows where a pilot is when they pass a timer. With one timer, the whole course changes together, once a lap. With [split timers](../timer/#split-timers), each part of the course changes as the leader gets to the end of it.

Nobody leads in time trials, so the lights keep to **Racing** there.

## On the day {#on-the-day}

There is nothing to click. The lights follow the [active event](./events), whichever way its races are timed.

If a light stops answering, the **Dashboard** and the **Lights** tab both say so. The race isn't affected. When the light comes back, it joins in again within a few seconds.
