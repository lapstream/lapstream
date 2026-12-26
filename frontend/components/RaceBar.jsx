import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { channelListText } from "@/lib/frequencyCatalog";
import {
  CONTROL_STATES,
  FEED_STATES,
  SECOND_CLICK_MS,
  controlButtons,
  controlClockMs,
  feedSourceName,
  formatRaceClock,
  startsRace,
} from "@/lib/raceBar";
import { soundMissing } from "@/lib/raceSounds";
import useServerNow from "../hooks/useServerNow";
import useRaceSound from "../hooks/useRaceSound";
import { Button } from "./ui/button";
import TimerPill from "./TimerPill";
import { useSession } from "./auth/SessionGate";
import { COUNTDOWNS } from "./format/words";

// The look of each state's pill.
const PILL_LOOKS = {
  idle: "bg-muted text-muted-foreground",
  staged: "bg-secondary text-foreground",
  armed: "animate-pulse bg-warn/20 text-warn motion-reduce:animate-none",
  racing: "bg-live/25 text-foreground",
  ended: "bg-done text-done-foreground",
};

// Each button: its words, its words while waiting for the second click (End Race and Re-run always
// have one, as each loses part of a race; Finalise only when laps may be missing), and its tone.
const BUTTONS = {
  stage: { label: "Stage the next race", tone: "primary" },
  start: { label: "Start the race", tone: "primary", key: "Space" },
  end: { label: "End Race", again: "Click again to end it", tone: "plain" },
  "re-run": { label: "Re-run", again: "Click again to run it again", tone: "plain" },
  finalise: { label: "Finalise", again: "Laps may be missing: click again to finalise", tone: "primary" },
};

// The state's pill and the race's clock, which is dim until the tone.
function StateAndClock({ look, word, clock, live }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className={cn("inline-flex h-[26px] min-w-[76px] items-center justify-center rounded-full px-2.5 text-[13px]", PILL_LOOKS[look])}>
        {word}
      </span>
      <span className={cn("min-w-[6ch] font-mono text-2xl leading-none font-semibold tabular-nums", !live && "text-faint-foreground")}>
        {clock}
      </span>
    </div>
  );
}

// The race's group above its name.
function RaceName({ eyebrow, name }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="font-cond text-[13px] leading-tight font-semibold tracking-[0.08em] text-faint-foreground uppercase">{eyebrow}</span>
      <span className="font-cond text-lg leading-tight font-semibold">{name}</span>
    </div>
  );
}

