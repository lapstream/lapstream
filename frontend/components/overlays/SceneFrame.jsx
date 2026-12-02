import { equalAreaBox } from "@/lib/logos";
import { useRace } from "./RaceDataProvider";
import { SessionTitle } from "./SessionTitleWidget";

// The show's chrome: the orange keyline, the two permanent brand marks, and the sponsor
// row. Drawn by OverlayCanvas, so every scene gets an identical frame without any page
// listing it -- which is the whole point. Branding that each overlay assembled for itself
// would be branding that drifts the first time one of them is retuned.
//
// It was baked into the background JPEG before this. That works for exactly one geometry:
// every scene reserves a different band, so it needed a bespoke export each, a sponsor
// change meant re-cutting all of them, and -- the part that actually bit -- the layout had
// no idea the strip was there, so the lineup cards centred themselves into space the
// sponsor bar was sitting in. Drawn here, the reserved bands are tokens the scenes can
// measure against, and the backgrounds go back to being photographs.
//
// The keyline is the same on every frame of the broadcast. The title block and the sponsor row
// read the feed (the active event's logo and sponsors, uploaded on its Branding view), which is
// the point of them being here: they have to say the same thing in the same place on every
// scene, and a scene that had to place them for itself is a scene that could place them
// differently.

// The area each sponsor's mark is drawn at, sized for eight sharing the band.
// The grid scenes pass `GRID_SPONSOR_AREA` instead: their row shares its band with other
// graphics and has roughly half the height, so the same logos would not fit.
const SPONSOR_AREA = 9000;
// The six-pilot scene is the binding case: its row shares the bottom band with the
// fastest-lap and battle cards, which leaves about 1066px, and eight logos at 6000 came to 1177.
export const GRID_SPONSOR_AREA = 5000;

// One logo, sized to its equal-area box.
//
// The box is set on the element rather than left to the image's intrinsic size because two
// files of one width can hold wildly different amounts of ink -- a 500x80 wordmark and a
// 500x500 roundel -- and drawn at any shared dimension one of them wins.
function Mark({ logo, area, className, mediaBase }) {
  const box = equalAreaBox(logo, area);
  return (
    <img
      className={className}
      src={`${mediaBase}${logo.src}`}
      alt={logo.alt}
      width={box.width}
      height={box.height}
      style={{ width: `${box.width}px`, height: `${box.height}px` }}
      // A missing file hides its own slot rather than showing a broken-image glyph on
      // air. The row simply comes up one logo short, which nobody watching can detect.
      onError={(event) => {
        event.target.style.visibility = "hidden";
      }}
    />
  );
}

// `sponsors` is the scene's call, not a global one, and it is off by default.
//
// The row belongs on the graphics that fill the frame during a gap -- up next, the recap,
// the leaderboard -- and on the six-pilot grid, whose bottom band covers no video. It does
// NOT belong over live racing: a scene that is showing pilot feeds has nothing to spare,
// and sponsor bars over the action is not how anybody runs a broadcast.
export default function SceneFrame({ brand = true, sponsors = false, sponsorArea = SPONSOR_AREA }) {
  // The bare block, not `SessionTitleWidget`.
  //
  // The widget wrapper carries `.overlay-widget`, which is the class the scene layer sizes
  // and paints panels against -- and "one widget alone on the canvas" is a contract the
  // solo route and its tests rely on. Mounting the wrapper here quietly made every solo
  // page hold two. The block is exported bare for exactly this reason; the session ribbon
  // composed it the same way.
  const { data, mediaBase } = useRace();
  const normalized = data?.normalized || null;
  const sponsorLogos = normalized?.event?.sponsors || [];

  return (
    <>
      {/* The keyline. A sibling of the scene's content and above it, so it draws over the
          edge of the video wall on the grid scenes -- 3px of the outermost pixels, which
          is a frame rather than a crop. Reserving space for it instead would have meant
          moving tiles that are pinned to an OBS video transform. */}
      <div className="scene-frame" aria-hidden="true" />

      {/* Top left on every scene, carrying the governing body's mark, the organiser, the
          event and the session. The pilot grids used to mount this themselves inside their
          header strip; they no longer do, because "the same place on every overlay" cannot
          be true if each scene positions it. */}
      {brand && (
        <div className="scene-title">
          <SessionTitle session={normalized?.session} event={normalized?.event} />
        </div>
      )}

      {sponsors && sponsorLogos.length > 0 && (
        <div className="scene-sponsors" aria-hidden="true">
          {sponsorLogos.map((logo) => (
            <Mark
              key={logo.src}
              logo={logo}
              area={sponsorArea}
              mediaBase={mediaBase}
              className="scene-sponsors__mark"
            />
          ))}
        </div>
      )}
    </>
  );
}
