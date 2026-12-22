import { channelListText, RACE_CHANNELS } from "../../lib/frequencyCatalog";
import { Field, NumberInput, SelectInput, ToggleSetInput } from "./fields";
import { FoldingSection } from "./Section";
import { raceControlSummary } from "./summaries";
import { choices, COUNTDOWNS } from "./words";

const CHANNEL_OPTIONS = RACE_CHANNELS.map((mhz) => [mhz, channelListText([mhz])]);

// How race control runs a group's races: each seat's channel, the time limit, the time to finish a
// lap, the minimum lap and the countdown. Seats take the channels switched on from the lowest up.
// Only our own timing uses them: another timing system runs its races by its own settings. A
// bracket's races take the bracket's, so they are set there. A blank time to finish a lap or
// minimum lap is none; the time to finish a lap applies only with a time limit.
export default function RaceControlSection({ n, set }) {
  return (
    <FoldingSection kind={n.type} title="Race control" summary={raceControlSummary(n)}>
      <p className="mb-1 text-[13px] text-faint-foreground">Used when our own timing runs the race.</p>
      <Field label="Channels" tip="One for each seat: seat 1 takes the lowest, seat 2 the next, and so on.">
        <ToggleSetInput label="Channels" value={n.channelsMhz} options={CHANNEL_OPTIONS} onCommit={(channelsMhz) => set({ channelsMhz })} />
      </Field>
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
      <Field label="Minimum lap" tip="A pass sooner than this after the last one doesn't count.">
        <NumberInput label="Minimum lap" value={n.minLapSeconds} min={0} max={600} unit="seconds" onCommit={(minLapSeconds) => set({ minLapSeconds: minLapSeconds ?? 0 })} />
      </Field>
      <Field
        label="Countdown"
        tip={'Random delay says "Starting on the tone in less than five", then sounds the tone 1 to 5 seconds later. Beep, beep, beeeep is two beeps a second apart, then the tone.'}
      >
        <SelectInput label="Countdown" value={n.countdown} options={choices(COUNTDOWNS)} onCommit={(countdown) => set({ countdown })} />
      </Field>
    </FoldingSection>
  );
}
