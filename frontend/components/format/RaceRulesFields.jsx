import { channelListText, RACE_CHANNELS } from "../../lib/frequencyCatalog";
import { Field, NumberInput, SelectInput, ToggleSetInput } from "./fields";
import { COUNTDOWN_HINTS, COUNTDOWNS } from "./words";

const CHANNEL_OPTIONS = RACE_CHANNELS.map((mhz) => [mhz, channelListText([mhz])]);

// How race control runs a group's races: each seat's channel, the time limit, the time to finish a
// lap, the minimum lap and the countdown. Seats take the channels switched on from the lowest up.
// Only our own timing uses them: another timing system runs its races by its own settings. A
// bracket's races take the bracket's, so they are set there. A blank time to finish a lap or
// minimum lap is none; the time to finish a lap applies only with a time limit.
export default function RaceRulesFields({ n, set }) {
  return (
    <>
      <h4 className="mt-1 text-sm font-semibold">Race control</h4>
      <p className="text-[13px] text-faint-foreground">When our own timing runs the race</p>
      <Field label="Channels" hint="One for each seat: seat 1 takes the lowest, seat 2 the next" group>
        <ToggleSetInput label="Channels" value={n.channelsMhz} options={CHANNEL_OPTIONS} onCommit={(channelsMhz) => set({ channelsMhz })} />
      </Field>
      <Field label="Time limit" hint="Seconds from the start tone">
        <NumberInput label="Time limit" value={n.timeLimitSeconds} max={7200} blank="None" onCommit={(timeLimitSeconds) => set({ timeLimitSeconds })} />
      </Field>
      <Field label="Time to finish a lap" hint="Seconds after the time limit, for the lap in progress">
        <NumberInput
          label="Time to finish a lap"
          value={n.windowSeconds}
          min={0}
          max={600}
          disabled={n.timeLimitSeconds == null}
          onCommit={(windowSeconds) => set({ windowSeconds: windowSeconds ?? 0 })}
        />
      </Field>
      <Field label="Minimum lap" hint="Seconds; a crossing sooner after the last doesn't count">
        <NumberInput label="Minimum lap" value={n.minLapSeconds} min={0} max={600} onCommit={(minLapSeconds) => set({ minLapSeconds: minLapSeconds ?? 0 })} />
      </Field>
      <Field label="Countdown" hint={COUNTDOWN_HINTS[n.countdown]}>
        <SelectInput label="Countdown" value={n.countdown} options={Object.entries(COUNTDOWNS)} onCommit={(countdown) => set({ countdown })} />
      </Field>
    </>
  );
}
