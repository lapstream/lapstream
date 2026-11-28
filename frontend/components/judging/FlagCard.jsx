import { formatClock } from "@/lib/timeUtils";

// A flag's status in words and colours. Waiting is warn, penalised destructive, and rejected
// or withdrawn neutral. "Upheld" is a flag decided by a lap edit, before penalties replaced
// them (migration 48); nothing sets it now.
const STATUS_LABELS = {
  flagged: "Flagged",
  penalised: "Penalised",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  upheld: "Upheld",
};

// The status as a lower-case key, "flagged" when there is none.
const statusOf = (status) => String(status || "flagged").toLowerCase();

// The status in words.
const statusLabel = (status) => STATUS_LABELS[statusOf(status)] || statusOf(status);

// The status's colour: "warn", "destructive" or "muted-foreground".
function statusTone(status) {
  const value = statusOf(status);
  if (value === "flagged") return "warn";
  if (value === "penalised" || value === "upheld") return "destructive";
  return "muted-foreground";
}

// The classes for the status pill. Written out in full so Tailwind sees each one.
const PILL_CLASSES = {
  warn: "bg-warn/10 text-warn",
  destructive: "bg-destructive/10 text-destructive",
  "muted-foreground": "bg-secondary text-muted-foreground",
};
const TEXT_CLASSES = { warn: "text-warn", destructive: "text-destructive", "muted-foreground": "text-muted-foreground" };

// The flag's details, one { key, label, value } row each: the page's own `rows` (null entries
// skipped) between the flag number and who resolved it.
function flagDetails(item, rows) {
  return [
    { key: "status", label: "Status", value: statusLabel(item?.status), valueClass: `font-semibold ${TEXT_CLASSES[statusTone(item?.status)]}` },
    item?.id !== undefined && item?.id !== null ? { key: "flag", label: "Flag", value: `#${item.id}` } : null,
    ...rows,
    item?.resolvedBy ? { key: "resolvedBy", label: "Resolved by", value: String(item.resolvedBy) } : null,
    item?.resolvedAt ? { key: "resolvedAt", label: "Resolved at", value: formatClock(item.resolvedAt) } : null,
    item?.note ? { key: "note", label: "Note", value: String(item.note) } : null,
  ].filter(Boolean);
}

// One flag in a list, as the Judge Panel and the Judging page show it: a title and subtitle
// beside the status, and the flag's details beneath while `open`. `children` go at the foot
// of the card, so a button there must stop its click reaching the card.
export default function FlagCard({ item, title, subtitle, rows = [], open, onActivate, className = "", children }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onActivate()}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onActivate();
        }
      }}
      className={`cursor-pointer space-y-1 rounded-md bg-muted px-3 py-2 ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{title}</div>
          <div className="truncate text-[13px] text-muted-foreground">{subtitle}</div>
        </div>
        <span className={`whitespace-nowrap rounded px-2 py-0.5 text-[13px] ${PILL_CLASSES[statusTone(item?.status)]}`}>
          {statusLabel(item?.status)}
        </span>
      </div>
      {open && (
        <div className="mt-2 space-y-1 rounded-md bg-card p-2 text-[13px]">
          {flagDetails(item, rows).map((row) => (
            <div key={row.key} className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2">
              <div className="text-[13px] uppercase tracking-[0.06em] text-faint-foreground">{row.label}</div>
              <div className={`break-words text-[13px] ${row.valueClass || ""}`}>{row.value}</div>
            </div>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}
