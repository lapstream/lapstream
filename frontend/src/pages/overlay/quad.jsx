import OverlayCanvas from "@/components/overlays/OverlayCanvas";
import { RaceDataProvider } from "@/components/overlays/RaceDataProvider";
import WidgetPlaceholder from "@/components/overlays/WidgetPlaceholder";
import PaceSpreadWidget from "@/components/overlays/PaceSpreadWidget";
import TimingTowerWidget from "@/components/overlays/TimingTowerWidget";
import TrackMapWidget from "@/components/overlays/TrackMapWidget";
// The rest of the registry, ready to swap in. Each one pairs with an entry in the
// catalogue at the bottom of the grid -- uncomment the import and its entry together.
// They are left commented rather than imported eagerly so the editor does not mark eight
// unused imports in a file whose whole job is to be edited.
// import BattleWidget from "@/components/overlays/BattleWidget";
// import FastestLapWidget from "@/components/overlays/FastestLapWidget";
// import FastestLapsWidget from "@/components/overlays/FastestLapsWidget";
// import PaceCardsWidget from "@/components/overlays/PaceCardsWidget";
// import LeaderboardWidget from "@/components/overlays/LeaderboardWidget";
// import PilotGridWidget from "@/components/overlays/PilotGridWidget";
// import RaceStatusWidget from "@/components/overlays/RaceStatusWidget";
// import SessionTitleWidget from "@/components/overlays/SessionTitleWidget";
// import TrackBarWidget from "@/components/overlays/TrackBarWidget";
// import TrackLanesWidget from "@/components/overlays/TrackLanesWidget";
import { getBoolParam, getSearchParams } from "@/lib/overlayParams";

