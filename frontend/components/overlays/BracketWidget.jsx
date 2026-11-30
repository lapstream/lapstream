import { useEffect, useMemo, useState } from "react";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";

// The bracket as the rule books draw it: each round a column, a double elimination's
// winners' side above its losers' side, and the final on the right, with a single
// elimination's small final under it. Each race shows its seats -- pilots, or where they will
// come from -- and once run, its places and where each goes: through, down to the losers'
// side or the small final, or out.
//
// Two views. The whole bracket fits itself to the screen. The follow view lays it out larger
// than the screen, at a size where every callsign fits, and moves over it like a camera to
// the race the bracket is at.
//
// A long-slot board, like the form chart: between races and in breaks, not over racing.
//
// Nothing is calculated here. Every race's column, state, seats and outcomes, the final's
// wins and reset, who has won, and what the follow view frames arrive decided on
// `derived.brackets` (bracketBoards.js on the server). What this file does is place the
// boxes, draw the lines between them and point the camera.

// The drawing area in canvas pixels, below the header band and above the key. Pinned rather
// than measured, like the form chart: the boxes are placed before the browser lays anything
// out, and these graphics only ever render at 1920x1080.
const PLOT_W = 1808;
const PLOT_H = 700;
const GAP = 28; // between columns
const VGAP = 8; // between boxes in a column
const CAPTION_H = 28; // a side's caption, above its first box
const SIDE_GAP = 46; // from the winners' lowest box to the losers' first, caption included
const PAD = 6; // around a box's seats
// A seat row's height, tallest first: the first that fits the bracket is used. Never below
// what a 15px name needs.
const ROW_MAX = 27;
const ROW_MIN = 22;

// The follow view's fixed sizes: three columns across the drawing area and one seat a row,
// the room a whole callsign needs at 22px. Four boxes stacked fit its height, as a losers'
// race fed by four races needs (a 32's or a 64's).
const FOLLOW = { colW: 548, gap: 82, rowH: 32, headH: 34, finalRow: 36 };
const OPENING_HOLD_MS = 3000;

const SIDE_NAMES = { winners: "Winners' side", losers: "Losers' side" };
const SIDES = ["all", "winners", "losers"];
const VIEWS = ["whole", "follow"];
const MARKS = { through: "→", drop: "↓", out: "×" };
const IRONMAN_MARK = "★";

// The races one side ("winners", "losers") or both ("all") draws, and their columns in order.
function shownOf(bracket, side) {
  const shown = bracket.races.filter((r) => side === "all" || r.side === side);
  return { shown, columns: [...new Set(shown.map((r) => r.column))].sort((a, b) => a - b) };
}

