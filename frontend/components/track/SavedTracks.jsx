import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { SaveAs, SavedList } from "../SavedList";
import useSavedList from "@/hooks/useSavedList";
import TrackShape from "./TrackShape";
import { obstacleCount } from "./coursePlan";

// What using a saved track asks first, over the track already drawn here: null when there is nothing to lose.
function replacingWords({ plan, layoutUrl, timedPoints, savedAs }, name) {
  if (!plan.course.length && !plan.loneTimingPoints.length && !layoutUrl) return null;
  const records = timedPoints.length ? " Races have already been timed here, so where a timing point is in a different place, the sectors on either side of it start new records." : "";
  const changes = savedAs?.changed ? ` What you changed here isn't in ${savedAs.name} yet, and would be lost.` : "";
  return `Use ${name} for this event? It replaces the track drawn here, with its layout image, and Undo can't bring them back.${changes}${records}`;
}

// Whether this event's track is still the same as the saved one it is kept as, and saving the changes to that.
function KeptAs({ savedAs: { name, changed }, disabled, onSave }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md bg-muted px-3 py-2.5">
      <p className="text-sm">{changed ? `This event's track is no longer the same as ${name}.` : `This event's track is the same as ${name}.`}</p>
      {changed && (
        <Button tone="primary" className="shrink-0" disabled={disabled} onClick={onSave}>
          Save changes
        </Button>
      )}
    </div>
  );
}

// The tracks saved by name, over the Track page: saves this event's as one, and puts a copy of one in its
// place. `track` is useTrackEditor's.
export default function SavedTracks({ event, track, toast, onClose }) {
  const list = useSavedList({ path: "/api/saved-tracks", key: "tracks", what: "saved track", from: "track", keeps: "Events using it", onChanged: track.readSavedAs, toast });
  const { plan, saveState, savedAs } = track;
  // The server saves and replaces the track it has, so one with a change still on its way there waits for it.
  const settling = saveState === "unsaved" || saveState === "saving";
  const unready = list.saving || saveState !== "saved";
  const use = async ({ id, name }) => {
    const words = replacingWords(track, name);
    if ((!words || window.confirm(words)) && (await track.useSaved(id))) onClose();
  };

  return (
    <Dialog title="Saved tracks" subtitle="This event keeps its track by itself, as you draw it. Here you can save copies to use at other events." onClose={onClose}>
      <div className="flex flex-col gap-4">
        {savedAs && plan.course.length > 0 && <KeptAs savedAs={savedAs} disabled={unready} onSave={() => list.save(event.id, savedAs.name, { sure: true })} />}
        {plan.course.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">{savedAs ? "Save another copy" : "Save a copy for other events"}</h3>
            <SaveAs label="Name to save it under" suggested={event.name} disabled={unready} onSave={(name) => list.save(event.id, name)} />
            <p className="text-sm text-muted-foreground">The copy has the obstacles, the timing points and the layout image. If you change this event's track later, the copy stays as it was. If you use the name of a saved track, it replaces that one.</p>
          </div>
        )}
        <SavedList
          heading="Saved copies you can use here"
          what="saved track"
          list={list}
          rowOf={(saved) => ({
            detail: obstacleCount(saved.obstacles),
            picture: <TrackShape points={saved.points} aspect={saved.aspect} label={`The track ${saved.name}`} className="h-auto w-24" fallback={<span className="h-[58px] w-24 shrink-0 rounded-md bg-field" />} />,
            children: (
              <Button aria-label={`Use ${saved.name}`} disabled={list.saving || settling} onClick={() => use(saved)}>
                Use
              </Button>
            ),
          })}
        />
      </div>
    </Dialog>
  );
}
