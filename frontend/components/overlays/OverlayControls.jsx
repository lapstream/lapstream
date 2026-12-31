// The kit every overlay's configurator is built from: the dialog, the options hook and the
// selects several overlays share. The configurators themselves are in `configurators/`.
import { useId, useState } from "react";
import { cn } from "@/lib/utils";
import { copyText } from "@/lib/clipboard";
import { useToast } from "../Toast";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { inputClass } from "../ui/input";

// One overlay's options, and a setter for one of them by key.
function useOverlayOptions(defaults) {
  const [opts, setOpts] = useState(defaults);
  const set = (key, value) => setOpts((prev) => ({ ...prev, [key]: value }));
  return [opts, set];
}

// An overlay URL's parameters for the two options most overlays share: the background image
// (`bg`) and the live-data signal (`live`), each written only where it differs from the page's
// own default. Both are on by default on every overlay page.
function baseParams(opts) {
  const params = new URLSearchParams();
  if (opts.background === false) params.set("bg", "0");
  if (opts.live === false) params.set("live", "0");
  return params;
}

// Render a labeled toggle row for overlay options.
const ToggleRow = ({ label, checked, onChange }) => (
  <label className="flex items-center justify-between px-3 py-2 text-sm">
    <span>{label}</span>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-primary" />
  </label>
);

// Switches to two columns once there are enough toggles to be worth it -- the pilot grid
// has roughly twice as many as any other overlay, and as one column it ran off the bottom
// of the screen. Splitting is down-the-columns (first half, then second) so the reading
// order stays top-to-bottom, and each column keeps its own divider stack so the row
// separators still terminate correctly. Overlays with a handful of options are unchanged.
const TWO_COLUMN_THRESHOLD = 8;

// The dialog an overlay is configured in: a checkbox per entry in `toggles` (`{ key, label }`,
// read from and written to `opts`), any selects passed as children, and the URL in the footer
// with Copy and Open, so they stay in view while a long list of options scrolls.
//
// `params` should hold only what differs from the overlay's own defaults, so an untouched copy
// is a bare URL and the overlay stays the one place that says what "unset" means.
//
// Renders nothing while closed. Its configurator stays mounted, so the options survive the
// dialog being closed and reopened.
const OverlayConfigurator = ({ title, note, open, onClose, toggles, opts, onChange, route, params, children }) => {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  if (!open) return null;

  const query = params.toString();
  const url = `${window.location.origin}/overlay/${route}${query ? `?${query}` : ""}`;
  const wide = toggles.length > TWO_COLUMN_THRESHOLD;
  const splitAt = Math.ceil(toggles.length / 2);
  const columns = wide ? [toggles.slice(0, splitAt), toggles.slice(splitAt)] : [toggles];

  const copy = async () => {
    if (!(await copyText(url))) return;
    toast("Copied to clipboard", "success");
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <Dialog
      title={title}
      onClose={onClose}
      className={wide ? "max-w-3xl" : "max-w-lg"}
      footer={
        <>
          <input readOnly value={url} aria-label="Overlay URL" className={cn(inputClass, "flex-1 font-mono text-[13px]")} />
          {copied && <span className="self-center text-xs text-ok">Copied!</span>}
          <Button tone="primary" onClick={copy}>
            Copy
          </Button>
          <Button
            onClick={() => {
              window.open(url, "_blank");
              onClose();
            }}
          >
            Open
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* For an overlay whose output depends on something set up elsewhere in the app --
            the next-heat board needs the event's format to run the active session -- so the
            operator is not left copying a URL that legitimately shows nothing. */}
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
        <div className={wide ? "grid gap-4 sm:grid-cols-2" : ""}>
          {columns.map((column, columnIdx) => (
            <div key={columnIdx} className="self-start rounded-md bg-muted">
              {column.map((toggle) => (
                <ToggleRow
                  key={toggle.key}
                  label={toggle.label}
                  checked={opts[toggle.key]}
                  onChange={(v) => onChange(toggle.key, v)}
                />
              ))}
            </div>
          ))}
        </div>
        {wide ? <div className="grid items-start gap-4 sm:grid-cols-2">{children}</div> : children}
      </div>
    </Dialog>
  );
};