// Where every box and line goes for `side`, at `size`: column width and gap, `rows` seat rows
// of `rowH` a box, its title row, the finals' rows, and `maxH`, the height the finals are kept
// inside. `bottom` is how far down it reaches, to tell whether it fits.
function layout(bracket, side, size) {
  const { shown, columns } = shownOf(bracket, side);
  const { colW, gap, rowH, rows, headH, finalRow, maxH } = size;
  const colX = (column) => columns.indexOf(column) * (colW + gap);
  const boxH = headH + rows * rowH + PAD;
  const pos = new Map();
  const captions = [];

  // A side stacks its first column, centres each later race on the races that feed it, then
  // pushes apart any two that would overlap. A double elimination's sides are captioned over
  // their first columns; a single elimination's one side needs no name.
  const lay = (lane, top) => {
    const races = shown.filter((r) => r.side === lane);
    const laneColumns = [...new Set(races.map((r) => r.column))].sort((a, b) => a - b);
    if (bracket.elimination === "double") captions.push({ text: SIDE_NAMES[lane], x: colX(laneColumns[0]), y: top - CAPTION_H, w: colW * 2 });
    let bottom = top;
    laneColumns.forEach((column) => {
      const wanted = races
        .filter((r) => r.column === column)
        .map((r, i) => {
          const feeders = r.feeds.filter((id) => pos.has(id));
          const y = feeders.length
            ? feeders.reduce((sum, id) => sum + pos.get(id).y, 0) / feeders.length
            : top + i * (boxH + VGAP);
          return { id: r.id, y };
        })
        .sort((a, b) => a.y - b.y);
      let floor = top;
      wanted.forEach((w) => {
        const y = Math.round(Math.max(w.y, floor));
        pos.set(w.id, { x: colX(column), y });
        floor = y + boxH + VGAP;
        bottom = Math.max(bottom, y + boxH);
      });
    });
    return bottom;
  };

  let bottom = 0;
  if (side !== "losers") bottom = lay("winners", CAPTION_H);
  if (side !== "winners") bottom = lay("losers", side === "losers" ? CAPTION_H : bottom + SIDE_GAP);

  // The lines: from a race's right edge to the next race on its side, with a step halfway.
  const wires = [];
  const wire = (from, toX, toY) => {
    const sx = from.x + colW;
    const sy = from.y + boxH / 2;
    const mx = Math.round(sx + (toX - sx) / 2);
    wires.push({ x: sx, y: sy - 1, w: mx - sx, h: 2 });
    wires.push({ x: mx - 1, y: Math.min(sy, toY) - 1, w: 2, h: Math.abs(toY - sy) + 2 });
    wires.push({ x: mx, y: toY - 1, w: toX - mx, h: 2 });
  };
  shown.forEach((r) => {
    const to = pos.get(r.id);
    r.feeds.forEach((id) => pos.has(id) && wire(pos.get(id), to.x, to.y + boxH / 2));
  });

  // The final, centred on the races that feed it, each line meeting its edge, and the small
  // final under it, both kept inside `maxH`.
  const finalX = columns.length * (colW + gap);
  const heightOf = (box) => headH + box.seats.length * finalRow + PAD + 2;
  const finalH = heightOf(bracket.final);
  const under = bracket.smallFinal ? VGAP + CAPTION_H + heightOf(bracket.smallFinal) : 0;
  const ends = bracket.final.feeds.filter((id) => pos.has(id)).map((id) => pos.get(id).y + boxH / 2);
  const centre = ends.length ? ends.reduce((sum, y) => sum + y, 0) / ends.length : bottom / 2;
  const finalY = Math.round(Math.min(maxH - finalH - under, Math.max(CAPTION_H, centre - finalH / 2)));
  bracket.final.feeds
    .filter((id) => pos.has(id))
    .forEach((id) => {
      const from = pos.get(id);
      const y = from.y + boxH / 2;
      wire(from, finalX, Math.round(Math.min(finalY + finalH - 14, Math.max(finalY + 14, y))));
    });
  const finals = new Map([[bracket.final.id, { x: finalX, y: finalY, h: finalH }]]);
  if (bracket.smallFinal) {
    finals.set(bracket.smallFinal.id, { x: finalX, y: finalY + finalH + VGAP + CAPTION_H, h: heightOf(bracket.smallFinal) });
  }
  [bracket.final, bracket.smallFinal].filter(Boolean).forEach((box) => {
    captions.push({ text: box.title, x: finalX, y: finals.get(box.id).y - CAPTION_H, w: colW });
  });

  return {
    side,
    rowH,
    finalRow,
    colW,
    boxH,
    shown,
    pos,
    captions,
    wires,
    finals,
    width: finalX + colW,
    bottom: Math.max(bottom, finalY + finalH + under),
  };
}

// The whole bracket at the tallest seat rows it fits at, two seats a row. Both sides of a 32
// don't fit legibly, so "all" then shows the side the next race is on; a side that still
// doesn't fit (a 64) is drawn at the smallest rows and clipped. A single elimination is one
// side, so it is always drawn whole.
function layWhole(bracket, wanted) {
  const double = bracket.elimination === "double";
  const side = double ? wanted : "all";
  const sized = (s, rowH) => {
    const count = shownOf(bracket, s).columns.length;
    const colW = Math.floor((PLOT_W - count * GAP) / (count + 1));
    const rows = bracket.seatsPerRace > 2 ? 2 : 1;
    return layout(bracket, s, { colW, gap: GAP, rowH, rows, headH: 26, finalRow: 30, maxH: PLOT_H });
  };
  const fit = (s) => {
    for (let rowH = ROW_MAX; rowH >= ROW_MIN; rowH -= 1) {
      const drawn = sized(s, rowH);
      if (drawn.bottom <= PLOT_H) return drawn;
    }
    return null;
  };
  const drawn = fit(side);
  if (drawn) return drawn;
  const next = bracket.next && bracket.races.find((r) => r.id === bracket.next.race);
  const fallback = side === "all" && double ? (next ? next.side : "losers") : side;
  return fit(fallback) || sized(fallback, ROW_MIN);
}

// The whole bracket at the follow view's fixed size, both sides, one seat a row.
function layFollow(bracket) {
  return layout(bracket, "all", { ...FOLLOW, rows: bracket.seatsPerRace, maxH: Infinity });
}

// A box's rectangle in the drawing, by race id; a final's box is its own id.
function rectOf(drawn, id) {
  const final = drawn.finals.get(id);
  if (final) return { x: final.x, y: final.y, w: drawn.colW, h: final.h };
  const at = drawn.pos.get(id);
  return at ? { x: at.x, y: at.y, w: drawn.colW, h: drawn.boxH } : null;
}

