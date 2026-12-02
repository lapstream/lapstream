// The two pilot-grid scenes, and the geometry that makes them two scenes.
//
// Both are composited over a multiplexed video wall whose cells are a fixed size, and the
// OBS scene behind each has a video transform to match. So the thing worth asserting is
// not what the graphics say but WHERE THEY ARE: a tile block that came away from the cell
// size, or a panel that no longer starts exactly where the tiles stop, puts the overlay
// out of register with the video and nothing in the source shows it.
//
// Geometry rather than pixels, for the reason overlays.spec.js gives: the feed is live, so
// an image baseline would fail for reasons that have nothing to do with the layout. Each
// test also writes a PNG so the scene can be looked at.
const { test, expect } = require("@playwright/test");
const { liveFeedInDefaultTheme, openOnFrame, openOverlay } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

// The canvas, and the two tile blocks it is divided into. These are the numbers in
// overlays/scenes.css and, more importantly, the numbers in the OBS scene -- written out
// here rather than read from the CSS on purpose, so that a change to either has to be a
// deliberate change to both.
const CANVAS = { w: 1920, h: 1080 };
const HEADER_H = 162;

// The show's keyline, and the clearance everything pinned has to keep from the canvas edge
// because of it. Both tile blocks used to reach the edge -- 3 x 640 is exactly 1920, and
// the 2x2 block ran into the bottom-left corner -- so the video passed under the frame and
// appeared to leak out past it. They were shrunk to clear it, and both are still exact
// 16:9 zooms of the 640x360 cell (0.975x and 1.1x), so the video scales and never
// stretches.
const FRAME = { inset: 6, border: 4 };
const FRAME_PAD = FRAME.inset + FRAME.border;

const GRID_3X2 = { w: 1872, h: 702, x: 24 };
const GRID_2X2 = { w: 1408, h: 792, x: FRAME_PAD };

// The title block -- governing body's mark, organiser, event, session -- which sits on the
// CANVAS at the top-left of every scene rather than inside any one scene's header, so it
// is in the same place on all of them. The strip's widgets start clear of it.
//
// It replaced two logos pinned to the top corners of every frame. Those cost this band
// 454px between them, which is why the progress bar and the status card were squeezed
// against each other; both are substantially wider now.
const BRAND_INSET = 24;
const BRAND_GAP = 24;
const SCENE_TITLE_W = 760;
const STRIP_START = BRAND_INSET + SCENE_TITLE_W + BRAND_GAP;
const RAIL_INSET = 10;

const box = (page, selector) => page.locator(selector).first().boundingBox();

test.describe("six-pilot grid scene", () => {
  test("tiles fill the canvas width and leave a band along the foot", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await liveFeedInDefaultTheme(page);
    await openOverlay(page, "/overlay/pilot-grid-6", ".pilot-tile");
    await shoot(page, "pilot-grid-6");

    const root = await box(page, ".overlay-root");
    expect(Math.round(root.width)).toBe(CANVAS.w);
    expect(Math.round(root.height)).toBe(CANVAS.h);

    // The layout is PINNED to 3x2 by the page. It used to be chosen from the pilot count,
    // which meant a heat that ran a pilot short silently became a 2x2 -- against a video
    // transform that was still 3x2.
    const grid = await box(page, ".pilot-grid__tiles");
    expect(Math.round(grid.width)).toBe(GRID_3X2.w);
    expect(Math.round(grid.height)).toBe(GRID_3X2.h);
    expect(Math.round(grid.y)).toBe(HEADER_H);

    // Centred in what the keyline leaves, and clear of it on both sides. A row of three
    // reads wrong if it is not symmetrical, so the slack is split rather than pinned.
    expect(Math.round(grid.x)).toBe(GRID_3X2.x);
    expect(grid.x).toBeGreaterThanOrEqual(FRAME_PAD);
    expect(grid.x + grid.width).toBeLessThanOrEqual(CANVAS.w - FRAME_PAD);

    // The strip fills the band the grid reserves above it, exactly.
    const strip = await box(page, ".overlay-strip");
    expect(Math.round(strip.y)).toBe(0);
    expect(Math.round(strip.height)).toBe(HEADER_H);

    // ...and the records bar sits in the band left below the tiles, covering no video.
    const bottom = await box(page, ".overlay-strip--bottom");
    expect(Math.round(bottom.y)).toBe(HEADER_H + GRID_3X2.h);
    expect(Math.round(bottom.y + bottom.height)).toBe(CANVAS.h);

    // The strip totals the canvas exactly. Its middle track (the race progress bar) is
    // derived from what the other two leave, so this is the guard on that arithmetic:
    // overshoot puts the right-hand slot off a fixed canvas with no visible symptom until
    // someone looks at the far end of the frame.
    // Scoped to the TOP strip: this scene has two, and `.overlay-strip > *` also matches
    // the records bar's slots along the foot.
    const slots = await page.locator(".overlay-strip:not(.overlay-strip--bottom) > *").all();
    const boxes = await Promise.all(slots.map((slot) => slot.boundingBox()));
    // TWO widgets now, not three: the title moved out of the strip and onto the canvas,
    // where every other scene gets it too. The bar starts clear of it, and the status card
    // runs to the rail's inset -- the edge the tower below shares on the other scene.
    expect(boxes.length).toBe(2);
    expect(Math.round(boxes[0].x)).toBe(STRIP_START);
    expect(Math.round(boxes[boxes.length - 1].x + boxes[boxes.length - 1].width)).toBe(
      CANVAS.w - RAIL_INSET
    );

    // The other scene's furniture must not be here.
    expect(await page.locator(".overlay-rail").count()).toBe(0);
    expect(errors).toEqual([]);
  });
});

