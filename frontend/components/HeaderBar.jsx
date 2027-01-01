import { Link, useLocation } from "react-router-dom";
import { useState } from "react";
import { BookOpen, Menu, X } from "lucide-react";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";
import { canOpen } from "@/lib/access";
import useAliasesToReview from "../hooks/useAliasesToReview";
import AccountMenu from "./auth/AccountMenu";
import { CountBadge } from "./ui/count-badge";
import { useSession } from "./auth/SessionGate";
import ScoringProblems from "./ScoringProblems";
import HealthPill from "./HealthPill";
import NavMenu from "./NavMenu";

// Track, with the pages under it: the track of `event`, the one the page is for (null where it is for none), and every
// track. `active` is the active event, as the feed has it.
function trackEntry({ event, active, path }) {
  const live = active?.name ?? "The active event";
  const own = event ? `/track/${event.id}` : "/track";
  const isOwn = path === own || path.startsWith(`${own}/`);
  const isAll = path === "/track/all";
  const places = [
    { href: own, label: "This event's track", about: event?.name ?? live, here: isOwn && !isAll },
    { href: event ? `/track/all?event=${event.id}` : "/track/all", label: "All tracks", about: "Every track you have, from every event", here: isAll },
  ];
  // From another event's track, the way back to the one the overlays show.
  if (event && !event.isActive) places.splice(1, 0, { href: "/track", label: "The active event's track", about: live });
  return { href: own, key: "track", label: "Track", places };
}

// The top bar on every admin page: the pages the sign-in can open, the health pill (what is
// switched on and how it is doing; nothing while none is), the user guide, and who is signed in. Below `lg` the pages move into a drawer. `race` is the page's live feed
// (hooks/useRaceData.js), and `event` the one the page is for, where it isn't the active one.
export default function HeaderBar({ active = "dashboard", event = null, race }) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const session = useSession();
  const { pathname } = useLocation();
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
    trackEntry({ event, active: normalized?.event, path: pathname }),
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
                {entry.places ? (
                  <NavMenu label={entry.label} href={entry.href} places={entry.places} look={tabClasses(isActive(entry))} current={isActive(entry)} />
                ) : (
                  <Link to={entry.href} aria-current={isActive(entry) ? "page" : undefined} className={tabClasses(isActive(entry))}>
                    {entry.label}
                    <CountBadge count={entry.count} what={entry.countWhat} />
                  </Link>
                )}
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
          <Button size="icon" className="size-8 lg:hidden" onClick={() => setIsMenuOpen(true)} aria-label="Open the menu" title="Open the menu">
            <Menu size={16} aria-hidden="true" />
          </Button>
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
            <Button size="icon" aria-label="Close" title="Close" onClick={() => setIsMenuOpen(false)}>
              <X size={15} aria-hidden="true" />
            </Button>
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
                  {/* The entry itself goes to the first. */}
                  {entry.places?.slice(1).map((place) => (
                    <Link key={place.href} to={place.href} aria-current={place.here ? "page" : undefined} className={cn(tabClasses(place.here), "h-10 w-full pl-8")} onClick={() => setIsMenuOpen(false)}>
                      {place.label}
                    </Link>
                  ))}
                </li>
              ))}
            </ul>
          </nav>
        </aside>
      </div>
    </>
  );
}
