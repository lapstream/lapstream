# Live Track Map System (Drone Racing)

> **STATUS: SUPERSEDED IN PART (written 2025-12, early development).**
>
> This document is kept for its **SVG authoring, geometry and rendering** material, which
> is still the reference for the track map graphic and is not covered elsewhere: the
> single-path track format, normalized distance-along-path, `getTotalLength()` /
> `getPointAtLength()` sampling, the sector editor, and the broadcast/transparency notes.
>
> Its **timing and pace decisions have been replaced** by
> [`../track-map-calculations.md`](../track-map-calculations.md), which works the problem
> through in more depth. Where the two disagree, that document wins. Specifically:
>
> | This document says | Superseded by |
> | --- | --- |
> | Baseline pace = the pilot's **best lap** | A median of their flying laps at the event with recent heats counting more, then half their last lap; lap 1 gets an allowance. Fastest lap is rejected as the most optimistic estimator available — it would leave every marker waiting at every line. |
> | **No event-average fallback**; fixed 40s/lap minimum | Cascade: the pilot's own laps, then the field's from pilots who have already flown, then a race director's estimate entered per event. |
> | **Freeze** the marker when the feed is stale | Ghost it past 1.5x the estimate. A motionless marker is indistinguishable from a crashed pilot. |
> | Tracks are **reusable across events**, in a table events reference by `trackId` | One track per event: the `event_tracks` table, keyed by event (migration 51). |
> | Sector positions are a **normalized distance** along the path | Placed on the Track map page as spots on the layout, drawn where they land on the line, so editing the trace leaves them in place (18 Oct 2026). |
> | The path is drawn in **Inkscape or Illustrator** and imported, with a CW/CCW toggle | Traced in the admin over the event's layout image: points clicked in race order from the start/finish line, a smooth loop through them. The click order sets the start and direction, so there is no toggle. |
>
> Also note the normalized fields listed in the action items below were **not** built as
> described. `lastSectorIdx` is covered in substance by `derived.sectorBoard`, and
> `lapProgress01` was deliberately not added: progress is a continuous function of
> crossings plus the wall clock, so a published scalar would be stale between ticks by
> construction. See `derived.positionByPilot` in
> [`../normalized-schema.md`](../normalized-schema.md).


## Overview
This document outlines the goals, requirements, and a proposed technical approach for implementing a live, F1-style track map for drone racing. The system is intended to be part of the Lapstream project and support both **track authoring (editor mode)** and **live race rendering (viewer/broadcast mode)**.

The core concept is to use **SVG as the canonical track format**, enabling easy visual editing, deterministic geometry, and broadcast-friendly overlays.

**Decisions (2025-12-13)**
- Progress source: derive per-pilot lap progress/sector index in ingest from the feed's or the mock's sector data; expose normalized fields (e.g., `lap`, `lapProgress01`, `lastSectorIdx`, `lastSectorTimeMs`) so overlays don’t re-derive.
- Pre-first-sector speed: use pilot’s best lap as the baseline; fallback to a fixed 40s/lap minimum (no event-average fallback).
- Storage: add a DB table keyed by `trackId` storing sectors JSON; events reference `trackId` (no versioning; track map optional on events).
- Scope: track map exists only in serve role; omit routes/features entirely in ingest/Electron.
- Timing: render against feed `clock.now`; freeze when stale (no latency-based interpolation yet).
- Direction: enforce path start/end == start/finish; add CW/CCW toggle (no path offset control).
- Overlay params: new overlay accepts a small set of URL params (team color, pilot 3-letter code, plus one more to be defined); compact variant deferred.
- Dependencies: stay dependency-light; own small helpers for path sampling; add D3 only if needed.

---

## Goals

### Primary Goals
- Provide a **live, animated track map** showing competitors progressing around the circuit.
- Enable **easy creation and modification of track layouts** without code changes.
- Allow race administrators to **define split/sector positions visually** along the track.
- Support **transparent overlays** suitable for broadcast use (OBS, browser sources, video feeds).

### Secondary Goals
- Ensure the system is deterministic and resilient to live data jitter, corrections, and resyncs.
- Make tracks reusable across events and shareable via version control.
- Keep the rendering system lightweight, debuggable, and future-proof.

---

## Functional Requirements

### Track Definition
- Track layout is defined by a single **SVG path**.
- The start of the SVG path represents the **start/finish line**.
- The end of the path represents lap completion (normalized to the same point).
- SVG files should be editable in tools such as Inkscape or Illustrator.

### Sector / Split Definition
- Race admins can add zero or more **sector/split markers**.
- Each sector is defined as a **normalized distance** along the path (0.0 → 1.0).
- Sector positions can be adjusted interactively using:
  - A slider
  - Increment / decrement controls for fine adjustment
- Sector positions are previewed visually on the track during setup.

### Live Race Rendering
- Pilot markers move along the track based on live race data.
- Marker position is derived from a **distance-along-path value**, not free XY motion.
- Motion must support:
  - Interpolation between updates
  - Jumps forwards/backwards
  - Lap wrapping
- Marker orientation should follow the tangent of the track path.

### Broadcast / Overlay Support
- The track map must support **transparent backgrounds**.
- It should layer cleanly over:
  - Images
  - Video feeds
  - Event branding backgrounds
- Visual styling must be controllable via CSS (opacity, colour, glow, etc.).

---

## Non-Functional Requirements