test.describe("four-pilot grid scene", () => {
  test("tiles reach the strip, and the rail starts where they stop", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await liveFeedInDefaultTheme(page);
    await openOverlay(page, "/overlay/pilot-grid-4", ".pilot-tile");
    await shoot(page, "pilot-grid-4");

    // Same strip as the six-pilot scene, in the same place: a director cutting between
    // the two must not see the title or the flag state move.
    const strip = await box(page, ".overlay-strip");
    expect(Math.round(strip.y)).toBe(0);
    expect(Math.round(strip.height)).toBe(HEADER_H);

    // The tile block runs from the strip down to the band above the sponsor row, inset
    // from the left edge so it clears the keyline rather than passing under it.
    const grid = await box(page, ".pilot-grid__tiles");
    expect(Math.round(grid.x)).toBe(GRID_2X2.x);
    expect(Math.round(grid.y)).toBe(HEADER_H);
    expect(Math.round(grid.width)).toBe(GRID_2X2.w);
    expect(Math.round(grid.height)).toBe(GRID_2X2.h);
    expect(Math.round(grid.y + grid.height)).toBe(HEADER_H + GRID_2X2.h);

    // The rail is the canvas the tiles leave over, and it has to be EXACTLY that: it and
    // the tiles are drawn from the same cell tokens, so a mismatch here means one of them
    // has been given a literal of its own again.
    const rail = await box(page, ".overlay-rail");
    expect(Math.round(rail.x)).toBe(Math.round(grid.x + grid.width));
    expect(Math.round(rail.y)).toBe(HEADER_H);
    // Stops at the keyline, and level with the foot of the tiles -- the band below them
    // belongs to the sponsor row, and a rail that ran to the canvas edge would put the
    // tower's last rows behind it.
    expect(Math.round(rail.x + rail.width)).toBe(CANVAS.w - FRAME_PAD);
    expect(Math.round(rail.y + rail.height)).toBe(HEADER_H + GRID_2X2.h);

    // Four tiles, never five: a 2x2 block has nowhere to put a fifth, and a heat with
    // more pilots than this belongs on the six-pilot scene.
    expect(await page.locator(".pilot-tile").count()).toBeLessThanOrEqual(4);

    expect(errors).toEqual([]);
  });

  test("nothing in the header band runs under the title block", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await liveFeedInDefaultTheme(page);
    await openOverlay(page, "/overlay/pilot-grid-4", ".timing-tower__row");

    // The status card and the tower used to share the right-hand column exactly, and this
    // test guarded that. It is deliberately gone: the card sits inboard of the rail now
    // and has nothing below it to line up with.
    //
    // What matters instead is that no widget ends up UNDER the title block, which is what
    // the band running out of room actually looks like on air.
    const title = await box(page, ".scene-title");
    expect(Math.round(title.x)).toBe(BRAND_INSET);
    expect(Math.round(title.width)).toBe(SCENE_TITLE_W);

    const slots = await page.locator(".overlay-strip:not(.overlay-strip--bottom) > *").all();
    const slotBoxes = await Promise.all(slots.map((slot) => slot.boundingBox()));

    const overlaps = (a, b) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

    for (const slot of slotBoxes) {
      expect(overlaps(slot, title)).toBe(false);
    }

    // The card still FILLS its track rather than sizing to its own content, which is what
    // a stat card does everywhere else. Sized to its text it came out around 180px.
    //
    // Measured against the TRACK, not a threshold. This was `> 240` and went stale the
    // moment the track was narrowed to buy the progress bar width -- a number that has to
    // be re-tuned whenever the layout changes is not a guard, it is a second copy of the
    // layout. The card filling its slot is the thing that actually matters.
    const card = await box(page, ".overlay-strip .stat-card");
    const cardSlot = slotBoxes[slotBoxes.length - 1];
    expect(Math.round(card.width)).toBe(Math.round(cardSlot.width));
    expect(card.width).toBeGreaterThan(200);

    expect(errors).toEqual([]);
  });

  test("the video clears the keyline on both grid scenes", async ({ page }) => {
    // The reason the tile blocks were resized at all. A tile that reaches the canvas edge
    // passes under the frame, and on air that reads as the video leaking out past it --
    // which is exactly what the frame is there to prevent.
    for (const route of ["/overlay/pilot-grid-4", "/overlay/pilot-grid-6"]) {
      const errors = trackConsoleErrors(page);
      await liveFeedInDefaultTheme(page);
      await openOverlay(page, route, ".pilot-tile");

      const keyline = await box(page, ".scene-frame");
      expect(Math.round(keyline.x)).toBe(FRAME.inset);
      expect(Math.round(keyline.width)).toBe(CANVAS.w - FRAME.inset * 2);

      const grid = await box(page, ".pilot-grid__tiles");
      expect(grid.x).toBeGreaterThanOrEqual(FRAME_PAD);
      expect(grid.y).toBeGreaterThanOrEqual(FRAME_PAD);
      expect(grid.x + grid.width).toBeLessThanOrEqual(CANVAS.w - FRAME_PAD);
      expect(grid.y + grid.height).toBeLessThanOrEqual(CANVAS.h - FRAME_PAD);

      expect(errors).toEqual([]);
    }
  });

  test("the slimmed tower fits the rail and keeps a readable name column", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await liveFeedInDefaultTheme(page);
    await openOverlay(page, "/overlay/pilot-grid-4", ".timing-tower__row");

    const rail = await box(page, ".overlay-rail");
    const body = await box(page, ".timing-tower__body");

    // Nothing spills over the tiles. The tower's columns are narrowed from the scene, and
    // the failure mode of getting that wrong is a row wider than its rail -- which reads
    // as a graphic laid over the video rather than beside it.
    expect(body.x).toBeGreaterThanOrEqual(rail.x);
    expect(body.x + body.width).toBeLessThanOrEqual(rail.x + rail.width + 1);

    // The point of narrowing them: the flexible name column is what is left after the
    // fixed ones, and at the tower's defaults a 288px rail leaves it about 50px -- every
    // callsign clipped to three letters. This is the floor that makes a nickname legible.
    const name = await box(page, ".timing-tower__name");
    expect(name.width).toBeGreaterThan(80);

    // Slimmed: no headshots, no team logos, no short-code column.
    expect(await page.locator(".timing-tower__headshot").count()).toBe(0);
    expect(await page.locator(".timing-tower__logo-wrap").count()).toBe(0);
    expect(await page.locator(".timing-tower__code").count()).toBe(0);

    // The tower lists the whole event, so its row count is not bounded by this scene: it
    // must stop at the foot of the rail rather than run into the band below.
    expect(Math.round(body.y + body.height)).toBeLessThanOrEqual(Math.round(rail.y + rail.height));

    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Tile ORDER, which is a correctness question rather than a cosmetic one.
//
// The grid is keyed over a multiplexed video wall wired in receiver order: tile 1 sits
// over receiver 1's feed. So the tiles must follow VIDEO FREQUENCY and must not move when
// the race order changes -- a tile that reshuffles on an overtake puts every name over the
// wrong pilot's video, and the graphic is silently wrong for the rest of the heat.
//
// This regressed once already: the default was flipped to position order during the
// widget conversion, and nothing caught it because the geometry tests above do not look at
// who is in which tile and the shared fixture gave no pilot a frequency at all.
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

// Six racing pilots whose receiver order is the exact REVERSE of their race positions, so
// the two orderings cannot be confused for one another. Only these six get a frequency:
// ordering by frequency then puts them ahead of the rest of the field, which is what the
// scene's 6-tile slice takes.
function frameWithReversedFrequencies() {
  const frame = buildFeedFrame();
  const raceOrder = frame.normalized.derived.displayOrder.slice(0, 6);
  // Raceband R1..R6, in the catalogue's own default order.
  const RACEBAND = [5658, 5695, 5732, 5769, 5806, 5843];
  const byId = new Map(frame.normalized.pilots.map((p) => [String(p.id), p]));
  raceOrder.forEach((pilotId, idx) => {
    const pilot = byId.get(String(pilotId));
    pilot.videoFrequency = RACEBAND[raceOrder.length - 1 - idx];
  });
  // Leader first, so index 0 is P1 on track and index 5 is P6.
  return { frame, byRacePosition: raceOrder.map((id) => byId.get(String(id)).name) };
}

const openWithFeed = (page, route, frame) => openOnFrame(page, route, frame, ".pilot-tile__name-inner", 900);

for (const route of ["/overlay/pilot-grid-6", "/overlay/solo/pilot-grid"]) {
  test(`${route} lays tiles out in receiver order, not race order`, async ({ page }) => {
    const { frame, byRacePosition } = frameWithReversedFrequencies();
    await openWithFeed(page, route, frame);

    const names = await page.locator(".pilot-tile__name-inner").allTextContents();
    expect(names).toHaveLength(6);

    // Frequencies were assigned as the reverse of race position, so receiver order is
    // that list backwards. Asserting equality against the reverse -- rather than merely
    // "not equal to race order" -- is what makes this fail loudly if the ordering is
    // changed to something else again.
    expect(names.map((n) => n.trim())).toEqual([...byRacePosition].reverse());
  });
}

// The column down a tile's left edge: the identity pill, then the channel, the lap trend and
// any trap callouts, each a pill of its own. Stacked one gap apart and on one left edge, so
// none can touch another whichever are switched on.
for (const route of ["/overlay/pilot-grid-6?channel=1", "/overlay/pilot-grid-4?channel=1"]) {
  test(`${route}: the left column's pills are stacked one gap apart`, async ({ page }) => {
    const { frame } = frameWithReversedFrequencies();
    const ids = frame.normalized.derived.displayOrder.slice(0, 6);
    // A falling trend, so the line's first point sits at the top of the sparkline.
    frame.normalized.laps = ids.flatMap((id) =>
      [1, 2, 3].map((idx) => ({ pilotId: id, idx, lapTimeMs: 33000 - idx * 400, sectors: [] }))
    );
    frame.normalized.derived.calloutsByPilot = Object.fromEntries(
      ids.map((id) => [id, [{ id: `trap-${id}`, label: "SPEED TRAP", display: "142 KM/H" }]])
    );
    await openWithFeed(page, route, frame);

    const columns = await page.evaluate(() =>
      [...document.querySelectorAll(".pilot-tile:not(.pilot-tile--empty) .pilot-tile__left-column")].map((column) =>
        [...column.children].map((item) => {
          const box = item.getBoundingClientRect();
          return { name: item.classList[0], left: box.left, top: box.top, bottom: box.bottom };
        })
      )
    );
    expect(columns.length).toBeGreaterThan(0);
    for (const items of columns) {
      expect(items.map((item) => item.name)).toEqual(["pilot-tile__identity", "pilot-tile__channel", "pilot-tile__sparkline", "pilot-tile__traps"]);
      for (let i = 1; i < items.length; i += 1) {
        expect(items[i].top - items[i - 1].bottom, `${items[i].name} under ${items[i - 1].name}`).toBeCloseTo(7, 0);
        expect(items[i].left, `${items[i].name} on the column's edge`).toBeCloseTo(items[0].left, 0);
      }
    }
  });
}

// The name pill, in every team name/logo combination with the small headshot on and off.
// Its items, the position badge included, sit one gap apart. A pill ending in a circle holds
// it snug in its rounded end, as the badge sits at the other end; a pill ending in text gets
// its 16px text-end padding. A half of the pill with nothing in it must not hold a gap.
for (const headshot of [1, 0]) {
  for (const team of [1, 0]) {
    for (const logo of [1, 0]) {
      const combo = `headshot=${headshot} team=${team} logo=${logo}`;
      test(`the name pill is evenly spaced and ends snugly: ${combo}`, async ({ page }) => {
        const { frame } = frameWithReversedFrequencies();
        frame.normalized.pilots.forEach((pilot, idx) => {
          pilot.teamId = 100 + idx;
          pilot.teamName = "Team Vortex";
        });
        await openWithFeed(page, `/overlay/pilot-grid-6?headshot=${headshot}&team=${team}&teamlogo=${logo}`, frame);

        const pill = await page.evaluate(() => {
          const tile = document.querySelector(".pilot-tile:not(.pilot-tile--empty)");
          const box = tile.querySelector(".pilot-tile__identity-pill").getBoundingClientRect();
          const textBox = (el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getBoundingClientRect();
          };
          const items = [
            tile.querySelector(".pilot-tile__position").getBoundingClientRect(),
            ...[...tile.querySelectorAll(".pilot-tile__name-inner, .pilot-tile__team-name-inner")].map(textBox),
            ...[...tile.querySelectorAll(".pilot-tile__headshot .overlay-avatar, .pilot-tile__team-logo .overlay-avatar")].map((el) =>
              el.getBoundingClientRect()
            ),
          ].sort((a, b) => a.left - b.left);
          return {
            gaps: items.slice(1).map((item, idx) => item.left - items[idx].right),
            endPad: box.right - items[items.length - 1].right,
            badgePad: tile.querySelector(".pilot-tile__position").getBoundingClientRect().left - box.left,
            emptyGroups: tile.querySelectorAll(
              ".pilot-tile__pilot-identity-inner:empty, .pilot-tile__team-identity-inner:empty"
            ).length,
          };
        });
        const endsInCircle = logo === 1 || (team === 0 && headshot === 1);
        pill.gaps.forEach((gap) => expect(gap, `${combo}: a gap in the pill`).toBeCloseTo(7, 0));
        expect(pill.endPad, combo).toBeCloseTo(endsInCircle ? pill.badgePad : 16, 0);
        expect(pill.emptyGroups, combo).toBe(0);
      });
    }
  }
}

// The lap counter's "completed" setting counts laps done, figure first ("2 LAPS"), from the
// server's `completedLaps`; a pilot still on the grid shows a dash.
test("?lapcount=completed counts each pilot's completed laps", async ({ page }) => {
  const { frame } = frameWithReversedFrequencies();
  const { pilots, derived } = frame.normalized;
  const expected = Object.fromEntries(
    pilots
      .filter((pilot) => derived.lapProgressByPilot[pilot.id])
      .map((pilot) => {
        const done = derived.lapProgressByPilot[pilot.id].completedLaps;
        if (derived.positionByPilot[pilot.id].awaitingStart) return [pilot.name.toUpperCase(), "– LAPS"];
        return [pilot.name.toUpperCase(), `${done} ${done === 1 ? "LAP" : "LAPS"}`];
      })
  );
  await openWithFeed(page, "/overlay/solo/pilot-grid?lapcount=completed", frame);

  const tiles = await page.locator(".pilot-tile:not(.pilot-tile--empty)").all();
  expect(tiles.length).toBe(Object.keys(expected).length);
  for (const tile of tiles) {
    const name = (await tile.locator(".pilot-tile__name-inner").textContent()).trim();
    const counter = await tile.locator(".pilot-tile__lap-counter > span").allTextContents();
    expect(counter.join(" "), name).toBe(expected[name]);
  }
});

// Position order is still there for a scene that asks for it, by name.
test("?ordering=position lays the grid's tiles out in race order", async ({ page }) => {
  const { frame, byRacePosition } = frameWithReversedFrequencies();
  await openWithFeed(page, "/overlay/solo/pilot-grid?ordering=position", frame);

  const names = await page.locator(".pilot-tile__name-inner").allTextContents();
  expect(names.map((n) => n.trim())).toEqual(byRacePosition);
});

// ---------------------------------------------------------------------------
// The "Finished" panel: a pilot's settled result, centred on their tile. It is placed in
// the one area no other tile graphic uses, so the geometry worth asserting is that it
// stays inside its tile and covers nothing else on it.

// The shared fixture at the checkered flag, with every racing pilot's result settled. Built
// on the frame with frequencies, because the scenes seat a pilot in the video slot for
// their channel and a pilot with none gets no tile. With `dnf`, a heads-up race's last two
// fell short of the distance: one after two laps, one without completing any.
function finishedFrame({ headsUp, dnf = false }) {
  const { frame } = frameWithReversedFrequencies();
  const { normalized } = frame;
  const raceOrder = normalized.derived.displayOrder.slice(0, 6);
  if (headsUp) normalized.standings.rankingMode = "race_result";
  normalized.session.inProgress = false;
  normalized.session.finished = true;
  normalized.raceFlags = { state: "finished" };
  raceOrder.forEach((pilotId, idx) => {
    Object.assign(normalized.derived.positionByPilot[pilotId], {
      trackPosition: idx + 1,
      racePosition: idx + 1,
      awaitingStart: false,
      finished: true,
    });
  });
  normalized.derived.finishByPilot = Object.fromEntries(
    raceOrder.map((pilotId, idx) => {
      if (headsUp && dnf && idx === raceOrder.length - 2) {
        return [pilotId, { place: idx + 1, dnf: true, laps: 2, ms: 58123, display: "58.123" }];
      }
      if (headsUp && dnf && idx === raceOrder.length - 1) {
        return [pilotId, { place: idx + 1, dnf: true, laps: 0, ms: null, display: null }];
      }
      if (headsUp) {
        return [pilotId, { place: idx + 1, dnf: false, laps: 3, ms: 86383 + idx * 1000, display: `1:${26 + idx}.383` }];
      }
      // The last qualifier never flew enough laps for a window.
      const display = idx === raceOrder.length - 1 ? null : "1:41.982";
      return [pilotId, { place: null, dnf: false, laps: 3, ms: display ? 101982 : null, display }];
    })
  );
  return frame;
}

const overlapping = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const route of ["/overlay/pilot-grid-6", "/overlay/pilot-grid-4"]) {
  test(`${route}: the finish panel sits inside its tile, clear of everything else on it`, async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await openWithFeed(page, route, finishedFrame({ headsUp: false }));
    await shoot(page, `${route.split("/").pop()}-finished`);

    const tiles = await page.locator(".pilot-tile:not(.pilot-tile--empty)").all();
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) {
      const tileBox = await tile.boundingBox();
      const panel = await tile.locator(".pilot-tile__finish").boundingBox();
      expect(panel.x).toBeGreaterThanOrEqual(tileBox.x);
      expect(panel.y).toBeGreaterThanOrEqual(tileBox.y);
      expect(panel.x + panel.width).toBeLessThanOrEqual(tileBox.x + tileBox.width);
      expect(panel.y + panel.height).toBeLessThanOrEqual(tileBox.y + tileBox.height);

      for (const selector of [".pilot-tile__identity-pill", ".pilot-tile__channel", ".pilot-tile__deltas", ".pilot-tile__laps", ".pilot-tile__hero", ".pilot-tile__sectors"]) {
        const other = tile.locator(selector);
        if ((await other.count()) === 0) continue;
        const otherBox = await other.first().boundingBox();
        if (!otherBox) continue;
        expect(overlapping(panel, otherBox), `${selector} is under the finish panel`).toBe(false);
      }
    }
    expect(errors).toEqual([]);
  });
}

