// The least a menu is kept from the window's edges, and from what it opens beside.
export const MENU_MARGIN = 8;
const GAP = 6;

// Where a menu of `size` ({ width, height }) opened from `anchor` (a button's getBoundingClientRect)
// goes in `room`, the window's { width, height }: to the right of it, level with its top, moved up
// or left only as far as keeps it on the screen. Beside, not under, as a tall menu has no room under
// most of a list's buttons, and over them it would cover the page's top.
export function menuPlace(anchor, size, room) {
  return {
    left: Math.max(MENU_MARGIN, Math.min(anchor.right + GAP, room.width - size.width - MENU_MARGIN)),
    top: Math.max(MENU_MARGIN, Math.min(anchor.top, room.height - size.height - MENU_MARGIN)),
  };
}

// As menuPlace, but level with the button's left and clear of the `row` it is in, so that what the menu changes there stays in view: under
// it, or over it where there is no room below.
export function clearOf(row, button, size, room) {
  const under = row.bottom + GAP;
  const fits = under + size.height <= room.height - MENU_MARGIN;
  return {
    left: Math.max(MENU_MARGIN, Math.min(button.left, room.width - size.width - MENU_MARGIN)),
    top: Math.max(MENU_MARGIN, fits ? under : row.top - GAP - size.height),
  };
}
