import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { typesText } from "@/lib/raceBar";
import { flaggedLaps } from "@/lib/raceChecks";
import { editUntilMs } from "@/lib/raceEdits";
import { bestText, focusOf, ON_TRACK_TITLE, resultTime, rulesText } from "@/lib/raceLanes";
import { cellOf, columnCount, columnName, cursorOf, detectionColumn, parseTyped, stepCell, typedTime, typingProblem } from "@/lib/raceTable";
import { formatRaceTime } from "@/lib/raceTimeline";
import { Button } from "../ui/button";
import { Segmented } from "../ui/segmented";
import ChannelChip from "../ChannelChip";

const CELLS = [
  ["lap", "Lap times"],
  ["race", "Race times"],
];
// The sticky columns' widths: a cell scrolled to stops clear of them.
const PLACE_PX = 56;
const PILOT_PX = 180;
// The sticky cells need a ground of their own, as the lap cells scroll under them: the lane
// labels' shade on the timeline, made solid.
const STICKY = "sticky z-[2] bg-[color-mix(in_oklab,var(--color-muted)_40%,var(--color-lane))]";
const LINES = "border-r border-b border-white/[0.07]";
const HEAD = `h-8 px-2.5 text-right font-normal whitespace-nowrap text-faint-foreground ${LINES} bg-[color-mix(in_oklab,var(--color-muted)_40%,var(--color-lane))]`;
const CELL = `h-[38px] px-2.5 text-right font-mono whitespace-nowrap ${LINES}`;
const CURSOR = "shadow-[inset_0_0_0_2px_var(--color-selected)]";
// A lap a check flags, by the check's level.
const FLAGGED = { warn: "bg-warn/15 text-warn", bad: "bg-destructive/20 text-destructive" };

// A key's name in a line of text.
function Key({ children }) {
  return <span className="rounded bg-black/25 px-1 font-mono text-[13px]">{children}</span>;
}

// A ring for a detection that doesn't count, as on the timeline: dashed where the race director
// stopped it, orange when selected.
function Ring({ status, selected }) {
  return (
    <svg viewBox="0 0 14 14" className="block size-3.5" aria-hidden="true">
      <circle cx={7} cy={7} r={4.6} className={cn("fill-none", selected ? "stroke-selected" : "stroke-faint-foreground")} strokeWidth={selected ? 2.6 : 1.6} strokeDasharray={status === "stopped" ? "2 2" : undefined} />
    </svg>
  );
}

// A detection that doesn't count, in the cell of the lap it came during. Clicking it selects it.
function DetectionChip({ detection, toneAtMs, selected, onSelect }) {
  const at = formatRaceTime(detection.atMs - toneAtMs, 3);
  return (
    <button
      type="button"
      data-detection={detection.key}
      title={`A detection at ${at}, not counted: ${detection.reason}`}
      aria-label={`A detection at ${at} that didn't count`}
      className="mr-1.5 inline-flex rounded-full align-middle hover:brightness-150"
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
    >
      <Ring status={detection.status} selected={selected} />
    </button>
  );
}

// The box a time is typed into, over its cell. Enter, or leaving it, saves; Tab saves and moves
// along (Shift+Tab back); Esc drops it (`onDone(null)`). `typed`, a first key pressed on the
// cell, replaces the time there, as in a spreadsheet. It reports once, however it is left.
function CellEditor({ edit, cells, onDone }) {
  const [value, setValue] = useState(edit.typed ?? edit.initial);
  const done = useRef(false);
  const finish = (result) => {
    if (done.current) return;
    done.current = true;
    onDone(result);
  };
  return (
    <input
      autoFocus
      value={value}
      aria-label="Time"
      placeholder={cells === "lap" ? "lap time" : "race time"}
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      onFocus={(event) => edit.typed === null && event.target.select()}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        const step = { Enter: 0, Tab: event.shiftKey ? -1 : 1 }[event.key];
        if (event.key !== "Escape" && step === undefined) return;
        event.preventDefault();
        finish(event.key === "Escape" ? null : { value, step });
      }}
      onBlur={() => finish({ value, step: 0 })}
      className={cn(
        "absolute inset-0 w-full bg-field px-2.5 text-right font-mono text-[13px] font-semibold text-foreground outline-none placeholder:font-normal placeholder:text-faint-foreground",
        edit.insert ? "shadow-[inset_0_0_0_2px_var(--color-hand)]" : CURSOR
      )}
    />
  );
}

