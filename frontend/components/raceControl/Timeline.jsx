import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Magnet } from "lucide-react";
import { api } from "@/lib/api";
import { isRaceKey } from "@/lib/raceBar";
import { flaggedLaps, whoIs } from "@/lib/raceChecks";
import { LANE_GAP, formatRaceTime, laneHeight, ticksOf } from "@/lib/raceTimeline";
import { crowded, timerColours } from "@/lib/raceTimers";
import useBoxSize from "../../hooks/useBoxSize";
import useServerNow from "../../hooks/useServerNow";
import { useToast } from "../Toast";
import { Button } from "../ui/button";
import LaneLabel from "./LaneLabel";
import LanePlot, { movingIn } from "./LanePlot";
import RaceRules from "./RaceRules";
import ThresholdMenu from "./ThresholdMenu";
import TimerButtons from "./TimerButtons";
import useTimelineView from "./useTimelineView";

// The label column beside the lanes, as in the mock-up.
const LABEL_COLUMN = "grid grid-cols-[192px_minmax(0,1fr)]";
// Below the lanes, so the last one isn't hard against the window's edge.
const FOOT_PX = 16;
// The states in which the timer is still judging crossings.
const TIMING = new Set(["staged", "armed", "racing"]);

// The time axis above the lanes: ticks counted from the tone, or from now before it.
function Ruler({ ticks, width, toneAtMs }) {
  return (
    <svg width={width} height={26} className="block" aria-hidden="true">
      {ticks.map((tick) => (
        <g key={tick.atMs}>
          <line x1={tick.x} x2={tick.x} y1={19} y2={26} className="stroke-secondary" />
          {tick.x < width - 40 && (
            <text x={tick.x + 4} y={15} className="fill-faint-foreground font-mono text-[13px]">
              {toneAtMs === null && tick.label === "0:00" ? "now" : tick.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

// The whole race in a strip: a mark for each crossing of the timer worked on that counts, a row a pilot, and a box for the part
// the lanes show. While it can be moved (`movable`), the box is dragged from wherever it is held,
// and a press outside it brings its middle there first.
function Overview({ lanes, extent, view, width, nowMs, running, movable, onMove }) {
  const [first, last] = extent;
  const x = (atMs) => ((atMs - first) / (last - first)) * width;
  const row = 26 / Math.max(lanes.length, 1);
  // How far from the box's middle it is held, in ms, or null while it isn't.
  const heldRef = useRef(null);
  const timeAt = (event) => {
    const strip = event.currentTarget.getBoundingClientRect();
    return first + ((event.clientX - strip.left) / strip.width) * (last - first);
  };
  const letGo = () => (heldRef.current = null);
  const take = (event) => {
    if (!movable || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const atMs = timeAt(event);
    const inside = atMs >= view[0] && atMs <= view[1];
    heldRef.current = inside ? atMs - (view[0] + view[1]) / 2 : 0;
    if (!inside) onMove(atMs);
  };
  return (
    <svg
      width={width}
      height={34}
      className={`block touch-none ${movable ? "cursor-pointer" : ""}`}
      aria-label="The whole race; click or drag to move along"
      // Or a drag off the strip selects the page's text, and the next one picks that text up.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={take}
      onPointerMove={(event) => heldRef.current !== null && onMove(timeAt(event) - heldRef.current)}
      onLostPointerCapture={letGo}
    >
      <rect x={0} y={0} width={width} height={34} rx={4} className="fill-field" />
      {lanes.map((lane, idx) =>
        lane.flags.map((flag) => (
          <rect key={`${lane.seat.pilotId}:${flag.key}`} x={x(flag.atMs) - 0.8} y={4 + idx * row} width={1.6} height={Math.max(2, row - 1.5)} className={flag.hand ? "fill-hand" : timerColours(lane.split ?? 0).bar} />
        ))
      )}
      {running && <line x1={x(nowMs)} x2={x(nowMs)} y1={1} y2={33} className="stroke-live" strokeWidth={1.5} />}
      <rect x={x(view[0])} y={1} width={Math.max(4, x(view[1]) - x(view[0]))} height={32} rx={3} className="fill-ring/15 stroke-ring" />
    </svg>
  );
}

// The toolbar's buttons for changing the race: add a lap, or a crossing on a split timer (`split`), the
// magnet, and undo.
function EditButtons({ edits, split }) {
  return (
    <>
      <Button size="sm" onClick={() => edits.setAdding(!edits.adding)} aria-pressed={edits.adding} tone={edits.adding ? "primary" : "plain"}>
        {split ? "Add a crossing" : "Add a lap"} <span className="rounded bg-black/25 px-1 font-mono text-[13px]">A</span>
      </Button>
      <Button
        size="icon"
        tone={edits.magnet ? "primary" : "plain"}
        onClick={edits.toggleMagnet}
        aria-pressed={edits.magnet}
        aria-label="Snapping"
        title={`Snapping ${edits.magnet ? "on: what you place snaps to detections and to the tops of peaks" : "off: what you place goes exactly where you put it"} (N)`}
      >
        <Magnet size={15} aria-hidden="true" />
      </Button>
      <Button size="sm" onClick={edits.undo} disabled={!edits.canUndo} title={edits.undoTitle}>
        Undo
      </Button>
    </>
  );
}

// The toolbar above the lanes: the layout switch, Fit, zoom, follow live, the changes, how the other timers are
// drawn (`others`, { lines, toggle }, null with one timer), and what the lanes show.
function Toolbar({ switcher, control, toneAtMs, edits, split, others }) {
  const [from, to] = control.view;
  const showing = toneAtMs === null ? "The last 15 seconds, live" : `Showing ${formatRaceTime(Math.max(from - toneAtMs, 0), 0)} to ${formatRaceTime(to - toneAtMs, 0)}`;
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 pb-2">
      {switcher}
      <Button size="sm" onClick={control.fit} disabled={!control.movable} title="Fit the race (F)">
        Fit
      </Button>
      <Button size="icon" onClick={() => control.zoom(1.25)} disabled={!control.movable} aria-label="Zoom out" title="Zoom out (Ctrl+scroll over the lanes)">
        −
      </Button>
      <Button size="icon" onClick={() => control.zoom(0.8)} disabled={!control.movable} aria-label="Zoom in" title="Zoom in (Ctrl+scroll over the lanes)">
        +
      </Button>
      <Button size="sm" onClick={control.follow} disabled={!control.racing} aria-pressed={control.following} tone={control.following ? "primary" : "plain"}>
        Follow live
      </Button>
      {edits.editable && <EditButtons edits={edits} split={split} />}
      {others && (
        <Button size="sm" onClick={others.toggle} aria-pressed={others.lines} title={others.lines ? "Leave out the other timers' lines, for their marks alone" : "Draw the other timers' lines too"}>
          Other timers: {others.lines ? "lines" : "marks"}
        </Button>
      )}
      <span className="ml-auto text-[13px] text-muted-foreground">{showing}</span>
    </div>
  );
}

// What is said above the lanes: why the last change couldn't be made (`notice`), and what a click does while `adding`,
// on a split timer (`split`) or the start/finish timer.
function Notices({ split, notice, adding }) {
  return (
    <>
      {notice && (
        <p role="alert" className="px-3 pb-2 text-[13px] text-destructive">
          {notice}
        </p>
      )}
      {adding && (
        <p className="mx-3 mb-2 rounded-md bg-hand/15 px-2.5 py-2 text-[13px] text-foreground">
          Click in a lane where the {split ? "crossing" : "lap"} was. With the magnet on, near a detection it counts that detection, and near the top of a peak it goes there; anywhere else,
          where you click. <span className="rounded bg-black/25 px-1 font-mono">Esc</span> to stop.
        </p>
      )}
    </>
  );
}

// How tall the lanes can be: the window below where they start. Measured again as the window
// resizes and as the page above them changes, as when the race bar appears.
function useLanesRoom(ref, count) {
  const [room, setRoom] = useState(600);
  useLayoutEffect(() => {
    const measure = () => setRoom(Math.round(window.innerHeight - (ref.current.getBoundingClientRect().top + window.scrollY) - FOOT_PX));
    measure();
    // The app's root grows with the page: body is held at the window's height (globals.css).
    const observer = new ResizeObserver(measure);
    observer.observe(document.getElementById("root"));
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [ref, count]);
  return { ...laneHeight(count, room), room };
}

// Ctrl + scroll zooms about the moment under the pointer; Shift + scroll moves along. The
// browser's own zoom is held off over the lanes, which needs a listener that isn't passive.
function useWheel(ref, control, width) {
  const latest = useRef(control);
  latest.current = control;
  useEffect(() => {
    const element = ref.current;
    const onWheel = (event) => {
      const { view, movable, zoom, pan } = latest.current;
      if (!movable || !(event.ctrlKey || event.shiftKey)) return;
      event.preventDefault();
      const span = view[1] - view[0];
      const box = element.getBoundingClientRect();
      const plotX = event.clientX - box.left - 192;
      if (event.ctrlKey) zoom(event.deltaY > 0 ? 1.25 : 0.8, view[0] + (Math.max(0, plotX) / width) * span);
      else pan(((event.deltaY || event.deltaX) / width) * span);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [ref, width]);
}

// The timeline's own keys, from anywhere on the page but a field being typed in: F fits; Esc
// stops adding a lap, or clears the selection; and while the race can be changed, A adds a lap,
// N switches the magnet, and the arrows nudge the selected lap. With split timers, 1 is the start/finish timer
// and 2 on the split timers (`onChoose`, null without). Del and Ctrl+Z are both
// layouts' (useChangeKeys).
function useTimelineKeys({ control, edits, onSelect, timers, onChoose }) {
  const latest = useRef(null);
  latest.current = { control, edits, onSelect, timers, onChoose };
  useEffect(() => {
    const onKey = (event) => {
      const { control: view, edits: changes, onSelect: select, timers: all, onChoose: choose } = latest.current;
      if (!isRaceKey(event) || event.ctrlKey) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const acts = {
        f: () => view.movable && view.fit(),
        Escape: () => (changes.adding ? changes.setAdding(false) : select(null)),
      };
      if (all.length > 1) all.forEach(({ split }) => (acts[split + 1] = () => choose(split)));
      if (changes.editable) {
        Object.assign(acts, {
          a: () => changes.setAdding(!changes.adding),
          n: changes.toggleMagnet,
          ArrowLeft: () => changes.nudgeBy(-1),
          ArrowRight: () => changes.nudgeBy(1),
        });
      }
      const act = acts[key];
      if (!act) return;
      event.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

// What the lanes' threshold panels (ThresholdMenu.jsx) work with, on the timer worked on (`split`): `of(lane)` gives a pilot's
// `pending` threshold, set there but not yet sent, null for none, `onPending(value)` to set it, `send(value)`, and `setOn(on)` to
// use their custom one or not. Only one pilot has one pending, as a panel closes when another is clicked. The race on the
// page's stream comes back with a change in it.
function useThresholds(split, profile) {
  const toast = useToast();
  const [pending, setPending] = useState(null);
  const change = (request, said) => request.then(() => toast(said, "success")).catch((error) => toast(error.message, "error"));
  const of = ({ seat, own }) => {
    const { pilotId } = seat;
    const name = whoIs(seat);
    const onDefault = `${name} is back on the default threshold.`;
    const isTheirs = (sent) => sent?.split === split && sent.pilotId === pilotId;
    return {
      pending: isTheirs(pending) ? pending.value : null,
      onPending: (value) => setPending((was) => (value === null ? (isTheirs(was) ? null : was) : { split, pilotId, value })),
      send: (value) =>
        change(
          api.post("/api/race-control/commands", { kind: "threshold", ...(split && { split }), pilotId, value }),
          value === own.defaultThreshold ? onDefault : `${name} now has a custom threshold, saved in the ${profile} profile.`
        ),
      setOn: (on) => change(api.patch(`/api/custom-thresholds/${pilotId}`, { on }), on ? `${name} is back on their custom threshold.` : onDefault),
    };
  };
  return { of };
}

// The default threshold, for a lane to draw while its pilot is on another, or null.
const defaultBeside = ({ own, thresholds }) => (own && thresholds.length > 0 && thresholds.at(-1).value !== own.defaultThreshold ? own.defaultThreshold : null);

// The timers not being worked on, behind the one that is (`timer`), for a view of `msPerPx`: whether their lines
// are drawn, for the toolbar's switch (null with one timer), and what each lane (`idx`) draws of them.
function useOthers({ timers, timer, signals, msPerPx }) {
  const [lines, setLines] = useState(true);
  const others = timers.filter((other) => other !== timer);
  const tooClose = others.length > 0 && crowded(timers, msPerPx);
  return {
    lineSwitch: others.length ? { lines, toggle: () => setLines(!lines) } : null,
    behind: (idx) => ({ others: others.map((other) => ({ ...other, lane: other.lanes[idx], store: signals.of(other.split) })), lines, crowded: tooClose }),
  };
}

// The race timeline (docs/design/race-control.md, "The race timeline"): the race's
// rules, the toolbar with the layout `switcher` first, the time axis, the whole race in a strip,
// and a lane for each pilot, with the race director's changes (`edits`,
// useRaceEdits). The lanes are `timer`'s, the one of the race's `timers` (lib/raceTimers.js) being worked on,
// with the others behind; `onChoose(split, selected)` works on another. `signals` is every timer's signal. Each new `focus` ({ view, seq }) moves it to that part of the race, as a check or
// the table's "Show on the timeline" asks. `channels` is what LaneLabel gives pilots theirs from.
export default function Timeline({ page, timers, timer, onChoose, signals, serverNow, live, selectedKey, onSelect, edits, switcher, focus, channels }) {
  const { lanes, levels, split } = timer;
  const running = live && TIMING.has(page.state);
  const nowMs = useServerNow(serverNow, running);
  // A race whose log stops without an end (the server stopped mid-race) ends where its signal does.
  const ended = page.state === "ended";
  const endAtMs = ended ? (page.ended?.atMs ?? signals.of(0).lastAtMs() ?? nowMs) : null;
  const control = useTimelineView({ toneAtMs: page.toneAtMs, endAtMs, nowMs, live });
  useEffect(() => {
    if (focus) control.show(focus.view);
    // Only a new focus moves it: the view is the race director's after that.
  }, [focus?.seq]);
  const plotRef = useRef(null);
  const lanesRef = useRef(null);
  const width = Math.max(1, Math.floor(useBoxSize(plotRef)?.w ?? 600));
  const { height, scrolls, room } = useLanesRoom(lanesRef, lanes.length);
  const thresholds = useThresholds(split, page.race.profile);
  const others = useOthers({ timers, timer, signals, msPerPx: (control.view[1] - control.view[0]) / width });
  const ticks = ticksOf(control.view, width, page.toneAtMs ?? nowMs);
  useWheel(lanesRef, control, width);

  useTimelineKeys({ control, edits, onSelect, timers, onChoose });
  const flagged = split ? new Map() : flaggedLaps(page.checks);

  return (
    <section aria-label="The race timeline" className="min-w-0 rounded-lg bg-card py-2.5">
      <RaceRules page={page} />
      {timers.length > 1 && <TimerButtons timers={timers} chosen={timer} onChoose={onChoose} />}
      <Toolbar switcher={switcher} control={control} toneAtMs={page.toneAtMs} edits={edits} split={split} others={others.lineSwitch} />
      <Notices split={split} notice={edits.notice} adding={edits.adding} />
      <div className="px-3">
        <div className={LABEL_COLUMN}>
          <div />
          <div ref={plotRef}>
            <Ruler ticks={ticks} width={width} toneAtMs={page.toneAtMs} />
          </div>
        </div>
        <div className={`${LABEL_COLUMN} mb-1.5 items-center`}>
          <span className="pr-2.5 text-right text-[13px] text-faint-foreground">Whole race</span>
          <Overview lanes={lanes} extent={control.extent} view={control.view} width={width} nowMs={nowMs} running={control.racing} movable={control.movable} onMove={control.centreOn} />
        </div>
        <div ref={lanesRef} data-lanes className="flex flex-col overflow-y-auto select-none" style={{ gap: LANE_GAP, maxHeight: scrolls ? room : undefined }}>
          {lanes.map((lane, idx) => (
            <div key={lane.seat.pilotId} data-lane={timers[0].lanes[idx].timerSlot} className={`${LABEL_COLUMN} shrink-0 overflow-hidden rounded-md bg-lane`} style={{ height }}>
              <LaneLabel
                lane={timers[0].lanes[idx]}
                timer={timer}
                untimed={lane.timerSlot === null}
                page={page}
                movable={live && page.state === "staged"}
                onMove={(timerSlot) => edits.moveTo(timers[0].lanes[idx], timerSlot)}
                channels={channels}
                thresholdMenu={<ThresholdMenu key={split} lane={lane} timer={timer} toneAtMs={page.toneAtMs} live={live} ended={ended} {...thresholds.of(lane)} />}
              />
              <LanePlot
                lane={lane}
                usual={live && !ended ? defaultBeside(lane) : null}
                levels={levels}
                {...others.behind(idx)}
                onChoose={onChoose}
                view={control.view}
                width={width}
                height={height}
                ticks={ticks}
                store={signals.of(split)}
                toneAtMs={page.toneAtMs}
                nowMs={nowMs}
                running={running}
                pending={thresholds.of(lane).pending}
                selectedKey={selectedKey && selectedKey.timerSlot === lane.timerSlot ? selectedKey.key : null}
                onSelect={(key) => onSelect({ timerSlot: lane.timerSlot, key })}
                edits={edits}
                moving={movingIn(lane, edits, page.toneAtMs)}
                flagged={flagged}
              />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
