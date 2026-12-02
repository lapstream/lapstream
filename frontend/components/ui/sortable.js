import { useEffect, useRef, useState } from "react";

// Dragging items of a list into a new order, by pointer, for a list laid out in any grid.
//
// An item's grip calls `start(event, index)` on pointerdown. The slots' boxes are measured then
// and held for the drag: the list keeps its length (a placeholder takes the item's place), so the
// slots don't move, and the target is the slot nearest the pointer. Rather than the browser's
// drag and drop, which can't draw a placeholder that holds still while the other items move
// round it. The pointer is followed on the window, since the grip that started the drag leaves
// its slot with the item. Escape puts the item back.
//
// `drag` is null, or { from, to, x, y, offsetX, offsetY, width, height }: the item's index, the
// slot it would land in, the pointer, where on the item it was picked up, and its size.
// `orderOf(items)` is the items as they would be after the drop, with `null` at the
// placeholder's slot. `onDrop(from, to)` runs when an item is let go in a new slot.
export function useSortable(onDrop) {
  const [drag, setDrag] = useState(null);
  const dragRef = useRef(null);
  const onDropRef = useRef(onDrop);
  const slots = useRef([]);
  const itemRefs = useRef(new Map());
  onDropRef.current = onDrop;

  const update = (next) => {
    dragRef.current = next;
    setDrag(next);
  };

  // Each displayed slot's element, by its place in the list as drawn.
  const register = (index) => (element) => {
    if (element) itemRefs.current.set(index, element);
    else itemRefs.current.delete(index);
  };

  const start = (event, index) => {
    if (event.button !== 0) return;
    event.preventDefault();
    slots.current = [...itemRefs.current.entries()].sort(([a], [b]) => a - b).map(([, element]) => element.getBoundingClientRect());
    const box = slots.current[index];
    update({ from: index, to: index, x: event.clientX, y: event.clientY, offsetX: event.clientX - box.left, offsetY: event.clientY - box.top, width: box.width, height: box.height });
  };

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return undefined;
    const nearestSlot = (x, y) =>
      slots.current.reduce(
        (best, box, index) => {
          const distance = Math.hypot(x - (box.left + box.width / 2), y - (box.top + box.height / 2));
          return distance < best.distance ? { index, distance } : best;
        },
        { index: 0, distance: Infinity }
      ).index;
    const onMove = (event) => update({ ...dragRef.current, x: event.clientX, y: event.clientY, to: nearestSlot(event.clientX, event.clientY) });
    const onUp = () => {
      const { from, to } = dragRef.current;
      update(null);
      if (to !== from) onDropRef.current(from, to);
    };
    const onKey = (event) => event.key === "Escape" && update(null);
    const cancel = () => update(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onKey);
    };
  }, [dragging]);

  const orderOf = (items) => {
    if (!drag) return items;
    const rest = items.filter((_, index) => index !== drag.from);
    return [...rest.slice(0, drag.to), null, ...rest.slice(drag.to)];
  };

  return { drag, register, orderOf, start };
}

// The list with the item at `from` moved to `to`.
export function moveItem(items, from, to) {
  const rest = items.filter((_, index) => index !== from);
  return [...rest.slice(0, to), items[from], ...rest.slice(to)];
}
