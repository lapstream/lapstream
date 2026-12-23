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