// A labelled select with its help line beneath, the shape every option select below takes.
// `options` are [value, label] pairs; `parse` turns the chosen value back into what the option
// stands for (a number, say). The help is the children.
const SelectRow = ({ label, value, onChange, options, parse = (v) => v, children }) => {
  const id = useId();
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(parse(e.target.value))} className={inputClass}>
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
      {children && <p className="text-xs text-faint-foreground">{children}</p>}
    </div>
  );
};

// Which figure columns an overlay's table carries, in order, up to its cap: one select per
// column, each offering the figures no other column has. `figures` are the overlay's own
// (`{ key, label }`), `value` the keys picked. One select past the last pick adds a column;
// "None" removes one, and the columns after it move up. The help is the children.
const ColumnsPicker = ({ figures, max, value, onChange, children }) => {
  const headingId = useId();
  const slots = Math.min(max, value.length + 1);
  const choose = (slot, key) => {
    const next = [...value];
    next[slot] = key;
    onChange(next.filter(Boolean));
  };
  return (
    <div className="space-y-2">
      <div id={headingId} className="text-sm font-medium">
        Columns
      </div>
      <div role="group" aria-labelledby={headingId} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${max}, minmax(0, 1fr))` }}>
        {Array.from({ length: slots }, (unused, slot) => (
          <select
            key={slot}
            aria-label={`Column ${slot + 1}`}
            value={value[slot] || ""}
            onChange={(e) => choose(slot, e.target.value)}
            className={inputClass}
          >
            <option value="">None</option>
            {figures
              .filter((figure) => figure.key === value[slot] || !value.includes(figure.key))
              .map((figure) => (
                <option key={figure.key} value={figure.key}>
                  {figure.label}
                </option>
              ))}
          </select>
        ))}
      </div>
      {children && <p className="text-xs text-faint-foreground">{children}</p>}
    </div>
  );
};

// Choose what the pilot grid's lap counter shows.
//
// A choice rather than a checkbox: hiding it, showing it without a denominator and
// counting laps done are different choices. The total comes from the race distance, so
// "with total" falls back to the lap alone when the race is not lap-limited.
const LapCounterSelect = ({ value, onChange }) => (
  <SelectRow
    label="Lap counter"
    value={value}
    onChange={onChange}
    options={[
      ["total", "Lap in progress and race distance - LAP 3/50"],
      ["lap", "Lap in progress only - LAP 3"],
      ["completed", "Laps completed - 2 LAPS"],
      ["off", "Hidden"],
    ]}
  >
    The first two count the lap being flown, so a pilot who has crossed the line twice
    shows lap 3, and a pilot who completes the distance holds at the total (50/50). With no
    lap limit there is no distance to show, and both show the lap alone. Laps completed
    counts the laps finished: the same pilot shows 2 LAPS.
  </SelectRow>
);

// How many previous lap times the pilot grid's LAP TIMES list shows.
//
// Does not affect the lap-trend sparkline, which keeps its own fixed window -- three
// numbers make a readable list but a poor trend line.
const LapHistorySelect = ({ value, onChange }) => (
  <SelectRow
    label="Previous lap times shown"
    value={value}
    onChange={onChange}
    parse={Number}
    options={[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, n === 1 ? "1 lap" : `${n} laps`])}
  >
    Length of the LAP TIMES list in each tile. The lap-trend sparkline is unaffected and
    always shows the last 5. The six-pilot grid's tiles are small, so long lists get cramped.
  </SelectRow>
);

// What the pilot grid shows as each pilot's name.
//
// Nickname and short code come from the pilot record, so they are only available where the
// source supplies them; each falls back to the full name rather than rendering a blank
// tile -- a race frame needn't carry them.
// `allowHidden` adds a fourth "Hidden" option, for the one overlay where this select is
// the ONLY control over the name -- the pilot grid. Everywhere else hiding belongs to a
// control that already exists (a `showName` toggle, the lane label position), and offering
// it twice gives the operator two switches that can disagree about the same thing.
const PilotNameSelect = ({ value, onChange, allowHidden = false, label = "Pilot name" }) => (
  <SelectRow
    label={label}
    value={value}
    onChange={onChange}
    options={[
      ["full", "Full name"],
      ["nickname", "Nickname"],
      ["code", "Short code"],
      ...(allowHidden ? [["off", "Hidden"]] : []),
    ]}
  >
    Nickname and short code come from the pilot record and fall back to the full name
    when a pilot has not been given one.
  </SelectRow>
);

// Where those labels sit. Hiding lives here rather than on the mode above, so there is one
// control that means "off" instead of two that can disagree.
const LaneLabelPositionSelect = ({ value, onChange }) => (
  <SelectRow
    label="Lane label position"
    value={value}
    onChange={onChange}
    options={[
      ["both", "Both ends"],
      ["left", "Left only"],
      ["off", "None"],
    ]}
  >
    Left only gives each rail the whole right-hand side back rather than leaving a gutter,
    so the lanes run wider.
  </SelectRow>
);

// Which position fight the battle card follows.
//
// "Closest" is the default because a scene is usually left running: the card then follows
// the action instead of holding on a place nobody is contesting. A fixed position is for
// a director cutting deliberately to one fight -- the last transfer spot, most often.
const BattlePositionSelect = ({ value, onChange }) => (
  <SelectRow
    label="Position"
    value={value}
    onChange={onChange}
    options={[["closest", "Closest fight"], ...[1, 2, 3, 4, 5, 6, 7].map((n) => [String(n), `Battle for P${n}`])]}
  >
    The card holds its placeholder when that fight does not exist yet - early in a heat,
    or where a pilot has not started.
  </SelectRow>
);

// How close a fight has to be for the battle bar to read as full.
const BattleScaleSelect = ({ value, onChange }) => (
  <SelectRow
    label="Bar full at"
    value={String(value)}
    onChange={onChange}
    parse={Number}
    options={[0.5, 1, 2, 3, 5].map((n) => [String(n), `${n}s gap`])}
  >
    The bar fills as the gap closes and empties at this figure. Set it to the gap that
    counts as a fight on your track.
  </SelectRow>
);

// Whether an overlay lists pilots by race position or in the video slot order.
const OrderingSelect = ({ value, onChange }) => (
  <SelectRow
    label="Ordering mode"
    value={value}
    onChange={onChange}
    options={[
      ["position", "By position"],
      ["manual", "Manual (fixed by video channel)"],
    ]}
  >
    By position reorders as places change. Manual keeps pilots in the video slot order set on
    this page.
  </SelectRow>
);

// A picker's options for the boards an event's format names (`{ name, title }`), after the
// one meaning "none named" (`unnamed`).
const namedBoardOptions = (unnamed, boards) => [["", unnamed], ...boards.map((board) => [board.name, board.title || board.name])];

// Which board a ranking overlay shows: the one the race in progress counts towards, or a
// board the event's format names. `boards` are `{ name, title }` off the active event's
// format, so only names that exist are offered -- a URL naming a board the format lacks shows
// nothing on air. `titled` when the overlay has a title.
const BoardSelect = ({ value, boards, onChange, titled = true }) => {
  const picked = titled && boards.find(({ name }) => name === value);
  return (
    <SelectRow label="Board" value={value} onChange={onChange} options={namedBoardOptions("What's racing now", boards)}>
      {picked ? `The title says ${picked.title || picked.name}.` : "What's racing now follows the running order: qualifying while it runs, then each final."}
    </SelectRow>
  );
};

// Whose places a board overlay shows: everyone's, or one category's pilots alone, ranked among themselves. `categories` are
// `{ id, name }` off the live feed; with none there is nothing to choose. `titled` when the overlay has a title.
const CategorySelect = ({ value, categories, onChange, titled = true }) => {
  if (!categories.length) return null;
  const picked = categories.find(({ id }) => String(id) === value);
  const says = `Places and gaps are worked out among these pilots alone${titled ? `, and the title says ${picked?.name}` : ""}.`;
  return (
    <SelectRow label="Pilots" value={value} onChange={onChange} options={[["", "Everyone"], ...categories.map(({ id, name }) => [String(id), name])]}>
      {picked ? says : "Pick a category to show its pilots alone."}
    </SelectRow>
  );
};

// Which bracket the bracket overlay draws, for an event whose format has more than one.
const BracketSelect = ({ value, brackets, onChange }) => (
  <SelectRow
    label="Bracket"
    value={value}
    onChange={onChange}
    options={[["", "The format's first bracket"], ...brackets.map((b) => [b.id, `${b.title} (${b.bracket})`])]}
  />
);

// Which Team standings node a team graphic shows, for an event whose format has more than one.
const TeamBoardSelect = ({ value, teamBoards, onChange }) => (
  <SelectRow label="Team standings" value={value} onChange={onChange} options={namedBoardOptions("The format's first", teamBoards)} />
);

// Whether the bracket overlay draws the whole bracket on one screen or follows the race up next.
const BracketViewSelect = ({ value, onChange }) => (
  <SelectRow
    label="View"
    value={value}
    onChange={onChange}
    options={[
      ["whole", "Whole bracket"],
      ["follow", "Follow the race up next"],
    ]}
  >
    Follow draws the bracket large enough for every callsign and moves to each race as it comes
    up. Each time its scene goes on air, it opens on the race just run.
  </SelectRow>
);

// Which side of a bracket the overlay draws. Both sides of a 32 don't fit legibly, so there
// "Both" shows the side the next race is on; a scene per side keeps it fixed.
const BracketSideSelect = ({ value, onChange }) => (
  <SelectRow
    label="Side"
    value={value}
    onChange={onChange}
    options={[
      ["all", "Both sides"],
      ["winners", "Winners' side"],
      ["losers", "Losers' side"],
    ]}
  >
    A 16-pilot bracket fits both sides on one screen. A 32 doesn&apos;t: with both chosen it shows
    the side the next race is on.
  </SelectRow>
);

// How the Race Progress overlay staggers badges either side of the rail. Three-way
// rather than a toggle because "by roster" and "by position" are a real trade -- stable
// badges against guaranteed separation of pilots racing each other -- and which one wins
// is a judgement call best made against a live feed.
const AlternateSelect = ({ value, onChange }) => (
  <SelectRow
    label="Stagger markers"
    value={value}
    onChange={onChange}
    options={[
      ["roster", "By roster order (stable, halves overlap)"],
      ["position", "By race position (no overlap between rivals, badges move)"],
      ["off", "Off (all above the line)"],
    ]}
  >
    Roster order never changes during a heat, so badges stay put, but two pilots side by
    side on track may still land on the same side. Race position always separates pilots
    racing each other, at the cost of badges swapping sides as places change.
  </SelectRow>
);

export {
  AlternateSelect,
  BoardSelect,
  BattlePositionSelect,
  BattleScaleSelect,
  baseParams,
  BracketSelect,
  BracketSideSelect,
  BracketViewSelect,
  CategorySelect,
  ColumnsPicker,
  LaneLabelPositionSelect,
  LapCounterSelect,
  LapHistorySelect,
  OrderingSelect,
  OverlayConfigurator,
  PilotNameSelect,
  SelectRow,
  TeamBoardSelect,
  useOverlayOptions,
};
