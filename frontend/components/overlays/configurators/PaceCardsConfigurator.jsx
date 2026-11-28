import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { inputClass } from "../../ui/input";
import { OrderingSelect, OverlayConfigurator, PilotNameSelect, baseParams, useOverlayOptions } from "../OverlayControls";

const DEFAULTS = {
  background: true,
  teamLogo: true,
  headshot: true,
  name: true,
  pilotName: DEFAULT_PILOT_NAME_MODE,
  teamName: true,
  channel: false,
  places: true,
  hero: false,
  limit: 4,
  live: true,
  ordering: "manual",
};

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "teamLogo", label: "Show team logo" },
  { key: "headshot", label: "Show pilot headshot" },
  { key: "name", label: "Show pilot name" },
  { key: "teamName", label: "Show team name" },
  { key: "channel", label: "Show channel label" },
  { key: "places", label: "Show leaderboard movement" },
  { key: "hero", label: "Show large headshots standing above the cards" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The pace cards' options: per-pilot race position, pace against their own best, and splits.
export default function PaceCardsConfigurator({ open, onClose }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (!opts.teamLogo) params.set("teamlogo", "0");
  if (!opts.headshot) params.set("headshot", "0");
  if (!opts.name) params.set("name", "0");
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("pilotname", opts.pilotName);
  if (!opts.teamName) params.set("team", "0");
  if (opts.channel) params.set("channel", "1");
  if (!opts.places) params.set("places", "0");
  if (opts.hero) params.set("hero", "1");
  if (opts.limit && Number(opts.limit) > 0) params.set("limit", String(opts.limit));
  if (opts.ordering) params.set("ordering", opts.ordering);

  return (
    <OverlayConfigurator
      title="Pace Cards Overlay"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/pace-cards"
      params={params}
    >
      <div className="space-y-4">
        <OrderingSelect value={opts.ordering} onChange={(value) => set("ordering", value)} />
        <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
        <div className="space-y-2">
          <label htmlFor="pace-cards-max-pilots" className="text-sm font-medium">Max pilots to show</label>
          <input
            id="pace-cards-max-pilots"
            type="number"
            min={1}
            max={8}
            value={opts.limit}
            onChange={(e) => set("limit", Math.max(1, Number(e.target.value) || 1))}
            className={inputClass}
          />
          <p className="text-xs text-faint-foreground">
            Controls how many pace cards render horizontally on the overlay.
          </p>
        </div>
      </div>
    </OverlayConfigurator>
  );
}
