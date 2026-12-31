import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { Lock } from "lucide-react";
import { SlotChip } from "./SlotChip";
import { Button, buttonClass } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import NodeSettings from "./NodeSettings";
import Ranked from "./Ranked";
import { nodeBadge, racedText, rulesText, seconds, teamRuleText } from "./words";

const TYPE_NAMES = {
  entrants: "Entrants",
  draw: "Draw",
  rankingGroup: "Ranking group",
  standings: "Standings",
  points: "Combined points",
  pooled: "Pooled ranking",
  teamStandings: "Team standings",
  classFilter: "Class filter",
  board: "Board",
  reroute: "Reroute",
  switch: "Switch",
  nodeGroup: "Bracket",
  groupInput: "Group input",
  groupOutput: "Group output",
};

// Places and names, top first: a standings tier, a board, or a group's ranking.
function PlaceList({ seats, pilotName }) {
  if (!seats.length) return <p className="text-sm text-muted-foreground">Nobody yet.</p>;
  return (
    <ol className="flex flex-col gap-0.5 text-sm">
      {seats.map((seat, i) => (
        <li key={seat.pilotId ?? `seat-${i}`} className="flex gap-2">
          <span className="w-8 shrink-0 text-right font-mono text-[13px] text-faint-foreground">{seat.place ?? seat.rank ?? i + 1}</span>
          {seat.pilotId ? (
            <span className={seat.state === "prov" ? "italic text-muted-foreground" : ""}>{pilotName(seat.pilotId)}</span>
          ) : (
            <span className="font-mono text-[13px] text-faint-foreground">{seat.label || "-"}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

// A ranking group's races (each opens in the race panel) and its ranking.
function GroupDetail({ n, v, slots, ranks, onSelectRace }) {
  return (
    <>
      {slots.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-sm font-semibold">Races</h3>
          <div className="flex flex-wrap gap-1">
            {slots.map((slot) => (
              <SlotChip key={slot.id} slot={slot} label={slot.name} onClick={() => onSelectRace(slot.id)} className="h-7 min-w-10 px-1.5" />
            ))}
          </div>
        </div>
      )}
      <RankingTable combine={n.combine} ranking={v.ranking} ranks={ranks} />
    </>
  );
}

// What a pilot is ranked on in a ranking whose rounds combine this way.
function figureIn(combine, r) {
  if (combine === "wins") return `${r.wins} won · ${r.positionSum}`;
  if (combine === "points") return `${r.points} pts`;
  if (combine === "position") return seconds(r.timeMs || null);
  return combine === "best" ? seconds(r.bestMs) : null;
}

// A ranking with each pilot's figure for how its rounds combine: a group's, or a Pooled ranking's. Under
// the name of each line-up when a group ranks them one after another.
function RankingTable({ combine, ranking, ranks }) {
  const { pilotName } = ranks;
  return (
    <Ranked ranks={ranks} figureOf={(pilotId) => figureIn(combine, ranking.find((r) => r.pilotId === pilotId))}>
      <div className="rounded-md bg-muted">
        <h3 className="px-3 py-1.5 text-sm font-semibold">Ranking</h3>
        {ranking?.length ? (
          <table className="w-full text-sm">
            <tbody>
              {/* The server sends the ranking in order, so a row's place is its number. */}
              {ranking.map((r, i) => (
                <Fragment key={r.pilotId}>
                  {r.lineup && r.lineup !== ranking[i - 1]?.lineup && (
                    <tr>
                      <th colSpan={3} scope="colgroup" className="px-3 pt-1.5 text-left text-[13px] font-semibold text-muted-foreground">
                        {r.lineup}
                      </th>
                    </tr>
                  )}
                  <tr>
                    <td className="w-8 py-0.5 pl-3 text-right font-mono text-[13px] text-faint-foreground">{i + 1}</td>
                    <td className="px-2 py-0.5">{pilotName(r.pilotId)}</td>
                    <td className="py-0.5 pr-3 text-right font-mono text-[13px] text-muted-foreground">
                      {figureIn(combine, r)}
                    </td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="px-3 py-2 text-sm text-muted-foreground">No results yet.</p>
        )}
      </div>
    </Ranked>
  );
}

const count = (n, thing) => `${n} ${thing}${n === 1 ? "" : "s"}`;

const POOLED_STATES = { none: "Not started", prov: "Provisional", final: "Final" };

// A Pooled ranking: how far its groups have got, which groups it pools, and the ranking.
function PooledDetail({ n, v, view, ranks }) {
  const sources = (v.sources || []).map((id) => view.graph.nodes[id]?.title || id);
  return (
    <>
      <p className="text-sm">
        {POOLED_STATES[v.status] || v.status} · {sources.length ? `the races of ${sources.join(" and ")}` : "no groups wired in yet"}
      </p>
      <RankingTable combine={n.combine} ranking={v.ranking} ranks={ranks} />
    </>
  );
}

// Combined points: each pilot's total, and their place in every ranking. A place shared with
// another pilot reads "=3".
function PointsDetail({ v, pilotName }) {
  if (!v.ranking?.length) return <p className="text-sm text-muted-foreground">No pilots yet.</p>;
  return (
    <div className="overflow-x-auto rounded-md bg-muted">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[13px] text-faint-foreground">
            <th className="w-10 py-1 pl-3 text-right font-normal">#</th>
            <th className="px-2 py-1 font-normal">Pilot</th>
            {v.inputs.map((input, i) => (
              <th key={`${input.label}-${i}`} className="px-1 py-1 text-right font-normal" title={input.label}>
                {i + 1}
              </th>
            ))}
            <th className="py-1 pr-3 text-right font-normal">Pts</th>
          </tr>
        </thead>
        <tbody>
          {v.ranking.map((r) => (
            <tr key={r.pilotId}>
              <td className="py-0.5 pl-3 text-right font-mono text-[13px] text-faint-foreground">{r.tied ? `=${r.place}` : r.place}</td>
              <td className={`px-2 py-0.5 ${r.state === "prov" ? "italic text-muted-foreground" : ""}`}>{pilotName(r.pilotId)}</td>
              {r.places.map((place, i) => (
                <td key={i} className="px-1 py-0.5 text-right font-mono text-[13px] text-muted-foreground">
                  {place ?? "-"}
                </td>
              ))}
              <td className="py-0.5 pr-3 text-right font-mono text-[13px]">{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-3 py-1 text-[13px] text-faint-foreground">
        Places in each ranking: {v.inputs.map((input, i) => `${i + 1} ${input.label}`).join(", ")}.
      </p>
    </div>
  );
}

// Team standings: each team's place and total, with its pilots' places; the ones that count
// are in full, the rest dimmed.
function TeamDetail({ n, v, view, pilotName }) {
  const teams = new Map((view.teams || []).map((t) => [t.teamId, t]));
  const rows = v.teams?.rows || [];
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {teamRuleText(n)}. Overlays will show this as <span className="font-mono text-link">{n.name}</span>.
        {v.teams?.unteamed ? ` ${v.teams.unteamed} pilot${v.teams.unteamed === 1 ? " has" : "s have"} no team.` : ""}
      </p>
      {rows.length ? (
        <ol className="flex flex-col gap-1.5 rounded-md bg-muted px-3 py-2 text-sm">
          {rows.map((row) => {
            const team = teams.get(row.teamId);
            return (
              <li key={row.teamId} className="flex gap-2">
                <span className="w-8 shrink-0 text-right font-mono text-[13px] text-faint-foreground">{row.tied ? `=${row.place}` : row.place}</span>
                <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: team?.color || "var(--faint-foreground)" }} />
                <span className="min-w-0 flex-1">
                  <span className={v.teams.status === "final" ? "font-semibold" : "font-semibold italic"}>{team?.name || `Team ${row.teamId}`}</span>
                  {!row.complete && <span className="text-[13px] text-warn"> · short</span>}
                  <span className="block text-[13px] text-muted-foreground">
                    {row.pilots.map((p, i) => (
                      <span key={p.pilotId} className={p.counts ? "" : "text-faint-foreground"}>
                        {i > 0 && ", "}
                        {pilotName(p.pilotId)} {p.place}
                      </span>
                    ))}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[13px]">{row.total}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">No teams yet.</p>
      )}
    </>
  );
}

// Ungroup, which says what it costs before it happens, since the only way back is restoring an
// earlier version.
function UngroupButton({ title, busy, onUngroup }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button disabled={busy} onClick={() => setAsking(true)}>
        Ungroup
      </Button>
    );
  }
  return (
    <div className="flex w-full flex-col gap-2 rounded-md bg-secondary/50 p-2.5">
      <p className="text-sm">
        This turns {title}'s races into ordinary nodes you can edit one by one. It stops showing on the bracket overlay, its shared settings go, and it
        can't be grouped again. Only restoring an earlier version from History brings it back.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button tone="danger" disabled={busy} onClick={onUngroup}>
          Ungroup it
        </Button>
        <Button onClick={() => setAsking(false)}>Keep the bracket</Button>
      </div>
    </div>
  );
}

// Why a node inside a bracket can't be edited, and the ways out: the bracket's settings, and
// while editing, ungrouping it.
function InsideBracket({ n, group, chart, editing, onBracketSettings, onUngroup, busy }) {
  return (
    <>
      {/* Not a bare "Locked": on this page that means a line-up whose pilots are fixed. */}
      <span className="inline-flex items-center gap-1.5 self-start rounded bg-warn/10 px-2 py-1 text-[13px] font-semibold text-warn">
        <Lock size={14} aria-hidden="true" />
        Locked by the bracket
      </span>
      <p className="text-sm">
        Built from the chart for {chart}.{" "}
        {n.type === "rankingGroup" ? "Race distance, judging, race control and the final are set on the bracket, for all its races." : "It changes only through the bracket's settings."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => onBracketSettings(group.id)}>Bracket settings</Button>
        {editing && <UngroupButton title={group.title} busy={busy} onUngroup={onUngroup} />}
      </div>
    </>
  );
}

// Who is entered, and the disciplines with no races yet, each to be started from a format of its own.
function EntrantsDetail({ view, v, pilotName, onStart, busy }) {
  const { pilotIds, disciplines } = view.entered;
  const unstarted = view.eventId !== null && disciplines.length > 1 ? disciplines.filter(({ key }) => (v.unstarted || []).includes(key)) : [];
  return (
    <>
      <p className="text-sm">{pilotIds.length ? `${pilotIds.length} ${pilotIds[0] < 0 ? "made-up pilots" : "entered"}: ${pilotIds.map(pilotName).join(", ")}.` : "Nobody is entered yet."}</p>
      {view.eventId !== null && (
        <Link to={`/events/${view.eventId}/entrants`} className={buttonClass({ className: "self-start" })}>
          Change who is entered
        </Link>
      )}
      {unstarted.map(({ key, name }) => (
        <div key={key} className="flex flex-col gap-2">
          <p className="text-sm">{name} has no races yet.</p>
          <Button className="self-start" disabled={busy} onClick={() => onStart(key)}>
            Start {name} from a format
          </Button>
        </div>
      ))}
    </>
  );
}

// A draw's line-ups in a few words, and the way to them on Preview, where pilots are moved. A bracket's own draw has
// none there to move.
function DrawDetail({ n, v, onShowLineups }) {
  const seated = n.lineups.reduce((sum, lu) => sum + v.outputs[lu.key].seats.filter((seat) => seat.pilotId).length, 0);
  const resting = v.outputs.rest.seats.filter((seat) => seat.pilotId).length;
  const parts = [`${count(seated, "pilot")} in ${count(n.lineups.length, "line-up")}`, resting && `${resting} not in one`, v.edits > 0 && `${v.edits} changed by hand`];
  return (
    <>
      <p className="text-sm">{parts.filter(Boolean).join(" · ")}</p>
      {v.feeds.length > 0 && (
        <Button className="self-start" onClick={() => onShowLineups(n.id)}>
          Show the line-ups on Preview
        </Button>
      )}
    </>
  );
}

// The side panel for a node clicked on the canvas. While
// the canvas is being edited, its settings come first and it can be removed from here too. A
// node inside a bracket changes only through the bracket, so it has neither, and says so.
export default function NodePanel({ nodeId, view, pilotName, onShowLineups, onSelectRace, editing, onEdit, onRemove, onDuplicate, onStart, onOpenGroup, onBracketSettings, onUngroup, busy }) {
  // The category whose places are shown, kept from one node to the next.
  const [category, setCategory] = useState("");
  const n = view.graph.nodes[nodeId];
  if (!n) return <p className="text-sm text-muted-foreground">That node is no longer in the format.</p>;
  const v = view.evaluation.nodes[nodeId] || {};
  const group = n.parent ? view.graph.nodes[n.parent] : null;
  const bracketNames = Object.fromEntries(view.brackets || []);
  const bracketName = bracketNames[n.bracket];
  const ranks = { nodeId, categories: view.categories, picked: category, onPick: setCategory, pilotName };
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Eyebrow>{TYPE_NAMES[n.type] || n.type}</Eyebrow>
        <h2 className="mt-1 font-cond text-xl font-semibold">{n.title || n.id}</h2>
      </div>
      {group && <InsideBracket n={n} group={group} chart={bracketNames[group.bracket]} editing={editing} onBracketSettings={onBracketSettings} onUngroup={onUngroup} busy={busy} />}
      {n.type === "nodeGroup" && (
        <>
          <p className="text-sm">
            {bracketName} · {racedText(n, v)}
          </p>
          <Button className="self-start" onClick={() => onOpenGroup(n.id)}>
            Open the bracket <kbd className="font-mono text-[13px] text-faint-foreground">Tab</kbd>
          </Button>
          {!editing && <p className="text-[13px] text-muted-foreground">Press Edit to change its settings or ungroup it.</p>}
        </>
      )}
      {n.type === "rankingGroup" && (
        <p className="text-sm">
          {nodeBadge(n, v)} · {racedText(n, v)}
        </p>
      )}
      {/* While editing, the folded settings say this. */}
      {n.type === "rankingGroup" && !(editing && !group) && <p className="text-sm text-muted-foreground">{rulesText(n)}</p>}
      {editing && !group && <NodeSettings key={n.id} n={n} view={view} onEdit={onEdit} />}
      {n.type === "entrants" && <EntrantsDetail view={view} v={v} pilotName={pilotName} onStart={onStart} busy={busy} />}
      {n.type === "draw" && <DrawDetail n={n} v={v} onShowLineups={onShowLineups} />}
      {n.type === "rankingGroup" && (
        <GroupDetail
          n={n}
          v={v}
          slots={view.evaluation.runningOrder.slots.filter((s) => s.group === n.id)}
          ranks={ranks}
          onSelectRace={onSelectRace}
        />
      )}
      {n.type === "standings" && (
        <Ranked ranks={ranks}>
          {(v.tiers || []).map((tier) => (
            <div key={tier.label}>
              <h3 className="mb-1 text-sm font-semibold">{tier.label}</h3>
              <PlaceList seats={tier.seats} pilotName={pilotName} />
            </div>
          ))}
        </Ranked>
      )}
      {n.type === "points" && (
        <Ranked ranks={ranks}>
          <PointsDetail v={v} pilotName={pilotName} />
        </Ranked>
      )}
      {n.type === "pooled" && <PooledDetail n={n} v={v} view={view} ranks={ranks} />}
      {n.type === "teamStandings" && <TeamDetail n={n} v={v} view={view} pilotName={pilotName} />}
      {n.type === "classFilter" && (
        <>
          {v.held > 0 && <p className="text-sm text-muted-foreground">{v.held} seats wait here until their pilots are known.</p>}
          <div>
            <h3 className="mb-1 text-sm font-semibold">{(n.classes || []).join(", ") || "No class picked"}</h3>
            <PlaceList seats={v.outputs?.match?.seats || []} pilotName={pilotName} />
          </div>
          <div>
            <h3 className="mb-1 text-sm font-semibold">Other classes</h3>
            <PlaceList seats={v.outputs?.rest?.seats || []} pilotName={pilotName} />
          </div>
        </>
      )}
      {n.type === "switch" && (
        <p className="text-sm text-muted-foreground">
          {{ yes: "Its race is needed, so it passes on that race's result.", no: "Its race isn't needed, so it passes on the other result." }[v.condition] ||
            "Waiting to know whether its race is needed."}
        </p>
      )}
      {n.type === "board" && (
        <>
          <p className="text-sm text-muted-foreground">
            Overlays show this as <span className="font-mono text-link">{n.name}</span>.
          </p>
          <Ranked ranks={ranks}>
            <PlaceList seats={v.board?.seats || []} pilotName={pilotName} />
          </Ranked>
        </>
      )}
      {editing && !group && (
        <div className="flex flex-wrap gap-2 pt-3">
          <Button tone="danger" disabled={busy} onClick={onRemove}>
            Remove {n.title || "node"}
          </Button>
          {/* A format has only the one Entrants node. */}
          {n.type !== "entrants" && (
            <Button disabled={busy} onClick={onDuplicate} title="Copy it, wired to what feeds it (Shift+D on the canvas)">
              Duplicate
            </Button>
          )}
          {n.type === "nodeGroup" && <UngroupButton title={n.title} busy={busy} onUngroup={onUngroup} />}
        </div>
      )}
    </div>
  );
}
