import { CheckInput, Field, NumberInput, PointsInput, SelectInput, TextInput } from "./fields";
import ItemList from "./ItemList";
import JudgingField from "./JudgingField";
import LineupList from "./LineupList";
import NamesSection from "./NamesSection";
import RaceControlSection from "./RaceControlSection";
import { FoldingSection } from "./Section";
import { lineupsSummary, outputsSummary, raceSummary, roundsSummary } from "./summaries";
import { choices, COMBINES, FLYING_ORDERS, LINEUP_RANKINGS, RANKING_MODES } from "./words";

// The choices for a group with several line-ups are shown once it has them, or while one is still
// set, so it can be put back.
const hasLineupChoices = (n) => n.lineups.length > 1 || n.rankByLineup || n.lastLineupFirst;

// How one race is scored.
function RaceSection({ n, set }) {
  const raceResult = n.rankingMode === "race_result";
  return (
    <FoldingSection kind="rankingGroup" title="Race" summary={raceSummary(n)}>
      <Field label="Scored on">
        <SelectInput
          label="Scored on"
          value={n.rankingMode}
          options={choices(RANKING_MODES)}
          onCommit={(rankingMode) => set(rankingMode === "race_result" ? { rankingMode, raceDistance: n.raceDistance ?? 3 } : { rankingMode })}
        />
      </Field>
      <Field label="Race distance" tip={raceResult ? null : "The most laps a pilot may fly. Leave it blank for as many as the time allows."}>
        <NumberInput label="Race distance" value={n.raceDistance} max={99} blank={raceResult ? null : "No limit"} unit="laps" onCommit={(raceDistance) => set({ raceDistance })} />
      </Field>
      {!raceResult && (
        <Field label="Laps counted" tip="Leave it blank to use the event's own setting, from the Events page.">
          <NumberInput label="Laps counted" value={n.scoringLaps} max={20} blank="Event's" onCommit={(scoringLaps) => set({ scoringLaps })} />
        </Field>
      )}
      <JudgingField n={n} set={set} />
    </FoldingSection>
  );
}

// What a group's way of combining rounds means for its scoring, where that isn't obvious.
function combineTip(n) {
  if (n.combine === "wins") return "Everyone but the winner is placed on their summed positions, then on the last race.";
  if (n.combine === "best" && n.rankingMode === "fastest_laps") return "Takes a pilot's fastest laps from all rounds together.";
  return null;
}

function repeatsTip(n) {
  if (n.combine === "position") return "A finishing position comes from one race.";
  if (n.combine === "wins") return "It runs until someone has won enough.";
  return "How many rounds it flies. Leave it blank to keep running them until the session is stopped.";
}

// How many times a group's round repeats, how the rounds add up, and how the ranking is made.
// Ranking on wins and running until someone has won go together, so choosing one sets both.
function RoundsSection({ n, set }) {
  const onWins = n.combine === "wins";
  const combine = (next) => {
    if (next === "wins") return set({ combine: next, repeats: "untilWon", wins: n.wins || 2 });
    if (next === "position") return set({ combine: next, repeats: 1 });
    return set(onWins ? { combine: next, repeats: 1 } : { combine: next });
  };
  return (
    <FoldingSection kind="rankingGroup" title="Rounds" summary={roundsSummary(n)}>
      <Field label="Repeats" tip={repeatsTip(n)}>
        <NumberInput
          label="Repeats"
          value={n.repeats === "open" || onWins ? null : n.repeats}
          max={99}
          blank={onWins ? "Until won" : "Open"}
          disabled={n.combine === "position" || onWins}
          onCommit={(repeats) => set({ repeats: repeats ?? "open" })}
        />
      </Field>
      <Field label="Rounds combine by" tip={combineTip(n)}>
        <SelectInput label="Rounds combine by" value={n.combine} options={choices(COMBINES)} onCommit={combine} />
      </Field>
      {onWins && (
        <>
          <Field label="Wins needed">
            <NumberInput label="Wins needed" value={n.wins} max={9} onCommit={(wins) => set({ wins })} />
          </Field>
          <Field label="Winner must finish" tip="A win counts only if the winner completes the race distance, as in MultiGP's Chase the Ace.">
            <CheckInput label="Winner must finish" value={n.winNeedsDistance} onCommit={(winNeedsDistance) => set({ winNeedsDistance })} />
          </Field>
        </>
      )}
      {n.combine === "points" && (
        <Field label="Points" tip="For 1st, 2nd, 3rd and so on, in each race.">
          <PointsInput label="Points" value={n.points} onCommit={(points) => set({ points })} />
        </Field>
      )}
      {hasLineupChoices(n) && (
        <Field
          label="Rank pilots"
          tip="All together compares every pilot with every other, which suits qualifying. Line-up by line-up places everyone in the first line-up, then everyone in the second, and so on, which suits finals."
        >
          <SelectInput label="Rank pilots" value={n.rankByLineup ? "byLineup" : "together"} options={choices(LINEUP_RANKINGS)} onCommit={(value) => set({ rankByLineup: value === "byLineup" })} />
        </Field>
      )}
    </FoldingSection>
  );
}

