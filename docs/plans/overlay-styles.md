# Overlay stylesheet: review and plan

The overlays' CSS (`frontend/styles/overlays/`) reworked so an organiser with moderate CSS can
theme it, three built-in themes ship with the app for an event to choose from, and a theme
customiser can follow. Phases 1–3
change no pixels; the golden images (`e2e/goldenImages.spec.js`) are the check that they
didn't. Each phase is its own commit, or several.

## What the review found

- **Comments.** 29% of the 7,300 lines are comments: 59% of `scenes.css`, 55% of
  `tokens.css`. About 47 are history ("used to", "the old file", "no longer"). Some are
  wrong: `scenes.css` points at a `widgets.resets` sub-layer that no longer exists, two
  comments on `.overlay-strip` contradict each other about the status slot, and one block
  sits over no rule.
- **The panel is opt-out.** `.overlay-widget > div` paints a panel on every widget; 12
  widgets are excluded by name in a `:where()` list and two more switch it off with
  overrides further down.
- **Tokens.** 149 in `tokens.css`, 257 across the overlay CSS. The alias block
  (`--pacecard-*`, `--timing-*`, `--delta-*`, `--lap-*`, `--leaderboard-*`, ...) mostly gives
  a core token a second name used once: 63 tokens are used once, 26 twice. Widget layout
  variables (`--lineup-*`, `--timing-col-*`) sit beside theme colours as if they were the
  same kind of thing.
- **A dark ground is assumed outside the tokens.** About 45 literal colours in the widget
  files, mostly white-at-an-alpha hairlines and near-black marker fills (track bar, track
  lanes, track map, pace cards, recap). In JS, `readableAccent()` (`lib/overlayColor.js`)
  lightens a team colour until it reads on navy, the pilot tile falls back to a literal
  `#7f5af0`, and channel colours arrive from the server as hex
  (`server/services/channelColor.js`), so no stylesheet can change them.
- **Names.** Two prefixes for one thing (`ov-`, `overlay-`); `gal-`; `trackbar` and
  `tracklanes` against `track-bar.css` and `overlay-widget--track-bar`; `--pace-card` against
  `--pacecard-*`; `--ov-track-*` meaning letter-spacing; `--ov-text-*` meaning a colour
  (`-muted`) or a size (`-small`). The pilot grid uses bare global names: `.laps`, `.deltas`,
  `.traps`, `.channel`, `.sparkline`, `.group-left`, `.position-1`. Empty and duplicate rules
  (`.group-identity {}`, `.team-name {}`, `.team-logo` twice).
- **The admin palette reaches the overlays.** `main.jsx` loads `globals.css` on every route,
  so the admin's `--accent` sits on `:root` under the pilot tile's own inline `--accent`.
- **The keyline.** `--frame-color: #fcb026` in `frame.css`, called orange, amber and gold in
  different places. It is already the show's accent: the heat lineup's and recap's badges use
  it too.

## Decided

- **Breaking old per-event sheets is fine.** No one outside this project has one. No aliases
  for old token or class names (AGENTS.md 12); `.tabular-nums` goes too.
- **OBS transforms don't constrain the geometry.** They take a minute to change when a scene
  is set up; using the canvas well comes first. Tile sizes may change, with
  `docs/overlays.md` updated to say so.
- **The keyline stays as a theme's accent and can be switched off:** `--overlay-accent` for the
  colour, a width a theme can set to 0. With no keyline the tiles may take the margin back.
