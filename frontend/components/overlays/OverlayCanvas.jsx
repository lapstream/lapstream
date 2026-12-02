import { useEffect } from "react";
import OverlayLiveSignal from "@/components/OverlayLiveSignal";
import useBodyBackground from "@/hooks/useBodyBackground";
import SceneFrame from "./SceneFrame";
import { getBoolParam, getSearchParams } from "@/lib/overlayParams";
import { useRace } from "./RaceDataProvider";

// The active event's overlay CSS, as one stylesheet link in the document head, swapped when the
// event changes. On the canvas, not a widget: two widgets each claiming the one link would
// remove and re-add each other's on every render.
function useOverrideStylesheet(mediaBase, eventId) {
  useEffect(() => {
    if (eventId == null) return undefined;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.id = "overlay-css-override";
    link.href = `${mediaBase}/media/overlayCss?key=${eventId}`;
    // An event with no overlay CSS answers 404; the theme then stands alone.
    link.onerror = () => link.remove();
    document.head.appendChild(link);
    return () => link.remove();
  }, [mediaBase, eventId]);
}

// The theme values the event picked on its Colours view, and its own scene picture (`sceneUrl`)
// from its Images view, as one style element in the head, in the `overlays.customiser` layer:
// over the theme, under the event's overlay CSS. The server accepts only plain colours and pixel
// lengths for known tokens, and makes the picture's address itself, so they are written as given.
function useThemeValuesStylesheet(values, sceneUrl) {
  const css = [
    ...Object.entries(values || {}).map(([name, value]) => `--overlay-${name}: ${value};`),
    ...(sceneUrl ? [`--overlay-scene-image: url("${sceneUrl}");`] : []),
  ].join(" ");
  useEffect(() => {
    if (!css) return undefined;
    const style = document.createElement("style");
    style.id = "overlay-theme-values";
    style.textContent = `@layer overlays.customiser { .overlay-root { ${css} } }`;
    document.head.appendChild(style);
    return () => style.remove();
  }, [css]);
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
  const event = data?.normalized?.event;
  useOverrideStylesheet(mediaBase, event?.id ?? null);
  useThemeValuesStylesheet(event?.overlayThemeValues, event?.sceneImage ? `${mediaBase}${event.sceneImage.src}` : null);

  const hasData = Boolean(data?.normalized);
  const showChrome = frame && getBoolParam(getSearchParams(), "chrome", true);
  // The theme's picture, so each theme can bring one its colours read on, or the event's own.
  const background = bg
    ? { backgroundImage: "var(--overlay-scene-image)", backgroundSize: "cover", backgroundPosition: "center" }
    : { backgroundColor: "transparent" };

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
    <div className={rootClass.trim()} style={style} data-overlay-theme={event?.overlayTheme || "default"}>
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
