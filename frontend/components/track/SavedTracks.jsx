import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { SaveAs, SavedList } from "../SavedList";
import useSavedList from "@/hooks/useSavedList";
import TrackShape from "./TrackShape";
import { obstacleCount } from "./coursePlan";

// What using a saved track asks first, over the track already drawn here: null when there is nothing to lose.
function replacingWords({ plan, layoutUrl, timedPoints }, name) {
  if (!plan.course.length && !plan.loneTimingPoints.length && !layoutUrl) return null;
  const records = timedPoints.length ? " Races have already been timed here, so where a timing point is in a different place, the sectors on either side of it start new records." : "";
  return `Use ${name} for this event? It replaces the track drawn here, with its layout image, and Undo can't bring them back.${records}`;
}

// The tracks saved by name, over the Track page: saves this event's as one, and puts a copy of one in its
// place. `track` is useTrackEditor's.
export default function SavedTracks({ event, track, toast, onClose }) {
  const list = useSavedList({ path: "/api/saved-tracks", key: "tracks", what: "saved track", from: "track", keeps: "Events using it", toast });
  const { plan, saveState } = track;
  // The server saves and replaces the track it has, so one with a change still on its way there waits for it.
  const settling = saveState === "unsaved" || saveState === "saving";
  const use = async ({ id, name }) => {
    const words = replacingWords(track, name);
    if ((!words || window.confirm(words)) && (await track.useSaved(id))) onClose();
  };

  return (
    <Dialog title="Saved tracks" subtitle="An event gets its own copy, so changing its track later leaves the saved one as it was." onClose={onClose}>
      <div className="flex flex-col gap-4">
        {plan.course.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold">Save this event&apos;s track</h3>
            <SaveAs label="Name to save it under" suggested={event.name} disabled={list.saving || saveState !== "saved"} onSave={(name) => list.save(event.id, name)} />
            <p className="text-sm text-muted-foreground">Saves the obstacles, the timing points and the layout image, so you can use them at another event. If you use the name of a saved track, it replaces that one.</p>
          </div>
        )}
        <SavedList
          heading="Tracks you can use"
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
