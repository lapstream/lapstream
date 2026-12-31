import { Link } from "react-router-dom";
import { rulesText } from "@/lib/raceLanes";

// The race's rules in a line over its lanes or its table, with the profile its levels are from, for somebody who has moved
// venue and not changed it. A race whose log is older than profiles has none.
export default function RaceRules({ page }) {
  const { rules, profile } = page.race;
  return (
    <p className="px-3 pb-2 text-[13px] text-muted-foreground">
      {rulesText(rules)}
      {profile && " · "}
      {profile &&
        (page.finalised ? (
          `${profile} profile`
        ) : (
          <Link to="/timing" title="The levels the timers are using. Click to change the profile." className="text-link hover:underline">
            {profile} profile
          </Link>
        ))}
    </p>
  );
}
