// An overlay draws in the theme its event names in the feed, and the event's overlay CSS
// beats the theme whatever its selectors: the theme is layered, the overlay CSS is not. The
// event's picked values and scene picture sit between the two.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame, answerFeed, waitForFrame } = require("./fixtures/openOverlay");
const { registryNames } = require("./fixtures/registryNames");

// The relative luminance of `token` as drawn on the overlay's root.
async function rootLuminance(page, token) {
  return page.evaluate((token) => {
    const probe = document.createElement("div");
    probe.style.color = `var(${token})`;
    document.querySelector(".overlay-root").append(probe);
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    context.fillStyle = getComputedStyle(probe).color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    probe.remove();
    const linear = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  }, token);
}

// The fixture frame with its event's id and theme set.
function frameFor(event) {
  const frame = buildFeedFrame();
  frame.normalized.event = { ...frame.normalized.event, ...event };
  return frame;
}

test("an overlay draws in its event's theme: the light one puts dark text on a light panel", async ({ page }) => {
  await page.route(/:3001\/|\/api\//, (route) => route.fulfill({ status: 404, body: "" }));
  await openOnFrame(page, "/overlay/solo/session-title?bg=0", frameFor({ overlayTheme: "default" }));
  expect(await rootLuminance(page, "--overlay-panel")).toBeLessThan(await rootLuminance(page, "--overlay-text"));

  await openOnFrame(page, "/overlay/solo/session-title?bg=0", frameFor({ overlayTheme: "light" }));
  await expect(page.locator(".overlay-root")).toHaveAttribute("data-overlay-theme", "light");
  expect(await rootLuminance(page, "--overlay-panel")).toBeGreaterThan(await rootLuminance(page, "--overlay-text"));
});

test("the event's overlay CSS beats its theme with a plainer selector", async ({ page }) => {
  await page.route(/:3001\/|\/api\//, (route) => {
    const css = ".overlay-root { --overlay-panel: #000000; }";
    if (route.request().url().includes("/media/overlayCss?key=9")) return route.fulfill({ status: 200, contentType: "text/css", body: css });
    return route.fulfill({ status: 404, body: "" });
  });
  await openOnFrame(page, "/overlay/solo/session-title?bg=0", frameFor({ id: 9, overlayTheme: "light" }));
  await expect.poll(() => rootLuminance(page, "--overlay-panel")).toBe(0);
});

test("a picked theme value beats the theme, and the event's overlay CSS beats a picked value", async ({ page }) => {
  await page.route(/:3001\/|\/api\//, (route) => {
    const css = ".overlay-root { --overlay-text: #000000; }";
    if (route.request().url().includes("/media/overlayCss?key=9")) return route.fulfill({ status: 200, contentType: "text/css", body: css });
    return route.fulfill({ status: 404, body: "" });
  });
  const overlayThemeValues = { panel: "#ffffff", text: "#ffffff" };
  await openOnFrame(page, "/overlay/solo/session-title?bg=0", frameFor({ id: 9, overlayTheme: "green-and-gold", overlayThemeValues }));
  await expect.poll(() => rootLuminance(page, "--overlay-panel")).toBe(1);
  await expect.poll(() => rootLuminance(page, "--overlay-text")).toBe(0);
});

// One setting for every graphic's typeface: a widget that names a font itself would ignore it.
for (const name of registryNames()) {
  test(`${name} draws all its text in the font the event's overlay CSS names`, async ({ page }) => {
    await page.route(/:3001\/|\/api\//, (route) => {
      const css = '.overlay-root { --overlay-font: "Their Font", serif; }';
      if (route.request().url().includes("/media/overlayCss?key=9")) return route.fulfill({ status: 200, contentType: "text/css", body: css });
      return route.fulfill({ status: 404, body: "" });
    });
    await answerFeed(page, frameFor({ id: 9 }));
    await page.goto(`/overlay/solo/${name}?bg=0`);
    await waitForFrame(page);
    // The fonts of every element with words of its own.
    const fonts = () =>
      page.locator(".overlay-root").evaluate((root) => {
        const worded = [...root.querySelectorAll("*")].filter((el) => [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()));
        return [...new Set(worded.map((el) => getComputedStyle(el).fontFamily))];
      });
    await expect.poll(fonts).toEqual(['"Their Font", serif']);
  });
}

// The event's own scene picture takes the theme's place behind the overlay, and its overlay CSS
// still beats it.
test("the event's scene picture replaces the theme's, and the event's overlay CSS beats it", async ({ page }) => {
  let css = "";
  await page.route(/:3001\/|\/api\//, (route) => {
    if (css && route.request().url().includes("/media/overlayCss?key=9")) return route.fulfill({ status: 200, contentType: "text/css", body: css });
    return route.fulfill({ status: 404, body: "" });
  });
  const background = () => page.locator(".overlay-root").evaluate((root) => getComputedStyle(root).backgroundImage);
  await openOnFrame(page, "/overlay/solo/session-title", frameFor({ id: 9, overlayTheme: "green-and-gold" }));
  await expect.poll(background).toContain("bg-green-and-gold.jpg");

  const sceneImage = { src: "/media/eventScene?id=9&v=1" };
  await openOnFrame(page, "/overlay/solo/session-title", frameFor({ id: 9, overlayTheme: "green-and-gold", sceneImage }));
  await expect.poll(background).toContain("/media/eventScene?id=9");

  css = ".overlay-root { --overlay-scene-image: none; }";
  await openOnFrame(page, "/overlay/solo/session-title", frameFor({ id: 9, overlayTheme: "green-and-gold", sceneImage }));
  await expect.poll(background).toBe("none");
});
