import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider, useRouteError } from "react-router-dom";
// The admin's fonts and the overlays' (Barlow; only they use 800), bundled because venues often
// have no internet. Imported here, not from globals.css: Tailwind inlines CSS imports without
// rebasing their font URLs, so the build could not find the files.
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow/800.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";
import "@fontsource/barlow-semi-condensed/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "../styles/globals.css";
import App from "./App.jsx";

// This kind of router shows a page's error in a page of its own, which would go out on a stream from an overlay. Thrown on,
// it leaves the page empty.
function Rethrow() {
  throw useRouteError();
}

// It is only this kind that can hold up a link or Back, for a page to ask about unsaved changes first
// (hooks/useAskBeforeLeaving.js).
const router = createBrowserRouter([{ path: "*", element: <App />, errorElement: <Rethrow /> }]);

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