// The camera's candidate offsets along one axis -- `at` and `len` name a rectangle's start
// and length on it, `view` and `total` the camera's and the drawing's -- first the one
// centring them all. Each keeps `keep` whole and stays inside the drawing. The others put a
// rectangle at one edge of the view, `CAPTION_H` in, for when they don't all fit. A drawing
// shorter than the view is centred in it.
function offsetsOf(rects, keep, { at, len, view, total }) {
  if (total <= view) return [(total - view) / 2];
  const bound = (offset) => Math.min(total - view, Math.max(0, offset));
  const [min, max] = [bound(keep[at] + keep[len] - view), bound(keep[at])];
  const hold = (offset) => Math.min(max, Math.max(min, offset));
  const lo = Math.min(...rects.map((r) => r[at]));
  const hi = Math.max(...rects.map((r) => r[at] + r[len]));
  return [
    hold((lo + hi) / 2 - view / 2),
    ...rects.flatMap((r) => [hold(r[at] - CAPTION_H), hold(r[at] + r[len] + CAPTION_H - view)]),
  ];
}

// Where the camera sits to frame the boxes `ids`: all of them centred when they fit, else the
// framing that holds the most of them whole, nearest that centre. `keepId`'s box is always
// whole: the race the bracket is at, when the races around it are too far apart (a final
// between the two sides).
function aim(drawn, ids, keepId) {
  const rects = ids.map((id) => rectOf(drawn, id)).filter(Boolean);
  const keep = rectOf(drawn, keepId) || rects[0];
  if (!keep) return { x: 0, y: 0 };
  const xs = offsetsOf(rects, keep, { at: "x", len: "w", view: PLOT_W, total: drawn.width });
  const ys = offsetsOf(rects, keep, { at: "y", len: "h", view: PLOT_H, total: drawn.bottom });
  const framed = (x, y) => rects.filter((r) => r.x >= x && r.x + r.w <= x + PLOT_W && r.y >= y && r.y + r.h <= y + PLOT_H).length;
  const off = (x, y) => Math.abs(x - xs[0]) + Math.abs(y - ys[0]);
  let best = { x: xs[0], y: ys[0] };
  xs.forEach((x) =>
    ys.forEach((y) => {
      const more = framed(x, y) - framed(best.x, best.y);
      if (more > 0 || (more === 0 && off(x, y) < off(best.x, best.y))) best = { x, y };
    })
  );
  return best;
}

// Whether the follow view is on its opening shot: the race run last, held for a moment each
// time the page opens or OBS puts its scene on air, before it moves to the race up next.
function useOpeningShot() {
  const [opening, setOpening] = useState(true);
  useEffect(() => {
    let timer = setTimeout(() => setOpening(false), OPENING_HOLD_MS);
    // obs-browser fires this in a browser source as its scene goes to and from the program
    // output: https://github.com/obsproject/obs-browser#available-events
    const onAir = (event) => {
      if (!event.detail?.active) return;
      clearTimeout(timer);
      setOpening(true);
      timer = setTimeout(() => setOpening(false), OPENING_HOLD_MS);
    };
    window.addEventListener("obsSourceActiveChanged", onAir);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("obsSourceActiveChanged", onAir);
    };
  }, []);
  return opening;
}

// Class names, leaving out the ones that don't apply.
const cls = (...names) => names.filter(Boolean).join(" ");

// A race's state as its box shows it: the next race stands out; the rest say nothing until done.
function StateChip({ state }) {
  if (state === "next") return <span className="bracket-race__chip bracket-race__chip--next">Next</span>;
  if (state === "done") return <span className="bracket-race__chip">Done</span>;
  return null;
}

// One seat: its place once run, the pilot or where they will come from, and the mark for
// where the place goes. `extra` is the final's pips or side tag; `from` names the race a
// pilot dropped in from, where no line shows it. `ironman` stars the top qualifier while
// MultiGP's Ironman clause is still on for them.
function Seat({ seat, name, extra = null, from = null, win = false, ironman = false }) {
  const known = seat.pilotId != null;
  return (
    <div
      className={cls(
        "bracket-seat",
        seat.outcome && `bracket-seat--${seat.outcome}`,
        !known && "bracket-seat--open",
        seat.provisional && "bracket-seat--provisional",
        win && "bracket-seat--win",
        ironman && "bracket-seat--ironman"
      )}
    >
      {seat.place != null && <span className="bracket-seat__place">{seat.place}</span>}
      <span className="bracket-seat__name">{known ? name : seat.label}</span>
      {ironman && <span className="bracket-seat__ironman">{IRONMAN_MARK}</span>}
      {from && <span className="bracket-seat__from">from {from}</span>}
      {extra && <span className="bracket-seat__extra">{extra}</span>}
      <span className="bracket-seat__mark">{MARKS[seat.outcome] || ""}</span>
    </div>
  );
}

