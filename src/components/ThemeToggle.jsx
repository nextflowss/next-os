import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

export default function ThemeToggle({ fixed = false }) {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme !== "light";

  return (
    <div
      className={`flex items-center gap-2 rounded-full border border-border bg-card/90 p-2 shadow-xl backdrop-blur ${
        fixed ? "fixed right-4 top-24 z-50 sm:right-6" : ""
      }`}
    >
      <button
        type="button"
        onClick={() => setTheme("light")}
        className={`flex h-10 w-10 items-center justify-center rounded-full transition-all ${
          !isDark ? "bg-next-pink text-white" : "text-foreground/50 hover:text-foreground"
        }`}
        aria-label="Ativar tema claro"
      >
        <Sun className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => setTheme("dark")}
        className={`flex h-10 w-10 items-center justify-center rounded-full transition-all ${
          isDark ? "bg-next-pink text-white" : "text-foreground/50 hover:text-foreground"
        }`}
        aria-label="Ativar tema escuro"
      >
        <Moon className="h-4 w-4" />
      </button>
    </div>
  );
}