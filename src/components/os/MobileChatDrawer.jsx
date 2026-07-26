import { X } from "lucide-react";

export function MobileChatDrawer({ open, onClose, children }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true" aria-label="Conversas">
      <button type="button" className="absolute inset-0 bg-black/60" aria-label="Fechar conversas" onClick={onClose} />
      <div className="relative h-full w-[min(20rem,calc(100vw-2rem))] p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} className="absolute right-5 top-5 z-10 rounded-lg bg-card p-1.5 text-foreground shadow" aria-label="Fechar conversas">
          <X className="h-4 w-4" />
        </button>
        {children}
      </div>
    </div>
  );
}
