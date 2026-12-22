import { useState } from "react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import BracketSettings from "./BracketSettings";
import DrawSettings from "./DrawSettings";
import { CheckInput, Field, NumberInput, PointsInput, SelectInput, TextInput } from "./fields";
import GroupSettings from "./GroupSettings";
import ItemList from "./ItemList";
import PilotPicker from "./PilotPicker";
import Section from "./Section";
import { choices, COMBINES, IN_SESSION, RULES, TEAM_SCORING } from "./words";

// Who is racing. Pilots are ticked in a picker and saved together, so entering a field of 30
// is one version, not 30. Pilots already entered keep their order; new ones join at the end.
function EntrantsSettings({ n, pilots, onEdit }) {
  const [draft, setDraft] = useState(null);
  const names = new Map(pilots.map((p) => [p.id, p.nickname || p.name]));
  if (!draft) {
    return (
      <>
        <p className="text-sm">{n.pilots.length} pilots entered.</p>
        <Button className="self-start" onClick={() => setDraft(new Set(n.pilots))}>
          Change entrants
        </Button>
      </>
    );
  }
  const save = async () => {
    const kept = n.pilots.filter((id) => draft.has(id));
    const added = [...draft].filter((id) => !n.pilots.includes(id)).sort((a, b) => String(names.get(a)).localeCompare(String(names.get(b))));
    if (await onEdit({ op: "updateNode", node: n.id, set: { pilots: kept.concat(added) } })) setDraft(null);
  };
  return (
    <>
      <PilotPicker pilots={pilots} selected={draft} onChange={setDraft} height="max-h-80" />
      <div className="flex gap-2">
        <Button tone="primary" onClick={save}>
          Save {draft.size} entrants
        </Button>
        <Button onClick={() => setDraft(null)}>Cancel</Button>
      </div>
    </>
  );
}

