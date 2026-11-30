// Overlay layout checks, in a real browser at the real canvas size.
//
// These deliberately assert GEOMETRY rather than compare images. The feed is live and
// non-deterministic -- an NDJSON capture replayed on a shifted clock, or a mock with a
// random seed -- so a pixel baseline would fail on every run for reasons that have nothing
// to do with the code. What can be checked without deciding what the data says is that the
// pieces line up with each other, which is the class of bug that is invisible in the
// source and that nobody has been able to catch here before.
//
// Every test also writes a PNG to .screenshots/ so the overlay can simply be looked at.
// That is half the point; the assertions are the half that survives without a human.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { darken, openOnFrame, openOverlay } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

// Opens an overlay over a stand-in for the video these are composited over. Without it a
// transparent overlay screenshots onto white, which is the one background it will never be
// seen against.
async function openOverVideo(page, route, readySelector) {
  await openOverlay(page, route, readySelector);
  await darken(page);
}

test.describe("pace spread", () => {
  test("axis, gridlines and dots share one scale", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await openOverVideo(page, "/overlay/solo/pace-spread", ".pace-spread__row");
    await shoot(page, "pace-spread");

    // The whole graphic is the horizontal position of the dots, so the plot column has to
    // start and end at the same x for the axis labels, the gridlines and every row. Three
    // separate CSS rules have to agree about that, and nothing but a rendered page can say
    // whether they do.
    const axis = await page.locator(".pace-spread__axis--top").boundingBox();
    const gridlines = await page.locator(".pace-spread__gridlines").boundingBox();
    const track = await page.locator(".pace-spread__track").first().boundingBox();

    expect(Math.round(gridlines.x)).toBe(Math.round(track.x));
    expect(Math.round(gridlines.x + gridlines.width)).toBe(Math.round(track.x + track.width));
    expect(Math.round(axis.x)).toBe(Math.round(track.x));
    expect(Math.round(axis.width)).toBe(Math.round(track.width));

    expect(errors).toEqual([]);
  });

  test("rows stack without gaps and the graphic fits its canvas", async ({ page }) => {
    await openOverVideo(page, "/overlay/solo/pace-spread", ".pace-spread__row");

    // Rows used to stretch to fill the slot while keeping their own height, which left
    // each pace group as a short block of rows followed by a long stretch of nothing and
    // its label marooned in the middle. Consecutive rows must actually be consecutive.
    //
    // Measured WITHIN each group. Across a group boundary the flex layout rounds, and with
    // a full field shrinking to fit that lands a couple of pixels out -- real, but a
    // different thing from the bug this guards, which stretched rows apart by hundreds.
    const groups = await page.locator(".pace-spread__group").evaluateAll((els) =>
      els.map((group) =>
        [...group.querySelectorAll(".pace-spread__row")].map((row) => {
          const rect = row.getBoundingClientRect();
          return { y: rect.y, height: rect.height };
        })
      )
    );
    expect(groups.flat().length).toBeGreaterThan(1);
    groups.forEach((rows) => {
      for (let i = 1; i < rows.length; i += 1) {
        expect(rows[i].y - (rows[i - 1].y + rows[i - 1].height)).toBeLessThan(1.5);
      }
    });

    // Nothing may overflow the canvas: an OBS browser source has no scrollbars to reveal
    // whatever ran off the edge, it simply loses it.
    const overflow = await page.evaluate(() => ({
      w: document.documentElement.scrollWidth,
      h: document.documentElement.scrollHeight,
    }));
    expect(overflow.w).toBeLessThanOrEqual(1920);
    expect(overflow.h).toBeLessThanOrEqual(1080);
  });
});

