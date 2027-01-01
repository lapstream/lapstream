# Choosing the overlays' look

Every overlay draws in its event's **theme**, which sets its colours, its corners and the
keyline around the screen. There are three:

- **Default (navy)**: dark navy panels with an amber keyline.
- **Green and gold**: racing green panels, a champagne gold keyline and gold corner marks on
  the pilot grid's tiles.
- **Light**: cream panels with deep navy text, rounder corners and no keyline.

On top of the theme, an event can pick its own **theme colours**, and have its own **overlay
CSS**: a stylesheet for anything more, such as its own font. All three are the event's own
branding, with its logo and sponsors, so duplicating the event brings them with it.

The overlays need OBS 31 or later.

## Choose a theme {#theme}

1. Click **Events** in the top bar. For an event that isn't the active one, open it from
   [All events](../event/events#all-events) instead.
2. Click **Colours**.
3. Choose a **Theme**. It saves straight away.

If the event is active, overlays already open in OBS change straight away; if not, they change
when you make it active.

Each theme brings its own picture, drawn behind the overlays. The event's name at the top left
and the headings of the full-screen boards sit straight on it, with no panel.

## Use your own picture {#picture}

1. On the event's **Images**, under **Scene picture**, click **Upload a scene picture** and
   choose a photo. It is scaled down to fit the 1920 by 1080 screen and saved straight away.
2. Check the preview: the event's name is drawn on it in the theme's text colour. Choose a
   picture that reads under it: a dark one for the two dark themes, a light one for Light.

The picture stays the event's if you change the theme. **Use the theme's picture** goes back to
the theme's own. A source keyed over live video doesn't draw a picture at all: untick **Show
background image** in the overlay's settings on the **Broadcast** page.

## Pick the event's colours {#colours}

1. On the event's **Colours**, pick a colour for any of the ground,
   panel, text, accent and state colours, or set the keyline width or the corner radius.
   The **i** beside each says where it shows.

Each change saves straight away, and if the event is active every open overlay follows, so
pick before the event.
Anything you don't pick stays the theme's, and **Reset** puts one back; your picks stay if
you change the theme later.

The card checks each pick as you make it: text must stand out from what it's drawn on by at
least 4.5 to 1, and a colour that carries a meaning by 3 to 1. It lists anything that falls
short, but doesn't stop you.

## Change part of a theme with CSS {#override}

1. Write a `.css` file that sets the values you want to change on `.overlay-root`. For
   example, a red accent and no keyline:

   ```css
   .overlay-root {
     --overlay-accent: #d62839;
     --overlay-keyline-width: 0;
   }
   ```

2. On the event's **Overlay CSS**, choose your file. It is
   saved for the event straight away, and every overlay loads it while the event is active.

Anything the file doesn't set comes from your picked colours, then the theme. To go back to
those alone, click **Remove override**.

Some things to know:

- **Don't wrap the file in `@layer`.** The overlays' own styles are in layers, and plain CSS
  outside them always wins. Inside a layer, your rules can lose to the theme.
- **The values you can set** are listed under [Write a whole theme](#write-a-theme), below.
- **A font of your own:** the overlays draw in Barlow, which comes with Lapstream, unless your
  file names another. Install yours on the computer that runs OBS, then name it in the file, and
  every overlay uses it:

  ```css
  .overlay-root {
    --overlay-font: "Your Font", sans-serif;
  }
  ```

- **Pilots' channel colours** stay the same in every theme. They follow Betaflight's LED
  colours, so a pilot's colour on screen matches their quad.

## Write a whole theme {#write-a-theme}

A theme of your own is overlay CSS that sets every value below. Upload it as in
[Change part of a theme](#override); the built-in theme underneath then shows only where your
file leaves something out.

| Value | What it is |
| --- | --- |
| `--overlay-ground` | The colour behind everything |
| `--overlay-panel` | The surface most graphics draw on |
| `--overlay-text` | The main text colour |
| `--overlay-accent` | The show's own colour: the keyline, badges, small labels |
| `--overlay-positive`, `--overlay-warning`, `--overlay-danger` | A gain or a good state, something needing attention, a penalty or a fault |
| `--overlay-state-staging`, `--overlay-state-finished` | The race status card's two states with no other meaning |
| `--overlay-identity-lightness-minimum`, `-maximum` | How light a team's colour may be drawn, from 0 to 1: a floor for a dark theme, a ceiling for a light one |
| `--overlay-personal-best-background`, `--overlay-record-background`, `--overlay-regular-background` | A personal best, an event record and an ordinary time, each with a `-text` colour drawn on it |
| `--overlay-pace-group-c1` to `-c8`, `--overlay-pace-group-none` | The pace groups, in this order, and a pilot with no time yet |
| `--overlay-font` | The typeface of every overlay; Barlow unless you set it |
| `--overlay-keyline-width` | The keyline around the screen; `0` for none |
| `--overlay-radius` | The corners of a panel; smaller parts take a fraction of it |
| `--overlay-scene-image` | The picture behind an overlay page when it shows one, as `url("...")` |

Set ground, panel and text, and the raised surfaces, borders, hairlines, dimmer text and
shadows are worked out from them, darker or lighter to suit.

Each colour should read on what it's drawn on:

- **Text**, and the accent and state colours, which are also drawn as text: at least 4.5 to 1
  against the ground and every surface.
- **A mark read by colour alone**, such as a pace group or a result: at least 3 to 1 against
  the panel.
- **Neighbouring pace groups** stay apart for colour-blind viewers. Keep a built-in theme's
  order and change only lightness, as the light theme does.

To check a theme, open `/overlay/_gallery` in the app: it shows every graphic, and the
theme's colours as swatches at the top. Your overlay CSS doesn't load there, so look at the
graphics themselves, on the Broadcast page or in OBS, too.

The pilot grid's tiles also leave `.pilot-tile::before` and `::after` free for decoration.
Green and gold draws its gold corner marks there:

```css
.overlay-root .pilot-tile::after {
  content: "";
  position: absolute;
  left: 0;
  bottom: 0;
  width: 24px;
  height: 24px;
  background: var(--overlay-accent);
  clip-path: polygon(0 0, 0 100%, 100% 100%);
}
```
