import { NavLink } from "react-router-dom";

// Where the row sits, which decides its frame: on its own under the race bar, a card of its own;
// heading the surface whose content it switches, as Material's tabs do, no card and a line under
// the row drawn as an inset shadow, since the admin draws no borders; in a page's header bar, beside
// the bar's other contents, neither, the open tab's underline resting on the bar's lower edge.
const LOOKS = {
  card: "mb-2 rounded-lg bg-card px-2 pt-1.5",
  attached: "px-2 pt-1.5 shadow-[inset_0_-1px_0_var(--secondary)]",
  bar: "self-end",
};

// The views of one tab of the navigation, as a row of tabs: `views` are [href, label] pairs, with
// an optional third, drawn after the label (a CountBadge), `label` names the row for screen
// readers, `look` is where it sits (LOOKS). Sized and lit to be seen at a glance, as the small
// switch it replaced was easy to miss. Nothing for fewer than two, as one view has nothing to
// switch to.
export function ViewSwitch({ label, views, look = "card" }) {
  if (views.length < 2) return null;
  return (
    <nav aria-label={label} className={`flex gap-1 overflow-x-auto ${LOOKS[look]}`}>
      {views.map(([href, text, after]) => (
        <NavLink
          key={href}
          to={href}
          end
          className={({ isActive }) =>
            `inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-t-md border-b-[3px] px-5 text-base font-semibold ${
              isActive ? "border-primary bg-secondary text-foreground" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
            }`
          }
        >
          {text}
          {after}
        </NavLink>
      ))}
    </nav>
  );
}
