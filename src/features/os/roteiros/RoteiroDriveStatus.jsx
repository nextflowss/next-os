import { CheckCircle2, CircleAlert, CloudUpload, ExternalLink, FileText, Loader2 } from "lucide-react";

function uploadLabel(phase, hasUrl, matchesVersion) {
  if (phase === "uploading") return "Enviando ao Drive...";
  if (phase === "saved") return "Salvo no Drive";
  if (phase === "error") return "Falha no envio";
  if (hasUrl && matchesVersion) return "Salvo no Drive";
  if (hasUrl) return "Versão anterior no Drive";
  return "Ainda não enviado";
}
function clock(iso) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "";
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

/** Feedback por arquivo; não presume upload concluído por data ou toast local. */
export function RoteiroDriveStatus({ generation, expectedHashes = {}, status = {} }) {
  return (
    <div className="os-roteiros-drive-status mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2" aria-label="Arquivos do roteiro no Drive">
      {[
        { role: "cliente", title: "PDF Cliente" },
        { role: "producao", title: "PDF Produção" },
      ].map(({ role, title }) => {
        const upload = status[role] || {};
        const url = upload.phase === "saved" ? upload.url : generation?.[`drive_${role}_pdf_url`];
        const savedAt = upload.phase === "saved" ? upload.savedAt : generation?.[`drive_${role}_pdf_saved_at`];
        const hasUrl = Boolean(url);
        const expected = expectedHashes[role];
        const matchesVersion = Boolean(expected && generation?.[`drive_${role}_pdf_content_hash`] === expected);
        const phase = upload.phase;
        const confirmed = phase === "saved" || (!phase && matchesVersion && hasUrl);
        const pending = phase === "uploading";
        const error = phase === "error";
        const label = uploadLabel(phase, hasUrl, matchesVersion);
        return (
          <div key={role} className="flex min-w-0 items-center gap-2 rounded-lg border border-border/80 bg-secondary/25 px-2.5 py-2" role="status">
            <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold leading-tight text-foreground">{title}</p>
              <p className={"mt-0.5 flex items-center gap-1 text-[10px] leading-tight " + (confirmed ? "text-green-400" : error ? "text-red-400" : pending ? "text-next-cyan" : "text-muted-foreground")}>
                {pending ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> : confirmed ? <CheckCircle2 className="h-3 w-3 shrink-0" /> : error ? <CircleAlert className="h-3 w-3 shrink-0" /> : <CloudUpload className="h-3 w-3 shrink-0" />}
                <span>{label}{confirmed && clock(savedAt) ? ` · ${clock(savedAt)}` : ""}</span>
              </p>
            </div>
            {hasUrl && !pending && (
              <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] font-semibold text-foreground hover:border-next-cyan/40" aria-label={`Abrir ${title} no Drive`}>
                <ExternalLink className="h-3 w-3" />
                <span className="hidden sm:inline">Abrir</span>
              </a>
            )}
          </div>
        );
      })}
    </div>
  );
}
