import { Plus, X } from "lucide-react";

// A node's line-ups, outputs, tiers or rankings: one line per item with its fields, a button to remove
// it, and one to add another. `columns` are { label, width, input(item, change, index) }, where
// `change(patch)` sends the whole list with that item changed, as the server takes lists.
// `all`, when given, is a first line setting one field on every item at once: { label, field,
// column, input(value, commit) }, drawn under `column`, its value blank while the items differ.
// A column's `total` is drawn on that line too. `foot` is a last line, under the items: { label,
// column, value }. Without an `addLabel` the list is the server's to make, and nothing is added or
// removed here.
export default function ItemList({ n, list, columns, addLabel, all, foot, onEdit }) {
  const items = n[list];
  const grid = { gridTemplateColumns: columns.map((c) => c.width).concat(addLabel ? ["28px"] : []).join(" ") };
  const change = (i, patch) => onEdit({ op: "updateNode", node: n.id, set: { [list]: items.map((item, j) => (j === i ? { ...item, ...patch } : item)) } });
  const shared = all && items.every((item) => item[all.field] === items[0][all.field]) ? items[0][all.field] : null;
  const setAll = (value) => value != null && onEdit({ op: "updateNode", node: n.id, set: { [list]: items.map((item) => ({ ...item, [all.field]: value })) } });
  return (
    <div className="my-2 flex flex-col gap-0.5">
      <div className="grid gap-0.5 text-[13px] text-faint-foreground" style={grid}>
        {columns.map((c) => (
          <span key={c.label}>{c.label}</span>
        ))}
      </div>
      {all && (
        <div className="grid items-center gap-0.5" style={grid}>
          {columns.map((c, ci) => (
            <span key={c.label} className="min-w-0">
              {ci === 0 && <span className="px-2 text-sm font-semibold">{all.label}</span>}
              {c.label === all.column && all.input(shared, setAll)}
              {c.total}
            </span>
          ))}
        </div>
      )}
      {items.map((item, i) => (
        <div key={item.key || `${list}-${i}`} className="grid items-center gap-0.5" style={grid}>
          {columns.map((c) => (
            <span key={c.label} className="min-w-0">
              {c.input(item, (patch) => change(i, patch), i)}
            </span>
          ))}
          {addLabel && (
            <button
              type="button"
              aria-label={`Remove ${item.label || item.key}`}
              title={items.length === 1 ? "It needs at least one" : `Remove ${item.label || item.key}`}
              disabled={items.length === 1}
              onClick={() => onEdit({ op: "removeItem", node: n.id, list, index: i })}
              className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-destructive disabled:opacity-30"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
      {foot && (
        <div className="grid items-center gap-0.5 text-sm text-muted-foreground" style={grid}>
          {columns.map((c, ci) => (
            <span key={c.label} className="min-w-0">
              {ci === 0 && <span className="px-2">{foot.label}</span>}
              {c.label === foot.column && foot.value}
            </span>
          ))}
        </div>
      )}
      {addLabel && (
        <button
          type="button"
          onClick={() => onEdit({ op: "addItem", node: n.id, list })}
          className="inline-flex items-center gap-1 self-start rounded px-1 py-0.5 text-sm text-link hover:underline"
        >
          <Plus size={14} aria-hidden="true" />
          {addLabel}
        </button>
      )}
    </div>
  );
}
