// A small uppercase label: the section heading used across the admin.
export function Eyebrow({ children, className = "" }) {
  return <div className={`text-[13px] font-semibold uppercase tracking-[0.08em] text-muted-foreground ${className}`}>{children}</div>;
}