// One crossing's cell in `lane`'s row, column `col`: its lap or race time, starred where timed by
// hand, green for the pilot's best and tinted where a check flags it, the rings of the detections
// that didn't count during that lap (`rings`), the cursor's outline, and the box while it is
// typed into. `table` is as Row has it.
function LapCell({ lane, col, rings, ringSelected, table }) {
  const { page, cells, cursor, selected, editing, flagged } = table;
  const shown = cellOf(lane, col, cells, page.toneAtMs);
  const at = { timerSlot: lane.timerSlot, col };
  const edit = editing?.timerSlot === lane.timerSlot && editing.col === col ? editing : null;
  const here = cursor?.timerSlot === lane.timerSlot && cursor.col === col && !ringSelected && !edit;
  return (
    <td
      data-cell={`${lane.timerSlot}:${col}`}
      className={cn(CELL, "relative min-w-[86px] cursor-cell hover:bg-muted", !shown && "text-faint-foreground", shown?.hand && "text-hand", shown?.best && "font-semibold text-ok", FLAGGED[flagged.get(`${lane.seat.pilotId}:${col}`)], here && CURSOR)}
      onClick={() => table.onCell(at)}
      onDoubleClick={() => table.onEdit({ at })}
    >
      {rings.map((detection) => (
        <DetectionChip key={detection.key} detection={detection} toneAtMs={page.toneAtMs} selected={selected?.key === detection.key} onSelect={() => table.onSelect({ timerSlot: lane.timerSlot, key: detection.key })} />
      ))}
      {shown ? `${shown.text}${shown.hand ? "*" : ""}` : "–"}
      {edit && <CellEditor edit={edit} cells={cells} onDone={table.onDone} />}
    </td>
  );
}

// One pilot's row: their place, channel and name, laps, time and best lap, then a cell per
// crossing with the detections that didn't count in the lap they came during. `table` is what
// every row shares: the race, the columns and what they show, the cursor, the selection and the
// cell being typed into, and what a click, a double-click or a ring does.
function Row({ lane, table }) {
  const { page, columns, selected } = table;
  const time = resultTime(lane, page);
  const rings = new Map();
  for (const detection of lane.detections) {
    const col = detectionColumn(lane, detection, columns);
    if (col !== null) rings.set(col, [...(rings.get(col) ?? []), detection]);
  }
  const ringSelected = selected?.timerSlot === lane.timerSlot && lane.detections.some((detection) => detection.key === selected.key);
  return (
    <tr data-row={lane.timerSlot}>
      <td className={cn(CELL, STICKY, "left-0")} style={{ width: PLACE_PX, minWidth: PLACE_PX }}>
        {page.toneAtMs !== null && lane.result?.position}
      </td>
      <td className={cn(CELL, STICKY, "text-left font-sans")} style={{ left: PLACE_PX, minWidth: PILOT_PX }}>
        <ChannelChip frequencyMhz={lane.seat.frequencyMhz} className="mr-1.5" />
        <span className="font-cond text-[15px] font-semibold">{lane.seat.callsign || lane.seat.name || `Pilot ${lane.seat.pilotId}`}</span>
      </td>
      <td className={CELL}>{lane.result?.scoredLaps ?? 0}</td>
      <td className={cn(CELL, time.short && "text-warn")}>
        {time.text}
        {time.hand && <span className="text-hand">*</span>}
      </td>
      <td className={CELL}>{bestText(lane)}</td>
      {Array.from({ length: columns }, (_, col) => (
        <LapCell key={col} lane={lane} col={col} rings={rings.get(col) ?? []} ringSelected={ringSelected} table={table} />
      ))}
    </tr>
  );
}

// What a cell being typed into wants, as the line above the table says it.
function typingWhat({ insert, key, col }, cells) {
  if (cells === "race") return "type the race time it crossed the line";
  if (col === 0) return "type its time from the start tone";
  if (insert || !key) return "type its lap time";
  return "type the lap's time; the next lap takes up the difference";
}

// The line above the table: what the cells show and how to change one, or, while a time is being
// typed, what to type. In a heads-up race it says why Best can differ from lap 1's cell.
function Note({ page, lanes, cells, editing, editable }) {
  if (editing) {
    const lane = lanes.find((candidate) => candidate.timerSlot === editing.timerSlot);
    const who = lane.seat.callsign || lane.seat.name;
    const name = columnName(editing.col);
    return (
      <p className="px-3 pb-2 text-[13px] text-warn">
        {editing.insert ? `A new lap for ${who}, before ${name}` : `${who}'s ${name}`}: {typingWhat(editing, cells)}, then <Key>Enter</Key>. <Key>Esc</Key> cancels.
      </p>
    );
  }
  const laps = `Each lap's time, from the crossing before it; HS is the time from the start tone to the holeshot.${
    page.race.startType === "heads_up" ? " The results and the overlays count lap 1 from the tone, the holeshot included, and so does Best." : ""
  }`;
  return (
    <p className="px-3 pb-2 text-[13px] text-muted-foreground">
      {cells === "race" ? "When each crossing came, from the start tone." : laps}
      {editable && (
        <>
          {" "}
          Click a cell, then type a time or press <Key>Enter</Key> to change it.
        </>
      )}
    </p>
  );
}

