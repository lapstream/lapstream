# Lapstream logo

The mark is a looped script "l" flown as one light trail: amber up the climb, magenta round
the loop, cyan out of it, with the craft as a dot at its head. Where the loop passes over the
climb, the climb is cut, like a flyover on a track map. The wordmark is Outfit SemiBold, all lowercase; in running text the name keeps its
capital, Lapstream.

| File | Use |
|---|---|
| `lapstream-logo-on-dark.svg`, `-on-light.svg` | The mark and wordmark, in colour |
| `lapstream-logo-black.svg`, `-white.svg` | One colour: print, stickers, shirts |
| `lapstream-mark-*.svg` | The mark alone, in the same four versions |
| `lapstream-icon.svg`, `-512.png`, `.ico` | App icon and favicon: the mark on a dark rounded square |

The app's copies are `frontend/public/assets/lapstream-logo.svg`, `frontend/public/favicon.svg`
and `electron/assets/lapstream-logo.svg`, `lapstream-icon.ico` and `lapstream-icon-512.png`; copy
them again after a rebuild.

## Rules

- The mark sits beside the wordmark and never stands in for its L.
- Use the on-light colours on light backgrounds: the on-dark amber and cyan are too pale there.
- Keep the files as built; change `build.js` instead and rebuild.

## Colours

| | On dark | On light |
|---|---|---|
| Climb | `#FFB547` | `#B56A00` |
| Loop | `#FF5CA8` | `#C4246F` |
| Exit | `#35D0E5` | `#0B7F91` |
| Head and wordmark | `#F2F4F7` | `#15171C` |
| Icon ground | `#0E1116` | |

## Rebuilding

`npm install`, then `npm run build`, in this folder. The wordmark is written as outlines, so
the files need no font installed. Outfit is under the SIL Open Font License 1.1, which allows
its outlines in a logo.
