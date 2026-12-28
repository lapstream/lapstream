import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import TrackShape from "../track/TrackShape";

// The event's track, drawn small on the Dashboard. Nothing until there is a loop to draw.
export default function TrackThumb({ eventId }) {
  const [track, setTrack] = useState(null);
  useEffect(() => {
    api
      .get(`/api/events/${eventId}/track`)
      .then(setTrack)
      .catch(() => setTrack(null));
  }, [eventId]);

  return <TrackShape points={track?.points} aspect={track?.aspect} label="The track" />;
}
