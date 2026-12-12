import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Loader2, X } from "lucide-react";
import { CycleResponsibilityFields } from "@/components/os/CycleResponsibilityFields";
import { useActivateContractMutation } from "@/hooks/next-os/useNextOS";
import { formatCurrencyBRL } from "@/lib/nextos";
import { contractCyclePeriodForDate } from "@/services/contratos/contract-cycle-period";

function isRecurring(product, contract) {
  if (product) {
    return product.categoria_produto === "recorrente"
      || ["recorrencia", "assinatura"].includes(String(product.tipo_contrato || ""));
  }
  return String(contract?.tipo_valor || "") === "mensal";
}

export function AtivarContratoDialog({ contrato, cliente, produto, onClose, onSuccess }) {
  const recurring = useMemo(() => isRecurring(produto, contrato), [produto, contrato]);
  const period = useMemo(() => contractCyclePeriodForDate(contrato), [contrato]);
  const [responsaveisIds, setResponsaveisIds] = useState(() => contrato?.responsavel_id ? [contrato.responsavel_id] : []);
  const activation = useActivateContractMutation();
  const [result, setResult] = useState(null);
  const running = useRef(false);
  const handleActivate = async () => {
    if (running.current) return;
    running.current = true;
    try {
    const activated = await activation.mutateAsync({
      contractId: contrato.id,
      monthRef: period?.monthRef || "",
      dueDate: period?.endDate || "",
      responsavelId: responsaveisIds[0] || "",
      responsaveisIds,
    });
    setResult(activated);
    await onSuccess?.(activated);
    } catch { /* mutation reports the error; do not display success */ }
    finally { running.current = false; }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/80 p-3 backdrop-blur-sm sm:items-center sm:p-4" onClick={() => { if (!running.current) onClose(); }}>
      <div className="my-2 max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-5 sm:my-0 sm:p-6" onClick={(event) => event.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-black text-foreground">Ativar contrato</h2>
            <p className="mt-1 text-xs text-muted-foreground">Um único handoff do Comercial para Financeiro e Operação.</p>
          </div>
          <button type="button" onClick={onClose} disabled={activation.isPending} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
        </div>

        {result ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-green-400" />
            <div>
              <p className="font-bold text-foreground">Contrato ativado com sucesso</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {result.kind === "ciclo" ? "Financeiro e ciclo mensal preparados." : "Financeiro e projeto preparados."}
                {!result.driveWarning && result.operational?.driveResult ? " Drive confirmado." : ""}
              </p>
            </div>
            {result.driveWarning?.message ? <p className="text-xs text-yellow-400">{result.driveWarning.message}</p> : null}
            {result.clientSyncWarning ? <p className="text-xs text-yellow-400">{result.clientSyncWarning}</p> : null}
            {(result.operational?.cycle?.id || result.operational?.project?.id) ? <Link to={result.kind === "ciclo" ? `/os/ciclos?ciclo=${encodeURIComponent(result.operational.cycle.id)}` : `/os/projetos?projeto=${encodeURIComponent(result.operational.project.id)}`} onClick={onClose} className="block w-full rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">Abrir {result.kind === "ciclo" ? "ciclo" : "projeto"}</Link> : null}
            <button type="button" onClick={onClose} className="w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold">Fechar</button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-secondary/50 p-4 text-sm">
              <p><span className="text-muted-foreground">Cliente:</span> <strong>{cliente?.nome || "—"}</strong></p>
              <p><span className="text-muted-foreground">Contrato:</span> <strong>{contrato?.nome_contrato || "—"}</strong></p>
              <p><span className="text-muted-foreground">Produto:</span> <strong>{produto?.nome_produto || "—"}</strong></p>
              <p><span className="text-muted-foreground">Valor:</span> <strong>{formatCurrencyBRL(contrato?.valor_mensal || 0)}</strong></p>
            </div>

            <div className="rounded-xl border border-next-cyan/20 bg-next-cyan/[0.04] p-4 text-sm">
              <p className="font-bold text-foreground">O Next OS vai fazer automaticamente:</p>
              <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                <p>✓ Validar que o cliente está ativo e apto para contratação</p>
                <p>✓ Gerar o cronograma financeiro do contrato</p>
                {recurring ? (
                  <p>✓ Criar o ciclo {period?.label || "do período contratual"} e preparar o Drive</p>
                ) : (
                  <p>✓ Criar o Projeto vinculado ao contrato e preparar o Drive</p>
                )}
                <p>✓ Marcar o contrato como ativo</p>
              </div>
            </div>

            <CycleResponsibilityFields
              responsibleId={responsaveisIds[0] || ""}
              onResponsibleChange={() => {}}
              responsibleIds={responsaveisIds}
              onResponsibleIdsChange={setResponsaveisIds}
              disabled={activation.isPending}
            />

            <div className="flex gap-3 pt-1">
              <button type="button" onClick={onClose} disabled={activation.isPending} className="flex-1 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/70">Cancelar</button>
              <button
                type="button"
                onClick={() => void handleActivate()}
                disabled={activation.isPending || responsaveisIds.length === 0 || cliente?.status !== "ativo" || !produto?.id}
                className="flex-1 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {activation.isPending ? <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Ativando...</span> : "Ativar contrato"}
              </button>
            </div>

            {cliente?.status !== "ativo" ? <p className="text-xs text-yellow-400">Ative o cliente no CRM e complete os dados de contratação antes de continuar.</p> : null}
            {!produto?.id ? <p className="text-xs text-yellow-400">Vincule um produto/serviço do Catálogo antes de ativar.</p> : null}
          </div>
        )}
      </div>
    </div>
  );
}
