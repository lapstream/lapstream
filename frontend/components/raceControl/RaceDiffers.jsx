import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { rulesChangeText } from "@/lib/scoringAgain";
import { Button } from "../ui/button";
import Block from "./Block";
import useScoreAgain from "./ScoreAgain";

const WHY = "These races have already been flown, and would come out differently with the settings their group has now.";

// The race on the page (`page`, one read back) when it would come out differently with its group's
// settings as they are now (docs/design/scoring-again.md, "Coming back to it"): `block`, for the
// side panel, saying so, with a button to the list of the group's races like it, and `dialog`, that
// list. `eventId` is null for a race that doesn't count in a slot, which is never asked about.
// Asked when the race opens and after each change to it, not as the format reloads: a setting
// changed meanwhile shows once the race is opened again. `onScored` is called when it is out of date.
export default function useRaceDiffers({ eventId, page, onScored }) {
  const [differs, setDiffers] = useState(null);
  const scoreAgain = useScoreAgain(eventId, { why: WHY, onScored });
  const { heatId } = page;
  useEffect(() => {
    if (!eventId) return setDiffers(null);
    let current = true;
    api.get(`/api/events/${eventId}/scoring-again/${heatId}`).then(
      (answer) => current && setDiffers(answer),
      // The race is still worth showing without it, and the list says why when it is asked for.
      () => current && setDiffers(null)
    );
    return () => {
      current = false;
    };
  }, [eventId, heatId, page]);
  const ask = async () => {
    if ((await scoreAgain.ask([differs.group.id])) === false) onScored();
  };
  const block = differs && (
    <Block title="Settings changed since">
      <p className="text-[13px]">
        This race would come out differently with the settings {differs.group.title} has now: {rulesChangeText(differs.rules, differs.now)}.
      </p>
      <div>
        <Button size="sm" onClick={ask}>
          See what would change
        </Button>
      </div>
    </Block>
  );
  return { block, dialog: scoreAgain.dialog };
}
