import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import AdminLayout from "../../components/AdminLayout";
import NoActiveEvent from "../../components/events/NoActiveEvent";
import { ToastProvider, useToast } from "../../components/Toast";
import { useSharedRaceData } from "../../components/raceDataContext";
import { PageGrid, RaceLayout, SideColumn } from "../../components/raceControl/Block";
import useRaceDiffers from "../../components/raceControl/RaceDiffers";
import RaceSidePanel from "../../components/raceControl/RaceSidePanel";
import RaceStrip from "../../components/raceControl/RaceStrip";
import RaceTable from "../../components/raceControl/RaceTable";
import { LiveFeedRace, Notice, RecordedRace, SlotToRun } from "../../components/raceControl/RaceViews";
import RaceInNoSlot, { RacesInNoSlot } from "../../components/raceControl/RaceInNoSlot";
import { MoveDialog, MovedBlock, useMoves } from "../../components/raceControl/MoveRace";
import SessionBlock from "../../components/raceControl/SessionBlock";
import SlotPanel from "../../components/raceControl/SlotPanel";
import Timeline from "../../components/raceControl/Timeline";
import useChangeKeys from "../../components/raceControl/useChangeKeys";
import useHeatResults from "../../components/raceControl/useHeatResults";
import useRaceControl from "../../components/raceControl/useRaceControl";
import useRaceEdits from "../../components/raceControl/useRaceEdits";
import { checkTextsBySlot } from "../../components/format/SlotChip";
import { runActions, slotActions } from "../../components/format/slotActions";
import useFormatView from "../../components/format/useFormatView";
import { Segmented } from "../../components/ui/segmented";
import { api } from "@/lib/api";
import { checkFocus } from "@/lib/raceChecks";
import { timersOf } from "@/lib/raceTimers";
import { channelsChangeable, nowOf, raceInNoSlot, selectionOf } from "@/lib/raceStrip";

const LAYOUTS = [
  ["timeline", "Timeline"],
  ["table", "Table"],
];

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
// `slot` is its slot's blocks for the side panel, and `onEdited` tells the page a change was saved,
// as the race's slot shows its finishing order. `channels` puts a pilot on another before the start.
// `countsIn` is the event whose format the race counts in, null for one that doesn't, or is live, and
// `locked` whether its results are, when nothing about it can be changed.
// The timeline works on one of the race's timers at a time (lib/raceTimers.js); the table has the laps alone.
function Race({ page, setPage, signals, serverNow, live, slot, channels, countsIn = null, locked = false, onEdited }) {
  const toast = useToast();
  const [selected, setSelected] = useState(null);
  const [cell, setCell] = useState(null);
  const [layout, setLayout] = useState("timeline");
  const [cells, setCells] = useState("lap");
  // The part of the race to show on the timeline, from a check or the table's "Show on the
  // timeline", for the race it was asked on: each new one (`seq`) moves the timeline there.
  const [focus, setFocus] = useState(null);
  const raceKey = `${page.race.slotKey}:${page.attempt}`;
  const timers = useMemo(() => timersOf(page), [page]);
  const { lanes } = timers[0];
  // The timer chosen by its split, 0 for the start/finish timer.
  const [split, setSplit] = useState(0);
  const timer = (layout === "timeline" && timers.find((candidate) => candidate.split === split)) || timers[0];
  const saved = (race) => {
    setPage(race);
    onEdited?.();
  };
  const differs = useRaceDiffers({
    eventId: countsIn,
    page,
    onScored: () => api.get(`/api/race-control/races/${page.heatId}`).then(saved, (error) => toast(error.message, "error")),
  });
  const edits = useRaceEdits({ page, setPage: saved, live, locked, timer, store: signals.of(timer.split), serverNow, selected, onSelect: setSelected });
  useChangeKeys({ edits, selected });
  // Works on another timer, with one of its crossings selected or nothing.
  const choose = (next, crossing = null) => {
    edits.setAdding(false);
    setSplit(next);
    setSelected(crossing);
  };
  const show = (view) => setFocus((was) => ({ raceKey, view, seq: (was?.seq ?? 0) + 1 }));
  // A check gone to: its lap selected, or the cell after a pilot's last lap, and shown, on the timer it is about.
  const goToCheck = (check) => {
    const to = checkFocus(check, lanes, page.toneAtMs);
    if (!to) return;
    choose(check.split ?? 0, to.selected);
    setCell(to.cell);
    show(to.view);
  };
  useCheckParam(page, goToCheck);
  const switchTo = (next) => {
    // A split's crossing isn't in the table.
    if (timer.split) setSelected(null);
    edits.setAdding(false);
    setFocus(null);
    setLayout(next);
  };
  const switcher = <Segmented options={LAYOUTS} value={layout} onChange={switchTo} label="Layout" />;
  const shared = { page, serverNow, onSelect: setSelected, edits, switcher };
  const main =
    layout === "timeline" ? (
      <Timeline key={raceKey} {...shared} timers={timers} timer={timer} onChoose={choose} signals={signals} live={live} selectedKey={selected} focus={focus?.raceKey === raceKey ? focus : null} channels={channels} />
    ) : (
      <RaceTable
        key={raceKey}
        {...shared}
        lanes={lanes}
        selected={selected}
        cell={cell}
        onCell={setCell}
        cells={cells}
        onCells={setCells}
        onShowOnTimeline={(view) => {
          show(view);
          setSplit(0);
          setLayout("timeline");
        }}
      />
    );
  const blocks = (
    <>
      {slot}
      {differs.block}
    </>
  );
  const side = <RaceSidePanel page={page} lanes={lanes} timerLanes={timer.lanes} live={live} selected={selected} onSelect={setSelected} edits={edits} layout={layout} onCheck={goToCheck} slot={blocks} />;
  return (
    <>
      <RaceLayout main={main} side={side} />
      {differs.dialog}
    </>
  );
}

