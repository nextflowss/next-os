export default function LoadingIssueNotice({ message, onRetry, loading = false }) {
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm">
      <p className="text-muted-foreground">{message}</p>
      <button type="button" onClick={onRetry} disabled={loading} className="rounded-lg border border-border px-3 py-2 font-semibold text-foreground disabled:opacity-50">
        {loading ? "Carregando..." : "Tentar novamente"}
      </button>
    </div>
  );
}