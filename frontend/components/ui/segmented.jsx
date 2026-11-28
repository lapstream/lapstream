// A row of buttons of which exactly one is pressed: a view switch in a page's top bar.
// `options` are [value, label] pairs; `label` names the group for screen readers.
export function Segmented({ options, value, onChange, label, className = "" }) {
  return (
    <div className={`flex rounded-md bg-field p-0.5 ${className}`} role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`h-7 rounded px-3 text-sm ${value === key ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
