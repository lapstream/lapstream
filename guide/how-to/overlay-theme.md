# Choosing the overlays' look

Every overlay draws in its event's **theme**, which sets its colours, its corners and the
keyline around the screen. There are three:

- **Default (navy)**: dark navy panels with an amber keyline.
- **Green and gold**: racing green panels, a champagne gold keyline and gold corner marks on
  the pilot grid's tiles.
- **Light**: cream panels with deep navy text, rounder corners and no keyline.

On top of the theme, an event can have its own **overlay CSS**: a stylesheet that changes
only what that event wants different, such as its own colour or font.

The overlays need OBS 31 or later.

## Choose a theme {#theme}

1. Click **Events** in the top bar.
2. Click the pencil on the event's card.
3. Under **Overlays**, choose a **Theme**, then click **Save**.

If the event is active, overlays already open in OBS change straight away.

::: warning The light theme and dark video
The event's name at the top left and the headings of the full-screen boards are drawn straight
onto the scene, with no panel behind them. Each theme's background picture is in tones its text
reads on, but over live video the light theme's navy text is hard to read wherever the footage
behind it is dark.
:::

## Change part of a theme {#override}

1. Write a `.css` file that sets the values you want to change on `.overlay-root`. For
   example, a red accent and no keyline:

   ```css
   .overlay-root {
     --overlay-accent: #d62839;
     --overlay-keyline-width: 0;
   }
   ```

2. Click **Overlays** in the top bar.
3. In the **Overlay CSS override** card, choose your file. It is saved for the active event
   straight away, and every overlay loads it.

Anything the file doesn't set comes from the theme. To go back to the theme alone, click
**Remove override**.

Some things to know:

- **Don't wrap the file in `@layer`.** The overlays' own styles are in layers, and plain CSS
  outside them always wins. Inside a layer, your rules can lose to the theme.
- **The values a theme sets** are listed at the top of `frontend/styles/overlays/tokens.css`,
  under THEME: the ground, panel and text colours, the accent, the state and result colours,
  the font, the keyline width and the corner radius. Set ground, panel and text, and the
  surfaces, borders and dimmer text are worked out from them.
- **A font of your own:** install it on the computer that runs OBS, then name it in the file:

  ```css
  .overlay-root {
    --overlay-font: "Your Font", sans-serif;
  }
  ```

- **Pilots' channel colours** stay the same in every theme. They follow Betaflight's LED
  colours, so a pilot's colour on screen matches their quad.