// A group's line-ups and which of them flies first.
function LineupsSection({ n, view, set, onEdit }) {
  const groupView = view.evaluation.nodes[n.id];
  const madeBy = view.graph.nodes[groupView.madeBy];
  const counts = groupView.lineups.map((lu) => lu.pilotCount);
  return (
    <FoldingSection kind="rankingGroup" title="Line-ups" {...lineupsSummary(n, counts)}>
      {hasLineupChoices(n) && (
        <Field label="Fly" tip="Which line-up starts each round.">
          <SelectInput label="Fly" value={n.lastLineupFirst ? "last" : "first"} options={choices(FLYING_ORDERS)} onCommit={(value) => set({ lastLineupFirst: value === "last" })} />
        </Field>
      )}
      <LineupList n={n} counts={counts} made={Boolean(madeBy)} onEdit={onEdit} withCode />
      {madeBy && <p className="text-[13px] text-faint-foreground">{madeBy.title} makes these, enough for everyone. To choose them yourself, open it and set Line-ups to A list you make.</p>}
    </FoldingSection>
  );
}

// What a group's short name does, shown on a race from the server's running order. Open rounds name
// their races from the line-ups, so there it is the line-up's short name that shows.
function codeTip(n, view) {
  const race = view.evaluation.runningOrder.slots.find((slot) => slot.group === n.id);
  if (!race) return "Names its races.";
  return race.open ? `Its races go by their line-ups' short names: ${race.name}.` : `Names its races: ${race.name}.`;
}

// The cuts a group's ranking is split into. Places are shown from 1; the graph counts from 0.
function OutputsSection({ n, onEdit }) {
  return (
    <FoldingSection kind="rankingGroup" title="Outputs" summary={outputsSummary(n)}>
      <ItemList
        n={n}
        list="outs"
        addLabel="Add an output"
        onEdit={onEdit}
        columns={[
          { label: "Output", width: "minmax(0,1fr)", input: (o, change) => <TextInput label="Output name" value={o.label} onCommit={(label) => change({ label })} /> },
          {
            label: "From",
            width: "48px",
            input: (o, change) => <NumberInput label="From place" value={(o.from || 0) + 1} max={999} onCommit={(place) => change({ from: (place ?? 1) - 1 })} />,
          },
          {
            label: "To",
            width: "48px",
            input: (o, change) => <NumberInput label="To place" value={o.to} max={999} blank="Last" onCommit={(to) => change({ to })} />,
          },
        ]}
      />
    </FoldingSection>
  );
}

// A ranking group: how a race is scored, how its rounds add up, its line-ups, how race control
// runs it, its names, and where its ranking goes.
export default function GroupSettings({ n, view, set, onEdit }) {
  return (
    <>
      <RaceSection n={n} set={set} />
      <RoundsSection n={n} set={set} />
      <LineupsSection n={n} view={view} set={set} onEdit={onEdit} />
      <RaceControlSection n={n} event={view.evaluation.nodes[n.id].eventRaceRules} eventId={view.eventId} set={set} />
      <NamesSection n={n} view={view} set={set} onEdit={onEdit}>
        <Field label="Short name" tip={codeTip(n, view)}>
          <TextInput label="Short name" value={n.code} mono onCommit={(code) => set({ code })} />
        </Field>
        <Field label="Row label" tip="Its row in the running order, when the session runs one group at a time.">
          <TextInput label="Row label" value={n.stage || ""} onCommit={(stage) => set({ stage })} />
        </Field>
      </NamesSection>
      <OutputsSection n={n} onEdit={onEdit} />
    </>
  );
}
