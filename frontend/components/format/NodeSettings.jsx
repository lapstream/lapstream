import { Link } from "react-router-dom";
import BracketSettings from "./BracketSettings";
import DrawSettings from "./DrawSettings";
import { CheckInput, Field, NumberInput, PointsInput, SelectInput, TextInput } from "./fields";
import GroupSettings from "./GroupSettings";
import ItemList from "./ItemList";
import Section from "./Section";
import { choices, COMBINES, RULES, TEAM_SCORING } from "./words";

// A class filter: the ticked classes leave by one output, and every other pilot by the other. The
// classes on offer are the event's, and any still ticked that it no longer has.
function ClassFilterSettings({ n, view, set }) {
  const { classes, classOf } = view.entered;
  const given = new Set(Object.values(classOf));
  const options = [...new Set([...classes, ...(n.classes || [])])];
  if (!options.length && view.eventId === null) {
    return <p className="text-sm text-muted-foreground">This format doesn&apos;t separate classes. Add the filter in an event that has them, then save its format to the library.</p>;
  }
  if (!options.length) {
    return (
      <p className="text-sm text-muted-foreground">
        The event is Open to everyone.{" "}
        <Link to={`/events/${view.eventId}/entrants`} className="text-link hover:underline">
          Split it into classes
        </Link>{" "}
        first.
      </p>
    );
  }
  const toggle = (name, on) => set({ classes: on ? [...(n.classes || []), name] : (n.classes || []).filter((c) => c !== name) });
  return (
    <Field label="Classes" tip="Ticked classes leave by their own output. Everyone else leaves by Other classes.">
      <span className="flex flex-col gap-1">
        {options.map((name) => (
          <label key={name} className="flex items-center gap-2">
            <input type="checkbox" checked={(n.classes || []).includes(name)} onChange={(e) => toggle(name, e.target.checked)} className="h-4 w-4 accent-primary" />
            <span>{name}</span>
            {!given.has(name) && <span className="text-[13px] text-warn">no entrant</span>}
          </label>
        ))}
      </span>
    </Field>
  );
}

// A Pooled ranking: how the rounds it pools combine, and the ranking of each group it takes.
// It is scored as those groups are, so there is no scoring to set here.
function PooledSettings({ n, set, onEdit }) {
  return (
    <>
      <Field label="Rounds combine by" tip="Its races are scored as the groups it pools.">
        <SelectInput label="Rounds combine by" value={n.combine} options={choices(COMBINES).filter(([key]) => key === "best" || key === "points")} onCommit={(combine) => set({ combine })} />
      </Field>
      {n.combine === "points" && (
        <Field label="Points" tip="For 1st, 2nd, 3rd and so on, in each race.">
          <PointsInput label="Points" value={n.points} onCommit={(points) => set({ points })} />
        </Field>
      )}
      <h4 className="mt-1 text-sm font-semibold">Rankings</h4>
      <ItemList
        n={n}
        list="rankings"
        addLabel="Add a ranking"
        onEdit={onEdit}
        columns={[{ label: "Ranking", width: "minmax(0,1fr)", input: (ranking, change) => <TextInput label="Ranking name" value={ranking.label} onCommit={(label) => change({ label })} /> }]}
      />
    </>
  );
}

