import { NumberInput, TextInput } from "./fields";
import ItemList from "./ItemList";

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
export default function LineupList({ n, counts, left, made, onEdit, withCode = false }) {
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
