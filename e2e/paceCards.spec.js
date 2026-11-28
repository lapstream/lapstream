// Pace cards layout checks, in a real browser at the real canvas size.
//
// The bug these guard is invisible in the source and invisible in a green build: the
// widget's inner box takes the shared panel from styles/overlays/scenes.css -- a surface
// and a hairline -- and the four cards it holds each bring a surface of
// their own. On a dark scene a slab behind four dark cards looks like the scene, so it
// only shows on a keyed source or a light backdrop, which is exactly where a broadcast
// graphic must not fail. Nothing but a rendered page can say which rule won.
const { test, expect } = require("@playwright/test");
const { openOverlay } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

test.describe("pace cards", () => {
  test("the cards sit on the scene, not on a panel of their own", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await openOverlay(page, "/overlay/solo/pace-cards", ".pace-card");
    // A LIGHT backdrop on purpose. The panel this guards against is dark, so on the usual
    // near-black stand-in it would be invisible in the screenshot as well as in the
    // assertions -- which is how it survived this long.
    await page.addStyleTag({ content: "html,body{background:#e2e8f0 !important;}" });
    await shoot(page, "pace-cards");

    const panel = page.locator(".pace-cards");
    const styles = await panel.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        background: cs.backgroundColor,
        borderTopWidth: cs.borderTopWidth,
        borderTopStyle: cs.borderTopStyle,
      };
    });

    // "transparent" resolves to rgba(0, 0, 0, 0); any opaque surface has alpha 1.
    expect(styles.background).toBe("rgba(0, 0, 0, 0)");
    expect(styles.borderTopStyle === "none" || styles.borderTopWidth === "0px").toBe(true);

    // The cards themselves keep theirs -- the panel going is not the whole graphic going.
    const cardBackground = await page
      .locator(".pace-card")
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(cardBackground).not.toBe("rgba(0, 0, 0, 0)");

    expect(errors).toEqual([]);
  });

  test("a movement chip never pushes the card wider than its neighbours", async ({ page }) => {
    await openOverlay(page, "/overlay/solo/pace-cards", ".pace-card");

    // The chip is `flex-shrink: 0` beside a truncating callsign, so a long name plus a
    // chip has to ellipse the name rather than widen the card. Cards are a fixed 480px
    // and the row does not wrap, so any card out of line means the header overflowed.
    const widths = await page
      .locator(".pace-card")
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
    expect(widths.length).toBeGreaterThan(0);
    expect(new Set(widths).size).toBe(1);

    // And the header must not spill out of the card it is in.
    const overflow = await page.locator(".pace-card").evaluateAll((els) =>
      els.map((el) => {
        const header = el.querySelector(".pace-card__header");
        return Math.round(header.getBoundingClientRect().right - el.getBoundingClientRect().right);
      })
    );
    overflow.forEach((px) => expect(px).toBeLessThanOrEqual(0));
  });

  test("the three metric cells line up across every card", async ({ page }) => {
    await openOverlay(page, "/overlay/solo/pace-cards", ".pace-card");

    // The point of `grid-template-columns: repeat(3, 1fr)` over flex: cells must not size
    // to their own content, or a card showing "1:38.402" puts its columns somewhere a card
    // showing "-" does not, and a row of four stops reading as one graphic. Measured as
    // offsets from each card's own left edge, since the cards sit at different x.
    const offsets = await page.locator(".pace-card").evaluateAll((els) =>
      els.map((el) => {
        const left = el.getBoundingClientRect().left;
        return Array.from(el.querySelectorAll(".pace-card-metric")).map((cell) =>
          Math.round(cell.getBoundingClientRect().left - left)
        );
      })
    );
    expect(offsets.length).toBeGreaterThan(0);
    offsets.forEach((cells) => expect(cells).toHaveLength(3));
    // Every card lays its three cells out identically.
    offsets.forEach((cells) => expect(cells).toEqual(offsets[0]));
  });

  // Six pilots on a 1920 canvas leave each card about 300px against the 480 it asks for,
  // and at that width three lap times at full size ran into each other -- "1:10.371" and
  // "+7.328" literally overlapping. The container query that fixes it is keyed on the
  // CARD, which no media query could do: the canvas is 1920 in both cases and it is the
  // pilot count that changed. Overlap is invisible to a build and to every unit test.
  test("metric figures never overlap, however many pilots share the canvas", async ({ page }) => {
    await openOverlay(page, "/overlay/solo/pace-cards?limit=6", ".pace-card");

    const overlaps = await page.locator(".pace-card").evaluateAll((els) =>
      els.flatMap((el) => {
        const boxes = Array.from(el.querySelectorAll(".pace-card-metric__value")).map((v) =>
          v.getBoundingClientRect()
        );
        // Neighbouring figures, left to right: the right edge of one must not pass the
        // left edge of the next.
        return boxes.slice(1).map((box, i) => Math.round(boxes[i].right - box.left));
      })
    );
    expect(overlaps.length).toBeGreaterThan(0);
    overlaps.forEach((px) => expect(px).toBeLessThanOrEqual(0));
  });
});
