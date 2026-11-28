import { NavLink } from "react-router-dom";

// The views of one tab of the navigation, as a row of tabs under the race bar on each of their
// pages: `views` are [href, label] pairs, `label` names the row for screen readers. Sized and lit
// to be seen at a glance, as the small switch it replaced was easy to miss (24 Nov). Nothing for
// fewer than two, as one view has nothing to switch to.
export function ViewSwitch({ label, views }) {
  if (views.length < 2) return null;
  return (
    <nav aria-label={label} className="mb-2 flex gap-1 overflow-x-auto rounded-lg bg-card px-2 pt-1.5">
      {views.map(([href, text]) => (
        <NavLink
          key={href}
          to={href}
          end
          className={({ isActive }) =>
            `inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-t-md border-b-[3px] px-5 text-base font-semibold ${
              isActive ? "border-primary bg-secondary text-foreground" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
            }`
          }
        >
          {text}
        </NavLink>
      ))}
    </nav>
  );
}
