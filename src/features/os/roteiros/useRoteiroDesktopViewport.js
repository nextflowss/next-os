import { useEffect, useState } from "react";

export default function useRoteiroDesktopViewport() {
  const [desktop, setDesktop] = useState(() => window.matchMedia?.("(min-width: 1280px)").matches ?? true);
  useEffect(() => {
    const media = window.matchMedia?.("(min-width: 1280px)");
    if (!media) return;
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return desktop;
}