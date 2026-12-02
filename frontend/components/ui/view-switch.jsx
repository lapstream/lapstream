import { NavLink } from "react-router-dom";

// The views of one tab of the navigation, as a row of tabs: `views` are [href, label] pairs,
// `label` names the row for screen readers. Sized and lit to be seen at a glance, as the small
// switch it replaced was easy to miss. Nothing for fewer than two, as one view has nothing to
// switch to.
//
// On its own (a page's views, under the race bar) it is a card of its own. `attached` is for tabs
// heading the surface whose content they switch, as Material's tabs do: no card, and a line under
// the row drawn as an inset shadow, since the admin draws no borders.
export function ViewSwitch({ label, views, attached = false }) {
  if (views.length < 2) return null;
  return (
    <nav
      aria-label={label}
      className={`flex gap-1 overflow-x-auto px-2 pt-1.5 ${attached ? "shadow-[inset_0_-1px_0_var(--secondary)]" : "mb-2 rounded-lg bg-card"}`}
    >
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