// A message in place of the race, with the slot's blocks beside it if any.
const NoticeLayout = ({ slot, children }) => <RaceLayout main={<Notice>{children}</Notice>} side={slot && <SideColumn>{slot}</SideColumn>} />;

// What the page shows for the race race control is running, or, with `heatId`, one it ran,
// with `slot` (its slot's blocks) in the side panel. `channels`, `countsIn`, `locked` and `onEdited` as Race's.
function RaceControlView({ heatId, slot, channels, countsIn, locked, onEdited }) {
  const { page, setPage, signals, serverNow, problem, live } = useRaceControl(heatId);
  const notice = (children) => <NoticeLayout slot={slot}>{children}</NoticeLayout>;
  if (problem && !page?.race) {
    return notice(
      <>
        {problem}{" "}
        {live && (
          <Link to="/timing" className="text-link hover:underline">
            Open the Timing page
          </Link>
        )}
      </>
    );
  }
  if (!page) return notice("Loading the race...");
  if (!page.race) {
    return notice(
      <>
        {page.problem || "Nothing is staged. Stage the next race from the race bar."}
        {page.previous && (
          <>
            {" "}
            <Link to={`/race-control?heat=${page.previous.heatId}`} className="text-link hover:underline">
              The race before: {page.previous.name}
            </Link>
          </>
        )}
      </>
    );
  }
  return <Race page={page} setPage={setPage} signals={signals} serverNow={serverNow} live={live} slot={slot} channels={channels} countsIn={countsIn} locked={locked} onEdited={onEdited} />;
}

// A race that has run, `heatId`: race control's own in its timeline and table, any other, from
// a feed or typed in, as its results. `onChanged` is told when its results are changed, so its
// slot's blocks show them at once rather than at the format view's next reload. `countsIn` and `locked` as
// Race's.
function PastRace({ heatId, slot, countsIn, locked, onChanged }) {
  const results = useHeatResults(heatId);
  if (results.loading) return <NoticeLayout slot={slot}>Loading the race...</NoticeLayout>;
  if (results.data?.heat.ranOnRaceControl) return <RaceControlView heatId={heatId} slot={slot} countsIn={countsIn} locked={locked} onEdited={onChanged} />;
  return <RaceLayout main={<RecordedRace results={results} locked={locked} onChanged={onChanged} />} side={slot && <SideColumn>{slot}</SideColumn>} />;
}

