import { useCallback, useEffect } from "react";
import { useBlocker } from "react-router-dom";

// Keeps a page with unsaved changes from being left by mistake. `unsaved` is a ref of whether there are any, as a page may
// save and move on before it is drawn again. A link, or Back, waits in the blocker this returns for the page to ask, except
// where `isLeaving(now, next)` says the place it goes to is no other page. For a tab closed or loaded again, the browser
// asks in its own words.
export default function useAskBeforeLeaving(unsaved, isLeaving) {
  useEffect(() => {
    const ask = (e) => {
      if (unsaved.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);
  return useBlocker(useCallback(({ currentLocation, nextLocation }) => unsaved.current && isLeaving(currentLocation, nextLocation), [unsaved, isLeaving]));
}