// Each entrant's class at this event, typed beside their name and saved together, so classing a
// field of 30 is one version. A blank class is none. Classes already used are offered as the
// box is typed in.
function ClassesSettings({ n, view, pilotName, onEdit }) {
  const [draft, setDraft] = useState(null);
  const counts = view.evaluation.nodes[n.id]?.classCounts || {};
  const listId = `classes-${n.id}`;
  if (!draft) {
    const summary = Object.entries(counts).map(([name, count]) => `${name} ${count}`).join(" · ");
    return (
      <>
        <p className="text-sm">{summary ? `Classes: ${summary}.` : "No pilot has a class."}</p>
        <Button className="self-start" onClick={() => setDraft({ ...(n.classes || {}) })}>
          Change classes
        </Button>
      </>
    );
  }
  const used = [...new Set(Object.values(draft).map((c) => c.trim()).filter(Boolean))].sort();
  const save = async () => {
    const classes = Object.fromEntries(
      Object.entries(draft)
        .map(([p, c]) => [p, c.trim()])
        .filter(([, c]) => c)
    );
    if (await onEdit({ op: "updateNode", node: n.id, set: { classes } })) setDraft(null);
  };
  return (
    <>
      <datalist id={listId}>
        {used.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <div className="flex max-h-80 flex-col gap-1 overflow-y-auto pr-1">
        {(n.pilots || []).map((id) => (
          <label key={id} className="grid grid-cols-[minmax(0,1fr)_120px] items-center gap-2 text-sm">
            <span className="truncate">{pilotName(id)}</span>
            <input
              list={listId}
              value={draft[id] || ""}
              placeholder="No class"
              onChange={(e) => setDraft({ ...draft, [id]: e.target.value })}
              className={inputClass}
              aria-label={`Class of ${pilotName(id)}`}
            />
          </label>
        ))}
      </div>
      <div className="flex gap-2">
        <Button tone="primary" onClick={save}>
          Save classes
        </Button>
        <Button onClick={() => setDraft(null)}>Cancel</Button>
      </div>
    </>
  );
}

// A class filter: the ticked classes leave by one output, and every other pilot by the other. The
// classes on offer are the ones given to entrants.
function ClassFilterSettings({ n, view, set }) {
  const given = new Set();
  Object.values(view.evaluation.nodes).forEach((v) => Object.keys(v.classCounts || {}).forEach((c) => given.add(c)));
  const options = [...new Set([...given, ...(n.classes || [])])].sort();
  if (!options.length) return <p className="text-sm text-muted-foreground">No pilot has a class yet: give them one on the Entrants node.</p>;
  const toggle = (name, on) => set({ classes: on ? [...(n.classes || []), name] : (n.classes || []).filter((c) => c !== name) });
  return (
    <Field label="Classes" hint="Ticked classes leave by their own output; everyone else leaves by Other classes">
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
      <Field label="Rounds combine by" hint="Scored as the groups it pools">
        <SelectInput label="Rounds combine by" value={n.combine} options={choices(COMBINES).filter(([key]) => key === "best" || key === "points")} onCommit={(combine) => set({ combine })} />
      </Field>
      {n.combine === "points" && (
        <Field label="Points" hint="For 1st, 2nd, 3rd... in each race">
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
// whether it is the event result.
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
      {view.graph.sink === n.id ? (
        <p className="text-sm text-muted-foreground">This is the event result.</p>
      ) : (
        <Button className="self-start" onClick={() => onEdit({ op: "setResult", node: n.id })}>
          Make this the event result
        </Button>
      )}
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
      <Field label="Pilots who count" hint="A team's best; blank counts every pilot">
        <NumberInput label="Pilots who count" value={n.counting} max={99} blank="Every pilot" onCommit={(counting) => set({ counting })} />
      </Field>
      {n.scoring === "points" && (
        <Field label="Points" hint="For 1st, 2nd, 3rd... in the ranking wired in">
          <PointsInput label="Points" value={n.points} onCommit={(points) => set({ points })} />
        </Field>
      )}
    </>
  );
}

// Which session runs a node, picked from the format's sessions. A node group's session is the one
// its races are in.
function SessionField({ n, view, onEdit }) {
  const frames = (view.graph.frames || []).filter((f) => f.sessionId != null);
  const own = n.type === "nodeGroup" ? Object.values(view.graph.nodes).filter((m) => m.parent === n.id).map((m) => m.id) : [n.id];
  const current = frames.find((f) => (f.nodes || []).some((id) => own.includes(id)));
  const nameOf = (f) => view.sessions.find((s) => s.frame === f.id)?.name || f.id;
  return (
    <Field label="Session" hint={n.type === "draw" ? "Only draws the session's box around it on the canvas" : "The session that runs its races"}>
      <SelectInput
        label="Session"
        value={current ? current.id : ""}
        options={[["", "None"], ...frames.map((f) => [f.id, nameOf(f)])]}
        onCommit={(session) => onEdit({ op: "setSession", node: n.id, session: session || null })}
      />
    </Field>
  );
}

// The settings of the node selected on the canvas, as the server will take them. Each change
// is sent on its own and comes back as a new version; a refusal is the server's toast.
export default function NodeSettings({ n, view, pilots, pilotName, onEdit }) {
  const set = (fields) => onEdit({ op: "updateNode", node: n.id, set: fields });
  if (n.type === "reroute") return null;
  return (
    <Section title="Settings">
      <Field label="Name">
        <TextInput label="Name" value={n.title} onCommit={(title) => set({ title })} />
      </Field>
      {(n.type === "board" || n.type === "teamStandings") && (
        <Field label="Name for overlays" hint="The name an overlay uses to show this">
          <TextInput label="Name for overlays" value={n.name} mono onCommit={(name) => set({ name })} />
        </Field>
      )}
      {n.type === "entrants" && <EntrantsSettings n={n} pilots={pilots} onEdit={onEdit} />}
      {n.type === "entrants" && <ClassesSettings n={n} view={view} pilotName={pilotName} onEdit={onEdit} />}
      {n.type === "classFilter" && <ClassFilterSettings n={n} view={view} set={set} />}
      {n.type === "draw" && <DrawSettings n={n} view={view} set={set} onEdit={onEdit} />}
      {n.type === "rankingGroup" && <GroupSettings n={n} view={view} set={set} onEdit={onEdit} />}
      {n.type === "standings" && <StandingsSettings n={n} view={view} set={set} onEdit={onEdit} />}
      {n.type === "points" && <PointsSettings n={n} onEdit={onEdit} />}
      {n.type === "pooled" && <PooledSettings n={n} set={set} onEdit={onEdit} />}
      {n.type === "teamStandings" && <TeamSettings n={n} set={set} />}
      {n.type === "nodeGroup" && <BracketSettings n={n} view={view} set={set} />}
      {IN_SESSION.has(n.type) && <SessionField n={n} view={view} onEdit={onEdit} />}
    </Section>
  );
}
