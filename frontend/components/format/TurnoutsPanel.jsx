import { useCallback, useEffect, useRef, useState } from "react";
import { FlaskConical, Info } from "lucide-react";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { useToast } from "../Toast";
import { CHECK_LOOK } from "./ChecksPanel";
import { NumberInput } from "./fields";
import { api } from "@/lib/api";

function Finding({ icon: Icon, colour, node, onShowNode, children }) {
  const body = (
    <>
      <Icon size={16} className={`mt-0.5 shrink-0 ${colour}`} aria-hidden="true" />
      <span>{children}</span>
    </>
  );
  if (!node) return <li className="flex gap-2 text-sm">{body}</li>;
  return (
    <li>
      <button type="button" onClick={() => onShowNode(node)} title="Show it on the canvas" className="-mx-1.5 flex gap-2 rounded px-1.5 py-0.5 text-left text-sm hover:bg-secondary">
        {body}
      </button>
    </li>
  );
}

// What there is to look at under one heading: line-ups nobody flies in, then checks that fail.
function Findings({ heading, emptyLineups, checks, onShowNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-[13px] font-semibold text-muted-foreground">{heading}</h3>
      {!emptyLineups.length && !checks.length && <p className="text-sm">Nothing to look at.</p>}
      <ul className="flex flex-col gap-1">
        {emptyLineups.map(({ node, text }) => (
          <Finding key={node} icon={Info} colour="text-link" node={node} onShowNode={onShowNode}>
            {text}
          </Finding>
        ))}
        {checks.map(({ code, level, node, text, more }) => (
          <Finding key={`${code}|${text}`} {...CHECK_LOOK[level]} node={node} onShowNode={onShowNode}>
            {text}
            {more > 0 && ` And ${more} more like it.`}
          </Finding>
        ))}
      </ul>
    </section>
  );
}

const pilots = (n) => `${n} pilot${n === 1 ? "" : "s"}`;

// Each turnout's number of pilots, to change, and what it comes to. `columns` are the two, each `[which, label, turnout]`.
function Compared({ columns, onResize, onDry }) {
  const rowOf = (name, cell) => (
    <tr>
      <th scope="row" className="py-0.5 text-left font-normal text-muted-foreground">
        {name}
      </th>
      {columns.map(([which, , turnout]) => (
        <td key={which} className="pl-4 font-semibold tabular-nums">
          {cell(turnout)}
        </td>
      ))}
    </tr>
  );
  return (
    <table className="w-full table-fixed text-sm">
      <thead>
        <tr>
          <th scope="col" className="w-[116px] pb-1.5 text-left align-bottom font-normal text-muted-foreground">
            Pilots
          </th>
          {columns.map(([which, label, { field }]) => (
            <th key={which} scope="col" className="pb-1 pl-2 text-left font-normal">
              <span className="block pb-0.5 text-[13px] text-muted-foreground">{label}</span>
              <NumberInput label={`${label} turnout`} value={field} max={256} onCommit={(n) => onResize(which, n)} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rowOf("Races", ({ races, done }) => (done ? races : `${races} and more`))}
        {rowOf("Empty line-ups", ({ empty }) => empty || "None")}
        <tr>
          <td />
          {columns.map(([which, , { field }]) => (
            <td key={which} className="pl-2 pt-1">
              <Button size="sm" onClick={() => onDry(field)} aria-label={`Dry run with ${pilots(field)}`} title={`Step through it with ${pilots(field)}`}>
                <FlaskConical size={14} aria-hidden="true" />
                Dry run
              </Button>
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

// Tries the format whose API is at `base` with a smallest and a largest number of made-up pilots, side by side, again whenever
// its `version` changes. `sizes`, `{ smallest, largest }`, are the numbers to start with, empty for the server's usual ones;
// `onSizes` is told of others. `onDry(field)` plays a dry run of one.
export default function TurnoutsPanel({ base, version, sizes, onSizes, onDry, onShowNode }) {
  const toast = useToast();
  const [found, setFound] = useState(null);
  const latest = useRef(null);
  const wanted = useRef(sizes);
  // Resolves once it is answered, so that a number being changed stays in its box until then.
  const load = useCallback(
    async (asked) => {
      latest.current = asked;
      try {
        const answer = await api.get(`${base}/turnouts?${new URLSearchParams(asked)}`);
        if (latest.current !== asked) return;
        wanted.current = asked;
        setFound(answer);
      } catch (error) {
        if (latest.current === asked) toast(error.message, "error");
      }
    },
    [base, toast]
  );
  useEffect(() => {
    // A new object, as `load` tells one request from the next by it.
    load({ ...wanted.current });
    return () => {
      latest.current = null;
    };
  }, [load, version]);
  if (!found) return <p className="text-sm text-muted-foreground">Loading...</p>;

  const { smallest, largest, both, openRounds } = found;
  const columns = [
    ["smallest", "Smallest", smallest],
    ["largest", "Largest", largest],
  ];
  const resize = async (which, n) => {
    if (!n) return;
    const asked = { smallest: smallest.field, largest: largest.field, [which]: n };
    await load(asked);
    onSizes(wanted.current);
  };
  return (
    <div className="flex flex-col gap-3">
      <Eyebrow>Two turnouts</Eyebrow>
      <Compared columns={columns} onResize={resize} onDry={onDry} />
      {columns.map(([which, , { field, emptyLineups, checks }]) => (
        <Findings key={which} heading={`Only with ${pilots(field)}`} emptyLineups={emptyLineups} checks={checks} onShowNode={onShowNode} />
      ))}
      {both.emptyLineups.length + both.checks.length > 0 && <Findings heading="With both" {...both} onShowNode={onShowNode} />}
      <p className="text-[13px] text-muted-foreground">
        {openRounds && `Open rounds are taken to stop after ${openRounds}. `}These numbers are only for trying it out, and aren&apos;t saved.
      </p>
    </div>
  );
}
