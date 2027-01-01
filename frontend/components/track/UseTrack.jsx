import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { AskToUse } from "../ChosenPanel";
import { Button } from "../ui/button";
import { eventTrackAt } from "./trackAddress";

// What changing `event` to another track asks first, once it has raced on the one it uses, which is as
// GET /api/events/:id/track gives it. Null before that, as it can change back.
function changingWords(event, used) {
  if (!used?.events.find(({ id }) => id === event.id)?.lastRaceAt) return null;
  const records = used.timedPoints.length ? " Where a timing point is in a different place, the sectors on either side of it start new records." : "";
  return `${event.name} has raced on ${used.name}. Those races stay with it, and the ones from now on are flown on this track.${records}`;
}

// The button that has `event` use `track`, one of useTracks', then opens it. `children` are its words.
export default function UseTrack({ event, track, tone, className, disabled, toast, children }) {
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
  const path = `/api/events/${event.id}/track`;
  const use = async () => {
    await api.put(path, { trackId: track.id });
    navigate(eventTrackAt(event));
  };
  const ask = async () => {
    const words = changingWords(event, await api.get(path));
    if (words) setAsking(words);
    else await use();
  };

  return (
    <>
      <Button tone={tone} size="lg" className={className} disabled={disabled || busy} onClick={() => during(ask)}>
        {children}
      </Button>
      {asking && (
        <AskToUse name={track.name} event={event} busy={busy} onUse={() => during(use)} onClose={() => setAsking(null)}>
          {asking}
        </AskToUse>
      )}
    </>
  );
}
