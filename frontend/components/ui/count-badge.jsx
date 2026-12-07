// A count beside a page's or a tab's name: how many things there wait for someone. Nothing for
// none.
export function CountBadge({ count, what }) {
  if (!count) return null;
  return (
    <span className="rounded-full bg-warn/15 px-1.5 text-xs leading-5 text-warn" aria-label={`${count} ${what}`}>
      {count}
    </span>
  );
}
