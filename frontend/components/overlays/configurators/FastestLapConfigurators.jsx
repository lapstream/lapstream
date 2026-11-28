import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { OverlayConfigurator, PilotNameSelect, baseParams, useOverlayOptions } from "../OverlayControls";

// A fastest-lap card's options. A stat card states one fact, so it carries almost none of its
// own: what to call the pilot, and whether to show `detail`, the line under the figure.
function FastestLapCardConfigurator({ title, route, detail, open, onClose }) {
  const [opts, set] = useOverlayOptions({ background: true, [detail.key]: true, live: true, pilotName: DEFAULT_PILOT_NAME_MODE });
  const params = baseParams(opts);
  if (!opts[detail.key]) params.set(detail.key, "0");
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("pilotname", opts.pilotName);

  return (
    <OverlayConfigurator
      title={title}
      open={open}
      onClose={onClose}
      toggles={[
        { key: "background", label: "Show background image" },
        detail,
        { key: "live", label: "Show live-data signal indicator" },
      ]}
      opts={opts}
      onChange={set}
      route={route}
      params={params}
    >
      <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
    </OverlayConfigurator>
  );
}

// The event's fastest lap and who set it.
export function FastestLapConfigurator(props) {
  return (
    <FastestLapCardConfigurator
      title="Fastest Lap Card"
      route="solo/fastest-lap"
      detail={{ key: "lap", label: "Show which lap it was" }}
      {...props}
    />
  );
}

// The event's fastest split in every sector, and the ideal lap they add up to.
export function SectorRecordsConfigurator(props) {
  return (
    <FastestLapCardConfigurator
      title="Sector Records Card"
      route="solo/sector-records"
      detail={{ key: "ideal", label: "Show the ideal lap" }}
      {...props}
    />
  );
}

// The event's best scoring window, lap by lap.
export function FastestLapsConfigurator(props) {
  return (
    <FastestLapCardConfigurator
      title="Fastest Laps Card"
      route="solo/fastest-laps"
      detail={{ key: "laps", label: "Show the lap-by-lap breakdown" }}
      {...props}
    />
  );
}
