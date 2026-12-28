import { useRef } from "react";
import { TIMING_POINT_COLOUR } from "@/lib/trackPath";
import { labelTransform } from "./labelPlaces";

// Keeps `labels` over their places as the view turns: `hold(key)` is the ref of each one's element, and `place` puts
// them all where they go, for the scene to call each time it draws.
export function usePlacedLabels(labels) {
  const nodes = useRef(new Map());
  const place = ({ toScreen }) =>
    labels.forEach((label) => {
      const node = nodes.current.get(label.key);
      if (!node) return;
      const transform = labelTransform(label, toScreen);
      node.style.visibility = transform ? "visible" : "hidden";
      node.style.transform = transform ?? "";
    });
  const hold = (key) => (node) => {
    if (node) nodes.current.set(key, node);
    else nodes.current.delete(key);
  };
  return { place, hold };
}

const LABEL = "absolute left-0 top-0 flex cursor-grab items-center justify-center rounded-full font-semibold leading-none";

export function SceneLabel({ label, selected, hold }) {
  const { kind, id, index, level, text, start } = label;
  if (kind === "controlPoint") {
    return <span ref={hold} data-control-point={index} className={`${LABEL} h-2.5 w-2.5 ring-2 ${selected ? "bg-selected ring-selected" : `ring-primary ${index ? "bg-card" : "bg-white"}`} after:absolute after:-inset-2`} />;
  }
  if (kind === "timingPoint") {
    return (
      <span ref={hold} data-timing-point={id} className={`${LABEL} h-6 w-6 text-xs text-white ring-white ${selected ? "ring-4" : "ring-2"}`} style={{ background: TIMING_POINT_COLOUR }}>
        {text}
      </span>
    );
  }
  return (
    <span ref={hold} data-obstacle={id} data-level={level} className={`${LABEL} h-[18px] px-1.5 text-xs ${selected ? "bg-selected text-black" : "bg-secondary text-foreground"}`}>
      {start ? `S/F · ${text}` : text}
    </span>
  );
}

// Which label is of what is `selected`.
export function isSelected({ kind, id, index, level }, selected, { course }) {
  if (kind === "controlPoint") return selected?.kind === "controlPoint" && selected.index === index;
  if (kind === "timingPoint") return selected?.id === id;
  const pass = selected?.kind === "pass" ? course[selected.index] : null;
  return pass?.obstacle === id && pass.level === level;
}
