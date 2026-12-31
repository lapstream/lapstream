import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";

// The categories a pilot is in, in their dialog, and a box to name a new one. Nothing is made or changed until the pilot is
// saved. `categories` are `{ id, name, on }`, with no id for one still to be made, and `typed` is what is in the box, which
// counts on Save without Add being pressed.
export default function PilotCategories({ categories, typed, onChange, onType, disabled }) {
  const add = () => {
    const name = typed.trim();
    if (!name) return;
    const isIt = (category) => category.name.toLowerCase() === name.toLowerCase();
    onChange(categories.some(isIt) ? categories.map((category) => (isIt(category) ? { ...category, on: true } : category)) : [...categories, { name, on: true }]);
    onType("");
  };
  return (
    <div role="group" aria-label="Categories">
      <div className="mb-1 text-sm text-muted-foreground">Categories</div>
      <div className="flex min-h-8 flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        {categories.map((category) => (
          <label key={category.name} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={category.on}
              disabled={disabled}
              onChange={(e) => onChange(categories.map((other) => (other === category ? { ...other, on: e.target.checked } : other)))}
              className="h-4 w-4 accent-primary"
            />
            {category.name}
          </label>
        ))}
        <span className="flex items-center gap-1.5">
          <input
            aria-label="New category"
            placeholder="New category"
            autoComplete="off"
            className={cn(inputClass, "w-40")}
            value={typed}
            disabled={disabled}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
          />
          <Button size="sm" disabled={disabled} onClick={add}>
            Add
          </Button>
        </span>
      </div>
      <div className="mt-1 text-xs text-faint-foreground">For finding pilots, and for leaderboards of their own.</div>
    </div>
  );
}
