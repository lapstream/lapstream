import { canOpen } from "@/lib/access";
import { useSession } from "../auth/SessionGate";
import { ViewSwitch } from "../ui/view-switch";

// Judging's views, one tab in the navigation: the head judge's queue, the judge panel, and the
// admin's setup. Each is its own page, reached here.
const VIEWS = [
  ["/judging", "Queue"],
  ["/judge-panel", "Judge panel"],
  ["/judging/setup", "Setup"],
];

// The views the sign-in can open, as a switch at the top of each judging page; none for a judge,
// who has only the panel.
export default function JudgingViews() {
  const session = useSession();
  return <ViewSwitch label="Judging" views={VIEWS.filter(([href]) => session && canOpen(session.level, href))} />;
}
