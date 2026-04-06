interface LoadingBlockProps {
  heightClassName?: string;
}

export function LoadingBlock({ heightClassName = "h-48" }: LoadingBlockProps) {
  return (
    <div className={`flex items-center justify-center ${heightClassName}`}>
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-white/10 border-t-next-pink" />
    </div>
  );
}

interface EmptyBlockProps {
  message: string;
}

export function EmptyBlock({ message }: EmptyBlockProps) {
  return (
    <div className="rounded-2xl border border-border bg-card p-10 text-center text-white/30">
      {message}
    </div>
  );
}

interface ErrorBlockProps {
  message: string;
  onRetry?: () => void;
}

export function ErrorBlock({ message, onRetry }: ErrorBlockProps) {
  return (
    <div className="rounded-2xl border border-border bg-card p-10 text-center">
      <p className="text-sm text-red-400">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-white/70"
        >
          Tentar novamente
        </button>
      ) : null}
    </div>
  );
}
