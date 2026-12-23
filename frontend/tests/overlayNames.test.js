import { describe, expect, test } from "vitest";
import { OVERLAY_WIDGETS } from "../components/overlays/registry";
import { DEFAULT_PILOT_NAME_MODE } from "../lib/pilotName";

// The track map labels its markers, which have room for a short code only.
const NAMED_BY_CODE = ["track-map"];

// The name an overlay shows when its address doesn't say; undefined for one that names no pilots.
const nameByDefault = ({ paramsToProps }) => {
  const props = paramsToProps(new URLSearchParams());
  return props.pilotName ?? props.pilotNameMode;
};

describe("an overlay whose address doesn't say which name to show", () => {
  const naming = Object.entries(OVERLAY_WIDGETS).filter(([key, widget]) => nameByDefault(widget) && !NAMED_BY_CODE.includes(key));

  // The configurators leave Nickname out of the address, as the default, so an overlay that falls
  // back to anything else can't be set to it, and shows a full name nobody chose to show.
  test.each(naming)("%s shows the name the pilot races under", (key, widget) => {
    expect(nameByDefault(widget)).toBe(DEFAULT_PILOT_NAME_MODE);
  });
});
