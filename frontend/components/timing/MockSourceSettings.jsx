import { inputClass } from "../ui/input";

// The mock source: how its made-up races run. What it races is the event's format.
export default function MockSourceSettings({ settings, edit, save, locked }) {
  const { mockUpdateMs, mockSplitCount, mockRaceLaps, mockSeed } = settings;
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <p className="text-xs text-faint-foreground md:col-span-2">
        Races the active session's running order, race after race, and saves each race to the event like a real
        feed. Needs a format: set one up on the Format page.
      </p>
      <div className="space-y-1">
        <label htmlFor="mock-interval" className="font-medium">Update interval (ms)</label>
        <input
          id="mock-interval"
          type="number"
          min={250}
          max={5000}
          step={50}
          value={mockUpdateMs}
          onChange={(e) => edit("mockUpdateMs", Number(e.target.value) || 0)}
          onBlur={() => save({ mockUpdateMs })}
          disabled={locked}
          className={inputClass}
        />
        <p className="text-xs text-faint-foreground">How often the mock emits new laps/positions.</p>
      </div>
      <div className="space-y-1">
        <label htmlFor="mock-splits" className="font-medium">Splits per lap</label>
        <input
          id="mock-splits"
          type="number"
          min={1}
          max={6}
          value={mockSplitCount}
          onChange={(e) => edit("mockSplitCount", Number(e.target.value) || 0)}
          onBlur={() => save({ mockSplitCount })}
          disabled={locked}
          className={inputClass}
        />
        <p className="text-xs text-faint-foreground">Set 1 for none; defaults to 3.</p>
      </div>
      <div className="space-y-1">
        <label htmlFor="mock-lap-limit" className="font-medium">Race lap limit</label>
        <input
          id="mock-lap-limit"
          type="number"
          min={1}
          max={200}
          value={mockRaceLaps}
          onChange={(e) => edit("mockRaceLaps", Number(e.target.value) || 0)}
          onBlur={() => save({ mockRaceLaps })}
          disabled={locked}
          className={inputClass}
        />
        <p className="text-xs text-faint-foreground">How far a race with no set distance runs; defaults to 10.</p>
      </div>
      <div className="space-y-1">
        <label htmlFor="mock-seed" className="font-medium">Mock seed</label>
        <input
          id="mock-seed"
          type="text"
          value={mockSeed}
          onChange={(e) => edit("mockSeed", e.target.value)}
          onBlur={() => save({ mockSeed })}
          disabled={locked}
          className={inputClass}
        />
        <p className="text-xs text-faint-foreground">
          Leave blank or use “random” to vary each start; or enter a number (e.g. 1–99999) for deterministic runs.
        </p>
      </div>
    </div>
  );
}
