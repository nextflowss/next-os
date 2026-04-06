import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

const LOGO_DARK = "https://media.base44.com/images/public/69caf8088ce80d700995055d/e006cb6c7_GRUPOFLOWSS-LOGOTIPO6.png";
const LOGO_LIGHT = "https://media.base44.com/images/public/69caf8088ce80d700995055d/d79ef7da5_GRUPOFLOWSS-LOGOTIPO7.png";

export default function NextLogo({ size = "md", className = "" }) {
  const sizes = { sm: "h-6", md: "h-8", lg: "h-10", xl: "h-14", "2xl": "h-20", hero: "h-36", footer: "h-24", header: "h-14" };
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const src = mounted && resolvedTheme === "light" ? LOGO_LIGHT : LOGO_DARK;

  return (
    <img
      src={src}
      alt="Next Agência"
      className={`${sizes[size] || sizes.md} w-auto object-contain transition-all duration-200 ${className}`}
    />
  );
}