import NextLogo from "@/components/NextLogo";

export function AIAssistantAvatar({ size = "md", className = "" }) {
  const box = size === "sm" ? "h-7 w-7 rounded-lg" : "h-8 w-8 rounded-xl";
  const logoSize = size === "sm" ? "sm" : "sm";

  return (
    <div
      aria-label="Next IA"
      className={`flex flex-shrink-0 items-center justify-center overflow-hidden border border-border bg-background/80 px-1 shadow-sm ${box} ${className}`}
    >
      <NextLogo size={logoSize} className="max-h-[70%] max-w-full" />
    </div>
  );
}

export default AIAssistantAvatar;