test("a qualifying finish shows the heat's window and the standing, with the movement chip", async ({ page }) => {
  await openWithFeed(page, "/overlay/pilot-grid-6", finishedFrame({ headsUp: false }));

  await expect(page.locator(".pilot-tile__finish")).toHaveCount(6);
  const titles = await page.locator(".pilot-tile__finish-title").allTextContents();
  expect(titles).toEqual(Array(6).fill("Finished"));
  const times = await page.locator(".pilot-tile__finish-figure").allTextContents();
  expect(times).toEqual(Array(5).fill("1:41.982"));
  await expect(page.locator(".pilot-tile__finish-label", { hasText: "No 3-lap time" })).toHaveCount(1);

  // The fixture's racing pilots are the top six of the board.
  const standings = await page.locator(".pilot-tile__finish-place").allTextContents();
  expect([...standings].sort()).toEqual(["P1", "P2", "P3", "P4", "P5", "P6"]);
  // The chip moves into the panel; it is never in both places.
  await expect(page.locator(".pilot-tile__places")).toHaveCount(0);
});

test("a heads-up finish shows the place and no qualifying standing", async ({ page }) => {
  await openWithFeed(page, "/overlay/pilot-grid-6", finishedFrame({ headsUp: true }));

  const titles = await page.locator(".pilot-tile__finish-title").allTextContents();
  expect([...titles].sort()).toEqual(
    ["1st", "2nd", "3rd", "4th", "5th", "6th"].map((place) => `Finished ${place}`)
  );
  await expect(page.locator(".pilot-tile__finish-standing")).toHaveCount(0);
});

