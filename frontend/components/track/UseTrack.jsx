import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { titleOf } from "@/lib/findByEvent";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";

// What using another track asks first, over the one the event has, as GET /api/events/:id/track gives it: null when there
// is nothing there to lose. `shared` is whether another event has the same one.
function replacingWords({ course, loneTimingPoints, layout, timedPoints, savedAs }, shared) {
  if (!course.length && !loneTimingPoints.length && !layout) return null;
  const kept = () => {
    if (savedAs?.changed) return `What you changed there isn't in ${savedAs.name} yet, and would be lost.`;
    if (savedAs) return `${savedAs.name} is still in your tracks.`;
    return course.length && !shared ? "That one isn't saved by name, so it would be lost." : "";
  };
  const records = timedPoints.length ? "Races have already been timed here, so where a timing point is in a different place, the sectors on either side of it start new records." : "";
  return ["It replaces the track drawn there now, with its layout image, and Undo can't bring them back.", kept(), records].filter(Boolean).join(" ");
}

// The button that gives `event` a copy of `track`, one of useTracks', then opens it. Asks first where the event has a track
// already. `shared` is whether another event has the event's track too, and `children` the button's words.
export default function UseTrack({ event, track, shared, tone, disabled, toast, children }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(null);
  const [busy, setBusy] = useState(false);

  const during = async (work) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast(error.message, "error");
    }
    setBusy(false);
  };
  const copy = async () => {
    await api.post(`/api/events/${event.id}/track/copy`, track.savedTrackId ? { savedTrackId: track.savedTrackId } : { eventId: track.events[0].id });
    navigate(`/track/${event.id}`);
  };
  const use = async () => {
    const words = replacingWords(await api.get(`/api/events/${event.id}/track`), shared);
    if (words) setAsking(words);
    else await copy();
  };

  return (
    <>
      <Button tone={tone} size="lg" className="h-auto min-h-10 w-full whitespace-normal py-1.5 leading-tight" disabled={disabled || busy} onClick={() => during(use)}>
        {children}
      </Button>
      {asking && (
        <Dialog
          title={`Use ${titleOf(track)} for ${event.name}?`}
          onClose={() => setAsking(null)}
          footer={
            <>
              <Button onClick={() => setAsking(null)}>Cancel</Button>
              <Button tone="primary" disabled={busy} autoFocus onClick={() => during(copy)}>
                Use it
              </Button>
            </>
          }
        >
          <p className="text-sm text-muted-foreground">{asking}</p>
        </Dialog>
      )}
    </>
  );
}
