export function LoadingBlock({ heightClassName = "h-48" }) {
    return (<div className={`flex items-center justify-center ${heightClassName}`}>
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-white/10 border-t-next-pink"/>
    </div>);
}
export function EmptyBlock({ message }) {
    return (<div className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">
      {message}
    </div>);
}
export function ErrorBlock({ message, onRetry }) {
    return (<div className="rounded-2xl border border-border bg-card p-10 text-center">
      <p className="text-sm text-red-400">{message}</p>
      {onRetry ? (<button type="button" onClick={onRetry} className="mt-4 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/70">
          Tentar novamente
        </button>) : null}
    </div>);
}