// What goes under the strip for `shown` (lib/raceStrip.js): race control's race live; the race on
// a feed live; a race that has run; or a slot still to run, its line-up. `notice` says why there
// is none. `side` is the slot's blocks, `channels` and `flying` are channelsOf's, and `onChanged` is
// told of a past race's results changed.
function Shown({ shown, normalized, view, slot, side, pilotName, channels, flying, notice, onChanged }) {
  const locked = Boolean(slot && view.sessions.find((session) => session.frame === slot.frame)?.resultsLocked);
  const column = side && <SideColumn>{side}</SideColumn>;
  if (shown.live && normalized?.raceControl) return <RaceControlView key="live" heatId={null} slot={side} channels={channels} locked={locked} />;
  if (shown.live) return <RaceLayout main={<LiveFeedRace normalized={normalized} />} side={column} />;
  // Read once the format view says which slot it is in, and again in another: its name and its
  // result are that slot's.
  if (shown.heatId != null && view !== undefined) {
    const counts = view?.slotRaces[shown.slotKey]?.some((race) => race.heatId === shown.heatId && race.counts);
    return <PastRace key={`${shown.heatId}:${shown.slotKey}`} heatId={shown.heatId} slot={side} countsIn={counts && !locked ? view.eventId : null} locked={locked} onChanged={onChanged} />;
  }
  if (slot) return <RaceLayout main={<SlotToRun slot={slot} view={view} pilotName={pilotName} channels={channels} flying={flying} />} side={column} />;
  return <NoticeLayout slot={side}>{notice}</NoticeLayout>;
}

// The address's race (`?heat=`) and slot (`?slot=`), each null when not asked.
function useAsked() {
  const [params] = useSearchParams();
  const heat = params.get("heat");
  return { heat: heat && /^\d+$/.test(heat) ? Number(heat) : null, slot: params.get("slot") };
}

// A pilot's name by id, from the roster the format view loaded.
function usePilotName(pilots) {
  const names = useMemo(() => new Map(pilots.map((p) => [p.id, p.nickname || p.name])), [pilots]);
  return (id) => names.get(id) || `Pilot ${id}`;
}

// Why nothing shows under the strip: no event, no format, or a slot the running order has lost.
function noticeOf(event, view) {
  if (event === undefined || view === undefined) return "Loading the event...";
  if (!event) return <NoActiveEvent />;
  if (!view) return "The event has no format yet, so there are no races to list. Build it on the Format page.";
  return "That race isn't in the running order any more. Jump to now to carry on.";
}

// What the page shows (lib/raceStrip.js): now, from the live feed AdminLayout shares; what the
// address picks (`shown`); its slot in the running order, or the race in no slot (`loose`); and
// the format view (useFormatView) it is all read from, reloaded while the page is open.
function useShownRace() {
  const normalized = useSharedRaceData()?.data?.normalized ?? null;
  const format = useFormatView();
  const asked = useAsked();
  const view = format.live;
  const order = view?.evaluation.runningOrder ?? null;
  const now = nowOf(normalized, order?.next);
  const shown = selectionOf(asked, now, view?.slotRaces ?? {});
  const slot = order && shown.slotKey ? order.slots.find((s) => s.id === shown.slotKey) || null : null;
  const loose = view && !slot && shown.heatId != null ? raceInNoSlot(view, shown.heatId) : null;
  return { ...format, view, normalized, order, now, shown, slot, loose };
}

// What the side panel can change in the event's format, sent through `act` (useFormatView): a
// slot's races and checks, and running the event (format/slotActions.js).
function pageActions(act, eventId) {
  const base = `/api/events/${eventId}/format`;
  return { ...slotActions(act, base), ...runActions(act, base) };
}

// What a pilot in the race shown can be put on another channel with (`channels`, SeatMenu's), or
// null where they can't be; `flying` when that is because their line-up is racing now.
function channelsOf({ slot, view, normalized, actions, pilotName, busy }) {
  const { changeable, flying } = channelsChangeable(slot, view, normalized?.raceControl);
  if (!changeable) return { channels: null, flying };
  const { channelsMhz: list } = view.evaluation.nodes[slot.group];
  return { channels: { list, pilotName, busy, give: (pilotId, mhz) => actions.giveChannel(slot, pilotId, mhz, pilotName) }, flying };
}

