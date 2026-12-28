import { inputClass } from "../ui/input";
import { gateOf } from "./lightGates";
import { LEADER_WORDS } from "./words";

// "When a pilot leads": what the lights on the course do then. `editing` is useLook's, `list` the club's lights and
// `gates` the course's.
export default function LeaderSection({ editing: { look, change }, list, gates }) {
  const unmatched = look.leader === "round" && list?.some(({ place }) => place === "course") && !list.some((light) => gateOf(gates, light));
  return (
    <div className="grid gap-2.5 p-3 text-sm">
      <label className="grid gap-1">
        <span className="text-muted-foreground">What turns the colour of the leader&apos;s video channel</span>
        <select className={inputClass} value={look.leader} onChange={(e) => change({ ...look, leader: e.target.value })}>
          {Object.entries(LEADER_WORDS).map(([way, { name }]) => (
            <option key={way} value={way}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <p className="text-muted-foreground">{LEADER_WORDS[look.leader].does}</p>
      {unmatched && <p className="rounded-md bg-muted px-3 py-2">None of your lights is matched to a gate at this event yet, so they will keep to Racing. You can match them under Your lights.</p>}
      {look.leader !== "off" && <p className="text-muted-foreground">Before anyone has passed a timer, and in time trials, where nobody leads, the lights do what you chose for Racing.</p>}
    </div>
  );
}
