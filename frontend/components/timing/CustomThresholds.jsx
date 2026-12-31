import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { useToast } from "../Toast";
import { Button } from "../ui/button";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";

const PATH = "/api/custom-thresholds";
const NOTICE = "mt-2.5 rounded-md bg-warn/12 px-3 py-2 text-[13px] leading-normal";
const inWords = (names) => new Intl.ListFormat("en-GB").format(names);
const ofDefault = (percent) => `${Math.abs(percent)}% ${percent < 0 ? "below" : "above"} default`;

// A pilot whose threshold is their own: ticked while it is used, how far it is from the default, and its bin.
function Row({ pilot, change }) {
  const { pilotId, name, percent, on } = pilot;
  const remove = `Remove ${name}'s custom threshold`;
  return (
    <li className="flex items-center gap-2 py-1.5">
      <label className="flex min-w-0 flex-1 items-center gap-2">
        <input
          type="checkbox"
          aria-label={`Use ${name}'s custom threshold`}
          className="h-4 w-4 shrink-0 accent-primary"
          checked={on}
          onChange={() => change(() => api.patch(`${PATH}/${pilotId}`, { on: !on }), on ? `${name} is back on the default threshold.` : `${name} is back on their custom threshold.`)}
        />
        <strong className={cn("min-w-0 font-semibold break-words", !on && "text-muted-foreground")}>{name}</strong>
      </label>
      <span className="shrink-0 text-[13px] text-muted-foreground">{on ? ofDefault(percent) : "Off"}</span>
      <Button size="icon" tone="danger" aria-label={remove} title={remove} onClick={() => change(() => api.del(`${PATH}/${pilotId}`), `${name} no longer has a custom threshold.`)}>
        <Trash2 size={14} aria-hidden="true" />
      </Button>
    </li>
  );
}

// The pilots with a custom threshold in the event's profile (docs/design/timing-page.md, "Custom thresholds"), to turn off or
// remove, and what the server has to say of them all. They are made on the Race control page.
export default function CustomThresholds() {
  const toast = useToast();
  const [list, setList] = useState(null);
  useEffect(() => {
    api
      .get(PATH)
      .then(setList)
      .catch((err) => toast(err.message, "error"));
  }, [toast]);
  if (!list) return null;

  const change = async (request, said) => {
    try {
      setList(await request());
      toast(said, "success");
    } catch (err) {
      toast(err.message, "error");
    }
  };
  const { pilots, alike, approximateOn } = list;
  return (
    <div className="text-sm">
      <p className="text-[13px] leading-normal text-faint-foreground">
        {pilots.length
          ? "These pilots have a threshold of their own, on every timer."
          : "None yet. If a pilot is hard to detect, change their threshold on the Race control page, and it will be kept here."}
      </p>
      {pilots.length > 0 && (
        <ul className="mt-1.5 divide-y divide-secondary">
          {pilots.map((pilot) => (
            <Row key={pilot.pilotId} pilot={pilot} change={change} />
          ))}
        </ul>
      )}
      {alike && (
        <p className={NOTICE}>
          These are all much the same, so the default threshold is probably too {alike === "below" ? "high" : "low"} for this venue. Try {alike === "below" ? "lowering" : "raising"} it on each timer, then remove
          these.
        </p>
      )}
      {approximateOn.length > 0 && <p className={NOTICE}>The backgrounds haven&apos;t been measured on {inWords(approximateOn)}, so these are less exact there. Switch off every drone and measure them.</p>}
    </div>
  );
}
