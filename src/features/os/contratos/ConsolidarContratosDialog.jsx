import { useMemo, useState } from "react";
import { FileCheck2, Eye, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { contractDocumentService } from "@/services/contratos/contract-document.service";
import { previewContractDocument } from "@/features/os/contratos/contractPdfTemplate";
import { formatCurrencyBRL } from "@/lib/nextos";
import { formatDateBR } from "@/lib/date-format";

function missingFieldsFrom(error) {
  return Array.isArray(error?.details?.missingFields) ? error.details.missingFields.map(String) : [];
}

export function ConsolidarContratosDialog({ contratos, getClienteById, getProdutoById, onClose }) {
  const [action, setAction] = useState("");
  const [missingFields, setMissingFields] = useState([]);
  const contractIds = useMemo(() => contratos.map((item) => item.id).filter(Boolean), [contratos]);
  const cliente = contratos[0] ? getClienteById(contratos[0].cliente_id) : null;

  const handleError = (error) => {
    const fields = missingFieldsFrom(error);
    setMissingFields(fields);
    toast.error(fields.length ? "Revise os contratos selecionados antes de consolidar." : (error?.message || "Não foi possível gerar o contrato consolidado."));
  };

  const preview = async () => {
    setAction("preview");
    setMissingFields([]);
    try {
      const result = await contractDocumentService.previewConsolidated(contractIds);
      await previewContractDocument(result.snapshot);
    } catch (error) {
      handleError(error);
    } finally {
      setAction("");
    }
  };

  const issue = async () => {
    if (!window.confirm(`Emitir um único documento consolidando ${contratos.length} contratos deste cliente?`)) return;
    setAction("issue");
    setMissingFields([]);
    try {
      const key = globalThis.crypto?.randomUUID?.() || `consolidated-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const result = await contractDocumentService.issueConsolidated(contractIds, key);
      toast.success("Contrato consolidado emitido com sucesso.");
      if (result?.document) await previewContractDocument(result.document);
      onClose();
    } catch (error) {
      handleError(error);
    } finally {
      setAction("");
    }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-[180] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={action ? undefined : onClose}>
      <div className="w-full max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-black text-foreground">Gerar contrato consolidado</h2>
            <p className="mt-1 text-xs text-muted-foreground">Um único documento jurídico, mantendo cada contrato independente para cobranças, ciclos, projetos e entregáveis.</p>
          </div>
          <button type="button" onClick={onClose} disabled={Boolean(action)} className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground disabled:opacity-50">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 rounded-xl border border-next-cyan/20 bg-next-cyan/5 p-4">
          <p className="text-xs uppercase tracking-widest text-next-cyan">Cliente</p>
          <p className="mt-1 font-semibold text-foreground">{cliente?.nome || cliente?.razao_social || "Cliente"}</p>
        </div>

        <div className="max-h-[45vh] space-y-2 overflow-y-auto pr-1">
          {contratos.map((contrato, index) => {
            const produto = getProdutoById(contrato.produto_catalogo_id);
            return (
              <div key={contrato.id} className="rounded-xl border border-border bg-secondary p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-bold text-foreground">{index + 1}. {contrato.nome_contrato}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{produto?.nome_produto || "Produto não encontrado"} · {contrato.codigo_contrato || "Sem código"}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-black text-foreground">{formatCurrencyBRL(contrato.valor_mensal || 0)}</p>
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{contrato.tipo_valor === "mensal" ? "Mensal" : "Total"}</p>
                  </div>
                </div>
                <div className="mt-2 text-xs text-muted-foreground">Início: {formatDateBR(contrato.data_inicio)}{contrato.data_fim ? ` · Fim: ${formatDateBR(contrato.data_fim)}` : ""}</div>
              </div>
            );
          })}
        </div>

        {missingFields.length > 0 ? (
          <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200">
            <p className="font-bold">Pendências encontradas</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">{missingFields.map((field) => <li key={field}>{field}</li>)}</ul>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => void preview()} disabled={Boolean(action)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50">
            {action === "preview" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />} Gerar prévia
          </button>
          <button type="button" onClick={() => void issue()} disabled={Boolean(action)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {action === "issue" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />} Emitir contrato consolidado
          </button>
        </div>
      </div>
    </div>
  );
}
