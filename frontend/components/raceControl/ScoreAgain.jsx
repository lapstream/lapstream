import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { moveText, pilotText, rulesChangeText, sameText } from "@/lib/scoringAgain";
import { useToast } from "../Toast";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";

// Scoring flown races again (docs/design/scoring-again.md): after a save that changes the rules of
// races already flown, or from one of them left as it was (RaceDiffers.jsx), a dialog of those that
// would come out differently, to score again or leave.

const AFTER_A_SAVE = "The new setting is saved for the races still to run. These have already been flown, and would come out differently with it.";

// One race: its tick box, the rules it was scored by against its group's now, and what changes for
// each pilot.
function RaceRow({ race, rules, names, chosen, onToggle }) {
  return (
    <li className="flex flex-col gap-1 rounded-md bg-secondary/50 px-2.5 py-2">
      <label className="flex flex-wrap items-center gap-x-2 text-sm">
        <input type="checkbox" checked={chosen} onChange={onToggle} className="h-4 w-4 accent-primary" />
        <span className="font-semibold">{race.name}</span>
        <span className="text-[13px] text-muted-foreground">{rulesChangeText(race.rules, rules)}</span>
      </label>
      <ul className="flex flex-wrap gap-x-4 gap-y-0.5 pl-6 text-[13px]">
        {race.pilots.map((pilot) => (
          <li key={pilot.pilotId}>
            <span className="font-medium">{names[pilot.pilotId]}</span> <span className="text-muted-foreground">{pilotText(pilot)}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

// A group's races that would change, and the places that move in it with those ticked.
function GroupRaces({ group, races, names, chosen, onToggle }) {
  return (
    <section aria-label={group.title} className="flex flex-col gap-2">
      <h3 className="font-cond text-lg font-semibold">{group.title}</h3>
      <ul className="flex flex-col gap-1.5">
        {races.map((race) => (
          <RaceRow key={race.heatId} race={race} rules={group.rules} names={names} chosen={chosen.has(race.heatId)} onToggle={() => onToggle(race.heatId)} />
        ))}
      </ul>
      {group.moves.length > 0 && (
        <p className="text-[13px]">
          <span className="text-muted-foreground">Places in {group.title}: </span>
          {group.moves.map((move, idx) => (
            <span key={move.pilotId}>
              {idx > 0 && ", "}
              <span className="font-medium">{names[move.pilotId]}</span> {moveText(move)}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

// The dialog on `found`, the server's answer for `groups`. The places that move are worked out
// again by the server as races are ticked. `why` is the line under its title, and `onClose(scored)` closes it, with how many were scored.
function ScoreAgainDialog({ base, groups, found, why, onClose }) {
  const [chosen, setChosen] = useState(() => new Set(found.races.map((race) => race.heatId)));
  const [shown, setShown] = useState(found.groups);
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);
  const ticked = [...chosen].join(",");
  useEffect(() => {
    let current = true;
    if (chosen.size === found.races.length) setShown(found.groups);
    else
      api.get(`${base}?groups=${groups.join(",")}&races=${ticked}`).then(
        (next) => current && setShown(next.groups),
        (error) => current && setProblem(error.message)
      );
    return () => {
      current = false;
    };
  }, [ticked]);
  const toggle = (heatId) =>
    setChosen((was) => {
      const next = new Set(was);
      if (!next.delete(heatId)) next.add(heatId);
      return next;
    });
  const score = async () => {
    setSaving(true);
    try {
      onClose((await api.post(base, { races: [...chosen] })).scored);
    } catch (error) {
      setProblem(error.message);
      setSaving(false);
    }
  };
  const footer = (
    <>
      {problem && <p className="min-w-0 flex-1 self-center text-[13px] text-warn">{problem}</p>}
      <Button disabled={saving} onClick={() => onClose(0)}>
        Leave them as they are
      </Button>
      <Button tone="primary" disabled={saving || !chosen.size} onClick={score}>
        Score these again
      </Button>
    </>
  );
  return (
    <Dialog
      title="Races already flown"
      subtitle={why}
      onClose={() => onClose(0)}
      footer={footer}
      className="max-w-2xl"
    >
      <div className="flex flex-col gap-4">
        {shown.map((group) => (
          <GroupRaces key={group.id} group={group} races={found.races.filter((race) => race.group === group.id)} names={found.names} chosen={chosen} onToggle={toggle} />
        ))}
        {found.same > 0 && <p className="text-[13px] text-muted-foreground">{sameText(found.same)}</p>}
        <p className="text-[13px] text-muted-foreground">Laps you corrected by hand stay as you left them. You can undo this on each race, on the Race control page.</p>
      </div>
    </Dialog>
  );
}

// `ask(groups)`, for the groups a save answers as `rulesChanged`, and `dialog`, to render: open
// only when one of their flown races would come out differently, which `ask` answers (null if it
// couldn't tell). `why` is the line under its title, and `onScored` is called once any are scored
// again.
export default function useScoreAgain(eventId, { why = AFTER_A_SAVE, onScored = () => {} } = {}) {
  const toast = useToast();
  const [asking, setAsking] = useState(null);
  const base = `/api/events/${eventId}/scoring-again`;
  const ask = async (groups) => {
    if (!groups?.length) return false;
    try {
      const found = await api.get(`${base}?groups=${groups.join(",")}`);
      setAsking(found.races.length ? { groups, found } : null);
      return found.races.length > 0;
    } catch (error) {
      toast(`Couldn't check the races already flown: ${error.message}`, "error");
      return null;
    }
  };
  const close = (scored) => {
    setAsking(null);
    if (!scored) return;
    toast(`Scored ${scored} race${scored === 1 ? "" : "s"} again`, "success");
    onScored();
  };
  const dialog = asking && <ScoreAgainDialog key={asking.groups.join()} base={base} groups={asking.groups} found={asking.found} why={why} onClose={close} />;
  return { ask, dialog };
}