// Race control's buttons for an admin: only those that apply now, and with the active session's
// races all run, the one that sets the next session active. End Race and Re-run act on a
// second click within 3 s, and so does Finalise when laps may be missing; Finalise waits for the
// passings the timer reports late, saying so when the timer has gone silent; Space starts the race
// from any page, except while typing in a field.
function ControlButtons({ status, now }) {
  const [waiting, setWaiting] = useState(null);
  const [refusal, setRefusal] = useState(null);
  const startRef = useRef(null);
  const buttons = controlButtons(status);

  useEffect(() => {
    if (!waiting) return undefined;
    const id = setTimeout(() => setWaiting(null), SECOND_CLICK_MS);
    return () => clearTimeout(id);
  }, [waiting]);
  useEffect(() => {
    if (!refusal) return undefined;
    const id = setTimeout(() => setRefusal(null), 8000);
    return () => clearTimeout(id);
  }, [refusal]);

  const send = (kind) => {
    setWaiting(null);
    setRefusal(null);
    api.post("/api/race-control/commands", { kind }).catch((error) => setRefusal(error.message));
  };
  const activate = () => {
    setRefusal(null);
    api.post(`/api/sessions/${status.nextSession.id}/activate`).catch((error) => setRefusal(error.message));
  };
  const press = (kind) => {
    const asksTwice = kind === "finalise" ? status.lapsMayBeMissing : BUTTONS[kind].again;
    if (asksTwice && waiting !== kind) return setWaiting(kind);
    send(kind);
  };
  startRef.current = buttons.includes("start") ? () => send("start") : null;

  useEffect(() => {
    const onKey = (event) => {
      if (!startRef.current || !startsRace(event)) return;
      event.preventDefault();
      startRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const lateFor = status.finaliseFromMs !== null && now < status.finaliseFromMs;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {refusal && (
        <span role="alert" className="max-w-[40ch] text-[13px] text-destructive">
          {refusal}
        </span>
      )}
      {lateFor && status.lapsMayBeMissing && <span className="text-[13px] text-warn">Waiting for the timer, which may still have laps to send</span>}
      {status.nextSession && (
        <Button tone="primary" className="h-9 px-3.5 text-[15px] font-semibold" title="Races from now on count in this session, and its next race is staged" onClick={activate}>
          Set {status.nextSession.name} active
        </Button>
      )}
      {buttons.map((kind) => {
        const { label, again, tone, key } = BUTTONS[kind];
        const asking = waiting === kind;
        const late = kind === "finalise" && lateFor;
        return (
          <Button
            key={kind}
            tone={tone}
            className={cn("h-9 px-3.5 text-[15px] font-semibold", asking && "ring-2 ring-selected")}
            disabled={late}
            title={late ? "Waiting a few seconds for passings the timer reports late" : kind === "finalise" ? "Records the results and stages the next race" : undefined}
            onClick={() => press(kind)}
          >
            {asking ? again : label}
            {key && <span className="rounded bg-black/25 px-1.5 font-mono text-[13px] font-semibold">{key}</span>}
          </Button>
        );
      })}
    </div>
  );
}

// While a race is staged, the countdown it will use and the node to change it on, so nobody has to
// hunt for it; with none staged, why. The node may be using the event's, which its settings say.
function ControlNote({ status }) {
  if (status.state === "idle") return status.problem ? <span className="max-w-[60ch] text-[13px] text-warn">{status.problem}</span> : null;
  if (status.state !== "staged" || !status.race) return null;
  const { countdown, rulesNode } = status.race;
  return (
    <span className="text-[13px] text-muted-foreground">
      Countdown: {COUNTDOWNS[countdown] || countdown}. Change it on{" "}
      <Link to={`/format?node=${encodeURIComponent(rulesNode.id)}&section=${encodeURIComponent("Race control")}`} className="text-link hover:underline">
        {rulesNode.title}
      </Link>
    </span>
  );
}

// What the bar says of the `checks` waiting in `race`: a timer slot not answering before a pilot not
// seen, each by the pilot when there is one, and otherwise how many checks there are.
function checksText(checks, race) {
  const [notAnswering, unseen] = ["not-answering", "not-seen"].map((kind) => checks.filter((check) => check.kind === kind));
  const seatOf = ([check, ...others]) => !others.length && race?.seats.find((seat) => seat.pilotId === check.pilotId);
  const nameOf = (seat) => seat.callsign || seat.name;
  if (notAnswering.length) {
    const seat = seatOf(notAnswering);
    return seat ? `${nameOf(seat)}'s timer slot isn't answering` : `${notAnswering.length} timer slots aren't answering`;
  }
  if (unseen.length) {
    const seat = seatOf(unseen);
    return seat ? `${nameOf(seat)} not seen on ${channelListText([seat.frequencyMhz])}` : `${unseen.length} pilots not seen on their channels`;
  }
  return `${checks.length} check${checks.length === 1 ? "" : "s"} to look at`;
}

// What needs a look, in the bar: a pilot whose timer slot isn't answering; before the start, who isn't seen on
// their channel, or that every pilot is; once racing, how many checks are waiting (red if any is
// bad). For an admin each opens the Race control page on the first check.
function CheckNote({ status, isAdmin }) {
  const { checks, allSeen, race } = status;
  const before = status.state === "staged" || status.state === "armed";
  const pill = "inline-flex h-[26px] items-center gap-1.5 rounded-full px-2.5 text-[13px]";
  const dot = (tone) => <span className={cn("size-2 rounded-full", tone)} aria-hidden="true" />;
  if (before && allSeen === true && !checks.length) {
    return (
      <span className={cn(pill, "bg-ok/15")}>
        {dot("bg-ok")}Every pilot seen on their channel
      </span>
    );
  }
  if (!checks.length) return null;
  const bad = checks.some((check) => check.level === "bad");
  const look = cn(pill, bad ? "bg-destructive/20 text-destructive" : "bg-warn/15 text-warn");
  const words = (
    <>
      {dot(bad ? "bg-destructive" : "bg-warn")}
      {checksText(checks, race)}
    </>
  );
  if (!isAdmin) return <span className={look}>{words}</span>;
  return (
    <Link to={`/race-control?check=${encodeURIComponent(checks[0].key)}`} className={cn(look, "hover:brightness-125")}>
      {words}
    </Link>
  );
}

// Whether this tab plays race control's countdown, tone and calls (`sound`, useRaceSound): on here,
// in another tab, or nowhere, which is amber while a race is staged or counting down, as a start
// would be silent. On here, Test plays a beep and the voice, to check the speaker before racing.
function SoundSwitch({ sound, state }) {
  const missing = soundMissing(state, sound.here || sound.elsewhere);
  let label = "Sound off";
  let title = "Click to play race control's countdown, tone and calls in this tab";
  if (sound.here) {
    label = "Sound on";
    title = "Race control's countdown, tone and calls play in this tab. Click to stop them";
  } else if (sound.elsewhere) {
    label = "Sound in another tab";
    title = "Another tab plays race control's sounds. Click to play them here instead";
  } else if (missing) title = "No tab plays race control's sounds, so the start would be silent. Click to play them here";
  return (
    <div className="flex items-center gap-1">
      <Button
        className={cn("h-9 px-3", sound.here && "bg-ok/15 text-ok hover:bg-ok/25", missing && "bg-warn/20 text-warn hover:bg-warn/30")}
        aria-pressed={sound.here}
        title={title}
        onClick={sound.toggle}
      >
        {sound.here ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
        {label}
      </Button>
      {sound.here && (
        <Button tone="quiet" className="h-9 px-2.5" title='Plays a beep, then says "Sound check", to check the speaker and the voice' onClick={sound.test}>
          Test
        </Button>
      )}
    </div>
  );
}

// The bar for direct timing: race control's race, what needs a look, the timer, and for an admin
// the sound and the buttons.
function ControlBar({ status, serverNow, isAdmin }) {
  const ticking = status.state === "racing" || (status.state === "ended" && status.finaliseFromMs !== null);
  const now = useServerNow(serverNow, ticking);
  const { word, look } = CONTROL_STATES[status.state] || CONTROL_STATES.idle;
  const race = status.race;
  const sound = useRaceSound(isAdmin ? status.sounds : null, serverNow);
  return (
    <>
      <StateAndClock look={look} word={word} clock={formatRaceClock(controlClockMs(status, now))} live={status.toneAtMs !== null} />
      {race ? <RaceName eyebrow={race.rulesNode.title} name={race.name} /> : <RaceName eyebrow="Race control" name="Nothing staged" />}
      <ControlNote status={status} />
      <CheckNote status={status} isAdmin={isAdmin} />
      <TimerPill timer={status.timer} splits={status.splits} seats={race?.seats} serverNow={serverNow} isAdmin={isAdmin} />
      {isAdmin && <SoundSwitch sound={sound} state={status.state} />}
      {isAdmin && <ControlButtons status={status} now={now} />}
    </>
  );
}

// The feed's race clock: from the race's start while racing, and held at the last time seen once
// it stops, as the feed has no finish time (RaceStatusWidget holds it the same way). Null before
// a race starts.
function useFeedClock(state, startTime, serverNow) {
  const now = useServerNow(serverNow, state === "racing");
  const heldRef = useRef(null);
  if (state === "racing" && startTime !== null) heldRef.current = now - startTime;
  else if (state === "staging" || state === "idle") heldRef.current = null;
  return heldRef.current;
}

// The bar at an event another race system runs: the feed's race, its state and clock, and no
// buttons, as that system's race director runs the race.
function FeedBar({ normalized, serverNow }) {
  const state = normalized.raceFlags?.state || "idle";
  const startTime = Number.isFinite(normalized.session?.startTime) ? normalized.session.startTime : null;
  const held = useFeedClock(state, startTime, serverNow);
  const { word, look } = FEED_STATES[state] || FEED_STATES.idle;
  const runBy = feedSourceName(normalized.source?.type);
  const eyebrow = [normalized.session?.name, runBy].filter(Boolean).join(" · ");
  return (
    <>
      <StateAndClock look={look} word={word} clock={held === null ? "–:––.–" : formatRaceClock(held)} live={state === "racing"} />
      <RaceName eyebrow={eyebrow} name={normalized.session?.information || "Waiting for a race"} />
      <span className="ml-auto text-[13px] text-muted-foreground">{runBy} runs this race.</span>
    </>
  );
}

// The race bar, under the header on every admin page and staying in view as the page scrolls
// (docs/design/race-control.md, "The race bar"): race control's race with the buttons that apply
// now, or the timing feed's race. Nothing while no source is running.
export default function RaceBar({ race }) {
  const session = useSession();
  const normalized = race.data?.normalized;
  const status = normalized?.raceControl;
  if (!status && !normalized?.source?.type) return null;
  return (
    <section
      aria-label="The race"
      className="sticky top-[env(safe-area-inset-top,0px)] z-20 mb-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-card py-1.5 pr-2 pl-3 shadow-lg ring-1 ring-secondary"
    >
      {status ? (
        <ControlBar status={status} serverNow={race.serverNow} isAdmin={session?.level === "admin"} />
      ) : (
        <FeedBar normalized={normalized} serverNow={race.serverNow} />
      )}
    </section>
  );
}
