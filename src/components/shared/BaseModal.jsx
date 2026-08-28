import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export function BaseModal({ open, onOpenChange, title, description, children, className }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("os-modal-panel os-base-modal-panel flex max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-2xl flex-col overflow-hidden rounded-2xl border-border bg-card p-4 text-foreground sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)] sm:p-6", className)}>
        <DialogHeader className="os-modal-header shrink-0 pr-10">
          <DialogTitle className="text-xl font-black text-foreground">{title}</DialogTitle>
          {description ? (
            <DialogDescription className="text-sm text-muted-foreground">{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="os-modal-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}