import { inputClass } from "../../ui/input";
import { OverlayConfigurator, SelectRow, baseParams, useOverlayOptions } from "../OverlayControls";

// The page's own defaults, written to the URL only where they differ.
const CLEAR_S = 20;
const DEFAULTS = { background: true, live: true, lines: 1, clear: CLEAR_S };

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The commentary ticker's options: one line or the last three, and how long it stays up with
// nothing new.
export default function CommentaryTickerConfigurator({ open, onClose }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (opts.lines === 3) params.set("lines", "3");
  if (opts.clear !== CLEAR_S) params.set("clear", String(opts.clear));

  return (
    <OverlayConfigurator
      title="Commentary Ticker"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/commentary-ticker"
      params={params}
    >
      <div className="space-y-4">
        <SelectRow
          label="Lines shown"
          value={opts.lines}
          onChange={(value) => set("lines", value)}
          parse={Number}
          options={[
            [1, "The newest line"],
            [3, "The newest line and the two before it"],
          ]}
        >
          Lines that arrive together are shown one after another, each long enough to read.
        </SelectRow>
        <div className="space-y-2">
          <label htmlFor="ticker-clear" className="text-sm font-medium">
            Clear after (seconds)
          </label>
          <input
            id="ticker-clear"
            type="number"
            min={0}
            value={opts.clear}
            onChange={(e) => set("clear", Math.max(0, Number(e.target.value) || 0))}
            className={inputClass}
          />
          <p className="text-xs text-faint-foreground">
            How long the last line stays up with nothing new. 0 keeps it up until the next.
          </p>
        </div>
      </div>
    </OverlayConfigurator>
  );
}
