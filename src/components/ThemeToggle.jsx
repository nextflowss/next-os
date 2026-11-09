import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

const SIZES = {
  xs: { pill: "p-0.5 gap-0.5", btn: "h-5 w-5", icon: "h-2.5 w-2.5" },
  sm: { pill: "p-0.5 gap-0.5", btn: "h-6 w-6", icon: "h-3 w-3" },
  md: { pill: "p-1 gap-1",   btn: "h-8 w-8", icon: "h-3.5 w-3.5" },
};

/**
 * @param {{ fixed?: boolean, compact?: boolean, size?: "xs" | "sm" | "md" }} props
 */
export default function ThemeToggle({ fixed = false, compact = false, size }) {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme !== "light";

  // backward compat: compact → "sm", else default "sm" (was previously "md" / large)
  const resolvedSize = size || (compact ? "sm" : "sm");
  const s = SIZES[resolvedSize] || SIZES.sm;

  return (
    <div
      className={`inline-flex items-center rounded-full border border-border bg-card/90 ${s.pill} shadow-md backdrop-blur${
        fixed ? " site-fixed-theme-toggle fixed right-3 top-[96px] z-50 sm:right-4 sm:top-[104px]" : ""
      }`}
    >
      <button
        type="button"
        onClick={() => setTheme("light")}
        className={`flex ${s.btn} items-center justify-center rounded-full transition-all ${
          !isDark ? "bg-next-pink text-white" : "text-foreground/50 hover:text-foreground"
        }`}
        aria-label="Ativar tema claro"
      >
        <Sun className={s.icon} />
      </button>
      <button
        type="button"
        onClick={() => setTheme("dark")}
        className={`flex ${s.btn} items-center justify-center rounded-full transition-all ${
          isDark ? "bg-next-pink text-white" : "text-foreground/50 hover:text-foreground"
        }`}
        aria-label="Ativar tema escuro"
      >
        <Moon className={s.icon} />
      </button>
    </div>
  );
}
