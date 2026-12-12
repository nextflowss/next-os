// @ts-nocheck
import { MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function CompactActionsMenu({ items = [], label = "Mais ações", align = "end", className = "" }) {
  const visible = items.filter((item) => item && item.hidden !== true);
  if (!visible.length) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          onClick={(event) => event.stopPropagation()}
          className={`os-compact-actions-trigger inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary/60 text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-next-pink/50 ${className}`}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} collisionPadding={12} className="os-compact-actions-content min-w-52 border-border bg-card text-foreground">
        {visible.map((item, index) => item.separator ? (
          <DropdownMenuSeparator key={item.key || `separator-${index}`} className="bg-border" />
        ) : (
          <DropdownMenuItem
            key={item.key || item.label || index}
            disabled={item.disabled}
            onSelect={() => {
              if (!item.disabled) item.onSelect?.();
            }}
            className={`os-compact-actions-item ${item.danger ? "text-red-400 focus:bg-red-500/10 focus:text-red-300" : ""}`}
          >
            {item.icon ? <item.icon className="mr-2 h-4 w-4" /> : null}
            <span>{item.label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
