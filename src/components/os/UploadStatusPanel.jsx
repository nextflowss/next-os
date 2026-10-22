import { useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Loader2, UploadCloud, X } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { dismissTrackedUpload, getUploadSnapshot, isActiveUpload, makeUploadScope, subscribeUploadRegistry } from "@/services/drive/upload-registry";

function statusText(job) {
  if (job.phase === "preparing") return "Preparando envio";
  if (job.phase === "uploading") return `Enviando · ${job.percent || 0}%`;
  if (job.phase === "processing") return "Finalizando no Drive";
  if (job.phase === "recovering") return "Confirmando no Drive";
  if (job.phase === "done") return "Enviado e confirmado";
  if (job.phase === "warning") return job.warning || "Conferir sincronização";
  if (job.phase === "interrupted") return "Envio não confirmado após recarregar";
  return "Envio não concluído";
}

export default function UploadStatusPanel() {
  const { user, empresaId, canAccessModule } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const jobs = useSyncExternalStore(subscribeUploadRegistry, getUploadSnapshot, getUploadSnapshot);
  const scope = makeUploadScope(user?.id, empresaId);
  const visible = scope ? jobs.filter((job) => job.scope === scope) : [];
  if (!visible.length) return null;

  const active = visible.filter(isActiveUpload);
  const attention = visible.filter((job) => ["warning", "error", "interrupted"].includes(job.phase));
  const canSeePieces = canAccessModule?.("pecas") === true;

  return (
    <div className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-1/2 z-40 w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-2xl border border-next-cyan/25 bg-card/95 text-foreground shadow-2xl backdrop-blur-xl sm:left-auto sm:right-3 sm:translate-x-0" aria-label="Transferências do Google Drive">
      <button type="button" onClick={() => setExpanded((value) => !value)}
        className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left"
        aria-expanded={expanded} aria-controls="nextos-upload-list">
        {active.length ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-next-cyan" />
          : attention.length ? <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            : <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold">{active.length ? `${active.length} envio(s) em andamento` : attention.length ? "Transferências para conferir" : "Uploads concluídos"}</p>
          <p className="text-[11px] text-muted-foreground">{active.length === 1 ? statusText(active[0]) : `${visible.length} transferência(s) registradas`}</p>
        </div>
        {expanded ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronUp className="h-4 w-4 text-muted-foreground" />}
      </button>
      {expanded ? (
        <div id="nextos-upload-list" className="max-h-72 space-y-2 overflow-y-auto border-t border-border px-3 py-3">
          {visible.map((job) => (
            <div key={job.key} className="rounded-xl border border-border bg-secondary/40 p-2.5">
              <div className="flex items-start gap-2">
                <UploadCloud className="mt-0.5 h-4 w-4 shrink-0 text-next-cyan" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">{job.label}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{job.fileName}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground" role="status">{statusText(job)}</p>
                  {isActiveUpload(job) ? (
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10">
                      <div className="h-full bg-next-cyan transition-[width] duration-200" style={{ width: `${job.percent || 0}%` }} />
                    </div>
                  ) : null}
                  {job.phase === "interrupted" ? <p className="mt-1 text-[11px] text-amber-300">Abra o entregável para verificar o Drive. Se não concluiu, selecione o arquivo novamente.</p> : null}
                  {job.phase === "error" ? <p className="mt-1 text-[11px] text-amber-300">{job.error}</p> : null}
                  {canSeePieces && job.pecaId ? (
                    <Link to={`/os/pecas?peca=${encodeURIComponent(job.pecaId)}`} onClick={() => setExpanded(false)} className="mt-2 inline-block text-[11px] font-semibold text-next-cyan underline-offset-2 hover:underline">
                      Abrir entregável
                    </Link>
                  ) : null}
                </div>
                {!isActiveUpload(job) ? (
                  <button type="button" onClick={() => dismissTrackedUpload(job.key)} aria-label={`Dispensar ${job.label}`}
                    className="rounded-md p-1 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
