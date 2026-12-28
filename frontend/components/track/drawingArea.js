// The size of the map's drawing area, `aspect` times as wide as it is high: as wide as its panel, unless
// that would make it taller than the window has room for. 19rem is what is above and below it on the page.
export const drawingArea = (aspect) => ({ aspectRatio: aspect, maxWidth: `max(20rem, calc((100dvh - 19rem) * ${aspect}))` });
