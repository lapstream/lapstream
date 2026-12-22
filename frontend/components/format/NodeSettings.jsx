import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { ExperimentalTag } from "../ui/experimental-tag";
import { CheckInput, Field, NumberInput, SelectInput, TextInput } from "./fields";
import PilotPicker from "./PilotPicker";
import RaceRulesFields from "./RaceRulesFields";
import { COMBINES, FILL_HINTS, FILLS, FLYING_ORDERS, IN_SESSION, JUDGING_HINTS, JUDGING_MODES, LINEUP_COUNTS, LINEUP_RANKING_HINTS, LINEUP_RANKINGS, SEEDINGS, RANKING_MODES, RULES, TEAM_SCORING } from "./words";

const choices = (words) => Object.entries(words);

// A titled block of settings.
export function Section({ title, children }) {
  return (
    <section className="flex flex-col gap-2 rounded-md bg-muted p-2.5">
      {title && <h3 className="text-sm font-semibold">{title}</h3>}
      {children}
    </section>
  );
}

// A node's line-ups, outputs, tiers or rankings: one line per item with its fields, a button to remove
// it, and one to add another. `columns` are { label, width, input(item, change, index) }, where
// `change(patch)` sends the whole list with that item changed, as the server takes lists.
// `all`, when given, is a first line setting one field on every item at once: { label, field,
// column, input(value, commit) }, drawn under `column`, its value blank while the items differ.
// A column's `total` is drawn on that line too. `foot` is a last line, under the items: { label,
// column, value }. Without an `addLabel` the list is the server's to make, and nothing is added or
// removed here.
function ItemList({ n, list, columns, addLabel, all, foot, onEdit }) {
  const items = n[list];
  const grid = { gridTemplateColumns: columns.map((c) => c.width).concat(addLabel ? ["28px"] : []).join(" ") };
  const change = (i, patch) => onEdit({ op: "updateNode", node: n.id, set: { [list]: items.map((item, j) => (j === i ? { ...item, ...patch } : item)) } });
  const shared = all && items.every((item) => item[all.field] === items[0][all.field]) ? items[0][all.field] : null;
  const setAll = (value) => value != null && onEdit({ op: "updateNode", node: n.id, set: { [list]: items.map((item) => ({ ...item, [all.field]: value })) } });
  return (
    <div className="flex flex-col gap-1">
      <div className="grid gap-1 text-[13px] text-faint-foreground" style={grid}>
        {columns.map((c) => (
          <span key={c.label}>{c.label}</span>
        ))}
      </div>
      {all && (
        <div className="mb-1.5 grid items-center gap-1" style={grid}>
          {columns.map((c, ci) => (
            <span key={c.label} className="min-w-0">
              {ci === 0 && <span className="px-2 text-sm font-semibold">{all.label}</span>}
              {c.label === all.column && all.input(shared, setAll)}
              {c.total}
            </span>
          ))}
        </div>
      )}
      {items.map((item, i) => (
        <div key={item.key || `${list}-${i}`} className="grid items-center gap-1" style={grid}>
          {columns.map((c) => (
            <span key={c.label} className="min-w-0">
              {c.input(item, (patch) => change(i, patch), i)}
            </span>
          ))}
          {addLabel && (
            <button
              type="button"
              aria-label={`Remove ${item.label || item.key}`}
              title={items.length === 1 ? "It needs at least one" : `Remove ${item.label || item.key}`}
              disabled={items.length === 1}
              onClick={() => onEdit({ op: "removeItem", node: n.id, list, index: i })}
              className="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-destructive disabled:opacity-30"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
      {foot && (
        <div className="grid items-center gap-1 text-sm text-muted-foreground" style={grid}>
          {columns.map((c, ci) => (
            <span key={c.label} className="min-w-0">
              {ci === 0 && <span className="px-2">{foot.label}</span>}
              {c.label === foot.column && foot.value}
            </span>
          ))}
        </div>
      )}
      {addLabel && (
        <button
          type="button"
          onClick={() => onEdit({ op: "addItem", node: n.id, list })}
          className="inline-flex items-center gap-1 self-start rounded px-1 py-0.5 text-sm text-link hover:underline"
        >
          <Plus size={14} aria-hidden="true" />
          {addLabel}
        </button>
      )}
    </div>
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

// Points typed as "10, 7, 5": anything that isn't a number goes to the server as it is, and
// the server's refusal says what is wrong.
const pointsFrom = (text) =>
  text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((p) => (Number.isFinite(Number(p)) ? Number(p) : p));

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

// Seats for every line-up at once; blank while they differ.
const ALL_SEATS = {
  label: "All line-ups",
  field: "seats",
  column: "Seats",
  input: (value, commit) => <NumberInput label="Seats for every line-up" value={value} max={64} blank="Mixed" onCommit={commit} />,
};

// How many pilots a line-up has: in amber when that is too many for its `seats`, and faint when it is
// none. A dash while the server can't say yet (`count` null).
function PilotCount({ count, seats }) {
  const tone = seats != null && count > seats ? "text-warn" : count === 0 ? "text-faint-foreground" : "";
  return (
    <span className={`block px-1 text-right font-mono text-sm ${tone}`} title={count == null ? "Not known until their classes can be split" : undefined}>
      {count ?? "–"}
    </span>
  );
}

// A node's line-ups, with seats for all of them at once and how many pilots each has: `counts`, in
// the line-ups' order, and `left`, a draw's pilots with no seat. A group's also have a code, which
// names its races. `made` is whether a draw makes them, so they aren't added or removed by hand.
function LineupList({ n, counts, left, made, onEdit, withCode = false }) {
  const seated = counts.includes(null) ? null : counts.reduce((sum, count) => sum + count, 0);
  const columns = [
    { label: "Line-up", width: "minmax(0,1fr)", input: (lu, change) => <TextInput label="Line-up name" value={lu.label} onCommit={(label) => change({ label })} /> },
    ...(withCode ? [{ label: "Short name", width: "72px", input: (lu, change) => <TextInput label="Line-up short name" value={lu.code} mono onCommit={(code) => change({ code })} /> }] : []),
    { label: "Seats", width: withCode ? "56px" : "64px", input: (lu, change) => <NumberInput label="Seats" value={lu.seats} max={64} onCommit={(seats) => change({ seats })} /> },
    { label: "Pilots", width: "44px", input: (lu, change, i) => <PilotCount count={counts[i]} seats={lu.seats} />, total: <PilotCount count={seated} /> },
  ];
  const foot = left === undefined ? null : { label: "Not in a line-up", column: "Pilots", value: <PilotCount count={left} /> };
  return <ItemList n={n} list="lineups" addLabel={made ? null : "Add a line-up"} all={ALL_SEATS} foot={foot} onEdit={onEdit} columns={columns} />;
}

// Whether a draw's line-ups are a list or made for everyone who arrives, and how they fill. A
// bracket's pattern needs a set number of races, so it has neither; filling is for the two
// seedings that can do either.
function DrawChoices({ n, drawView, set }) {
  const fill = n.fill || (n.seeding === "random" ? "even" : "top");
  let hint = null;
  if (n.enoughForAll) hint = drawView.lineupsStay ? "This stays as it is now that one is locked or has flown. To change it, choose A list you make" : "As many as it takes to seat every pilot who arrives";
  return (
    <>
      {n.seeding !== "bracket" && (
        <Field label="Line-ups" hint={hint}>
          <SelectInput label="Line-ups" value={n.enoughForAll ? "everyone" : "list"} options={choices(LINEUP_COUNTS)} onCommit={(value) => set({ enoughForAll: value === "everyone" })} />
        </Field>
      )}
      {(n.seeding === "inorder" || n.seeding === "random") && (
        <Field label="Fill" hint={FILL_HINTS[fill]}>
          <SelectInput label="Fill" value={fill} options={choices(FILLS)} onCommit={(value) => set({ fill: value })} />
        </Field>
      )}
    </>
  );
}

// What follows a draw's line-ups, as the server says (`fills`, `feeds`): the group it fills heat for
// heat, or the line-ups it seats.
function DrawLeads({ view, drawView }) {
  const filled = drawView.fills && view.graph.nodes[drawView.fills];
  let text = null;
  if (filled && drawView.madeBy) text = `${filled.title} always has the same line-ups as this draw.`;
  else if (filled) text = `${filled.title} follows these line-ups: adding, removing or resizing one here does the same there.`;
  else if (drawView.madeBy) text = "New line-ups aren't wired to anything. To have a ranking group gain them too, wire each line-up here to the same one in the group.";
  else if (drawView.feeds?.length > 0) text = "Seats carry on to the line-ups these fill.";
  return text && <p className="text-[13px] text-faint-foreground">{text}</p>;
}

// A draw: how it deals, and its line-ups.
function GeneratorSettings({ n, view, set, onEdit }) {
  const drawView = view.evaluation.nodes[n.id] || {};
  const counts = drawView.pilotCounts || {};
  return (
    <>
      <Field label="Seeding">
        {/* Seeding by number is a built bracket's, set up from its chart. */}
        <SelectInput label="Seeding" value={n.seeding} options={choices(SEEDINGS).filter(([key]) => key !== "seeds")} onCommit={(seeding) => set({ seeding })} />
      </Field>
      <DrawChoices n={n} drawView={drawView} set={set} />
      <LineupList n={n} counts={n.lineups.map((lu) => counts[lu.key] ?? null)} left={counts.rest ?? null} made={Boolean(drawView.madeBy)} onEdit={onEdit} />
      <DrawLeads view={view} drawView={drawView} />
    </>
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
          <TextInput label="Points" value={(n.points || []).join(", ")} mono onCommit={(text) => set({ points: pointsFrom(text) })} />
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

// How a group's races are judged. A bracket's races take the bracket's, so it is set there.
function JudgingField({ n, set }) {
  return (
    <Field
      label={
        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
          Judging <ExperimentalTag />
        </span>
      }
      hint={JUDGING_HINTS[n.judging || ""]}
    >
      <SelectInput label="Judging" value={n.judging || ""} options={choices(JUDGING_MODES)} onCommit={(judging) => set({ judging: judging || null })} />
    </Field>
  );
}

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
function GroupSettings({ n, view, set, onEdit }) {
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
          <TextInput label="Points" value={(n.points || []).join(", ")} mono onCommit={(text) => set({ points: pointsFrom(text) })} />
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
          input: (ranking, change) => <TextInput label="Points" value={(ranking.points || []).join(", ")} mono onCommit={(text) => change({ points: pointsFrom(text) })} />,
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
          <TextInput label="Points" value={(n.points || []).join(", ")} mono onCommit={(text) => set({ points: pointsFrom(text) })} />
        </Field>
      )}
    </>
  );
}

// A bracket: what it is built from. Changing any of it rebuilds the races inside, a new
// bracket brings its rule book's final and knockout places with it, and turning double
// elimination off brings FAI's small final (the server's defaults, edits.js).
function NodeGroupSettings({ n, view, set }) {
  const headsUp = String(n.bracket).startsWith("headsUp");
  const ironmanOffered = (view.ironmanBrackets || []).includes(n.bracket);
  const singleOffered = (view.singleBrackets || []).includes(n.bracket);
  return (
    <>
      <Field label="Bracket">
        <SelectInput label="Bracket" value={n.bracket} options={view.brackets || []} onCommit={(bracket) => set({ bracket })} />
      </Field>
      {singleOffered && (
        <Field label="Double elimination" hint={n.doubleElimination ? "A losers' side for those who miss out" : "Miss out once and you are out"}>
          <CheckInput label="Double elimination" value={n.doubleElimination} onCommit={(doubleElimination) => set({ doubleElimination })} />
        </Field>
      )}
      {!n.doubleElimination && (
        <Field label="Small final" hint="Those out in the semi-finals race for the places below the final">
          <CheckInput label="Small final" value={n.smallFinal} onCommit={(smallFinal) => set({ smallFinal })} />
        </Field>
      )}
      <Field label="Race distance" hint="Laps, in every race of the bracket">
        <NumberInput label="Race distance" value={n.raceDistance} max={99} onCommit={(raceDistance) => set({ raceDistance })} />
      </Field>
      <JudgingField n={n} set={set} />
      <Field label="Final" hint={n.final === "untilWon" ? "The rest place on their summed positions, then the last race" : null}>
        <SelectInput
          label="Final"
          value={n.final}
          options={[
            ["single", "One race"],
            ["untilWon", "First to two wins"],
          ]}
          onCommit={(final) => set(final === "untilWon" ? { final, reset: false } : { final, ironman: false })}
        />
      </Field>
      {ironmanOffered && n.final === "untilWon" && (
        <Field label="Ironman" hint="The top qualifier, unbeaten in the bracket, wins by winning the first final race">
          <CheckInput label="Ironman" value={n.ironman} onCommit={(ironman) => set({ ironman })} />
        </Field>
      )}
      {headsUp && n.doubleElimination && n.final === "single" && (
        <Field label="Grand-final reset" hint="Run it again if the losers'-side pilot wins">
          <CheckInput label="Grand-final reset" value={n.reset} onCommit={(reset) => set({ reset })} />
        </Field>
      )}
      <Field label="Knockout places">
        <SelectInput label="Knockout places" value={n.rule} options={choices(RULES)} onCommit={(rule) => set({ rule })} />
      </Field>
      <RaceRulesFields n={n} set={set} />
    </>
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
      {n.type === "draw" && <GeneratorSettings n={n} view={view} set={set} onEdit={onEdit} />}
      {n.type === "rankingGroup" && <GroupSettings n={n} view={view} set={set} onEdit={onEdit} />}
      {n.type === "standings" && <StandingsSettings n={n} view={view} set={set} onEdit={onEdit} />}
      {n.type === "points" && <PointsSettings n={n} onEdit={onEdit} />}
      {n.type === "pooled" && <PooledSettings n={n} set={set} onEdit={onEdit} />}
      {n.type === "teamStandings" && <TeamSettings n={n} set={set} />}
      {n.type === "nodeGroup" && <NodeGroupSettings n={n} view={view} set={set} />}
      {IN_SESSION.has(n.type) && <SessionField n={n} view={view} onEdit={onEdit} />}
    </Section>
  );
}