test.describe("quad canvas", () => {
  test("puts all four slots on the canvas", async ({ page }) => {
    // Its 960x540 slots plus margin and gap came to 1940x1100, so the right and bottom
    // quadrants lost 20px off their outer edges for seven weeks before anyone saw it.
    await openOverVideo(page, "/overlay/quad", ".timing-tower__row");
    const slots = await page.locator(".overlay-root--quad > .overlay-widget").evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().toJSON())
    );
    expect(slots.length).toBe(4);
    slots.forEach((slot) => {
      expect(slot.right).toBeLessThanOrEqual(1920);
      expect(slot.bottom).toBeLessThanOrEqual(1080);
    });
  });

  test("fits a full field into a 525px quadrant", async ({ page }) => {
    // The pace spread's rows shrink to the slot rather than overflowing it. Every
    // container between the plot and the row needs min-height:0 to allow that -- flex and
    // grid items default to min-height:auto and refuse to shrink below their content, and
    // with it missing on the two containers above the row a 37-pilot field lost its last
    // fourteen pilots off the bottom of the quadrant, silently, behind `overflow: hidden`.
    // The fixture's 30-pilot field, not the dev server's feed: the dots draw only once pilots
    // have pace figures, which the live feed has or hasn't depending on where its race is, so
    // waiting on them timed out in one run in three to five.
    await openOnFrame(page, "/overlay/quad", buildFeedFrame(), ".pace-spread__dot");

    const slot = await page.locator(".overlay-widget--pace-spread").boundingBox();
    const rows = await page.locator(".pace-spread__row").evaluateAll((els) =>
      els.map((el) => {
        const rect = el.getBoundingClientRect();
        return { top: rect.y, bottom: rect.y + rect.height };
      })
    );
    expect(rows.length).toBeGreaterThan(1);
    const last = rows[rows.length - 1];
    expect(last.bottom).toBeLessThanOrEqual(slot.y + slot.height);
  });

  test("fits the track map and its markers into a quadrant", async ({ page }) => {
    // Alone, the map's labels are only kept on the 1920x1080 canvas (trackMap.spec.js); in a
    // quadrant a label past the slot's edge would land on the widget next door. The fixture's
    // frame, because the dev server's event may have no track traced.
    await openOnFrame(page, "/overlay/quad", buildFeedFrame(), ".track-line__edge", 1500);
    await shoot(page, "quad-track-map");

    const slot = await page.locator(".overlay-widget--track-map").boundingBox();
    const drawn = await page.evaluate(() => {
      const svg = document.querySelector(".track-map__svg");
      const edge = document.querySelector(".track-line__edge");
      const origin = svg.getBoundingClientRect();
      return [...document.querySelectorAll(".track-map__marker")]
        .filter((el) => el.style.display !== "none")
        .map((el) => {
          const dot = el.querySelector(".track-map__dot").getBoundingClientRect();
          const label = el.querySelector(".track-map__label").getBoundingClientRect();
          const point = new DOMPoint(dot.left + dot.width / 2 - origin.left, dot.top + dot.height / 2 - origin.top);
          return {
            onLine: edge.isPointInStroke(point),
            box: {
              left: Math.min(dot.left, label.left),
              top: Math.min(dot.top, label.top),
              right: Math.max(dot.right, label.right),
              bottom: Math.max(dot.bottom, label.bottom),
            },
          };
        });
    });
    expect(drawn.length).toBeGreaterThan(1);
    drawn.forEach(({ onLine, box }) => {
      expect(onLine).toBe(true);
      expect(box.left).toBeGreaterThanOrEqual(slot.x);
      expect(box.top).toBeGreaterThanOrEqual(slot.y);
      expect(box.right).toBeLessThanOrEqual(slot.x + slot.width);
      expect(box.bottom).toBeLessThanOrEqual(slot.y + slot.height);
    });
  });
});

test.describe("timing tower", () => {
  test("fills its quadrant on the composite canvas", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await openOverVideo(page, "/overlay/quad", ".timing-tower__row");
    await shoot(page, "quad");

    // The tower is fluid now -- it takes its width from the slot it is mounted in rather
    // than measuring its own columns. On the quad canvas that slot is a 945px quadrant.
    const tower = await page.locator(".timing-tower").boundingBox();
    expect(tower.width).toBeGreaterThan(900);
    expect(tower.width).toBeLessThanOrEqual(945);

    // The metric columns are pinned to the right edge: the name column is the one that
    // absorbs the slack, so the last metric must end where the tower does.
    const lastMetric = await page.locator(".timing-tower__row").first()
      .locator(".timing-tower__metric").last().boundingBox();
    expect(Math.round(tower.x + tower.width - (lastMetric.x + lastMetric.width))).toBeLessThan(2);

    expect(errors).toEqual([]);
  });
});
