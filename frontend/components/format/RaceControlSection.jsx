import { Link } from "react-router-dom";
import { RACE_CHANNEL_OPTIONS } from "../../lib/frequencyCatalog";
import { Button } from "../ui/button";
import { Field, NumberInput, SelectInput, ToggleSetInput } from "./fields";
import { FoldingSection } from "./Section";
import { raceControlSummary } from "./summaries";
import { choices, COUNTDOWN_TIP, COUNTDOWNS } from "./words";

// The channels a node races on: the event's until one is pressed, which gives the node its own,
// starting from the event's.
function ChannelsField({ n, event, set }) {
  const own = n.channelsMhz !== null;
  const hint = own ? (
    <span className="flex items-center justify-between gap-2">
      Set here
      <Button size="sm" onClick={() => set({ channelsMhz: null })}>
        Use the event&apos;s
      </Button>
    </span>
  ) : (
    "The event's. Press one to set them here."
  );
  return (
    <Field label="Channels" tip="Each pilot keeps the channel they last flew on if they can. If two pilots flew on the same one, the better qualifier keeps it and the other is given a free one." hint={hint}>
      <ToggleSetInput label="Channels" value={n.channelsMhz ?? event.channelsMhz} options={RACE_CHANNEL_OPTIONS} onCommit={(channelsMhz) => set({ channelsMhz })} />
    </Field>
  );
}

// How race control runs a group's races: the channels its pilots can be given, the time limit, the
// time to finish a lap, the minimum lap and the countdown.
// Only our own timing uses them: another timing system runs its races by its own settings. A
// bracket's races take the bracket's, so they are set there. The channels, minimum lap and
// countdown are the event's (`event`, the node's view's `eventRaceRules`) until the node has its
// own. The time to finish a lap applies only with a time limit.
export default function RaceControlSection({ n, event, eventId, set }) {
  return (
    <FoldingSection kind={n.type} title="Race control" summary={raceControlSummary(n, event)}>
      <p className="mb-1 text-[13px] text-faint-foreground">
        Used when our own timing runs the race. The channels, minimum lap and countdown are{" "}
        {eventId === null ? (
          "the event's"
        ) : (
          <Link to={`/events/${eventId}`} className="text-link hover:underline">
            the event&apos;s
          </Link>
        )}{" "}
        unless you set them here.
      </p>
      <ChannelsField n={n} event={event} set={set} />
      <Field label="Time limit" tip="Counted from the start tone.">
        <NumberInput label="Time limit" value={n.timeLimitSeconds} max={7200} blank="None" unit="seconds" onCommit={(timeLimitSeconds) => set({ timeLimitSeconds })} />
      </Field>
      <Field label="Time to finish a lap" tip="When the time limit is up, how long a pilot has to finish the lap they are on.">
        <NumberInput
          label="Time to finish a lap"
          value={n.windowSeconds}
          min={0}
          max={600}
          unit="seconds"
          disabled={n.timeLimitSeconds == null}
          onCommit={(windowSeconds) => set({ windowSeconds: windowSeconds ?? 0 })}
        />
      </Field>
      <Field label="Minimum lap" tip="A pass sooner than this after the last one doesn't count. Leave it blank to use the event's, or enter 0 for none.">
        <NumberInput
          label="Minimum lap"
          value={n.minLapSeconds}
          min={0}
          max={600}
          blank={`Event's: ${event.minLapSeconds}`}
          unit="seconds"
          onCommit={(minLapSeconds) => set({ minLapSeconds })}
        />
      </Field>
      <Field label="Countdown" tip={COUNTDOWN_TIP}>
        <SelectInput
          label="Countdown"
          value={n.countdown ?? ""}
          options={[["", `Event's: ${COUNTDOWNS[event.countdown]}`], ...choices(COUNTDOWNS)]}
          onCommit={(countdown) => set({ countdown: countdown || null })}
        />
      </Field>
    </FoldingSection>
  );
}