- High rendering performance at typical drone racing pilot counts.
- Minimal external dependencies for the core rendering loop.
- Clear separation between **editor mode** and **viewer mode**.
- Deterministic behaviour based on race state (not time-based animation timelines).

---

## Proposed Architecture

### Core Concepts
- **SVG is the source of truth** for track geometry.
- All movement is expressed as **normalized distance along a path**.
- Rendering is driven by **current race state**, not animation timelines.

---

## Implementation Steps and Technologies

### Step 1: Track Authoring Format

**Objective**  
Define a consistent SVG structure for track layouts.

**Approach**  
- Use a single `<path>` element for the race line.
- Optionally group decorative elements separately.
- Use stable IDs for programmatic access.

**Technologies**  
- SVG  
- Inkscape / Illustrator  
- Git for versioning

---

### Step 2: SVG Track Loader

**Objective**  
Load and display the SVG track inside the Lapstream.

**Approach**  
- Inline SVG into the DOM (not `<img>`).
- Access the track path via `querySelector` or React refs.

**Technologies**  
- React / Next.js  
- Inline SVG

---

### Step 3: Path Geometry Utilities

**Objective**  
Convert normalized distances into on-screen positions.

**Approach**  
- Use native SVG path APIs:
  - `getTotalLength()`
  - `getPointAtLength()`
- Derive tangent angle from nearby points for marker rotation.

**Technologies**  
- Native SVG DOM APIs  
- Optional D3 utilities (math only)

---

### Step 4: Sector / Split Editor Mode

**Objective**  
Allow race admins to define and adjust sector positions visually.

**Approach**  
- Add UI controls to create and select sectors.
- Represent sector position as a normalized value (0–1).
- Update a preview marker along the path as the value changes.
- Persist sector data as JSON alongside the track.

**Technologies**  
- React state management  
- Range sliders and buttons  
- SVG marker overlays

---

### Step 5: Sector Data Storage

**Objective**  
Store sector definitions in a portable, reusable format.

**Approach**  
- Store sectors as an ordered list of normalized distances.
- Associate sector data with a track identifier.

**Example**
```json
{
  "trackId": "example-track-01",
  "sectors": [0.0, 0.32, 0.58, 0.83, 1.0]
}
```

**Technologies**  
- JSON  
- Existing Lapstream data pipeline

**Decisions**  
- Persist in DB table keyed by `trackId`; events can reference `trackId` without requiring a track map. No versions needed.

---

### Step 6: Live Pilot Marker Rendering

**Objective**  
Render pilots progressing around the track in real time.

**Approach**  
- Convert race state (lap progress) into normalized distances.
- Interpolate between updates for smooth motion.
- Wrap values correctly at lap boundaries.

**Technologies**  
- SVG elements (`<g>`, `<circle>`, `<use>`)  
- `requestAnimationFrame` loop

**Decisions**  
- Derive `lapProgress01`/sector index in ingest from feed sector data; surface in normalized feed for overlays to consume directly.  
- Pre-first-sector: start motion using pilot best lap; fallback to 40s/lap minimum if no best lap.
- Freeze when feed is stale; revisit latency-based interpolation later.

---

### Step 7: Broadcast Overlay Integration

**Objective**  
Enable use of the track map as a broadcast overlay.

**Approach**  
- Ensure SVG background is transparent.
- Allow styling via CSS variables or themes.
- Layer SVG over images or video elements.

**Technologies**  
- CSS  
- Browser-based overlays  
- OBS Browser Source compatibility

**Decisions**  
- New overlay with limited URL params (team color, pilot short code, plus one more TBD); compact variant deferred.
- Track map is combined-only; omit split-role assumptions.

---

## Libraries Considered

### Recommended
- Native SVG + DOM APIs
- React / Next.js
- Optional: D3 (math utilities only)

### Optional (Editor Enhancements)
- Konva.js (for richer editor UI, if needed)

### Not Recommended for Live Mode
- Anime.js (timeline-based animation)
- Phaser / Three.js (overkill for 2D spline rendering)

---

## Future Enhancements

- Track theming per event
- Animated transitions between sessions
- Optional WebGL-based rendering for advanced effects
- Track preview thumbnails generated from SVG
- Compact/minimap overlay variant
- Latency-aware interpolation tuning
- Event duplication could carry track assignment when added

---

## Summary

An SVG-first, distance-along-path approach best satisfies the functional, editorial, and broadcast requirements of a live drone racing track map. It aligns with deterministic race data, supports visual authoring workflows, and integrates naturally into modern web-based broadcast pipelines.

---

## Action Items
- Ingest/normalized feed: confirm sector timing/pilot sector data presence; add normalized `lapProgress01`, `lap`, `lastSectorIdx`, `lastSectorTimeMs` derived in ingest (any feed, and the mock).
- DB schema: add track table keyed by `trackId` storing sectors JSON; add event `trackId` reference; keep optional.
- Serve-only API/UI: implement track CRUD in serve role only; add optional track selector to `pages/events.js` (non-required).
- Overlay: add new track-map overlay page with basic URL params (team color, pilot short code, one TBD); render against feed `clock.now`, freeze on stale.
- Editor: add CW/CCW toggle; enforce SVG path start/end as start/finish; add sector placement UI with slider/fine adjust; persist to DB.
- Helpers: build small path-sampling utilities (native SVG) before introducing D3; revisit dependencies only if needed.