// A standings node: how pilots knocked out at the same stage are placed, its tiers, and
// whether it is one of the event's results.
function StandingsSettings({ n, view, set, onEdit }) {
  const hint = n.rule !== "tie" && (n.tiers || []).some((tier) => tier.elim) ? "For tiers of pilots knocked out together. Pilots it can't split share a place unless a ranking is wired into Qualifying ranking" : "For tiers of pilots knocked out together";
  return (
    <>
      <Field label="Knockout places" hint={hint}>
        <SelectInput label="Knockout places" value={n.rule} options={choices(RULES)} onCommit={(rule) => set({ rule })} />
      </Field>
      <ItemList
        n={n}
        list="tiers"
        addLabel="Add a tier"
        onEdit={onEdit}
        columns={[
          { label: "Tier, top first", width: "minmax(0,1fr)", input: (tier, change) => <TextInput label="Tier name" value={tier.label} onCommit={(label) => change({ label })} /> },
          {
            label: "Knocked out together",
            width: "84px",
            input: (tier, change) => (
              <span className="flex justify-center">
                <CheckInput label="Knocked out together" value={tier.elim} onCommit={(elim) => change({ elim })} />
              </span>
            ),
          },
        ]}
      />
      <Field label="Event result" tip="Where pilots get their final places. An event can have several, such as one for each class. Every pilot has to reach one, once in each discipline they fly in.">
        <CheckInput label="Event result" value={(view.graph.results || []).includes(n.id)} onCommit={(isResult) => onEdit({ op: "setResult", node: n.id, isResult })} />
      </Field>
    </>
  );
}

// Combined points: the rankings it adds up, each with its own points scale.
function PointsSettings({ n, onEdit }) {
  return (
    <ItemList
      n={n}
      list="rankings"
      addLabel="Add a ranking"
      onEdit={onEdit}
      columns={[
        { label: "Ranking", width: "minmax(0,0.8fr)", input: (ranking, change) => <TextInput label="Ranking name" value={ranking.label} onCommit={(label) => change({ label })} /> },
        {
          label: "Points for 1st, 2nd, 3rd...",
          width: "minmax(0,1.2fr)",
          input: (ranking, change) => <PointsInput label="Points" value={ranking.points} onCommit={(points) => change({ points })} />,
        },
      ]}
    />
  );
}

// Team standings: how a team scores, and how many of its best pilots count.
function TeamSettings({ n, set }) {
  return (
    <>
      <Field label="Scored on">
        <SelectInput label="Scored on" value={n.scoring} options={choices(TEAM_SCORING)} onCommit={(scoring) => set({ scoring })} />
      </Field>
      <Field label="Pilots who count" tip="A team's best. Leave it blank to count every pilot.">
        <NumberInput label="Pilots who count" value={n.counting} max={99} blank="Every pilot" onCommit={(counting) => set({ counting })} />
      </Field>
      {n.scoring === "points" && (
        <Field label="Points" tip="For 1st, 2nd, 3rd and so on, in the ranking wired in.">
          <PointsInput label="Points" value={n.points} onCommit={(points) => set({ points })} />
        </Field>
      )}
    </>
  );
}

// The kinds of node with many settings, each in sections that fold.
const FOLDING = { rankingGroup: GroupSettings, draw: DrawSettings, nodeGroup: BracketSettings };

// The settings of the node selected on the canvas, as the server will take them. Each change
// is sent on its own and comes back as a new version; a refusal is the server's toast.
export default function NodeSettings({ n, view, onEdit }) {
  const set = (fields) => onEdit({ op: "updateNode", node: n.id, set: fields });
  if (n.type === "reroute") return null;
  const Folding = FOLDING[n.type];
  if (Folding) {
    return (
      <div className="flex flex-col gap-0.5">
        <Folding n={n} view={view} set={set} onEdit={onEdit} />
      </div>
    );
  }
  return (
    <Section title="Settings">
      <Field label="Name">
        <TextInput label="Name" value={n.title} onCommit={(title) => set({ title })} />
      </Field>
      {(n.type === "board" || n.type === "teamStandings") && (
        <Field label="Name for overlays" tip="The name an overlay uses to show this.">
          <TextInput label="Name for overlays" value={n.name} mono onCommit={(name) => set({ name })} />
        </Field>
      )}
      {n.type === "classFilter" && <ClassFilterSettings n={n} view={view} set={set} />}
      {n.type === "standings" && <StandingsSettings n={n} view={view} set={set} onEdit={onEdit} />}
      {n.type === "points" && <PointsSettings n={n} onEdit={onEdit} />}
      {n.type === "pooled" && <PooledSettings n={n} set={set} onEdit={onEdit} />}
      {n.type === "teamStandings" && <TeamSettings n={n} set={set} />}
    </Section>
  );
}
