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

Click a light in the list to say where it is, to flash it again, or to remove it. If you choose **Not in use**, the light goes off, and Lapstream leaves it alone until you use it again.

## Choosing what they do {#look}

What the lights do during a race is called a [look](../reference/glossary#look). Open **What the lights do** and choose one from the list. There are three to start with. **Calm, no flashing** is a good choice for somewhere that flashing lights would be a problem.

To change a look, click one of its moments. The course beside it shows you how it looks as you change it.

| Moment | When it is |
|---|---|
| **Between races** | While no race is staged |
| **Getting ready** | From when a race is staged |
| **Countdown** | From when the start is armed, until the tone |
| **Start** | For 2 seconds after the tone |
| **Racing** | Until the race ends |
| **Finish** | For 15 seconds after the race ends |

Each moment has an effect, up to two colours, and a speed. **Blink** never goes faster than about two flashes a second, as faster flashing can cause seizures in people with photosensitive epilepsy.

- **To see a whole race**, click **Play a sample race**. This is only on the screen.
- **To try a moment on your real lights**, open it and click **Show this on your lights**. They show it for 10 seconds. You can't do this while a race is on.

Your changes belong to this event. To use the same look at another one, click **Saved looks**, type a name and click **Save**. You can then choose it from the list at any event.

## On the day {#on-the-day}

There is nothing to click. The lights follow the [active event](./events), whichever way its races are timed.

For now, every light that is in use does the same as the others.

If a light stops answering, the **Dashboard** and the **Lights** tab both say so. The race isn't affected. When the light comes back, it joins in again within a few seconds.
