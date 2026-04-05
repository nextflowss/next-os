import type { ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface BaseModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}

export function BaseModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
}: BaseModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "max-h-[92vh] max-w-2xl overflow-y-auto rounded-2xl border-border bg-card p-6 text-white",
          className,
        )}
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="text-xl font-black text-white">{title}</DialogTitle>
          {description ? (
            <DialogDescription className="text-sm text-white/40">
              {description}
            </DialogDescription>
          ) : null}
        </DialogHeader>

        {children}
      </DialogContent>
    </Dialog>
  );
}
