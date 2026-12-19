import { useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { contractDocumentService } from "@/services/contratos/contract-document.service";

export function NativeContractVersionHistory({ contractId }) {
  const { accessProfile, isAdmin, canPerform } = useAuth();
  const empresaId = accessProfile?.empresa_id;
  if (!empresaId || !contractId || !isAdmin || !canPerform("read", "ContratoDocumento")) return null;
  return <ScopedVersionHistory key={JSON.stringify([empresaId, contractId])} empresaId={empresaId} contractId={contractId} />;
}

function ScopedVersionHistory({ empresaId, contractId }) {
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState({ status: "loading", documents: [] });
  useEffect(() => {
    let current = true;
    contractDocumentService.listNativeOverview(empresaId, contractId).then(
      (documents) => { if (current) setState({ status: "loaded", documents }); },
      (error) => {
        if (current) setState({ status: [401, 403].includes(Number(error?.status)) ? "denied" : "unavailable", documents: [] });
      },
    );
    return () => { current = false; };
  }, [empresaId, contractId, refresh]);
  const format = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
  return (
    <section className="rounded-xl border border-border bg-card p-4" aria-label="Histórico de versões do contrato">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-foreground">Histórico de versões</h3>
          <p className="mt-1 text-xs text-muted-foreground">Somente consulta. Os PDFs originais não estão disponíveis neste painel.</p>
        </div>
        <button type="button" disabled={state.status === "loading"} onClick={() => {
          setState({ status: "loading", documents: [] });
          setRefresh((x) => x + 1);
        }} className="min-h-9 rounded-lg border border-border px-3 text-xs text-foreground disabled:opacity-50">
          Atualizar versões
        </button>
      </div>
      {state.status !== "loaded" ? <p className="mt-3 text-xs text-muted-foreground" role="status">{
        state.status === "loading" ? "Carregando versões..." : state.status === "denied" ? "Acesso ao histórico não autorizado." : "Histórico de versões indisponível."
      }</p> : state.documents.length === 0 ? <p className="mt-3 text-xs text-muted-foreground">Nenhuma versão conferida neste contrato.</p> : (
        <ul className="mt-3 space-y-2">
          {state.documents.map((doc) => (
            <li key={doc.id} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 text-xs">
              <span className="min-w-0 break-all font-semibold text-foreground">Versão {doc.document_version}</span>
              <span className="shrink-0 text-muted-foreground">
                {doc.status_documento === "emitido" ? "Emitido" : "Substituído"} · {format.format(new Date(doc.generated_at))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