test("a heads-up pilot short of the distance shows DNF, with the laps they did fly", async ({ page }) => {
  await openWithFeed(page, "/overlay/pilot-grid-6", finishedFrame({ headsUp: true, dnf: true }));
  await shoot(page, "pilot-grid-6-dnf");

  const panels = await page.locator(".pilot-tile__finish").evaluateAll((els) =>
    els.map((el) => [el.querySelector(".pilot-tile__finish-title").textContent, el.querySelector(".pilot-tile__finish-time").textContent])
  );
  const dnfs = panels.filter(([title]) => title === "DNF").map(([, time]) => time);
  expect([...dnfs].sort()).toEqual(["2 laps in58.123", "No laps"]);
  expect(panels.filter(([title]) => title.startsWith("Finished"))).toHaveLength(4);
});

// The tower's column headers are 14px, and the rail beside the four-pilot grid gives the
// tower its narrowest columns. Every scoring label the server words ("2 LAP", "AVG 3", "TOTAL",
// "POINTS") has to sit on one line in its column there, or the header band grows and moves
// every row beneath it.
for (const label of ["2 LAP", "AVG 3", "TOTAL", "POINTS"]) {
  test(`the rail tower's "${label}" header is 14px and fits its column on one line`, async ({ page }) => {
    const { frame } = frameWithReversedFrequencies();
    frame.normalized.derived.liveBoard.sections[0].figureLabel = label;
    await openWithFeed(page, "/overlay/pilot-grid-4", frame);

    const headers = await page.evaluate(() =>
      [...document.querySelectorAll(".overlay-rail .timing-tower__header-cell")]
        .filter((cell) => cell.textContent)
        .map((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          const style = getComputedStyle(cell);
          return {
            label: cell.textContent,
            px: parseFloat(style.fontSize),
            lines: range.getClientRects().length,
            textWidth: range.getBoundingClientRect().width,
            room: cell.getBoundingClientRect().width - parseFloat(style.paddingRight),
          };
        })
    );
    expect(headers.map((h) => h.label)).toContain(label);
    for (const header of headers) {
      expect(header.px, header.label).toBe(14);
      expect(header.lines, `${header.label} wraps`).toBe(1);
      expect(header.textWidth, `${header.label} overflows its column`).toBeLessThanOrEqual(header.room);
    }
  });
}