// The session opened in the side panel from its name in the strip: `frame`, and `shown`, the
// session in the format view (`view`), each null with none open. Closed by Close, by choosing it
// again, and whenever the address picks another race.
function useOpenSession(view) {
  const [frame, setFrame] = useState(null);
  const { search } = useLocation();
  useEffect(() => setFrame(null), [search]);
  const shown = (frame && view?.sessions.find((session) => session.frame === frame)) || null;
  return { frame, shown, toggle: (next) => setFrame((was) => (was === next ? null : next)), close: () => setFrame(null) };
}

// The strip over the race (RaceStrip), from the format view: choosing a race, or now, puts it in
// the address and closes an open session; a session's name opens it (`session`, useOpenSession).
function Strip({ view, shown, now, session }) {
  const navigate = useNavigate();
  const go = (address) => {
    session.close();
    navigate(address);
  };
  return (
    <RaceStrip
      order={view.evaluation.runningOrder}
      sessions={view.sessions}
      marks={checkTextsBySlot(view.evaluation.checks)}
      selectedKey={shown.slotKey}
      hasNow={now.slotKey != null || now.heatId != null}
      onSelect={(key) => go(`/race-control?slot=${encodeURIComponent(key)}`)}
      onNow={() => go("/race-control")}
      openFrame={session.frame}
      onSession={session.toggle}
    />
  );
}

// The page under the race bar: the strip of the event's races; the race it has lit, or the one
// the address asks for; and beside it the slot's blocks, or a race's in no slot, or a session
// opened from the strip, under the last move while its Undo is kept and the races in no slot while
// there are any. With nothing asked it opens on now, the race the race bar names. A race moved, or
// moved back, is opened where it went.
function RacesView() {
  const { open: event, view, pilots, busy, act, refresh, normalized, order, now, shown, slot, loose } = useShownRace();
  const navigate = useNavigate();
  const pilotName = usePilotName(pilots);
  const move = useMoves();
  const session = useOpenSession(view);
  const open = (heatId) => navigate(`/race-control?heat=${heatId}`);
  const strip = order && <Strip view={view} shown={shown} now={now} session={session} />;
  const shared = { pilotName, actions: view && pageActions(act, event.id), busy };
  const { channels, flying } = channelsOf({ slot, view, normalized, ...shared });
  const moved = (done) => {
    move.done(done);
    open(done.heatId);
  };
  const panel = session.shown ? (
    <SessionBlock session={session.shown} sessions={view.sessions} actions={shared.actions} busy={busy} onClose={session.close} />
  ) : slot ? (
    <SlotPanel slot={slot} view={view} shownHeatId={shown.heatId} live={shown.live} raceControl={Boolean(normalized?.raceControl)} onMove={move.start} {...shared} />
  ) : (
    loose && <RaceInNoSlot {...loose} live={shown.live} onMove={move.start} onMoved={moved} {...shared} />
  );
  const noSlot = view && (view.leftovers.length > 0 || view.notRaces.length > 0) && <RacesInNoSlot view={view} shownHeatId={shown.heatId} {...shared} />;
  const undo = move.moved && (
    <MovedBlock
      moved={move.moved}
      {...shared}
      onClose={move.close}
      onUndone={({ heatId }) => {
        move.close();
        open(heatId);
      }}
    />
  );
  const side = (undo || noSlot || panel) && (
    <>
      {undo}
      {noSlot}
      {panel}
    </>
  );
  return (
    <PageGrid strip={strip}>
      <Shown shown={shown} normalized={normalized} view={view} slot={slot} side={side} pilotName={pilotName} channels={channels} flying={flying} notice={noticeOf(event, view)} onChanged={refresh} />
      {move.moving && (
        <MoveDialog
          race={move.moving}
          {...shared}
          onClose={move.cancel}
          onMoved={moved}
        />
      )}
    </PageGrid>
  );
}

// The Race control page (docs/design/race-control.md): the strip of the event's races, and the
// race it has lit: race control's race live, a feed's live, one that has run (`?heat=<id>`), or
// a slot (`?slot=<key>`). The race bar is its header.
export default function RaceControlPage() {
  return (
    <ToastProvider>
      <AdminLayout active="race-control">
        <RacesView />
      </AdminLayout>
    </ToastProvider>
  );
}
