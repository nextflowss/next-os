import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export function BaseModal({ open, onOpenChange, title, description, children, className = undefined, scroll = true }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("os-modal-panel os-base-modal-panel flex max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-2xl flex-col overflow-hidden rounded-2xl border-border bg-card p-4 text-foreground sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)] sm:p-6", className)}>
        <DialogHeader className="os-modal-header shrink-0 pr-10">
          <DialogTitle className="os-modal-title text-lg font-bold text-foreground">{title}</DialogTitle>
          {description ? (
            <DialogDescription className="text-sm text-muted-foreground">{description}</DialogDescription>
          ) : <DialogDescription className="sr-only">Detalhes e ações de {title}</DialogDescription>}
        </DialogHeader>
        <div className={cn(
          "os-modal-scroll min-h-0 flex-1",
          scroll ? "overflow-y-auto overflow-x-hidden overscroll-contain" : "overflow-hidden",
        )}>
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}