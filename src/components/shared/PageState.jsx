import { AlertCircle, Inbox, Loader2 } from "lucide-react";
export function LoadingBlock({ heightClassName = "h-48" }) {
    return (<div role="status" className={`os-page-state flex items-center justify-center gap-2 text-sm text-muted-foreground ${heightClassName}`}>
      <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-foreground"/>
      <span>Carregando...</span>
    </div>);
}
export function EmptyBlock({ message }) {
    return (<div className="os-page-state rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
      <Inbox aria-hidden="true" className="mx-auto mb-2 h-5 w-5"/>
      {message}
    </div>);
}
export function ErrorBlock({ message, onRetry }) {
    return (<div role="alert" className="os-page-state rounded-2xl border border-border bg-card p-6 text-center">
      <AlertCircle aria-hidden="true" className="mx-auto mb-2 h-5 w-5 text-red-400"/>
      <p className="text-sm text-foreground">{message}</p>
      {onRetry ? (<button type="button" onClick={onRetry} className="mt-3 min-h-11 rounded-xl border border-border bg-secondary px-4 py-2 text-sm font-semibold text-foreground">
          Tentar novamente
        </button>) : null}
    </div>);
}