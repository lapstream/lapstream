import { CheckInput, Field, NumberInput, PointsInput, SelectInput, TextInput } from "./fields";
import ItemList from "./ItemList";
import JudgingField from "./JudgingField";
import LineupList from "./LineupList";
import RaceRulesFields from "./RaceRulesFields";
import { choices, COMBINES, FLYING_ORDERS, LINEUP_RANKING_HINTS, LINEUP_RANKINGS, RANKING_MODES } from "./words";

// What a group's way of combining rounds means for its scoring, where that isn't obvious.
function combineHint(n) {
  if (n.combine === "wins") return "The rest place on their summed positions, then the last race";
  if (n.combine === "best" && n.rankingMode === "fastest_laps") return "The fastest laps from all rounds together";
  return null;
}

// What a group's short name does, shown on a race from the server's running order. Open rounds name
// their races from the line-ups, so there it is the line-up's short name that shows.
function codeHint(n, view) {
  const race = view.evaluation.runningOrder.slots.find((slot) => slot.group === n.id);
  if (!race) return "Names its races";
  return race.open ? `Its races go by their line-ups' short names: ${race.name}` : `Names its races: ${race.name}`;
}

// How a group's line-ups count and fly beside each other. Shown once there are several, or while one
// line-up still has a choice made for more.
function LineupChoices({ n, set }) {
  if (n.lineups.length < 2 && !n.rankByLineup && !n.lastLineupFirst) return null;
  const ranking = n.rankByLineup ? "byLineup" : "together";
  return (
    <>
      <Field label="Rank pilots" hint={LINEUP_RANKING_HINTS[ranking]}>
        <SelectInput label="Rank pilots" value={ranking} options={choices(LINEUP_RANKINGS)} onCommit={(value) => set({ rankByLineup: value === "byLineup" })} />
      </Field>
      <Field label="Fly" hint="In every round">
        <SelectInput label="Fly" value={n.lastLineupFirst ? "last" : "first"} options={choices(FLYING_ORDERS)} onCommit={(value) => set({ lastLineupFirst: value === "last" })} />
      </Field>
    </>
  );
}

// A ranking group: how a race is scored, how many times its round repeats and how the rounds
// add up, its line-ups,
// and the cuts its ranking is split into. Places are shown from 1; the graph counts from 0.
// Ranking on wins and running until someone has won go together, so choosing one sets both.
export default function GroupSettings({ n, view, set, onEdit }) {
  const raceResult = n.rankingMode === "race_result";
  const onWins = n.combine === "wins";
  const combine = (next) => {
    if (next === "wins") return set({ combine: next, repeats: "untilWon", wins: n.wins || 2 });
    if (next === "position") return set({ combine: next, repeats: 1 });
    return set(onWins ? { combine: next, repeats: 1 } : { combine: next });
  };
  const madeBy = view.graph.nodes[view.evaluation.nodes[n.id].madeBy];
  let repeatsHint = "Blank is open: it runs until the session is stopped";
  if (n.combine === "position") repeatsHint = "A finishing position comes from one race";
  if (onWins) repeatsHint = "Until someone has won enough";
  return (
    <>
      <Field label="Short name" hint={codeHint(n, view)}>
        <TextInput label="Short name" value={n.code} mono onCommit={(code) => set({ code })} />
      </Field>
      <Field label="Row label" hint="Its row in the running order, when the session runs one group at a time">
        <TextInput label="Row label" value={n.stage || ""} onCommit={(stage) => set({ stage })} />
      </Field>
      <Field label="Scored on">
        <SelectInput
          label="Scored on"
          value={n.rankingMode}
          options={choices(RANKING_MODES)}
          onCommit={(rankingMode) => set(rankingMode === "race_result" ? { rankingMode, raceDistance: n.raceDistance ?? 3 } : { rankingMode })}
        />
      </Field>
      <Field label="Race distance" hint={raceResult ? "Laps" : "The most laps a pilot may fly. Blank is as many as the time allows"}>
        <NumberInput label="Race distance" value={n.raceDistance} max={99} blank={raceResult ? null : "No limit"} onCommit={(raceDistance) => set({ raceDistance })} />
      </Field>
      {!raceResult && (
        <Field label="Laps counted" hint="Blank uses the event's">
          <NumberInput label="Laps counted" value={n.scoringLaps} max={20} blank="Event's" onCommit={(scoringLaps) => set({ scoringLaps })} />
        </Field>
      )}
      {!n.parent && <JudgingField n={n} set={set} />}
      <Field label="Repeats" hint={repeatsHint}>
        <NumberInput
          label="Repeats"
          value={n.repeats === "open" || onWins ? null : n.repeats}
          max={99}
          blank={onWins ? "Until won" : "Open"}
          disabled={n.combine === "position" || onWins}
          onCommit={(repeats) => set({ repeats: repeats ?? "open" })}
        />
      </Field>
      <Field label="Rounds combine by" hint={combineHint(n)}>
        <SelectInput label="Rounds combine by" value={n.combine} options={choices(COMBINES)} onCommit={combine} />
      </Field>
      {onWins && (
        <>
          <Field label="Wins needed">
            <NumberInput label="Wins needed" value={n.wins} max={9} onCommit={(wins) => set({ wins })} />
          </Field>
          <Field label="Winner must finish" hint="MultiGP's Ace: winning and completing the last lap">
            <CheckInput label="Winner must finish" value={n.winNeedsDistance} onCommit={(winNeedsDistance) => set({ winNeedsDistance })} />
          </Field>
        </>
      )}
      {n.combine === "points" && (
        <Field label="Points" hint="For 1st, 2nd, 3rd...">
          <PointsInput label="Points" value={n.points} onCommit={(points) => set({ points })} />
        </Field>
      )}
      <LineupChoices n={n} set={set} />
      {!n.parent && <RaceRulesFields n={n} set={set} />}
      <h4 className="mt-1 text-sm font-semibold">Line-ups</h4>
      <LineupList n={n} counts={view.evaluation.nodes[n.id].lineups.map((lu) => lu.pilotCount)} made={Boolean(madeBy)} onEdit={onEdit} withCode />
      {madeBy && <p className="text-[13px] text-faint-foreground">{madeBy.title} makes these, enough for everyone. To choose them yourself, open it and set Line-ups to A list you make.</p>}
      <h4 className="mt-1 text-sm font-semibold">Outputs</h4>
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
    </>
  );
}
