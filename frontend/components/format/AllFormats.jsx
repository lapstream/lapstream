import { useMemo } from "react";
import { isAt } from "@/lib/findByEvent";
import useLooking from "../../hooks/useLooking";
import ChosenPanel from "../ChosenPanel";
import FindPage, { FindBox } from "../FindPage";
import { Button } from "../ui/button";
import ChosenFormat from "./ChosenFormat";
import FormatRows from "./FormatRows";
import { ImportButton, ImportedFile } from "./ImportFile";
import { MAX_PILOTS, PilotsBox, pilotsIn } from "./RaceCounts";
import { findFormats, keyOf } from "./findFormats";
import useFormats from "./useFormats";
import useRaceCounts from "./useRaceCounts";

const LOOKING = { find: "", format: "", pilots: "" };
// How many pilots to count races for while nobody is entered.
const USUAL_PILOTS = 24;
const NONE = [];

// The format chosen: the one clicked, while the search still finds it, or else the event's own where it isn't choosing
// one, or the first.
const chosenOf = (found, { format, find }, eventId) =>
  found.find((item) => keyOf(item) === format) ?? (find ? null : found.find((item) => isAt(item, eventId))) ?? found[0];

// Whether a format is still to be chosen for the event, or for its `discipline`, and whether the event has raced with
// the one it has.
function stageOf(formats, event, discipline) {
  const at = formats.flatMap(({ events }) => events).find(({ id }) => id === event?.id);
  return { isChoosing: Boolean(event) && (Boolean(discipline) || !at), hasRaced: !discipline && Boolean(at?.lastRaceAt) };
}

function titleFor(event, discipline, isChoosing) {
  if (!isChoosing) return "All formats";
  return `Choose a format for ${discipline?.name ?? event.name}`;
}

// Every format there is, to find one, look at it, and use it at `event`, which is null when there are no events
// (docs/design/format-graph.md, "All formats"). For an event with no format, it is where to choose one, and with a
// `discipline`, `{ key, name }`, where to choose the one its races start from. `entered` is how many will fly it.
export default function AllFormats({ event, discipline, entered, toast }) {
  const list = useFormats(toast);
  const { formats, file } = list;
  const [looking, look] = useLooking(LOOKING);
  const eventId = event?.id ?? null;
  const isForOne = Boolean(discipline);
  const groups = useMemo(() => findFormats(formats ?? NONE, { find: looking.find, isForOne }), [formats, looking.find, isForOne]);
  const found = groups.flatMap(({ items }) => items.map(({ format }) => format));
  const chosen = chosenOf(found, looking, isForOne ? null : eventId);
  const pilots = pilotsIn(looking.pilots) ?? Math.min(entered || USUAL_PILOTS, MAX_PILOTS);
  const countOf = useRaceCounts(formats ?? NONE, pilots, chosen);
  if (formats === null) return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;

  const { isChoosing, hasRaced } = stageOf(formats, event, discipline);
  const all = isForOne ? formats.filter(({ disciplines }) => disciplines < 2).length : formats.length;
  const pick = (key) => {
    list.closeFile();
    look({ format: key });
  };
  const save = async (name) => {
    const id = await list.save(chosen.events[0].id, name);
    if (id !== null) look({ format: `saved-${id}` });
    return id;
  };
  const remove = async () => {
    const { events } = chosen;
    if ((await list.remove(chosen)) && events.length) look({ format: keyOf({ savedFormatId: null, preset: null, events }) });
  };

  const panel = file ? (
    <ImportedFile list={list} isForOne={isForOne} pilots={pilots} onAdded={(id) => look({ format: `saved-${id}`, find: "" })} />
  ) : (
    chosen && <ChosenFormat key={keyOf(chosen)} format={chosen} event={event} discipline={discipline} isChoosing={isChoosing} hasRaced={hasRaced} count={countOf(chosen)} list={list} onSave={save} onRemove={remove} />
  );
  return (
    <FindPage
      title={titleFor(event, discipline, isChoosing)}
      what="format"
      found={found.length}
      all={all}
      action={<ImportButton list={list} />}
      columns="roomy:grid-cols-[minmax(330px,430px)_minmax(0,1fr)]"
      tools={
        <>
          <FindBox what="format" placeholder="Find by name, event or month" value={looking.find} onChange={(find) => look({ find })} className="flex-1" />
          <PilotsBox pilots={pilots} onChange={(number) => look({ pilots: String(number) })} />
        </>
      }
      chosen={
        panel && (
          <ChosenPanel label="The format chosen" className="gap-2.5 roomy:px-4 roomy:py-3.5">
            {panel}
          </ChosenPanel>
        )
      }
      listClass="px-2 pb-3"
    >
      {found.length ? (
        <FormatRows groups={groups} picked={file ? null : keyOf(chosen)} eventId={eventId} countOf={countOf} onPick={pick} />
      ) : (
        <div className="grid justify-items-center gap-3 px-3 py-10 text-muted-foreground">
          <p>No format matches that.</p>
          <Button onClick={() => look({ find: "" })}>Show every format</Button>
        </div>
      )}
    </FindPage>
  );
}