// What the final's title row says beside its name: how it is decided, and where it has got to.
function finalNote(final) {
  if (final.kind === "wins") return `First to ${final.winsNeeded} wins · Round ${final.round}`;
  if (final.kind === "reset") return final.resetNeeded ? "Reset needed" : null;
  return "One race";
}

// A finalist's marker: their wins so far as pips, or for a grand final with a reset, which
// side they came from.
function finalExtra(final, seat) {
  if (final.kind === "wins" && seat.wins != null) {
    return "●".repeat(seat.wins) + "○".repeat(Math.max(0, final.winsNeeded - seat.wins));
  }
  if (final.kind === "reset" && seat.cameFrom) return seat.cameFrom === "winners" ? "W" : "L";
  return null;
}

// A final's box, or the small final's (`small`), which crowns no winner: one seat a row, with
// the final's pips or side tags.
function FinalBox({ final, drawn, small = false, nameOf, starred }) {
  const at = drawn.finals.get(final.id);
  return (
    <div
      className={cls("bracket-race", !small && "bracket-race--final", `bracket-race--${final.state}`)}
      style={{ left: at.x, top: at.y, width: drawn.colW, height: at.h }}
    >
      <div className="bracket-race__header">
        <span className="bracket-race__code">{final.code}</span>
        <span className="bracket-race__stage">{finalNote(final)}</span>
        <StateChip state={final.state} />
      </div>
      <div className="bracket-race__seats bracket-race__seats--final" style={{ "--seat-height": `${drawn.finalRow}px` }}>
        {final.seats.map((seat, i) => (
          <Seat
            key={seat.pilotId ?? `open-${i}`}
            seat={seat}
            name={nameOf(seat.pilotId)}
            extra={finalExtra(final, seat)}
            win={!small && seat.pilotId != null && seat.pilotId === final.winner}
            ironman={starred(seat)}
          />
        ))}
      </div>
    </div>
  );
}

// The captions, lines and boxes of a laid-out bracket. `showFrom` tags pilots who dropped in
// from a race with no line, which only the follow view has room for.
function Drawing({ drawn, final, smallFinal, nameOf, ironmanPilot, showFrom }) {
  const starred = (seat) => ironmanPilot != null && seat.pilotId === ironmanPilot;
  return (
    <>
      {drawn.captions.map((caption) => (
        <div key={caption.text} className="bracket__caption" style={{ left: caption.x, top: caption.y, width: caption.w }}>
          {caption.text}
        </div>
      ))}

      {drawn.wires.map((w, i) => (
        <span
          key={i}
          className="bracket__wire"
          style={{ left: w.x, top: w.y, width: Math.max(2, w.w), height: Math.max(2, w.h) }}
        />
      ))}

      {drawn.shown.map((race) => {
        const at = drawn.pos.get(race.id);
        return (
          <div
            key={race.id}
            className={cls("bracket-race", `bracket-race--${race.state}`)}
            style={{ left: at.x, top: at.y, width: drawn.colW, height: drawn.boxH }}
          >
            <div className="bracket-race__header">
              <span className="bracket-race__code">{race.code}</span>
              <span className="bracket-race__stage">{race.stage}</span>
              <StateChip state={race.state} />
            </div>
            <div className="bracket-race__seats" style={{ "--seat-height": `${drawn.rowH}px` }}>
              {race.seats.map((seat, i) => (
                <Seat
                  key={seat.pilotId ?? `open-${i}`}
                  seat={seat}
                  name={nameOf(seat.pilotId)}
                  from={showFrom ? seat.from : null}
                  ironman={starred(seat)}
                />
              ))}
            </div>
          </div>
        );
      })}

      <FinalBox final={final} drawn={drawn} nameOf={nameOf} starred={starred} />
      {smallFinal && <FinalBox final={smallFinal} drawn={drawn} small nameOf={nameOf} starred={starred} />}
    </>
  );
}

// The follow view's camera over the drawing: on the race run last while the opening shot
// holds, then on the races the bracket's focus frames, gliding whenever that moves on.
function FollowCamera({ drawn, focus, children }) {
  const opening = useOpeningShot();
  const onLast = opening && focus.last;
  const { x, y } = onLast ? aim(drawn, [focus.last], focus.last) : aim(drawn, focus.races, focus.race);
  return (
    <div className="bracket__plot" style={{ width: PLOT_W, height: PLOT_H }}>
      <div
        className={cls("bracket__canvas", opening && "bracket__canvas--cut")}
        style={{ width: drawn.width, height: drawn.bottom, transform: `translate(${-x}px, ${-y}px)` }}
      >
        {children}
      </div>
    </div>
  );
}

