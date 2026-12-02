// Sizing the event's logo and its sponsors' logos on the overlays. The logos themselves are the
// active event's, uploaded on its Branding view and on the feed as `event.logo` and
// `event.sponsors`, each `{ src, alt, w, h }` with its natural size read from the file by the
// server, so a layout can be sized before the images load: a row that sized itself as they
// arrived would visibly reflow on air.

// The event logo's box in the title block: the accent bar's height, and four times that wide.
// Twice left a 4:1 wordmark, the commonest shape of event logo, at half the bar's height.
const TITLE_LOGO_H = 66;
const TITLE_LOGO_MAX_W = 4 * TITLE_LOGO_H;

// The title block's logo size: the bar's full height, so the two share top and bottom edges,
// unless that would make it wider than its box. A wider logo shrinks to the box's width and is
// centred beside the bar; at full height a 7:1 wordmark ran to 460px and pushed the title's
// lines into the scene below.
export function titleLogoBox({ w, h }) {
  const height = Math.min(TITLE_LOGO_H, TITLE_LOGO_MAX_W * (h / w));
  return { width: Math.round(height * (w / h)), height: Math.round(height) };
}

// Size a logo to a constant AREA rather than a constant height or width.
//
// Logos run from square to 6:1 wordmarks, and neither of the obvious rules survives that
// spread. Equal height makes the wordmarks enormously wide and leaves the square marks looking
// small; equal width does the reverse and reduces a long wordmark to a hairline. Equal area is
// the standard broadcast answer because it matches what the eye actually weighs -- the ink on
// screen -- so a square logo and a long wordmark read as equally important, which is what a
// sponsor has paid for.
//
// Height falls out as sqrt(area / aspect); width is the aspect times that.
export function equalAreaBox({ w, h }, area) {
  const aspect = w / h;
  const height = Math.sqrt(area / aspect);
  return { width: Math.round(aspect * height), height: Math.round(height) };
}
