import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

const LOGO_FOR_DARK_THEME = "https://media.base44.com/images/public/69caf8088ce80d700995055d/d9e1bfd19_14.png";
const LOGO_FOR_LIGHT_THEME = "https://media.base44.com/images/public/69caf8088ce80d700995055d/fe23fb751_15.png";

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