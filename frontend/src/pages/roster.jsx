import TabbedPage from "../../components/TabbedPage";
import { ToastProvider } from "../../components/Toast";
import AliasesView from "../../components/roster/AliasesView";
import CategoriesView from "../../components/roster/CategoriesView";
import PilotsView from "../../components/roster/PilotsView";
import TeamsView from "../../components/roster/TeamsView";
import { CountBadge } from "../../components/ui/count-badge";
import useAliasesToReview from "../../hooks/useAliasesToReview";

// The Roster: the pilots an event's entrants are picked from, their teams, the names the
// timing feed knows them by, with how many of those wait to be matched, as the top bar shows, and their categories.
function RosterPage() {
  const aliasesToReview = useAliasesToReview(true);
  return (
    <TabbedPage
      active="roster"
      label="Roster"
      base="/roster"
      views={[
        ["", "Pilots", PilotsView],
        ["teams", "Teams", TeamsView],
        ["aliases", "Aliases", AliasesView, <CountBadge key="count" count={aliasesToReview} what="feed names to match" />],
        ["categories", "Categories", CategoriesView],
      ]}
    />
  );
}

// Wrap in the toast provider so each view's saves can say how they went.
export default function RosterPageWithToast() {
  return (
    <ToastProvider>
      <RosterPage />
    </ToastProvider>
  );
}
