import { useEffect, useMemo, useRef } from "react";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { Button } from "../ui/button";
import { RepeatItem, SlotChip } from "../format/SlotChip";
import { stepSlot, stripBlocks } from "@/lib/raceStrip";

// Every chip is one width, so that rounds line up, but for a race that is also named by whose it is.
const chipWidth = (slot) => ((slot.inTurns?.label ?? slot.code) === slot.code ? "w-16 truncate px-1" : "min-w-16");

// The races of a session in the strip, or of several that take turns (`block`, stripBlocks): each one's name, which stays
// pinned at the strip's left edge while the races scroll under it and opens that session (`onSession`, `openFrame` the one
// open), a lock on it once its results are locked, then a mark and label at each
// round, and each race's chip, with a pin on the one moved up to run next (`pinned`), a repeat
// item where its group goes on.
function BlockRaces({ block, marks, pinned, selectedKey, onSelect, openFrame, onSession }) {
  return (
    <div className="flex shrink-0 items-center">
      <div className="sticky left-0 z-10 flex flex-col justify-center self-stretch bg-card pr-2 pl-3">
        {block.sessions.map((session) => (
          <button
            key={session.frame}
            type="button"
            aria-pressed={session.frame === openFrame}
            onClick={() => onSession(session.frame)}
            title="Show this session in the side panel: whether it is active, stopping it, and locking its results"
            className="flex items-center gap-1 font-cond text-[13px] leading-4 font-semibold tracking-[0.08em] whitespace-nowrap text-muted-foreground uppercase only:flex-1 hover:underline aria-pressed:text-selected"
          >
            {session.name}
            {session.resultsLocked && <Lock size={12} aria-label="Results locked" />}
          </button>
        ))}
      </div>
      {block.rounds.map((round) => (
        <div key={`${round.label}-${round.items[0].slot.id}`} className="flex items-center gap-1 px-1.5 shadow-[inset_1px_0_0_var(--secondary)]">
          <span className="pr-0.5 font-mono text-[13px] whitespace-nowrap text-faint-foreground">{round.label}</span>
          {round.items.map(({ slot, repeat }) =>
            slot ? (
              <SlotChip key={slot.id} slot={slot} marks={marks.get(slot.id)} pinned={pinned.has(slot.id)} selected={slot.id === selectedKey} onClick={() => onSelect(slot.id)} className={chipWidth(slot)} />
            ) : (
              <RepeatItem key={`${repeat.after}-${repeat.repeats}`} item={repeat} />
            )
          )}
        </div>
      ))}
    </div>
  );
}

// The strip of the event's races heading the race on the Race control page (docs/design/
// race-control.md, "The strip of races"): every slot of the running order (`order`) in its state's
// look, by session and round, the one shown lit (`selectedKey`); Previous and Next, and Jump to
// now. The arrow keys step through the races while focus is in the strip, as they do in tabs: the
// timeline and the table below take them for the race. A session's name opens it in the side
// panel (`openFrame` is the one open, `onSession` toggles one).
export default function RaceStrip({ order, sessions, marks, selectedKey, hasNow, onSelect, onNow, openFrame, onSession }) {
  const blocks = useMemo(() => stripBlocks(order, sessions), [order, sessions]);
  const pinned = useMemo(() => new Set(sessions.map((session) => session.pinned).filter(Boolean)), [sessions]);
  const scroller = useRef(null);
  useEffect(() => {
    const item = selectedKey && scroller.current?.querySelector(`[data-slot="${CSS.escape(selectedKey)}"]`);
    if (!item) return;
    item.scrollIntoView({ inline: "center", block: "nearest" });
    if (scroller.current.contains(document.activeElement)) item.focus();
  }, [selectedKey]);
  const step = (by) => {
    const key = stepSlot(order.slots, selectedKey, by);
    if (key) onSelect(key);
  };
  const onKeyDown = (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    step(event.key === "ArrowLeft" ? -1 : 1);
  };
  if (!blocks.length) return null;
  return (
    <nav aria-label="Races" className="flex items-center gap-1.5 rounded-lg bg-card py-1.5 pr-2">
      <div ref={scroller} onKeyDown={onKeyDown} className="flex min-w-0 flex-1 overflow-x-auto py-1 [scrollbar-width:thin]">
        {blocks.map((block) => (
          <BlockRaces
            key={block.sessions[0].frame}
            block={block}
            marks={marks}
            pinned={pinned}
            selectedKey={selectedKey}
            onSelect={onSelect}
            openFrame={openFrame}
            onSession={onSession}
          />
        ))}
      </div>
      <Button size="sm" aria-label="Previous race" title="Previous race (←)" disabled={!stepSlot(order.slots, selectedKey, -1)} onClick={() => step(-1)}>
        <ChevronLeft size={16} aria-hidden="true" />
      </Button>
      <Button size="sm" aria-label="Next race" title="Next race (→)" disabled={!stepSlot(order.slots, selectedKey, 1)} onClick={() => step(1)}>
        <ChevronRight size={16} aria-hidden="true" />
      </Button>
      <Button size="sm" disabled={!hasNow} onClick={onNow} title="The race running, or the one due next">
        Jump to now
      </Button>
    </nav>
  );
}
