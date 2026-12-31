import { inputClass } from "../ui/input";
import { cn } from "@/lib/utils";

// Classes whose names take more room than this side by side are picked from a drop-down instead.
const FITS_CLASSES = 3;
const FITS_LETTERS = 24;
const sideBySide = (classes) => classes.length <= FITS_CLASSES && classes.join("").length <= FITS_LETTERS;

// How wide the pickers for `classes` are, for the table's column, whose rows can't widen it.
export const classWidth = (classes) => (sideBySide(classes) ? `calc(${classes.join("").length}ch + ${classes.length * 18 + 16}px)` : "9rem");

// Picks one pilot's class, `label` saying whose, or takes it away (null); outlined while they have none.
export default function ClassPicker({ classes, value, label, onPick }) {
  const outline = value ? "" : "shadow-[0_0_0_1px_var(--warn)]";
  if (!sideBySide(classes)) {
    return (
      <select aria-label={label} value={value ?? ""} onChange={(e) => onPick(e.target.value || null)} className={cn(inputClass, "h-[26px] w-[8.5rem]", outline)}>
        <option value="">No class yet</option>
        {classes.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
    );
  }
  return (
    <span role="group" aria-label={label} className={`inline-flex rounded-md bg-field p-0.5 align-middle ${outline}`}>
      {classes.map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={value === name}
          title={value === name ? "Click again to leave them without a class" : undefined}
          onClick={(e) => {
            if (value !== name) onPick(name);
            // Not the second click of a double-click, which would take away the class the first one gave.
            else if (e.detail < 2) onPick(null);
          }}
          className={`h-[22px] rounded px-[9px] text-[13px] ${value === name ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          {name}
        </button>
      ))}
    </span>
  );
}
