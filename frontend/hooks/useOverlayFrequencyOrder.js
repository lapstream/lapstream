import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

// Compare two arrays element by element.
function listsMatch(left = [], right = []) {
  if (left === right) return true;
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  return left.every((value, idx) => value === right[idx]);
}

// Fetch the shared overlay order and the video-wall slot map from the server. The order is
// derived server-side from the slots, and the server sends both already cleaned (one
// channel per slot, nine slots), so they are used as sent. Both are empty until the first
// fetch lands, which the overlays read as "nothing configured".
export default function useOverlayFrequencyOrder() {
  const [state, setState] = useState({ frequencyOrder: [], videoSlots: [] });
  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    let active = true;
    // Failures are ignored: an overlay keeps whatever it last had.
    const load = async () => {
      try {
        const order = await api.get("/api/overlay-order", { cache: "no-store" });
        if (!active) return;
        const { overlayFrequencyOrder: frequencyOrder, overlayVideoSlots: videoSlots } = order;
        const prev = stateRef.current;
        if (!listsMatch(prev.frequencyOrder, frequencyOrder) || !listsMatch(prev.videoSlots, videoSlots)) {
          setState({ frequencyOrder, videoSlots });
        }
      } catch (_) {
        // ignore
      }
    };
    load();
    const timer = setInterval(load, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return state;
}
