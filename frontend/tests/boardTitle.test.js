import { describe, expect, it } from "vitest";
import { boardDetail, boardTitle } from "../components/overlays/eventBoardData";

const feed = (category = null) => ({ session: { sessionName: "Sport Qualifying" }, derived: { category } });
const board = (name) => ({ name, title: "Pro Qualifying", sections: [{ figureLabel: "3 LAP" }] });

describe("a board graphic's heading", () => {
  it("names the board its URL does, and any category, but not the live board", () => {
    expect(boardTitle("Leaderboard", feed(), board("pro"))).toBe("Leaderboard: Pro Qualifying");
    expect(boardTitle("Leaderboard", feed({ id: 1, name: "Club Members" }), board("pro"))).toBe("Leaderboard: Pro Qualifying, Club Members");
    expect(boardTitle("Leaderboard", feed(), board(null))).toBe("Leaderboard");
    expect(boardTitle("Leaderboard", feed(), null), "before the feed, or a name the format lacks").toBe("Leaderboard");
  });

  it("says the session now racing under the live board alone, as a named one can be another's", () => {
    expect(boardDetail(feed(), board(null))).toBe("Sport Qualifying · 3 LAP");
    expect(boardDetail(feed(), board("pro"))).toBe("3 LAP");
  });
});
