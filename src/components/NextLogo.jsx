import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

const LOGO_FOR_DARK_THEME = "/next-logo-white.webp";
const LOGO_FOR_LIGHT_THEME = "/next-logo-black.webp";

export default function NextLogo({ size = "md", className = "" }) {
  const sizes = { sm: "h-6", md: "h-8", lg: "h-10", xl: "h-14", "2xl": "h-20", hero: "h-36", footer: "h-24", header: "h-14" };
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const src = mounted && resolvedTheme === "light" ? LOGO_FOR_LIGHT_THEME : LOGO_FOR_DARK_THEME;

  return (
    <img
      src={src}
      alt="Next Agência"
      className={`${sizes[size] || sizes.md} w-auto object-contain transition-all duration-200 ${className}`}
    />
  );
}