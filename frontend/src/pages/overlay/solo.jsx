import { useParams } from "react-router-dom";
import OverlayCanvas from "@/components/overlays/OverlayCanvas";
import { RaceDataProvider } from "@/components/overlays/RaceDataProvider";
import { getWidget } from "@/components/overlays/registry";
import { getBoolParam, getSearchParams } from "@/lib/overlayParams";

// One widget, alone on the canvas: /overlay/solo/:name (e.g. /overlay/solo/timing-tower).
//
// The same components a composite page mounts are also usable on their own, so a scene
// can take one widget as its own OBS source without a bespoke page existing for it.
// With a single widget on the page there is no ambiguity about who a query parameter
// belongs to, so each widget's `paramsToProps` maps the URL to its props here.
export default function SoloOverlay() {
  const { name } = useParams();
  const entry = getWidget(name);
  const params = getSearchParams();

  if (!entry) {
    return <div className="overlay-status">Unknown widget: {String(name)}</div>;
  }

  const { Component, paramsToProps, composite, belowTitle, inset, bottom } = entry;
  const props = paramsToProps ? paramsToProps(params) : {};
  const soloClass = [
    "overlay-solo",
    bottom && "overlay-solo--bottom",
    // A bottom-pinned widget is already clear of the band, and its two-value inset would
    // not survive the `calc()` that clears it.
    belowTitle && !bottom && "overlay-solo--below-title",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <RaceDataProvider>
      <OverlayCanvas
        // On unless asked not to: testing and screenshots happen far more than a live show,
        // and against the photo they look like the OBS scene. A live source sets `?bg=0`.
        bg={getBoolParam(params, "bg", true)}
        bgUrl="/img/bg.jpg"
        live={getBoolParam(params, "live", true)}
        // Defaults to what the widget declares in the registry, which is where "this
        // graphic is keyed over something" has always been recorded -- the gallery
        // already reads it that way. `?composite=0` forces the opaque skin, for checking
        // a graphic against a flat surface or driving a standalone board around the site.
        composite={getBoolParam(params, "composite", Boolean(composite))}
        // The sponsor row runs on the between-heats boards and nowhere else, and the
        // registry already records which those are: `composite: "photo"` is a graphic
        // keyed over a still during a gap, `"video"` is one over live racing. So the
        // distinction that decides this was already written down -- see registry.js.
        sponsors={getBoolParam(params, "sponsors", composite === "photo")}
        className="overlay-root--solo"
      >
        <div className={soloClass} style={inset ? { "--overlay-solo-inset": inset } : undefined}>
          <Component {...props} />
        </div>
      </OverlayCanvas>
    </RaceDataProvider>
  );
}
