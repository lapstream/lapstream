import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import RaceSidePanel from "../../components/raceControl/RaceSidePanel";
import RaceTable from "../../components/raceControl/RaceTable";
import Timeline from "../../components/raceControl/Timeline";
import useChangeKeys from "../../components/raceControl/useChangeKeys";
import useRaceControl from "../../components/raceControl/useRaceControl";
import useRaceEdits from "../../components/raceControl/useRaceEdits";
import { Segmented } from "../../components/ui/segmented";
import { checkFocus } from "@/lib/raceChecks";
import { lanesOf } from "@/lib/raceLanes";

const LAYOUTS = [
  ["timeline", "Timeline"],
  ["table", "Table"],
];

// A message where the race would be, with a way on.
function Notice({ children }) {
  return <section className="rounded-lg bg-card p-4 text-sm text-muted-foreground">{children}</section>;
}

// The check the race bar's note opened the page on (`?check=<key>`): gone to with `goTo` once the
// race is here, and dropped from the address either way, so it isn't gone to again.
function useCheckParam(page, goTo) {
  const [params, setParams] = useSearchParams();
  const key = params.get("check");
  useEffect(() => {
    if (!key) return;
    const check = page.checks.find((candidate) => candidate.key === key);
    if (check) goTo(check);
    setParams(
      (was) => {
        const next = new URLSearchParams(was);
        next.delete("check");
        return next;
      },
      { replace: true }
    );
  }, [key, page]);
}

// The race on the page: the timeline or the table, two layouts of one race sharing the selection
// (a pass or a detection, or the table's cursor on an empty cell) and the side panel, which drops
// below on a narrow screen; and the race director's changes to it. The layout, and what the
// table's cells show, last from race to race; a new race, or a re-run, starts each layout afresh.
function Race({ page, setPage, store, serverNow, live }) {
  const [selected, setSelected] = useState(null);
  const [cell, setCell] = useState(null);
  const [layout, setLayout] = useState("timeline");
  const [cells, setCells] = useState("lap");
  // The part of the race to show on the timeline, from a check or the table's "Show on the
  // timeline", for the race it was asked on: each new one (`seq`) moves the timeline there.
  const [focus, setFocus] = useState(null);
  const raceKey = `${page.race.slotKey}:${page.attempt}`;
  const lanes = useMemo(() => lanesOf(page), [page]);
  const edits = useRaceEdits({ page, setPage, live, lanes, store, serverNow, selected, onSelect: setSelected });
  useChangeKeys({ edits, selected });
  const show = (view) => setFocus((was) => ({ raceKey, view, seq: (was?.seq ?? 0) + 1 }));
  // A check gone to: its lap selected, or the cell after a pilot's last lap, and shown.
  const goToCheck = (check) => {
    const to = checkFocus(check, lanes, page.toneAtMs);
    if (!to) return;
    setSelected(to.selected);
    setCell(to.cell);
    show(to.view);
  };
  useCheckParam(page, goToCheck);
  const switchTo = (next) => {
    edits.setAdding(false);
    setFocus(null);
    setLayout(next);
  };
  const switcher = <Segmented options={LAYOUTS} value={layout} onChange={switchTo} label="Layout" />;
  const shared = { page, lanes, serverNow, onSelect: setSelected, edits, switcher };
  return (
    <div className="grid items-start gap-2 min-[1020px]:grid-cols-[minmax(0,1fr)_340px]">
      {layout === "timeline" ? (
        <Timeline key={raceKey} {...shared} store={store} live={live} selectedKey={selected} focus={focus?.raceKey === raceKey ? focus : null} />
      ) : (
        <RaceTable
          key={raceKey}
          {...shared}
          selected={selected}
          cell={cell}
          onCell={setCell}
          cells={cells}
          onCells={setCells}
          onShowOnTimeline={(view) => {
            show(view);
            setLayout("timeline");
          }}
        />
      )}
      <RaceSidePanel page={page} lanes={lanes} live={live} selected={selected} onSelect={setSelected} edits={edits} layout={layout} onCheck={goToCheck} />
    </div>
  );
}

// What the page shows for the race race control is running, or, with `heatId`, one it ran.
function RaceControlView({ heatId }) {
  const { page, setPage, store, serverNow, problem, live } = useRaceControl(heatId);
  if (problem && !page?.race) {
    return (
      <Notice>
        {problem}{" "}
        {live && (
          <Link to="/timing" className="text-link hover:underline">
            Open the Timing page
          </Link>
        )}
      </Notice>
    );
  }
  if (!page) return <Notice>Loading the race...</Notice>;
  if (!page.race) {
    return (
      <Notice>
        {page.problem || "Nothing is staged. Stage the next race from the race bar."}
        {page.previous && (
          <>
            {" "}
            <Link to={`/race-control?heat=${page.previous.heatId}`} className="text-link hover:underline">
              The race before: {page.previous.label}
            </Link>
          </>
        )}
      </Notice>
    );
  }
  return <Race page={page} setPage={setPage} store={store} serverNow={serverNow} live={live} />;
}

// The Race control page (docs/design/race-control.md): the race director's view of the race
// race control is running, live, or of one it ran (`?heat=<id>`), from Program or the link to the
// race just finalised. The race bar is its header.
export default function RaceControlPage() {
  const [params] = useSearchParams();
  const heat = params.get("heat");
  const heatId = heat && /^\d+$/.test(heat) ? Number(heat) : null;
  return (
    <AdminLayout active="race-control">
      <RaceControlView key={heatId ?? "live"} heatId={heatId} />
    </AdminLayout>
  );
}
