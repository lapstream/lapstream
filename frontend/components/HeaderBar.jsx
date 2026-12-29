import { Link } from "react-router-dom";
import { useState } from "react";
import { BookOpen, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { canOpen } from "@/lib/access";
import useAliasesToReview from "../hooks/useAliasesToReview";
import AccountMenu from "./auth/AccountMenu";
import { CountBadge } from "./ui/count-badge";
import { useSession } from "./auth/SessionGate";
import ScoringProblems from "./ScoringProblems";
import HealthPill from "./HealthPill";

// The top bar on every admin page: the pages the sign-in can open, the health pill (what is
// switched on and how it is doing; nothing while none is), the user guide, and who is signed in. Below `lg` the pages move into a drawer. `race` is the page's live feed
// (hooks/useRaceData.js).
export default function HeaderBar({ active = "dashboard", race }) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const session = useSession();
  const normalized = race.data?.normalized || null;

  const aliasesToReview = useAliasesToReview(session?.level === "admin");
  const opens = (href) => !session || canOpen(session.level, href);
  // The pages in the order an event is set up and then run (docs/design/dashboard-and-navigation.md):
  // the event, who races, what they race, the track, the timing, then the race day itself. An entry's `count`
  // is how many things there wait for someone.
  const entries = [
    { href: "/", key: "dashboard", label: "Dashboard" },
    { href: "/events", key: "events", label: "Events" },
    // Its Aliases tab counts the feed names waiting to be matched (pages/roster.jsx).
    { href: "/roster", key: "roster", label: "Roster", count: aliasesToReview, countWhat: "feed names to match" },
    { href: "/format", key: "format", label: "Format" },
    // Before Timing, as split timers go to the points marked on the track.
    { href: "/track", key: "track", label: "Track" },
    { href: "/timing", key: "timing", label: "Timing" },
    // Under any timing: another timing system runs its races, and the page still lists the races
    // and places them (docs/design/race-control.md, "The strip of races").
    { href: "/race-control", key: "race-control", label: "Race control" },
    { href: "/broadcast", key: "broadcast", label: "Broadcast" },
    // One tab for the queue, the judge panel and the setup (components/judging/JudgingViews.jsx).
    { href: session?.level === "judge" ? "/judge-panel" : "/judging", key: "judging", label: "Judging" },
  ].filter((entry) => opens(entry.href));
  const isActive = (entry) => entry.key === active;

  const tabClasses = (isActive) =>
    `inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-medium ${
      isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
    }`;

  return (
    <>
      <header className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-card py-1.5 pl-3 pr-2">
        <div className="flex shrink-0 items-center gap-2">
          <Link to="/">
            <img src="/assets/lapstream-logo.svg" alt="Lapstream" width={131} height={32} className="h-8 w-[131px]" />
          </Link>
        </div>
        <nav className="hidden min-w-0 lg:block" aria-label="Pages">
          <ul className="flex flex-wrap items-center gap-0.5">
            {entries.map((entry) => (
              <li key={entry.key}>
                <Link to={entry.href} aria-current={isActive(entry) ? "page" : undefined} className={tabClasses(isActive(entry))}>
                  {entry.label}
                  <CountBadge count={entry.count} what={entry.countWhat} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
          <HealthPill race={race} />
          {/* A new tab, so a form in progress here isn't lost. The guide is static pages served
              beside the app (guide/), open to every sign-in. */}
          <a
            href="/guide/"
            target="_blank"
            rel="noopener"
            className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <BookOpen size={14} aria-hidden="true" />
            Guide
          </a>
          <AccountMenu />
          <button
            type="button"
            onClick={() => setIsMenuOpen(true)}
            aria-label="Open the menu"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-secondary hover:bg-accent lg:hidden"
          >
            <Menu size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <ScoringProblems problems={normalized?.session?.scoringProblems} />

      <div className={`fixed inset-0 z-40 ${isMenuOpen ? "pointer-events-auto" : "pointer-events-none"}`}>
        <div
          className={`absolute inset-0 bg-black/60 transition-opacity ${isMenuOpen ? "opacity-100" : "opacity-0"}`}
          onClick={() => setIsMenuOpen(false)}
        />
        <aside
          className={`absolute inset-y-0 left-0 w-[75vw] max-w-sm bg-popover shadow-2xl transition-transform ${
            isMenuOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between px-4 py-3">
            <div className="font-cond text-lg font-semibold">Menu</div>
            <button
              type="button"
              onClick={() => setIsMenuOpen(false)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-secondary px-3 text-sm hover:bg-accent"
            >
              Close
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <nav className="p-3" aria-label="Pages">
            <ul className="flex flex-col gap-0.5">
              {entries.map((entry) => (
                <li key={entry.key}>
                  <Link
                    to={entry.href}
                    aria-current={isActive(entry) ? "page" : undefined}
                    className={cn(tabClasses(isActive(entry)), "h-10 w-full")}
                    onClick={() => setIsMenuOpen(false)}
                  >
                    {entry.label}
                    <CountBadge count={entry.count} what={entry.countWhat} />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
      </div>
    </>
  );
}
