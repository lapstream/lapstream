import PilotGridScene from "@/components/overlays/PilotGridScene";
import { PILOT_GRID_6_TILES } from "@/components/overlays/pilotGridScenes";

// The SIX-PILOT grid scene: /overlay/pilot-grid-6.
//
// The pilot count is in the name because it is the scene's whole geometry, not an option
// on it. The tiles line up with a video wall whose cells are 640x360, and the OBS scene
// has a matching video transform -- so "six pilots" and "four pilots" are two different
// arrangements of the canvas with two different transforms behind them, and they are two
// scenes. See pilot-grid-4.jsx for the other one: the same header strip, a 2x2 block of
// larger tiles, and a rail down the right-hand side. What the two share is PilotGridScene.
export default function PilotGrid6Page() {
  return (
    <PilotGridScene
      className="overlay-root--pilot-grid-6"
      tiles={PILOT_GRID_6_TILES}
      maxPilots={6}
      // A four-pilot heat is a different scene -- /overlay/pilot-grid-4 -- not this one
      // with a smaller grid.
      grid="3x2"
    />
  );
}
