import { useMemo, useState } from "react";

// Ticks pilots on and off from the full pilot list, with a filter. `selected` is a Set of pilot
// ids; `onChange` gets the new Set. Shared by the template form and the Entrants settings.
export default function PilotPicker({ pilots, selected, onChange, height = "max-h-72" }) {
  const [filter, setFilter] = useState("");
  const sorted = useMemo(
    () => [...pilots].sort((a, b) => String(a.nickname || a.name).localeCompare(String(b.nickname || b.name))),
    [pilots]
  );
  const shown = sorted.filter((p) => `${p.nickname || ""} ${p.name || ""}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const toggle = (id) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <input
          type="search"
          placeholder="Filter pilots"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="h-8 min-w-0 flex-1 rounded-md bg-field px-2 text-sm text-foreground placeholder:text-faint-foreground"
        />
        <button type="button" className="text-sm text-link hover:underline" onClick={() => onChange(new Set([...selected, ...shown.map((p) => p.id)]))}>
          Select all shown
        </button>
        <button type="button" className="text-sm text-link hover:underline" onClick={() => onChange(new Set())}>
          Clear
        </button>
      </div>
      <div className={`grid ${height} grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1 overflow-y-auto pr-1`}>
        {shown.map((p) => (
          <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted">
            <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} className="accent-primary" />
            <span className="truncate">{p.nickname || p.name}</span>
          </label>
        ))}
        {shown.length === 0 && <p className="text-sm text-muted-foreground">No pilots match.</p>}
      </div>
    </div>
  );
}
