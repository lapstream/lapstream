import PilotGridScene from "@/components/overlays/PilotGridScene";
import { PILOT_GRID_4_TILES } from "@/components/overlays/pilotGridScenes";
import TimingTowerWidget from "@/components/overlays/TimingTowerWidget";
import TrackMapWidget from "@/components/overlays/TrackMapWidget";
import { getBoolParam, getSearchParams } from "@/lib/overlayParams";

// The FOUR-PILOT grid scene: /overlay/pilot-grid-4.
//
// The six-pilot scene's sibling, and deliberately a separate page rather than a `?grid=`
// on that one. The pilot count is the geometry: the tiles are a different size, the OBS
// video transform behind them is different, and the shape of the canvas that is left over
// is different too (sizes in docs/overlays.md). One page switching between the two would
// be one URL that means two incompatible things to the scene it is pasted into.
//
// What the two share -- the canvas, the header strip and the record cards, with the same
// URL parameters -- is PilotGridScene, so a director cutting between the scenes sees the
// title, the race progress bar and the flag state stay exactly where they were.
//
// Below the strip the layouts diverge:
//
//   six pilots   three tiles span the canvas width, and the slack falls BELOW them as a
//                band along the foot of the frame.
//   four pilots  the 2x2 block is pinned bottom-left, and most of the slack falls to the
//                RIGHT as a rail the height of the tiles, over a shorter band below.
//
// The rail is the reason this scene exists: it is wide enough for a timing tower stood on
// its end, which the six-pilot layout's band has no room for at all. OBS crops the video
// feeds to the tiles, so the rail sits over the scene's background image.
export default function PilotGrid4Page() {
  // `?rail=0` empties the right-hand column. The tiles do not move when it does -- their
  // geometry is fixed against the video wall either way -- so this only decides whether
  // the column beside them carries a graphic.
  const showRail = getBoolParam(getSearchParams(), "rail", true);

  return (
    <PilotGridScene
      className="overlay-root--pilot-grid-4"
      tiles={PILOT_GRID_4_TILES}
      maxPilots={4}
      // This IS the 2x2 layout; a heat that turned up with five pilots gets the other
      // scene, not a silently reshaped version of this one.
      grid="2x2"
    >
      {/* The right-hand rail: the event leaderboard, and the track map at its foot. */}
      {showRail && (
        <div className="overlay-rail">
          {/* The rail is about half the width the tower gets in a quadrant, so every
              column that is not carrying a fact is off. What is left is the position, the
              nickname, the gap to the pilot above and the session's scoring figure -- the
              smallest set that still reads as a leaderboard.

              Why each of the others goes:

                team logo, headshot   two avatar columns, and the tiles beside this rail
                                      are already showing the pilot's face at full size.
                short code            the nickname is the callsign; the code is a second
                                      spelling of the same pilot.
                team colour           a 16px dot, and no team is identified anywhere else
                                      in this column for it to key against.
                TO P1                 in a heads-up session it is on every tile
                                      already; GAP, to the pilot one place up, is the
                                      gap that says how close a fight on the board is.

              Any of these can go back on -- they are props. The column tracks are set
              for the rail in overlays/scenes.css; a third metric would come out of
              the nicknames. */}
          <TimingTowerWidget
            // "position", unlike the grid's "manual", and deliberately: a tower is a
            // ranking, while the grid's tiles sit over the video wall and must keep
            // receiver order. Do not make these two match by symmetry.
            ordering="position"
            showColor={false}
            showTeamLogo={false}
            showHeadshot={false}
            showCode={false}
            showName={true}
            pilotName="nickname"
            showGapAhead={true}
            showGap={false}          // "TO P1", against the top of the event board
            showScoreTime={true}
          />
          {/* Dots only: the tiles beside it say who each colour is, so no
              labels, and no direction arrows or centre line at this size. The sector timers stay. */}
          <TrackMapWidget pilotName="off" showArrows={false} showCentreLine={false} scale={0.5} />
        </div>
      )}
    </PilotGridScene>
  );
}
