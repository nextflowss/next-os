// @ts-nocheck
import { useState, useMemo } from "react";
import { X, CheckCircle2, AlertTriangle, DollarSign } from "lucide-react";
import { createFinancialScheduleForContract, formatCurrencyBRL } from "@/lib/nextos";
import { buildContractFinancialSchedule } from "@/services/contratos/contract-financial-schedule";
import { formatDateBR } from "@/lib/date-format";

const TIPO_BADGE = {
  entrada: "border-green-500/20 bg-green-500/10 text-green-400",
  saldo: "border-next-cyan/20 bg-next-cyan/10 text-next-cyan",
  mensalidade: "border-next-purple/20 bg-next-purple/10 text-next-purple",
  parcela: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
};

export function GerarCobrancasDialog({ contrato, produto, cliente, onClose, onSuccess }) {
  const [step, setStep] = useState("preview"); // "preview" | "saving" | "success"
  const [created, setCreated] = useState(0);
  const [skipped, setSkipped] = useState(0);

  const schedule = useMemo(() => buildContractFinancialSchedule({ contract: contrato, client: cliente }), [contrato, cliente]);
  const cobrancas = schedule.installments;
  const totalPrevisto = cobrancas.reduce((sum, c) => sum + (c.total_previsto || 0), 0);

  const handleConfirm = async () => {
    setStep("saving");
    try {
      const result = await createFinancialScheduleForContract({ contract: contrato, client: cliente, product: produto });
      if (!result.automatic) throw new Error(result.reason);
      setCreated(result.created);
      setSkipped(result.updated);
      setStep("success");
      if (onSuccess) onSuccess();
    } catch (err) {
      window.alert(err.message || "Erro ao gerar cobranças.");
      setStep("preview");
    }
  };

  return (
    <div
      className="os-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={step === "saving" ? undefined : onClose}
    >
      <div
        className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-xl font-black text-foreground">Gerar cobranças</h2>
          {step !== "saving" && (
            <button onClick={onClose} className="text-foreground/40 hover:text-foreground">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* SUCCESS */}
        {step === "success" && (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <CheckCircle2 className="h-12 w-12 text-green-400" />
              <p className="text-lg font-bold text-foreground">Cobranças geradas!</p>
              <p className="text-sm text-muted-foreground">
                {created} {created === 1 ? "registro criado" : "registros criados"}.
                {skipped > 0 && ` ${skipped} já existia${skipped > 1 ? "m" : ""} e foi${skipped > 1 ? "ram" : ""} mantido${skipped > 1 ? "s" : ""}.`}
              </p>
              <p className="text-xs text-muted-foreground">Acesse a aba Financeiro para ver e gerenciar os pagamentos.</p>
            </div>
            <button onClick={onClose} className="w-full rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">
              Fechar
            </button>
          </div>
        )}

        {/* PREVIEW / SAVING */}
        {(step === "preview" || step === "saving") && (
          <>
            {/* Contrato info */}
            <div className="mb-4 rounded-xl border border-border bg-secondary p-4 space-y-1">
              <p className="text-sm font-semibold text-foreground">{contrato.nome_contrato}</p>
              <p className="text-xs text-muted-foreground">Cliente: {cliente?.nome || "—"}</p>
              <p className="text-xs text-muted-foreground">Plano: {produto?.nome_produto || "Sem plano"}</p>
              <p className="text-xs text-muted-foreground capitalize">
                Fonte: condição financeira registrada no contrato
              </p>
            </div>

            {!schedule.automatic && (
              <div className="mb-4 flex items-center gap-3 rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-3 text-yellow-400">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <p className="text-xs">{schedule.reason}</p>
              </div>
            )}

            <p className="mb-3 text-sm font-semibold text-foreground">{cobrancas.length} {cobrancas.length === 1 ? "cobrança" : "cobranças"} serão criadas:</p>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {cobrancas.map((c, idx) => (
                <div key={idx} className="rounded-xl border border-border bg-secondary p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <DollarSign className="h-4 w-4 shrink-0 text-green-400" />
                      <p className="text-sm font-medium text-foreground truncate">{c.registro_financeiro}</p>
                    </div>
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs capitalize ${TIPO_BADGE[contrato.tipo_valor === "mensal" ? "mensalidade" : "parcela"] || "border-border text-muted-foreground"}`}>
                      {contrato.tipo_valor === "mensal" ? "mensalidade" : "parcela"}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                    <span>Vence em: {formatDateBR(c.data_vencimento)}</span>
                    <span className="font-semibold text-foreground">{formatCurrencyBRL(c.total_previsto)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between rounded-xl border border-border bg-secondary px-4 py-3">
              <span className="text-sm text-muted-foreground">Total previsto</span>
              <span className="text-base font-black text-foreground">{formatCurrencyBRL(totalPrevisto)}</span>
            </div>

            <p className="mt-2 text-xs text-muted-foreground">Cobranças com mesmo nome já existentes não serão duplicadas. Nenhum registro será marcado como pago.</p>

            <div className="mt-5 flex gap-3">
              <button onClick={onClose} disabled={step === "saving"} className="flex-1 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60 disabled:opacity-50">
                Cancelar
              </button>
              <button
                onClick={() => void handleConfirm()}
                disabled={step === "saving" || cobrancas.length === 0}
                className="flex-1 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {step === "saving" ? "Gerando..." : "Confirmar e gerar"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
