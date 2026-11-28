import { useEffect } from "react";

export default function useBodyBackground({ transparent }) {
  useEffect(() => {
    if (typeof document === "undefined") return;
    const body = document.body;
    const previous = body.style.backgroundColor;
    body.style.backgroundColor = transparent ? "transparent" : "";
    return () => {
      body.style.backgroundColor = previous;
    };
  }, [transparent]);
}
