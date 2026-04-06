import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

export default function NextLogo({ size = "md", className = "" }) {
  const sizes = { sm: "h-6", md: "h-8", lg: "h-10", xl: "h-14", "2xl": "h-20", hero: "h-36", footer: "h-24" };
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // Logo is white — on light mode, invert to black via CSS filter
  const isLight = mounted && resolvedTheme === "light";

  return (
    <img
      src="https://media.base44.com/images/public/user_690cfd9a8607d47dffe143cc/0694b97ad_GRUPOFLOWSS-LOGOTIPO1.png"
      alt="Next Agência"
      className={`${sizes[size] || sizes.md} w-auto object-contain transition-all duration-200 ${className}`}
      style={{ filter: isLight ? "brightness(0)" : "none" }}
    />
  );
}