test("no finish panel while the race is running", async ({ page }) => {
  await openWithFeed(page, "/overlay/pilot-grid-6", frameWithReversedFrequencies().frame);
  await expect(page.locator(".pilot-tile__finish")).toHaveCount(0);
});

// A lap row's look and its trend dot come from the status the server put on the lap; the
// grid compares no times. The statuses are the server's own (toneLaps) against the fixture's
// event record, with a tie on one pilot's best, which marks both laps.
test("each lap row and trend dot shows the tone the server gave the lap", async ({ page }) => {
  const { toneLaps } = require("../server/services/raceDeltas");
  const { frame } = frameWithReversedFrequencies();
  const { normalized } = frame;
  const record = normalized.derived.eventRecords.fastestLap.ms;
  const [tied, recordHolder] = normalized.derived.displayOrder;
  const lapsOf = (pilotId, offsetsMs) =>
    offsetsMs.map((offset, i) => ({ pilotId, idx: i + 1, lapTimeMs: record + offset }));
  normalized.laps = toneLaps([...lapsOf(tied, [2000, 1000, 1000]), ...lapsOf(recordHolder, [500, 0, 1500])], record);
  await openWithFeed(page, "/overlay/solo/pilot-grid", frame);
  await shoot(page, "pilot-grid-lap-tones");

  const tileOf = (pilotId) => {
    const name = normalized.pilots.find((p) => p.id === pilotId).name.toUpperCase();
    return page.locator(".pilot-tile", { has: page.locator(".pilot-tile__name-inner", { hasText: name }) });
  };
  const looks = (tile) =>
    tile.evaluate((el) => ({
      rows: [...el.querySelectorAll(".pilot-tile__lap")].map((row) => row.className.replace("pilot-tile__lap ", "")),
      times: [...el.querySelectorAll(".pilot-tile__lap-time")].map((time) => getComputedStyle(time).backgroundColor),
      dots: [...el.querySelectorAll(".pilot-tile__sparkline-svg circle")].map((dot) => getComputedStyle(dot).fill),
    }));

  const tiedLooks = await looks(tileOf(tied));
  expect(tiedLooks.rows).toEqual(["pilot-tile__lap--regular", "pilot-tile__lap--personal-best", "pilot-tile__lap--personal-best"]);
  const holderLooks = await looks(tileOf(recordHolder));
  expect(holderLooks.rows).toEqual(["pilot-tile__lap--regular", "pilot-tile__lap--record", "pilot-tile__lap--regular"]);
  // Three tones, three different pills.
  expect(new Set([tiedLooks.times[0], tiedLooks.times[1], holderLooks.times[1]]).size).toBe(3);
  // A best's dot is its pill's colour; an ordinary lap's is neither.
  expect(tiedLooks.dots.slice(1), "personal-best dots").toEqual([tiedLooks.times[1], tiedLooks.times[1]]);
  expect(holderLooks.dots[1], "the record's dot").toBe(holderLooks.times[1]);
  expect(holderLooks.dots[2], "ordinary dots alike").toBe(holderLooks.dots[0]);
  expect([tiedLooks.times[1], holderLooks.times[1]], "an ordinary dot is no best's colour").not.toContain(holderLooks.dots[0]);
});

// A race short of the grid's six cells draws the event's logo in each cell it leaves empty; an
// event with no logo leaves them bare.
test("a five-pilot race on the six-pilot grid shows the event's logo in the empty cell, and nothing without one", async ({ page }) => {
  // Tiles are placed by receiver, so each of the five has a channel.
  const frame = buildFeedFrame({ pilotCount: 5 });
  const RACEBAND = [5658, 5695, 5732, 5769, 5806];
  frame.normalized.pilots.forEach((pilot, idx) => (pilot.videoFrequency = RACEBAND[idx]));
  await openWithFeed(page, "/overlay/pilot-grid-6", frame);
  const marks = page.locator(".pilot-tile .pilot-tile__mark");
  await expect(marks).toHaveCount(1);
  await expect(marks).toHaveAttribute("src", /\/media\/eventLogo\?id=1$/);
  await expect.poll(() => marks.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await shoot(page, "pilot-grid-6-five-with-logo");

  frame.normalized.event.logo = null;
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await openWithFeed(page, "/overlay/pilot-grid-6", frame);
  await expect(page.locator(".pilot-tile .pilot-tile__mark")).toHaveCount(0);
});
