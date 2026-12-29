# Your network and passwords

Phones, tablets and other computers reach Lapstream over your network. At a venue, spectators may be on that network too. This page has some suggestions for keeping them away from the race, and for who to give each password to.

None of it is needed to run a race, and every club's setup is different, so take whatever suits yours. If you run everything on one computer at home or at a small practice, you probably don't need any of it.

## Consider a separate network for the race {#own-network}

Anyone on the same network as Lapstream can open its overlays, try passwords, and connect to some timers directly. Passwords also cross the network unencrypted, so someone with the right tools could read one as it is typed in on a phone.

If that worries you, the best protection is a network that only your crew can join. It can still reach the internet, so your stream goes out as normal. Here are two ways to do it.

### A small router of your own

This is often the easiest, as it works the same at every venue and you don't need any help from the people who run it.

- **To connect it,** run a cable from the router's internet port (often marked **WAN**) to the venue's network. Some travel routers can join the venue's Wi-Fi instead.
- **What to put on it:** ideally everything for the race, which means the computer that runs Lapstream, the timers, the lights, the OBS computer and the judges' devices. Cables are more reliable than Wi-Fi, so they are worth using where you can.
- **For its Wi-Fi,** we suggest a strong password that only the crew know. WPA3 is the safest setting if all your devices can use it, and WPA2 is fine if not.

Your devices can then reach the internet through the venue's network, but devices on the venue's network can't normally open a connection to yours. Port forwarding would let them in, so it is best left off.

It's a good idea to try it at home first. A timer or light that has a fixed address may need a new one to match your router.

### The venue's guest network

If you, or someone helpful, can change the venue's router, spectators could use its guest network while the race uses the main one.

It is worth checking that the two are really kept apart. Connect a phone to the guest Wi-Fi, and try the link that the Lapstream window shows under **On other devices (same network)**. If the page loads, spectators can reach Lapstream too.

::: tip What about a separate subnet?
That can work as well, but only if the router blocks traffic between the two. A different range of addresses doesn't keep anyone out by itself. The phone test above will tell you.
:::

## Who to give each password to {#passwords}

You set the passwords by clicking your name at the top right, then **Passwords**.

- **The admin password** opens everything, so we suggest that only the race director has it.
- **The head judge and judge passwords** open only the judging pages. Judges can sign in on their own devices, with the link under **On other devices (same network)** in the Lapstream window.

It is safest not to use a password that you use anywhere else. If you think someone has found one out, you can change it at any time, which signs out everyone who was using it.

## Being an admin on another device {#admin-elsewhere}

The admin password normally works only on the computer that runs Lapstream. If someone finds it out, they can't use it from their own phone or laptop. Most race directors use one computer, so we suggest leaving it like this.

If you do need an admin on another device, such as an assistant with their own laptop:

1. On the computer that runs Lapstream, click your name at the top right, then **Passwords**.
2. Tick **Let an admin sign in from other devices**.

You can untick it when they have finished. They can't do anything as an admin on that device from then on, and judges aren't affected.

You can only change this on the computer that runs Lapstream.
