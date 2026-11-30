import { useState } from "react";
import { RaceDataProvider } from "@/components/overlays/RaceDataProvider";
import { OVERLAY_WIDGETS } from "@/components/overlays/registry";
import "@/styles/overlays/gallery.css";

// The widget gallery: every graphic in the registry, on one page, at once.
//
// NOT a broadcast route. It exists because twelve widgets cannot be made to look like one
// package by anyone who has never seen them side by side -- which, until this page, was
// nobody. Every consistency decision in styles/overlays/ is meant to be checked here
// first: a surface that drifted, an eyebrow label set at the wrong tracking, a widget
// still translucent after the move to opaque scenes.
//
// Its own chrome is deliberately outside the overlay design system (`gallery-` prefix, its own
// stylesheet) so that nothing on this page can be mistaken for, or accidentally shared
// with, the graphics it is displaying.
//
// Each specimen mounts inside a real `.overlay-root`, at real canvas pixels, scaled down
// to fit the column. That matters: a widget rendered outside the canvas context would miss
// the scene-level custom properties it inherits in production, and the page would be
// showing something that never ships.
//
// A widget the registry marks as `composite` gets the translucent skin, but only on an
// image backdrop -- on the plain scene it stays opaque. That is the honest rendering of
// how it actually ships: the same tower is see-through on the pilot grid and solid on a pit
// display, because the SCENE decides, not the widget.

// Backdrops. The first is the new default -- an opaque scene, consumed wholesale by OBS or
// shown as a standalone board. The image backdrop is the remaining composite case,
// and `checker` is a diagnostic: anything you can see through on it is still translucent.
const BACKDROPS = {
  scene: { label: "Scene", hint: "Opaque — the default for a wholesale OBS source or a site display" },
  photo: { label: "Photo", hint: "The leaderboard's case: over a still on the between-heats board" },
  checker: { label: "Checker", hint: "Diagnostic — anything showing through here is still translucent" },
};

// Design size per specimen, in canvas pixels, before the gallery scales it to the column.
// `fill` widgets get a quadrant, because that is the slot they are usually dropped into.
// `band` widgets get the full canvas width and a height that fits the graphic without
// stranding it in whitespace. `content` widgets are never scaled -- a stat card wants to
// be judged at 1:1, since that is the size it goes to air at.
const STAGE = {
  fill: { w: 960, h: 540 },
  band: { w: 1920, h: 300 },
  canvas: { w: 1920, h: 1080 },
  content: null,
};

const STAGE_OVERRIDES = {
  "session-title": { w: 640, h: 162 },
  "track-lanes": { w: 1920, h: 420 },
  "pace-cards": { w: 1920, h: 360 },
};

// Widgets whose defaults are wrong for a gallery column rather than a live frame.
const GALLERY_PROPS = {
  "pace-cards": { maxPilots: 4 },
};

const COLUMN_WIDTH = 1180;

function Specimen({ name, entry, backdrop, zoom }) {
  const { Component, label, size, composite } = entry;
  const stage = STAGE_OVERRIDES[name] || STAGE[size];
  const props = GALLERY_PROPS[name] || {};

  // `content` widgets are shown at 1:1 in a box that shrinks to them; everything else is
  // laid out at true canvas pixels and scaled, so proportions stay honest.
  const scale = stage ? Math.min(1, COLUMN_WIDTH / stage.w) * zoom : zoom;

  return (
    <section className="gallery-specimen">
      <header className="gallery-specimen__header">
        <h2 className="gallery-specimen__title">{label}</h2>
        <code className="gallery-specimen__key">{name}</code>
        <span className={`gallery-badge gallery-badge--${size}`}>{size}</span>
        {composite && <span className="gallery-badge gallery-badge--composite">over {composite}</span>}
        {stage && (
          <span className="gallery-specimen__dimensions">
            {stage.w}×{stage.h} @ {Math.round(scale * 100)}%
          </span>
        )}
      </header>

      <div
        className={`gallery-stage gallery-stage--${backdrop}`}
        style={
          stage
            ? { width: stage.w * scale, height: stage.h * scale }
            : { display: "inline-block" }
        }
      >
        <div
          className="gallery-stage__scaler"
          style={
            stage
              ? { width: stage.w, height: stage.h, transform: `scale(${scale})` }
              : { transform: `scale(${scale})` }
          }
        >
          <div
            className={`overlay-root gallery-stage__canvas${
              composite && backdrop !== "scene" ? " overlay-root--composite" : ""
            }`}
          >
            <Component {...props} />
          </div>
        </div>
      </div>
    </section>
  );
}

export default function OverlayGalleryPage() {
  const [backdrop, setBackdrop] = useState("scene");
  const [zoom, setZoom] = useState(1);
  const entries = Object.entries(OVERLAY_WIDGETS);

  return (
    <RaceDataProvider>
      <div className="gallery">
        <header className="gallery-bar">
          <div className="gallery-bar__title">
            <strong>Overlay gallery</strong>
            <span className="gallery-bar__count">{entries.length} widgets</span>
          </div>

          <div className="gallery-bar__group" role="group" aria-label="Backdrop">
            {Object.entries(BACKDROPS).map(([key, { label }]) => (
              <button
                key={key}
                type="button"
                className={`gallery-button${backdrop === key ? " gallery-button--on" : ""}`}
                onClick={() => setBackdrop(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="gallery-bar__zoom">
            Zoom
            <input
              type="range"
              min="0.5"
              max="2"
              step="0.05"
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
            />
            <span className="gallery-bar__zoom-value">{Math.round(zoom * 100)}%</span>
          </label>
        </header>

        <p className="gallery-hint">{BACKDROPS[backdrop].hint}</p>

        <main className="gallery-list">
          {entries.map(([name, entry]) => (
            <Specimen key={name} name={name} entry={entry} backdrop={backdrop} zoom={zoom} />
          ))}
        </main>
      </div>
    </RaceDataProvider>
  );
}