// Four widgets on one 1920x1080 canvas, in 945x525 quadrants, for a TV at the venue rather
// than the broadcast. So none of the show's chrome: no title block, sponsor
// row or keyline. The title block drew over the top-left quadrant's first rows.
//
// This file IS the layout. To swap a quadrant, comment out one line and put another
// widget in its place -- slots fill in source order (top-left, top-right, bottom-left,
// bottom-right), so moving a widget between quadrants is a cut and paste. Widget
// options are props set right here rather than URL parameters, because on a composite
// page one query string is shared by every widget: `?gap=0` cannot mean one thing to
// the tower and another to its neighbour. A fixed layout wants its options visible in its
// source anyway.
//
// The catalogue at the bottom of the grid lists every widget with its full set of props
// at their defaults, commented out. Cut one, paste it over a slot, edit the values --
// and uncomment its import above, which is the only other line involved.
//
// Every widget in the registry MOUNTS here -- none of them opens its own socket, reads
// the query string, or claims the document body. Whether one is a good fit for a 945x525
// quadrant is a separate question, and three answer it differently:
//   - `pilot-grid` is pinned to 640x360 / 816x459 cells to line up with the video wall
//     behind it, so in a quadrant it clips rather than shrinks. It mounts cleanly; it is
//     just not a quarter-canvas graphic.
//   - `track-bar` and `track-lanes` are full-width bands that take their own height, so
//     they sit at the top of a slot rather than filling it. Fine, but they were designed
//     for the whole frame's width.
//   - the three stat cards size to their content and sit in the slot's top-left corner.
export default function QuadOverlay() {
  const params = getSearchParams();

  return (
    <RaceDataProvider>
      <OverlayCanvas
        // On unless asked not to, as on every overlay page: see solo.jsx.
        bg={getBoolParam(params, "bg", true)}
        bgUrl="/img/bg.jpg"
        live={getBoolParam(params, "live", true)}
        frame={false}
        className="overlay-root--quad"
      >
          {/* Top left */}
          <TimingTowerWidget showHeadshot={false} />

          {/* Top right. Short codes rather than full names, and no legend: a quadrant is
              945x525, so the field has to fit vertically and the group labels down the
              right already name every band the legend would have repeated. */}
          <PaceSpreadWidget pilotName="code" showLegend={false} />

          {/* Bottom left */}
          <TrackMapWidget />

          {/* Bottom right */}
          <WidgetPlaceholder label="Bottom right" />

          {/* ==================================================================== */}
          {/* CATALOGUE -- every widget, every prop, all at their defaults.        */}
          {/*                                                                      */}
          {/* Cut an entry, paste it over one of the four slots above, edit --     */}
          {/* and uncomment its import at the top of the file.                     */}
          {/* Uncommenting one WITHOUT removing a slot gives the grid a fifth      */}
          {/* child, which the 2x2 CSS has nowhere to put -- it will not render.   */}
          {/*                                                                      */}
          {/* Every prop below is shown at its default, so an entry pasted as-is   */}
          {/* behaves exactly as the widget does with no props at all. Delete the  */}
          {/* lines you are not changing; they are here to show the surface, not   */}
          {/* because they need to be written out.                                 */}
          {/* ==================================================================== */}

          {/* TIMING TOWER -- the event leaderboard as a table, ranked on the session's
              scoring format. Fills its slot. The name column takes the slack, so it
              adapts to whatever width the slot gives it.
            <TimingTowerWidget
              ordering="position"      // "position" (board place) | "manual" (frequency order)
              showColor={true}         // team/channel colour dot
              showTeamLogo={true}
              showCode={true}          // 3-letter code column
              showName={true}
              showHeadshot={true}
              showGapAhead={true}      // GAP column: to the pilot one place above
              showGap={true}           // TO P1 column: to the leader
              showScoreTime={true}     // the metric itself ("2 LAP" / "TOTAL")
              showPlaces={true}        // "▲4" after the name: movement from the last heat
            />
          */}

          {/* PACE SPREAD -- every pilot as a dot on one shared time axis, banded into the
              server's pace groups. Fills its slot; shrinks to fit a short one.
            <PaceSpreadWidget
              showRank={true}          // finishing position down the left
              showName={true}
              pilotName="full"         // "full" | "nickname" | "code"
              showValue={true}         // the time printed beside each dot
              showAxis={true}          // ticks and gridlines
              showGroupLabels={true}   // band names down the right
              showLegend={true}        // restates the bands as text under the plot
              board={false}            // full-canvas board: title band, 18px text, sponsor
                                       // clearance. /overlay/solo/pace-spread turns it on
            />
          */}

          {/* LEADERBOARD -- the persisted event standings as a table. Distinct from the
              timing tower, which merges the race in progress on top; this is the database
              as it stands, which is what a between-heats board wants. Fills its slot.
            <LeaderboardWidget
              ordering="position"      // "position" | "manual"
              showColor={true}
              showTeamLogo={true}
              showHeadshot={true}
              columns={["score", "behind"]} // up to 3, in order: "score" | "behind" | "speed" | "pits"
            />
          */}

          {/* PACE CARDS -- one card per pilot: race position, their last lap, their
              best window this race and how it compares with their own best all event,
              plus split times. Sizes to its own height; four cards side by side want more
              than a quadrant's width, so drop maxPilots for a slot.
            <PaceCardsWidget
              maxPilots={4}            // 2 fits a 945px quadrant comfortably
              ordering="manual"        // "manual" (frequency order) | "position" (race position)
              showTeamLogo={true}
              showHeadshot={true}
              showPilotName={true}
              showTeamName={true}
              showChannel={false}      // "CH R7" line under the name
              showPlaces={true}        // "▲4" movement chip on the header
              showHero={false}         // large cutouts standing above the cards; needs headroom
            />
          */}

          {/* RACE PROGRESS (track bar) -- the race unrolled into one segment per lap, all
              pilots on ONE rail. Full-width band, own height, sits at the slot's top.
            <TrackBarWidget
              showBackdrop={true}      // the bar's own gradient panel, not the page bg
              showCode={true}          // 3-letter code in each badge
              showName={false}         // full name instead; wins over showCode
              showDebug={false}        // position/pace readout, for troubleshooting
              alternate="roster"       // "roster" | "position" | "off" -- which side each
                                       // badge hangs from. "position" guarantees adjacent
                                       // pilots separate but flips badges as they swap.
            />
          */}

          {/* TRACK LANES -- one rail per pilot, filling in their colour as they progress.
              Nothing ever overlaps, at the cost of vertical space per pilot. Full-width
              band, own height.
            <TrackLanesWidget
              showBackdrop={true}
              label="code"             // "full" | "nickname" | "code"
              labelpos="both"          // "both" | "left" | "off"
              showLapLines={true}      // lap lines and gridlines
            />
          */}

          {/* TRACK MAP -- the event's traced track as a loop, a dot per pilot going round
              it. Fills its slot, fitting the loop to it; no panel of its own, so the
              background shows through. Says so when the event has no track traced.
            <TrackMapWidget
              pilotName="code"         // "full" | "nickname" | "code" | "off" (dots only)
              showArrows={true}        // direction marks round the loop
              showCentreLine={true}    // thin dark line down the middle; off for one solid line
              scale={1}                // line and markers together; 0.5 for a small slot
            />
          */}

          {/* PILOT GRID -- the tile grid that sits over a multiplexed video wall. PINNED
              to 640x360 (3x2) or 816x459 (2x2) cells, so in a quadrant it clips rather
              than shrinks. Mounts cleanly; it is a full-canvas graphic.
            <PilotGridWidget
              maxPilots={6}
              grid={null}              // null = pick from the pilot count | "3x2" | "2x2"
              ordering="position"      // "position" (race position) | "manual"
              showTeamLogo={true}
              showTeamName={true}
              showHeadshot={true}
              showHeroHeadshot={true}
              showSparkline={true}     // lap-trend line, always the last 5 laps
              showSectorHeat={true}
              showChannel={false}
              showHeadings={true}      // "DELTA TIMES" / "LAP TIMES" pills (not the LAP counter)
              pilotNameMode="full"     // "full" | "nickname" | "code" | "off"
              lapCounterMode="total"   // "total" (2/3) | "lap" (2) | "completed" (2 LAPS) | "off"
              lapHistory={3}           // rows in the LAP TIMES list
              reserveHeader={false}    // true only when a session ribbon shares the canvas
              emptyCellMark={null}     // { src, alt } in cells a short heat leaves empty
            />
          */}

          {/* SESSION TITLE -- branding, event name, round/heat/laps. Fills its slot and
              centres the block in it; no options of its own, every line drops out on its
              own when the data behind it is missing.
            <SessionTitleWidget />
          */}

          {/* RACE STATUS -- the flag state and how long the race has been running. Sizes
              to its content, like the other cards.
            <RaceStatusWidget
              showElapsed={true}     // the running race clock under the state
            />
          */}

          {/* FASTEST LAP -- the event's fastest lap and who set it. Sizes to its content
              and sits in the slot's top-left corner.
            <FastestLapWidget
              pilotName="full"         // "full" | "nickname" | "code"
              showLap={true}           // "LAP 4" beside the time
            />
          */}

          {/* FASTEST LAPS -- the event's best scoring window, broken down lap by lap.
              Sizes to its content.
            <FastestLapsWidget
              pilotName="full"
              showLaps={true}          // the L3/L4/L5 breakdown under the total
            />
          */}

          {/* BATTLE -- the fight for one position in the race on screen. Sizes to its
              content. Holds a placeholder when that fight does not exist yet.
            <BattleWidget
              position="closest"       // "closest" (follows the tightest fight) | 1 | 2 | ...
              pilotName="full"
              showBar={true}           // fills as the gap closes
              showGap={true}
              scaleMs={1000}           // the gap at which the bar reads empty
            />
          */}
      </OverlayCanvas>
    </RaceDataProvider>
  );
}
