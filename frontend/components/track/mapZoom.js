// How far into the 2D map someone has zoomed, and where: `zoom`, 1 for the whole of it, and `middle`, the place in the
// middle of the view as fractions of the drawing area.
export const WHOLE_MAP = { zoom: 1, middle: [0.5, 0.5] };

const CLOSEST = 8;
// A little past the map's edge, so that what is there can be brought out from under the buttons.
const PAST_THE_EDGE = 1.2;

function within(zoom, middle) {
  const most = 0.5 * (1 - 1 / zoom) * PAST_THE_EDGE;
  return { zoom, middle: middle.map((v) => Math.min(0.5 + most, Math.max(0.5 - most, v))) };
}

// `view` zoomed `times` closer, keeping the place `at` where it is on the screen: what is under the pointer, or the middle.
export function zoomed({ zoom, middle }, times, at = middle) {
  const next = Math.min(CLOSEST, Math.max(1, zoom * times));
  return within(next, middle.map((v, axis) => at[axis] + ((v - at[axis]) * zoom) / next));
}

// `view` moved by `by`, in fractions of the drawing area.
export const panned = ({ zoom, middle }, by) => within(zoom, middle.map((v, axis) => v + by[axis]));

// How much closer a turn of the wheel goes. A pinch on a trackpad comes as a wheel with Ctrl held, in much smaller steps.
export const timesFor = ({ deltaY, deltaMode, ctrlKey }) => Math.exp(-Math.max(-150, Math.min(150, deltaY * (deltaMode ? 30 : 1))) * (ctrlKey ? 0.01 : 0.002));
