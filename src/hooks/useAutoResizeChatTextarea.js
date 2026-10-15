import { useLayoutEffect, useRef } from "react";

// Expand until five to seven lines depending on wrapping; long text scrolls inside.
const MIN_HEIGHT = 48;
const MAX_HEIGHT = 192;

export function useAutoResizeChatTextarea(value, existingRef) {
  const internalRef = useRef(null);
  const ref = existingRef || internalRef;
  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) return undefined;
    const resize = () => {
      textarea.style.height = "auto";
      const scrollHeight = textarea.scrollHeight;
      textarea.style.height = `${Math.max(MIN_HEIGHT, Math.min(scrollHeight, MAX_HEIGHT))}px`;
      textarea.style.overflowY = scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [value, ref]);
  return ref;
}
