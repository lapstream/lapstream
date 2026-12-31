import { useEffect, useLayoutEffect, useRef, useState } from "react";
import useDismiss from "../../hooks/useDismiss";

// What can be added, grouped by what each kind of node is for.
const SECTIONS = [
  ["Input", [["entrants", "Entrants", "Everyone racing"]]],
  [
    "Seeding",
    [
      ["draw", "Draw", "Deals a ranking into line-ups"],
      ["classFilter", "Class filter", "Splits a ranking by class"],
    ],
  ],
  [
    "Racing",
    [
      ["rankingGroup", "Ranking group", "Rules, line-ups and results"],
      ["session", "Session", "Runs the groups put in it"],
    ],
  ],
  [
    "Results",
    [
      ["standings", "Standings", "Stacks rankings into places"],
      ["points", "Combined points", "Adds up points across rankings"],
      ["pooled", "Pooled ranking", "Ranks several groups' races as one"],
      ["teamStandings", "Team standings", "Ranks teams from a ranking"],
      ["board", "Board", "A named result for the overlays"],
    ],
  ],
  ["Brackets", [["nodeGroup", "Bracket", "FAI, MultiGP or heads-up"]]],
  ["Layout", [["reroute", "Reroute", "Tidies a long wire"]]],
];

// The Add menu (Shift+A, or right-click the canvas): a list of node types at `at`, a point in
// the canvas box, moved up or left if it would run off the box. Picking one hands its type to
// `onPick`; Escape or a click elsewhere closes it. A format has only the one Entrants node, so with `hasEntrants` it isn't offered.
export default function AddMenu({ at, hasEntrants, onPick, onClose }) {
  const box = useRef(null);
  const [place, setPlace] = useState({ left: at.left, top: at.top });
  useLayoutEffect(() => {
    const menu = box.current;
    const room = menu.parentElement;
    setPlace({
      left: Math.max(8, Math.min(at.left, room.clientWidth - menu.offsetWidth - 8)),
      top: Math.max(8, Math.min(at.top, room.clientHeight - menu.offsetHeight - 8)),
    });
  }, [at.left, at.top]);
  useDismiss(true, onClose, box);
  useEffect(() => {
    box.current?.querySelector("button")?.focus();
  }, []);

  return (
    <div
      ref={box}
      role="menu"
      aria-label="Add a node"
      className="absolute z-10 w-80 rounded-lg bg-popover p-2 text-sm shadow-[0_10px_30px_rgba(0,0,0,0.55)]"
      style={place}
    >
      <div className="flex items-baseline gap-2 px-1.5 pb-1">
        <span className="font-semibold">Add</span>
        <kbd className="rounded bg-[#2a2c31] px-1 font-mono text-[13px] text-muted-foreground">Shift A</kbd>
      </div>
      {SECTIONS.filter(([section]) => section !== "Input" || !hasEntrants).map(([section, items]) => (
        <div key={section}>
          <div className="px-1.5 pb-0.5 pt-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-faint-foreground">{section}</div>
          {items.map(([type, label, hint]) => (
            <button
              key={type}
              type="button"
              role="menuitem"
              onClick={() => onPick(type)}
              className="flex w-full items-baseline justify-between gap-3 whitespace-nowrap rounded px-1.5 py-1 text-left hover:bg-secondary focus:bg-secondary focus:outline-none"
            >
              <span>{label}</span>
              <span className="truncate text-[13px] text-faint-foreground">{hint}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