// The board: the bracket the URL names, else the format's first.
export default function BracketWidget({ bracketId = null, view = "whole", side = "all", pilotName = DEFAULT_PILOT_NAME_MODE, className = "" }) {
  const { data } = useRace();
  const brackets = data?.normalized?.derived?.brackets || [];
  const bracket = (bracketId ? brackets.find((b) => b.id === bracketId) : brackets[0]) || null;
  const nameMode = resolvePilotNameMode(pilotName);
  const follow = view === "follow";

  const drawn = useMemo(() => {
    if (!bracket) return null;
    return follow ? layFollow(bracket) : layWhole(bracket, SIDES.includes(side) ? side : "all");
  }, [bracket, follow, side]);
  const identities = useMemo(() => new Map((bracket?.pilots || []).map((p) => [Number(p.pilotId), p])), [bracket]);
  const nameOf = (pilotId) => pilotDisplayName(identities.get(pilotId), nameMode) || `Pilot ${pilotId}`;

  const final = bracket?.final || null;
  const ironmanPilot = final?.ironman?.state === "on" ? final.ironman.pilotId : null;
  const where = follow
    ? bracket?.races.find((r) => r.id === bracket.focus.race)?.stage
    : drawn && drawn.side !== "all" && SIDE_NAMES[drawn.side];
  const detail = bracket
    ? [bracket.bracket, where, bracket.next ? `${bracket.next.title} up next` : final.winner ? `${nameOf(final.winner)} wins` : null]
        .filter(Boolean)
        .join(" · ")
    : "No bracket in this event's format";

  const drawing = drawn && (
    <Drawing drawn={drawn} final={final} smallFinal={bracket.smallFinal} nameOf={nameOf} ironmanPilot={ironmanPilot} showFrom={follow} />
  );
  // Where a dropped place goes, for the key: a double elimination's losers' side, or a single
  // elimination's small final. A single elimination without one drops nobody.
  const dropsTo = bracket?.elimination === "double" ? "drops to the losers' side" : bracket?.smallFinal ? "to the small final" : null;

  return (
    <div className={cls("overlay-widget overlay-widget--bracket", className)}>
      <div className={cls("bracket", follow && "bracket--follow")}>
        <div className="overlay-board-header">
          <div className="overlay-board-header__title">{bracket ? bracket.title : "Bracket"}</div>
          <div className="overlay-board-header__detail bracket__detail">{detail}</div>
        </div>

        <div className="bracket__body">
          {drawn && follow && (
            <FollowCamera drawn={drawn} focus={bracket.focus}>
              {drawing}
            </FollowCamera>
          )}
          {drawn && !follow && (
            <div className="bracket__plot" style={{ width: PLOT_W, height: PLOT_H }}>
              {/* A bracket shorter than the drawing area sits in the middle of it, not at the top. */}
              <div style={{ position: "absolute", left: 0, top: Math.max(0, Math.round((PLOT_H - drawn.bottom) / 2)), width: PLOT_W, height: drawn.bottom }}>
                {drawing}
              </div>
            </div>
          )}
        </div>

        {drawn && (
          <div className="bracket__key">
            <span>
              <span className="bracket__key-mark bracket__key-mark--through">{MARKS.through}</span> goes through
            </span>
            {dropsTo && (
              <span>
                <span className="bracket__key-mark bracket__key-mark--drop">{MARKS.drop}</span> {dropsTo}
              </span>
            )}
            <span>
              <span className="bracket__key-mark bracket__key-mark--out">{MARKS.out}</span> out
            </span>
            {ironmanPilot != null && (
              <span>
                <span className="bracket__key-mark bracket__key-mark--ironman">{IRONMAN_MARK}</span> Ironman: wins the
                final outright by winning its first race
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for the standalone /overlay/solo wrapper.
//
// Kept beside the widget because these keys ARE its public URL surface: once a URL is
// pasted into an OBS scene, that scene owns them.
export function paramsToProps(params) {
  const name = params.get("name");
  const view = params.get("view");
  const side = params.get("side");
  return {
    bracketId: params.get("bracket") || null,
    view: VIEWS.includes(view) ? view : "whole",
    side: SIDES.includes(side) ? side : "all",
    pilotName: resolvePilotNameMode(name),
  };
}
