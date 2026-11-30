import { getBoolParam, getSearchParams } from "@/lib/overlayParams";
import BattleWidget from "./BattleWidget";
import FastestLapsWidget from "./FastestLapsWidget";
import OverlayCanvas from "./OverlayCanvas";
import PilotGridWidget, { paramsToProps } from "./PilotGridWidget";
import { RaceDataProvider } from "./RaceDataProvider";
import RaceStatusWidget from "./RaceStatusWidget";
import { GRID_SPONSOR_AREA } from "./SceneFrame";
import TrackBarWidget from "./TrackBarWidget";

// Everything the two pilot-grid scenes share: the canvas, the header strip, the tile grid
// and the record cards along the foot. A scene page passes what makes it that scene -- the
// tile layout, count and setup (pilotGridScenes.js), and its root class for the geometry in
// scenes.css -- plus anything only it carries, as children (the four-pilot scene's rail).
//
// `grid` and `maxPilots` are pinned by the page and never read from the URL: the OBS video
// transform behind each scene is lined up against them. A heat that ran a pilot short
// must not silently switch layout and slide every tile off the video.
export default function PilotGridScene({ className, tiles, grid, maxPilots, children }) {
  const params = getSearchParams();

  const showStrip = getBoolParam(params, "strip", true);

  // The record cards sit in the band the tiles leave free, so they cover no video.
  // `?bottom=0` clears it for a scene that wants the band free anyway.
  const showBottom = getBoolParam(params, "bottom", true);

  return (
    <RaceDataProvider>
      <OverlayCanvas
        bg={getBoolParam(params, "bg", true)}
        bgUrl="/img/bg.jpg"
        live={getBoolParam(params, "live", true)}
        // OBS lays these scenes over a background image and the video feeds, cropped to
        // the tiles. The tiles stay solid; the strip and the record cards read through to
        // the image. `?composite=0` is for checking the graphic against a flat background,
        // not for broadcast.
        composite={getBoolParam(params, "composite", true)}
        // The sponsor row takes the free end of the band under the tiles, beside the
        // record cards, so it covers no video either.
        sponsors={getBoolParam(params, "sponsors", true)}
        sponsorArea={GRID_SPONSOR_AREA}
        className={`overlay-root--pilot-grid ${className}`}
      >
        {/* The progress bar and the flag state, in the header band the grid's geometry
            already reserves (`--header-height`); the title block beside them is the canvas's
            own. Hiding the strip leaves the grid where it is rather than sliding it up
            into space the video behind does not have. Slot widths are `--strip-*` in
            scenes.css. */}
        {showStrip && (
          <div className="overlay-strip">
            {/* No backdrop: the strip sits on the canvas over the background image, and
                the bar drawing its own panel inside a slot would put a second surface on
                top of the one the scene already provides. */}
            <TrackBarWidget showBackdrop={false} />
            <RaceStatusWidget />
          </div>
        )}

        {/* The tile options come from the URL over the scene's setup -- a bare URL shows
            the setup exactly, and the Overlays page's configurator writes a parameter only
            for an option it changes. The layout, the tile count and the header reservation
            come AFTER the spread, so no URL can move them. Header space is reserved even
            with `?strip=0`, because the video wall behind the grid starts at the same y
            either way. */}
        <PilotGridWidget
          {...paramsToProps(params, tiles)}
          reserveHeader
          maxPilots={maxPilots}
          grid={grid}
          // The event's logo in any cell a short heat leaves empty.
          markEmptyCells
        />

        {children}

        {/* Event records along the foot of the canvas, packed left: the best scoring
            window and the closest fight. They are content-sized cards, so the bar takes
            their width and leaves the rest of the band to the sponsor row. The four-pilot
            scene's band is shorter, and scenes.css compacts the cards to fit it. */}
        {showBottom && (
          <div className="overlay-strip overlay-strip--bottom">
            <FastestLapsWidget pilotName="nickname" />
            <BattleWidget pilotName="nickname" />
          </div>
        )}
      </OverlayCanvas>
    </RaceDataProvider>
  );
}
