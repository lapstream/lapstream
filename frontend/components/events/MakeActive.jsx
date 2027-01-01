import { Button } from "../ui/button";
import useIsTiming from "./useIsTiming";

// Makes `event` the active one. `list` is useEvents'.
export default function MakeActive({ event, list, ...button }) {
  const isTiming = useIsTiming();
  return (
    <Button {...button} disabled={isTiming || list.busy} title={isTiming ? "Stop the timing before making another event active" : undefined} onClick={() => list.makeActive(event)}>
      Make active
    </Button>
  );
}
