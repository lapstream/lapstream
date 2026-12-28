import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";

// Asked once a timing point (`numbers` on the map, more than one when an obstacle has them) races have been timed at is dragged, as only the race
// director knows whether its timer went too (docs/design/split-timing.md, 11). `onAnswer(moved)`: true for
// the timer, false for the drawing alone, null for neither, closed without saying.
export default function MovedTimer({ numbers, onAnswer }) {
  const footer = (
    <>
      <Button onClick={() => onAnswer(true)}>Yes, the timer has moved</Button>
      <Button tone="primary" onClick={() => onAnswer(false)}>
        No, only the drawing
      </Button>
    </>
  );
  return (
    <Dialog title="Has the timer moved on the track as well?" onClose={() => onAnswer(null)} footer={footer}>
      <div className="flex flex-col gap-3 text-sm">
        <p>
          Races have already been timed at {numbers.length > 1 ? "points" : "point"} {new Intl.ListFormat("en-GB").format(numbers.map(String))}.
        </p>
        <p>If you are only putting the drawing right, the sector times and records stay as they are.</p>
        <p>If the timer has moved, the sectors either side of it cover a different stretch of track, so they start new records. The other sectors keep theirs.</p>
        <p className="text-muted-foreground">If you close this without choosing, it goes back to where it was.</p>
      </div>
    </Dialog>
  );
}