// What the colours and marks in the cells mean.
function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 pt-2 text-[13px] text-muted-foreground">
      <span>
        <span className="mr-1.5 inline-block size-2.5 rounded-sm bg-ok align-[-1px]" />
        The pilot's best lap
      </span>
      <span>
        <span className="mr-1.5 inline-block size-2.5 rounded-sm bg-warn align-[-1px]" />A check flagged it
      </span>
      <span className="text-hand">* timed by hand</span>
      <span className="inline-flex items-center gap-1.5">
        <Ring status="too-soon" selected={false} />A detection during that lap that didn't count
      </span>
    </div>
  );
}

// The table's own keys, from anywhere on the page but a field being typed in: the arrows move
// the cursor and Esc clears it; while the race can be changed, Enter (or F2) changes the cursor's
// time, a digit starts typing one, and Ins inserts a lap before it. Del and Ctrl+Z are both
// layouts' (useChangeKeys).
function useTableKeys(actions) {
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => {
    const onKey = (event) => {
      const act = latest.current;
      if (typesText(event.target) || event.altKey || event.metaKey || event.ctrlKey) return;
      const keyed = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
      const runs = Object.fromEntries(Object.entries(keyed).map(([key, step]) => [key, () => act.move(step)]));
      runs.Escape = act.clear;
      if (act.editable) {
        // Enter on a focused button presses the button instead.
        if (event.target.tagName !== "BUTTON") runs.Enter = () => act.edit({});
        Object.assign(runs, { F2: () => act.edit({}), Insert: () => act.edit({ insert: true }) });
      }
      const run = runs[event.key] ?? (act.editable && /^[0-9.:,]$/.test(event.key) ? () => act.edit({ typed: event.key }) : null);
      if (!run) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

// The table's cursor and the cell being typed into. The cursor is the selection, shared with the
// timeline, or an empty cell (`cell`, kept by the page with `setCell`, so a check can put it
// there); a time typed in is a change to race control (`edits`), found again by its crossing's key
// when saved, as in a live race one can arrive while a time is typed.
function useTableEditing({ page, lanes, columns, cells, selected, onSelect, cell, setCell, edits, serverNow }) {
  const [editing, setEditing] = useState(null);
  const cursor = cursorOf(lanes, selected, cell, columns);
  const laneOf = (timerSlot) => lanes.find((lane) => lane.timerSlot === timerSlot);
  const putCursor = (at) => {
    const flag = laneOf(at.timerSlot).flags[at.col];
    setCell(flag ? null : at);
    onSelect(flag ? { timerSlot: at.timerSlot, key: flag.key } : null);
  };
  const save = (edit, value, select) => {
    const typedMs = parseTyped(value);
    if (typedMs === null) return edits.setNotice("Type a time like 21.6 or 1:12.60.");
    const lane = laneOf(edit.timerSlot);
    const col = edit.key ? lane.flags.findIndex((flag) => flag.key === edit.key) : edit.col;
    if (col < 0 || (!edit.key && lane.flags.length !== edit.col)) return edits.setNotice("That lap changed while you were typing.");
    const placed = typedTime(lane, col, typedMs, { insert: edit.insert, cells, toneAtMs: page.toneAtMs, untilMs: editUntilMs(page, serverNow()) });
    if (placed.problem) return edits.setNotice(placed.problem);
    edits.typeLap(lane.timerSlot, placed.flag?.key ?? null, placed.atMs, select);
  };
  return {
    cursor,
    editing,
    putCursor,
    clear() {
      setCell(null);
      onSelect(null);
    },
    move: (step) => putCursor(stepCell(lanes, cursor, step, columns)),
    // Opens the box on the cell `at` (the cursor's by default), to change its time or, with
    // `insert`, to put a new lap before it; `typed` is the key that started it.
    edit({ at = cursor, insert = false, typed = null }) {
      if (!at || editing || !edits.editable) return;
      const lane = laneOf(at.timerSlot);
      const flag = lane.flags[at.col];
      if (insert && !flag) return;
      const waiting = typingProblem(lane, at.col);
      if (waiting) return edits.setNotice(waiting);
      edits.setNotice(null);
      const initial = insert || !flag ? "" : cellOf(lane, at.col, cells, page.toneAtMs).text;
      setEditing({ ...at, key: flag?.key ?? null, insert, typed, initial });
    },
    // A time typed in saved, or dropped (null); Tab then moves the cursor along.
    done(result) {
      const edit = editing;
      setEditing(null);
      if (!result) return;
      if (result.value.trim() !== "" && result.value !== edit.initial) save(edit, result.value, result.step === 0);
      if (result.step) putCursor(stepCell(lanes, edit, [0, result.step], columns));
    },
  };
}

// The race as a table, the timeline's other layout: a row per pilot in seat
// order, as the lanes are, and a column per crossing, showing lap times or race times (`cells`,
// kept by the page). The selection and the side panel are the timeline's, and the cursor on an
// empty cell (`cell`, `onCell`) the page's; `onShowOnTimeline` opens the timeline on a part of the
// race.
export default function RaceTable({ page, lanes, selected, onSelect, cell, onCell, edits, serverNow, switcher, cells, onCells, onShowOnTimeline }) {
  const columns = columnCount(lanes, page.race.rules);
  const typing = useTableEditing({ page, lanes, columns, cells, selected, onSelect, cell, setCell: onCell, edits, serverNow });
  const { cursor, editing } = typing;
  const wrapRef = useRef(null);
  useTableKeys({ editable: edits.editable, move: typing.move, clear: typing.clear, edit: typing.edit });

  const cursorId = cursor ? `${cursor.timerSlot}:${cursor.col}` : null;
  useEffect(() => {
    if (cursorId) wrapRef.current.querySelector(`[data-cell='${cursorId}']`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [cursorId]);

  const onCrossing = cursor && lanes.find((lane) => lane.timerSlot === cursor.timerSlot)?.flags[cursor.col];
  const focus = selected && focusOf(lanes, selected, page.toneAtMs);
  const table = { page, columns, cells, cursor, selected, editing, flagged: flaggedLaps(page.checks), onCell: typing.putCursor, onEdit: typing.edit, onDone: typing.done, onSelect };
  return (
    <section aria-label="The race table" className="min-w-0 rounded-lg bg-card py-2.5">
      <p className="px-3 pb-2 text-[13px] text-muted-foreground">{rulesText(page.race.rules)}</p>
      <div className="flex flex-wrap items-center gap-2 px-3 pb-2">
        {switcher}
        <Segmented options={CELLS} value={cells} onChange={onCells} label="The cells show" />
        {edits.editable && (
          <>
            <Button size="sm" onClick={() => typing.edit({ insert: true })} disabled={!onCrossing}>
              Insert a lap before <Key>Ins</Key>
            </Button>
            <Button size="sm" onClick={edits.undo} disabled={!edits.canUndo} title={edits.undoTitle}>
              Undo
            </Button>
          </>
        )}
        <Button size="sm" onClick={() => onShowOnTimeline(focus)} disabled={!focus}>
          Show on the timeline
        </Button>
      </div>
      {edits.notice && (
        <p role="alert" className="px-3 pb-2 text-[13px] text-destructive">
          {edits.notice}
        </p>
      )}
      <Note page={page} lanes={lanes} cells={cells} editing={editing} editable={edits.editable} />
      <div className="px-3">
        {/* As wide as its columns, scrolling sideways once a race outgrows the room. */}
        <div ref={wrapRef} className="w-fit max-w-full overflow-x-auto rounded-md bg-lane" style={{ scrollPaddingLeft: PLACE_PX + PILOT_PX }}>
          <table className="border-separate border-spacing-0 text-[13px] tabular-nums">
            <thead>
              <tr>
                <th className={cn(HEAD, STICKY, "left-0")} title={ON_TRACK_TITLE}>
                  Track
                </th>
                <th className={cn(HEAD, STICKY, "text-left")} style={{ left: PLACE_PX }}>
                  Pilot
                </th>
                <th className={HEAD}>Laps</th>
                <th className={HEAD}>Time</th>
                <th className={HEAD}>Best</th>
                {Array.from({ length: columns }, (_, col) => (
                  <th key={col} className={HEAD}>
                    {columnName(col)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lanes.map((lane) => (
                <Row key={lane.timerSlot} lane={lane} table={table} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Legend />
    </section>
  );
}
