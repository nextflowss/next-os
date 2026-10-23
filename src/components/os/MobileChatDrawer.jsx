import { X } from "lucide-react";

export function MobileChatDrawer({ open, onClose, children }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex xl:hidden" role="dialog" aria-modal="true" aria-label="Conversas">
      <button type="button" className="absolute inset-0 bg-black/60" aria-label="Fechar conversas" onClick={onClose} />
      <div className="os-mobile-chat-drawer relative flex h-full min-h-0 w-[min(20rem,calc(100vw-2rem))] flex-col p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        {/* O fechar ocupa uma linha propria; nunca sobrepoe a acao Novo chat. */}
        <div className="flex shrink-0 justify-end pb-2">
          <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-sm" aria-label="Fechar conversas">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
