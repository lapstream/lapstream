import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { channelListText } from "@/lib/frequencyCatalog";
import { MENU_MARGIN, menuPlace } from "@/lib/menuPlace";
import { cn } from "@/lib/utils";
import useDismiss from "../hooks/useDismiss";

// One of the choices, ticked when it is the `current` one, with a `note` of what picking it does.
function Choice({ current, disabled, onPick, name, note }) {
  return (
    <button
      type="button"
      aria-pressed={current}
      disabled={disabled}
      onClick={onPick}
      className={cn("flex min-w-0 items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-secondary focus-visible:bg-secondary disabled:opacity-45", current && "bg-secondary")}
    >
      <Check size={14} aria-hidden="true" className={cn("shrink-0", !current && "invisible")} />
      <span className="shrink-0 font-mono font-bold">{name}</span>
      <span className="truncate text-muted-foreground">{note}</span>
    </button>
  );
}

// A part of the menu: what is chosen, `about` it, the choices, and how long one lasts (`lasts`).
function Part({ heading, about, lasts, children }) {
  return (
    <section aria-label={heading} className="flex flex-col gap-1.5">
      <h4 className="text-[13px] font-semibold tracking-[0.08em] text-faint-foreground uppercase">{heading}</h4>
      <p className="text-muted-foreground">{about}</p>
      {children}
      <p className="text-faint-foreground">{lasts}</p>
    </section>
  );
}

// The group's channels, down two columns, saying which are free and whose the others are.
function Channels({ seat, seats, channels, onDone }) {
  const { list, give, pilotName, busy } = channels;
  // The one it is on may be a channel the group has just stopped using.
  const shown = [...new Set([...(seat.frequencyMhz === null ? [] : [seat.frequencyMhz]), ...list])].sort((a, b) => a - b);
  const noteFor = (mhz) => {
    const pilot = seats.find((taken) => taken.pilotId && taken.frequencyMhz === mhz);
    if (!pilot) return "free";
    return pilot.pilotId === seat.pilotId ? pilotName(pilot.pilotId) : `swap with ${pilotName(pilot.pilotId)}`;
  };
  const pick = (mhz) => {
    if (mhz !== seat.frequencyMhz) give(seat.pilotId, mhz);
    onDone();
  };
  return (
    <Part heading="Channel" about="What the pilot's video is set to. If you change it, tell them." lasts="For every race this line-up still has to run.">
      <div className="grid grid-flow-col grid-cols-2 gap-x-2 gap-y-0.5" style={{ gridTemplateRows: `repeat(${Math.ceil(shown.length / 2)}, auto)` }}>
        {shown.map((mhz) => (
          <Choice key={mhz} current={mhz === seat.frequencyMhz} disabled={busy} onPick={() => pick(mhz)} name={channelListText([mhz])} note={noteFor(mhz)} />
        ))}
      </div>
    </Part>
  );
}

// The pilot's timer slot, and the race's spares.
function TimerSlots({ timerSlots, onDone }) {
  const { current, spares, onMove } = timerSlots;
  const pick = (timerSlot) => {
    if (timerSlot !== current) onMove(timerSlot);
    onDone();
  };
  return (
    <Part
      heading="Timer slot"
      about="The part of the timer that listens to this pilot. If it is giving trouble, move them to a spare. They stay on the same channel."
      lasts={spares.length ? "For this race only, and any re-run of it." : "There's no spare timer slot in this race."}
    >
      <div className="grid grid-cols-4 gap-x-2 gap-y-0.5">
        {[current, ...spares]
          .sort((a, b) => a - b)
          .map((timerSlot) => (
            <Choice key={timerSlot} current={timerSlot === current} onPick={() => pick(timerSlot)} name={timerSlot} note={timerSlot === current ? "" : "spare"} />
          ))}
      </div>
    </Part>
  );
}

// The menu itself, beside `anchor` and kept on the screen: scrolled or resized, it stays by it. It
// opens on what is in use, so a stray Space or Enter changes nothing, and keeps its keys from the
// page, where Space starts the race.
function Menu({ anchor, label, onClose, children }) {
  const box = useRef(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const put = () => {
      const { offsetWidth: width, offsetHeight: height } = box.current;
      setPlace(menuPlace(anchor.current.getBoundingClientRect(), { width, height }, { width: window.innerWidth, height: window.innerHeight }));
    };
    put();
    (box.current.querySelector("[aria-pressed='true']") ?? box.current).focus();
    window.addEventListener("resize", put);
    window.addEventListener("scroll", put, true);
    return () => {
      window.removeEventListener("resize", put);
      window.removeEventListener("scroll", put, true);
    };
  }, [anchor]);
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
      className="fixed z-50 flex w-[min(380px,calc(100vw-16px))] flex-col gap-3 overflow-y-auto overscroll-contain rounded-lg bg-popover p-3 text-[13px] shadow-2xl ring-1 ring-secondary outline-none"
      style={{ ...place, maxHeight: `calc(100vh - ${2 * MENU_MARGIN}px)` }}
    >
      {children}
    </div>
  );
}

// A pilot's channel as a button, opening a menu to change it, and their timer slot. `seat` is the
// pilot's and `seats` the line-up's, each with its `pilotId` and `frequencyMhz`, and `name` what the pilot
// goes by. `channels` is what the page can give out: the group's `list` in MHz, `give(pilotId, mhz)`,
// `pilotName` and `busy`, while a change is being saved. Picking a channel another pilot has swaps the
// two. `timerSlots` ({ current, spares, onMove(timerSlot) }) is the staged race's, as a race is given its
// timer slots only then. Each is null where it can't be changed, and one of them is always given.
export default function SeatMenu({ seat, seats, name, channels = null, timerSlots = null }) {
  const [open, setOpen] = useState(false);
  const holder = useRef(null);
  const button = useRef(null);
  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);
  const away = useCallback(() => setOpen(false), []);
  useDismiss(open, away, holder);
  const none = seat.frequencyMhz === null;
  const label = `${name}'s ${[channels && "channel", timerSlots && "timer slot"].filter(Boolean).join(" and ")}`;
  return (
    <span ref={holder} className="inline-flex shrink-0">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title={none ? "Its group has fewer channels than pilots" : `${seat.frequencyMhz} MHz. Click to change ${label}.`}
        className={cn("inline-flex h-[21px] items-center gap-0.5 rounded bg-secondary pr-0.5 pl-1.5 font-mono text-[13px] leading-none font-bold hover:bg-accent", open && "outline-2 outline-selected", none && "bg-warn/15 text-warn")}
      >
        {none ? "No channel" : channelListText([seat.frequencyMhz])}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <Menu anchor={button} label={label} onClose={close}>
          <h3 className="font-cond text-[17px] leading-tight font-semibold">{name}</h3>
          {channels && <Channels seat={seat} seats={seats} channels={channels} onDone={close} />}
          {timerSlots && <TimerSlots timerSlots={timerSlots} onDone={close} />}
        </Menu>
      )}
    </span>
  );
}
