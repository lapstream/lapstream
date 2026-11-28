import { describe, expect, it } from "vitest";
import { channelListText, RACE_CHANNELS } from "../lib/frequencyCatalog";

// Channels by name, as race control and the Format page show them.
describe("channel lists", () => {
  it("names each channel, a shared one by its first name, and gives MHz for one with none", () => {
    expect(channelListText([5658, 5695, 5760, 5800, 5880, 5917])).toBe("R1 R2 F2 F4 R7 R8");
    expect(channelListText([5658, 5705])).toBe("R1 5705");
  });

  it("offers a group Raceband and IMD6's F2 and F4, in frequency order", () => {
    expect(channelListText(RACE_CHANNELS)).toBe("R1 R2 R3 F2 R4 F4 R5 R6 R7 R8");
    expect(RACE_CHANNELS).toEqual([...RACE_CHANNELS].sort((a, b) => a - b));
  });
});