- **Wrappers stay.** A wrapper is a hook for a theme; what limits a theme is geometry
  repeated across elements (the 42px badge restated in the identity pill's padding).
- **Decoration hooks come back on purpose.** The pilot tile once had empty children for
  decoration (a flash of colour in a corner); they have gone. Proposed: `.pilot-tile::before`
  and `::after`, which nothing uses today and no markup tidy can remove, used by the
  green-and-gold theme and shown in the gallery, so they are seen to be in use.
- **Three built-in themes:** the default navy, a green and gold one (named for its colours,
  not a team) and a light one. The light theme is the structural test: a faint border or a
  white hairline that only works on navy shows up there and nowhere else. See "The built-in
  themes" below.
- **The theme is an event setting; the override CSS goes on top.** An event picks one of the
  built-in themes, saved on the event and read by the overlays with the active event; with
  no active event they use the default. The event's override CSS, uploaded as now, applies
  over the theme and holds only what the event changes; with none, the theme applies as it
  is. A theme is branding for the whole event, like the override CSS, so it is not an
  overlay option in the URL.
- **Themes sit in a cascade layer; the override CSS sits in none.** Every overlay rule is
  already in an `overlays.*` layer, and unlayered CSS beats any layered rule whatever its
  selector, so the override CSS wins without matching the theme's specificity. The guide
  says not to wrap the override CSS in `@layer`: inside one of our layer names its rules
  would fall back under that layer's order.
- **`?theme=` goes.** It loaded any `overlays-<key>.css` in `data/overlay-css/` in place of
  the event's override CSS; the event setting replaces it.
- **No theme ships a font.** The font stays a theme token. An event that wants its own font
  installs it on the OBS machine and names it in its override CSS; the guide says how.
- **`color-mix()` is fine.** Race directors keep OBS current, and OBS 31 onwards has a
  browser source well past Chromium 111. The guide states OBS 31 as the minimum. No
  on-screen notice for a browser without it.
- **Channel colours are the same in every theme.** They follow Betaflight's LED colours
  (betaflight.com/docs/wiki/guides/current/LED-Strip-Functionality), so a pilot's colour on
  screen matches their quad. They may be brighter or more saturated, but a theme doesn't set
  them. The pace-group colours are a theme's own.
- **The contrast test checks graphics too**, at 3:1 on a panel, as a trial: if it rules out
  colours that look right, it goes.
- **A team colour is made readable in CSS, not JS.** "The server calculates" was written for
  data, but fits styles too: the overlays take the colour as given and the stylesheet holds
  its lightness to a range the theme sets, with relative colour syntax (Chromium 119, inside
  OBS 31). `readableAccent()` goes. Two theme tokens set the range,
  `--overlay-identity-lightness-minimum` and `-maximum`; a derived
  `--overlay-identity-lightness` clamps `l` between them, used once, in `.overlay-identity`.
  It clamps OKLCH lightness, not WCAG luminance, and a lifted saturated colour outside sRGB
  is clipped back in, which is why the default floor is 0.65, not the 0.57 that the JS
  floor's luminance would give: below it pure blue falls under 3:1. A channel colour is not
  clamped, being the same in every theme.
- **The admin's CSS and the overlays' stay separate.** So the channel colours are listed
  once, in `server/services/channelColor.js`, and both draw the hex the feed sends; the
  overlays' copy in `tokens.css` went, rather than moving the list into CSS that both load.
- **The race status card's states get theme tokens of their own.** Its accent colours the
  figure, one per state, so the state reads without the word. *Staging* and *finished*
  were channel violet and blue, which are pilot identities and don't read on cream; they
  become `--overlay-state-staging` and `--overlay-state-finished`, which each theme picks to
  read on its own ground.
- The admin's `globals.css` and `tokens.css` are out of scope.

## The built-in themes

The default is the navy the overlays have today. The other two are below. Reference images are Karl's own collection and stay out of the repo; only the colours are
taken from them.

**Green and gold (dark)**, from a racing car's livery rather than its team's website: a very
dark racing green body, carbon black, champagne gold decals in angular facets, and a single
red-orange point.

- Ground near-black green (about `#0d1613`), panels racing green (about `#16261f` to
  `#1b3a35`), raised surfaces mixed towards a muted sage (about `#46665d`).
- Text a warm off-white, not pure white.
- Accent champagne gold (about `#d6bc8a`): the keyline, badges, eyebrows.
- Red-orange only where something is wrong: penalties and faults.
- Shape: small radii and hard angles. The tile's decoration hooks draw a gold facet in a
  corner, after the decals.

**Light**, from a retro dashboard design: warm cream, deep navy and a few saturated
mid-tones.

- Ground warm grey-cream (about `#e9e6dd`), panels lighter cream (about `#f2efe8`), separated
  by tone and soft shadow rather than borders.
- Text deep navy (about `#1f2d55`), not black; the heaviest display weight, uppercase.
- Accents marigold, plum, violet and coral (about `#f6ae3a`, `#b04e7f`, `#6a5aaa`, `#f26f6f`).
  Personal-best green and record purple keep their meaning, darkened for a light ground.
- Shape: generous radii (about 10px), no keyline by default.

What the light theme already shows: marigold on cream is under 2:1, so the pace-group
colours validated on navy can't be reused, and each theme has its own. The channel colours
can't change, so on cream they are as they are (see "Decided").

What building it in phase 4 showed: the accent and state colours are drawn as text as well
as fills, so on cream they must be dark enough to read as text. Its accent is plum, not
marigold, and its green, amber and red are deep; text on them is the cream ground. Its
colours are in `frontend/styles/overlays/themes/light.css`; its pace groups are the default's hues
darkened, checked for colour blindness in phase 6.

## Phases

1. **Comments.** *Done.* Cut the history, fix the stale and orphaned comments, keep reasoning worth
   keeping in `docs/overlays.md` rather than the CSS. Delete the empty and duplicate rules.
2. **Names.** *Done.* Every class and custom property is written out in full words, because
   a short name makes its reader translate it first: `--canvas-width`, not `--canvas-w`;
   `-padding`, `-background`, `-minimum`, `header`, not `-pad`, `-bg`, `-min`, `head`. The
   long names stay readable through spacing, grouping and comments, not by shortening
   them. One prefix, `overlay-`, for tokens (`--overlay-text`), shared classes
   (`.overlay-eyebrow`) and the scene's structure (`.overlay-root`). The type scale uses
   CSS's own size words (`--overlay-font-size-x-large`). The pilot grid's bare names are
   under `pilot-tile__` and `pilot-grid__`. Kept: whole-word block names that differ from
   their file (`recap`, `lineup`, `team-board`), the grid names `2x2` and `3x2`, `-rgb`
   (retired in phase 4), and design words such as eyebrow, rung and plinth.
3. **Structure.** *Done.* Three kinds of variable, each in one place:
   - *Theme tokens*, the only ones a theme sets: ground, panel, text, accent, positive,
     warning, danger, the three result colours, the channel and pace-group colours, font,
     keyline width.
   - *Derived tokens*, the second tier of `tokens.css`, never set by a theme.
   - *Widget variables*, declared on the widget's root in its own file.

   The alias block is gone; widgets name theme or derived tokens. The panel is opt-in
   (`.overlay-panel`) and the exclusion list is gone. `--overlay-accent`,
   `--overlay-keyline-width` and `--overlay-danger` are theme tokens. Moved to phase 4,
   because each changes pixels: the literal colours in the widget files, which are mostly
   near-duplicate white alphas and shadows better merged than named one by one; merging
   `--overlay-ok` and `--overlay-warn` into positive and warning, whose values differ; and a
   radius token, since the radii run from 2 to 14px.
4. **Derivation.** *Done.* A theme sets ground, panel and text (`--overlay-surface-1-rgb`
   is gone); surfaces, borders, hairlines, muted and dim text, shadows and the composite
   skin are mixed from them in oklab. The widget files' literal colours are derived tokens,
   the white alphas merged onto four steps (scrim, hairline, hairline-strong, outline) and
   the marker fills onto the panel and raised surface. `--overlay-ok`, `-warn` and `-fault`
   merged into positive, warning and danger; the radii onto `--overlay-radius` and its half
   and quarter. Text on the accent or a state colour is `--overlay-text-inverse`, the
   ground. The stat cards' record and battle accents moved off channel colours onto the
   accent and danger. `e2e/themeContrast.spec.js` checks every shipped theme. The light
   theme is in `server/assets/overlays-light.css`, not yet applied to anything.
5. **Theming outside the CSS.** In two parts.
   - *Team colours.* *Done.* `readableAccent()` is replaced by `.overlay-identity`, the
     lightness clamp in CSS (see "Decided"), with the JSX's fallback colours. The overlays'
     copy of the channel colours is gone; the bracket's next race and ironman star, and
     the tile's channel label, which borrowed them, use the accent and the place badge.
     The race status card's staging and finished accents are theme tokens.
   - *The JSX's literal colours.* *Done.* The pilot tile's sector pills and sparkline dots
     take the result tokens by class (an ordinary sector moved from amber to the regular
     result colour, as the tile's lap times have); the tower's and leaderboard's colour dots
     are `.overlay-identity`; the tower's overtake flash is a class on positive and danger,
     not framer animating fixed greens and reds. The track line (`TrackLine.jsx`) keeps its
     own colours: the admin's tracing page draws it without the overlays' stylesheet, and a
     light line inside a dark edge reads on cream as on navy.
6. **The built-in themes, chosen per event** (see "Decided"):
   - *Done.* The green-and-gold and light sheets bundled with the overlay CSS, each in a
     theme layer and selected by an attribute on the root. The light theme moves out of
     `server/assets/`, which holds the demo's files. `e2e/themeContrast.spec.js` checks all
     three. Green and gold keeps the default pace groups (c6 and "none" lightened for a green
     ground).
   - *Done.* Both new themes' pace groups checked for colour blindness against the default:
     worst neighbouring pair, ΔE2000 under Machado 2009 simulation, 10.2 for the default and
     green and gold, 10.1 for light (under Viénot 1999: 14.7, 14.7 and 13.0). The 8.4 once
     recorded for the default couldn't be reproduced by either method, so tokens.css now
     gives the Machado figure.
   - *Done.* The theme as an event setting: a column on the event, a picker in the Edit
     event dialog, and the overlays reading it from the feed's event block.
   - *Done.* `?theme=` removed, with the code and docs that mention it.
   - The demo event sets a theme and can be switched to any of the three. It is left on the
     default for now.
   - *Done.* The guide: choosing a theme, and writing override CSS on top of one (no
     `@layer`; a font installed on the OBS machine), in `guide/how-to/overlay-theme.md`.
   - Open from phase 4: the demo's sponsor logos are drawn for a dark ground.
   - *Done.* Each theme has its own background picture, `--overlay-scene-image`: the title
     block and the boards' headings sit on it with no panel, so the light theme's navy text
     needs a light picture. The green and light ones are the default's photo re-tinted, as
     stand-ins until Karl makes his own. Uploading one per event can come later. In OBS the
     scene's own picture is behind the overlays, and choosing one that suits the theme is
     the organiser's; the guide says so.
   - Open: the demo's event logo has a white wordmark, unreadable on the light picture, as
     the sponsor logos are.
7. **Style guide.** *Done.* The gallery (`/overlay/_gallery`) has a theme switch, draws its
   scene and photo backdrops from the theme, and opens with the theme tokens as swatches and
   the decoration hooks named. The guide's "Choosing the overlays' look" ends with writing
   a whole theme: each token, the contrast it needs, and the hooks.
8. **Theme customiser.** *Done.* Decided with Karl:
   - **Its own values, in its own layer.** The picked values are saved on the event
     (`events.overlayThemeValues`, JSON, token to value), published in the feed's event
     block, and applied by the canvas in an `overlays.customiser` layer after the themes:
     theme, then picked values, then the override CSS, which stays unlayered and is never
     rewritten. Writing into the override file was turned down: it holds hand-written CSS a
     picker would clobber.
   - **The main values only:** ground, panel, text, accent, positive, warning, danger, the
     two race-status states, keyline width and corner radius. Results and pace groups are
     validated sets and stay the theme's; override CSS can still set them.
   - **Saved as you pick,** like the Branding view's other cards: the open overlays are the
     preview, so it is meant for before the event.
   - The server accepts only those tokens, a colour as `#rrggbb` and a length as whole
     pixels in a range, so the values are safe to write into a stylesheet.
   - A card on the Overlays page's Branding view, for the active event: a picker per value
     starting from the event's theme, a reset for each and for all, and the contrast test's
     rules checked as you pick (text 4.5:1, marks 3:1), warning rather than refusing. The
     values stay when the theme changes. The card reads the theme's own values from
     `tokens.css` and the theme sheets, which it imports; their names are all `--overlay-`,
     so they don't touch the admin's own tokens.
