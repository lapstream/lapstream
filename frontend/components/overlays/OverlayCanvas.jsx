import { useEffect, useMemo, useState } from "react";
import OverlayLiveSignal from "@/components/OverlayLiveSignal";
import useBodyBackground from "@/hooks/useBodyBackground";
import SceneFrame from "./SceneFrame";
import { getBoolParam, getSearchParams } from "@/lib/overlayParams";
import { useRace } from "./RaceDataProvider";
import { api } from "@/lib/api";

// Normalize a string into a safe overlay override key for CSS loading.
function normalizeOverrideKey(value) {
  if (!value && value !== 0) return null;
  const normalized = String(value)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/--+/g, "-");
  return normalized || null;
}

// Inject or remove a per-event override stylesheet from the media server.
function applyOverrideStylesheet(mediaBase, overrideKey) {
  if (typeof document === "undefined") return () => {};
  const linkId = "overlay-css-override";
  const removeLink = () => {
    const existing = document.getElementById(linkId);
    if (existing) existing.remove();
  };
  removeLink();
  if (!overrideKey) return removeLink;

  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.id = linkId;
  link.href = `${mediaBase}/media/overlayCss?key=${encodeURIComponent(overrideKey)}`;
  link.onerror = () => link.remove();
  document.head.appendChild(link);
  return removeLink;
}

// The per-event branding stylesheet, resolved and injected once per page.
//
// It lives on the CANVAS, not on a widget. There is exactly one `<link id="overlay-css-
// override">` in the document, so two widgets each claiming it would remove and re-add
// each other's on every render. A page has one canvas; the canvas owns the document.
//
// It used to sit inside the pilot grid, which meant per-event CSS applied only there.
// Hoisting it means every overlay -- solo widget or scene -- picks up an
// event's branding, which is what "per-event branding" was always supposed to mean.
function useOverrideStylesheet(mediaBase, session) {
  const [urlOverrideKey] = useState(() => normalizeOverrideKey(getSearchParams().get("theme")));
  const [activeEventKey, setActiveEventKey] = useState(null);

  const overrideKey = useMemo(() => {
    if (urlOverrideKey) return urlOverrideKey;
    if (activeEventKey) return activeEventKey;
    const s = session || {};
    return (
      normalizeOverrideKey(s.eventSlug || s.eventId || s.event || s.eventName || s.name) || null
    );
  }, [urlOverrideKey, activeEventKey, session]);

  // Only asked for when neither the URL nor the feed has named an event, so a page that
  // was told which branding to use never makes the request.
  useEffect(() => {
    if (urlOverrideKey || activeEventKey) return undefined;
    let aborted = false;
    (async () => {
      try {
        const active = await api.get("/api/events/active");
        if (aborted) return;
        const id = active?.id || active?.eventId || null;
        const normalizedId = normalizeOverrideKey(id);
        if (normalizedId) setActiveEventKey(normalizedId);
      } catch {
        // ignore: branding is optional, and an overlay must render without it
      }
    })();
    return () => {
      aborted = true;
    };
  }, [urlOverrideKey, activeEventKey]);

  useEffect(
    () => applyOverrideStylesheet(mediaBase, overrideKey),
    [mediaBase, overrideKey]
  );
}

// The fixed 1920x1080 broadcast canvas that overlay pages sit on.
//
// Every overlay page repeats the same five things: make the body transparent when the
// scene is keyed over video, pin the canvas so OBS scales the source rather than
// reflowing it, load the event's branding stylesheet, pin the live signal, and show a
// holding state before the first message. Written once here, so adding a page is a matter
// of listing its widgets.
//
// `composite` says this scene is keyed over something -- the pilot grid's background image
// and video feeds, or a still. It switches the whole canvas to the translucent skin in
// styles/overlays/tokens.css. It is a SCENE decision, not a widget one, and deliberately
// so: the same tower has to be see-through on the pilot grid and solid on a pit display, and
// asking each widget to know which it is in would put that question in twelve places.
// Everything else is opaque, which is the default now that OBS consumes whole scenes and
// the same scenes drive standalone boards around the site.
export default function OverlayCanvas({
  bg = false,
  bgUrl = null,
  live = true,
  composite = false,
  // The show's chrome -- keyline, brand marks, sponsor row. On by default: every scene
  // in the broadcast carries it, so a page has to opt OUT rather than remember to opt in.
  // `?chrome=0` strips it for checking a graphic on its own.
  frame = true,
  brand = true,
  // Off by default, and a scene decision. See SceneFrame.
  sponsors = false,
  // Lets a scene draw the row smaller where it shares a band. Undefined keeps the default.
  sponsorArea = undefined,
  className = "",
  children,
}) {
  const { data, serverAge, connectionStatus, mediaBase } = useRace();
  useBodyBackground({ transparent: !bg });
  useOverrideStylesheet(mediaBase, data?.normalized?.session);

  const hasData = Boolean(data?.normalized);
  const showChrome = frame && getBoolParam(getSearchParams(), "chrome", true);
  const background =
    bg && bgUrl
      ? {
          backgroundImage: `url(${bgUrl})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }
      : { backgroundColor: bg ? "var(--overlay-surface-1)" : "transparent" };

  // What the title block takes out of the top-left, so a scene can keep clear of it. A
  // fixed width rather than a measured one: the block holds an event name, which is the
  // longest and most variable string on the canvas, and a band that resized itself to the
  // event would move the graphics beside it every time the name changed.
  const style = {
    ...background,
    "--scene-title-reserve": showChrome && brand ? "var(--scene-title-width)" : "0px",
    "--scene-title-reserve-height": showChrome && brand ? "var(--brand-height)" : "0px",
    // What the sponsor row takes out of the foot of the canvas, or nothing when this
    // scene has no row. A scene keeps its content clear of the band by subtracting this
    // rather than by knowing whether sponsors are on, so the same rule holds either way.
    "--scene-sponsor-reserve": showChrome && sponsors ? "var(--sponsor-height)" : "0px",
  };

  const rootClass = `overlay-root${composite ? " overlay-root--composite" : ""} ${className}`;

  return (
    <div className={rootClass.trim()} style={style}>
      {live && (
        <OverlayLiveSignal
          ageMs={serverAge}
          connection={connectionStatus}
          className="live-signal--pinned"
        />
      )}
      {!hasData && <div className="overlay-status">Awaiting data</div>}
      {children}
      {/* Last, so the keyline and the marks sit over the scene rather than under it. */}
      {showChrome && (
        <SceneFrame
          brand={brand}
          sponsors={sponsors}
          {...(sponsorArea ? { sponsorArea } : {})}
        />
      )}
    </div>
  );
}
