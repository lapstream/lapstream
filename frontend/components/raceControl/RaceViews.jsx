import HeatResultsPanel from "../HeatResultsPanel";
import { Pilots } from "../format/RacePanel";
import { slotLook } from "../format/SlotChip";
import { FEED_STATES, feedSourceName } from "@/lib/raceBar";
import { ON_TRACK_TITLE } from "@/lib/raceLanes";
import { seconds } from "../format/words";

// The races the Race control page shows that race control's own timeline and table don't: the
// race on a feed from another timing system, live; a race recorded by one, or typed in; and a
// race still to run.

// A message where the race would be.
export function Notice({ children }) {
  return <section className="rounded-lg bg-card p-4 text-sm text-muted-foreground">{children}</section>;
}

// The race's name over it, the session or group it is in above, and a word on where it stands.
function RaceTitle({ eyebrow, name, tag }) {
  return (
    <div className="flex flex-col gap-1">
      {eyebrow && <span className="font-cond text-[13px] font-semibold tracking-[0.08em] text-faint-foreground uppercase">{eyebrow}</span>}
      <h2 className="font-cond text-lg leading-tight font-semibold">
        {name}
        {tag && <span className="ml-2 rounded bg-secondary px-1.5 py-0.5 align-middle font-sans text-[13px] font-normal">{tag}</span>}
      </h2>
    </div>
  );
}

// The race on a feed from another timing system as it runs, from the live feed the race bar reads
// (`normalized`): each pilot by position on track, as the overlays' badge has it and race control's
// own lanes do, not the place the feed sends, which may be that system's ranking; with their laps,
// last lap and best. That system sends laps, not signal, so there are no lanes; its record opens
// here once it ends.
export function LiveFeedRace({ normalized }) {
  const totals = normalized.totalsByPilot || {};
  const last = normalized.lastLapsByPilot || {};
  const onTrack = normalized.derived?.positionByPilot || {};
  const place = (pilot) => onTrack[pilot.id]?.trackPosition ?? Infinity;
  const pilots = [...(normalized.pilots || [])].sort((a, b) => place(a) - place(b));
  const state = FEED_STATES[normalized.raceFlags?.state] || FEED_STATES.idle;
  return (
    <section aria-label="The race shown" className="flex flex-col gap-3 rounded-lg bg-card p-3">
      <RaceTitle eyebrow={normalized.session?.name} name={normalized.session?.information || "The race on the timing"} tag={state.word} />
      <table className="w-full max-w-2xl text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-faint-foreground">
            <th className="py-1 pr-2 font-normal" title={ON_TRACK_TITLE}>
              Track
            </th>
            <th className="py-1 pr-2 font-normal">Pilot</th>
            <th className="py-1 pr-2 text-right font-normal">Laps</th>
            <th className="py-1 pr-2 text-right font-normal">Last</th>
            <th className="py-1 text-right font-normal">Best</th>
          </tr>
        </thead>
        <tbody>
          {pilots.map((pilot) => (
            <tr key={pilot.id}>
              <td className="py-1 pr-2 font-mono">{onTrack[pilot.id]?.trackPosition ?? "–"}</td>
              <td className="py-1 pr-2">{pilot.display?.name || pilot.nickname || pilot.name}</td>
              <td className="py-1 pr-2 text-right font-mono">{totals[pilot.id]?.laps ?? 0}</td>
              <td className="py-1 pr-2 text-right font-mono">{seconds(last[pilot.id]?.lapTimeMs)}</td>
              <td className="py-1 text-right font-mono">{seconds(totals[pilot.id]?.bestLapMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[13px] text-muted-foreground">
        {feedSourceName(normalized.source?.type)} runs this race and sends its laps as they come. Once it finishes, its record opens here, to correct.
      </p>
    </section>
  );
}

// A race recorded by another timing system, or typed in: its results, lap by lap, with
// correcting them, unless `locked`, and their history (HeatResultsPanel), from `results`
// (useHeatResults).
export function RecordedRace({ results, eyebrow, locked, onChanged }) {
  const heat = results.data?.heat;
  return (
    <section aria-label="The race shown" className="flex flex-col rounded-lg bg-card p-3">
      <RaceTitle eyebrow={eyebrow} name={heat?.name ?? "Race"} tag={heat && (heat.source === "manual" ? "Typed in" : "Timed")} />
      {heat && heat.source !== "manual" && <p className="mt-1 text-[13px] text-muted-foreground">Race control didn&apos;t run this race, so there is no signal to show.</p>}
      <HeatResultsPanel
        data={results.data}
        loading={results.loading}
        error={results.error}
        onRetry={results.reload}
        locked={locked}
        onChanged={() => {
          results.reload();
          onChanged?.();
        }}
      />
    </section>
  );
}

// A race still to run: where it stands, what it waits on, and who flies it, on which channels, which
// `channels` changes (Pilots', with `flying`).
export function SlotToRun({ slot, view, pilotName, channels, flying }) {
  const group = view.graph.nodes[slot.group];
  const lineup = view.evaluation.nodes[slot.group].lineups[slot.lineup];
  const waitingOn = slot.state === "wait" ? lineup.waitingOn.map((id) => view.graph.nodes[id]?.title || id) : [];
  return (
    <section aria-label="The race shown" className="flex flex-col gap-3 rounded-lg bg-card p-3">
      <RaceTitle eyebrow={group?.title} name={slot.fullName || slot.name} tag={["unused", "not-needed"].includes(slot.state) ? "Won't run" : "To run"} />
      <p className="text-sm">
        {slotLook(slot.state).text}
        {waitingOn.length > 0 && ` Waiting on ${waitingOn.join(", ")}.`}
      </p>
      <Pilots lineup={lineup} ownTiming={view.ownTiming} pilotName={pilotName} channels={channels} flying={flying} />
    </section>
  );
}
