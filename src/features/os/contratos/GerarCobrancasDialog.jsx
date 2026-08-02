// @ts-nocheck
import { useState, useMemo } from "react";
import { base44 } from "@/api/base44Client";
import { criarRegistroFinanceiro } from "@/commands/financeiro/financeiro.commands";
import { authorizedDataService } from "@/services/access/access.service";
import { X, CheckCircle2, AlertTriangle, DollarSign } from "lucide-react";
import { formatCurrencyBRL } from "@/lib/nextos";
import { unwrapCommandResult } from "@/services/core/command-result";

function addDays(dateIso, days) {
  if (!dateIso) return "";
  const d = new Date(`${dateIso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonths(dateIso, months) {
  if (!dateIso) return "";
  const d = new Date(`${dateIso}T12:00:00`);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

function buildCobrancas(contrato, produto, cliente) {
  const regra = produto?.regra_financeira || "a_vista";
  const valorBase = Number(contrato.valor_mensal || produto?.preco || 0);
  const verba = Number(contrato.verba_anuncio || 0);
  const dataInicio = contrato.data_inicio || new Date().toISOString().slice(0, 10);
  const dataFim = contrato.data_fim || addDays(dataInicio, 30);
  const duracao = Number(contrato.duracao_minima_meses || produto?.minimo_meses || 1);
  const nomeCliente = cliente?.nome || contrato.nome_contrato;
  const plano = produto?.nome_produto || contrato.nome_contrato;

  const base = {
    contrato_id: contrato.id,
    cliente_id: contrato.cliente_id,
    plano,
    status_pagamento: "pendente",
    saude_financeira: "em_dia",
    renovacao: Boolean(contrato.renovacao),
    verba_anuncio: 0,
  };

  if (regra === "a_vista") {
    return [{
      ...base,
      registro_financeiro: `Pagamento à vista — ${plano} — ${nomeCliente}`,
      valor_mensal: valorBase,
      verba_anuncio: verba,
      total_previsto: valorBase + verba,
      data_vencimento: dataInicio,
      _tipo: "entrada",
      _descricao: "Pagamento integral",
    }];
  }

  if (regra === "50_50") {
    const metade1 = Math.round(valorBase * 50) / 100;
    const metade2 = valorBase - metade1;
    return [
      {
        ...base,
        registro_financeiro: `Entrada 50% — ${plano} — ${nomeCliente}`,
        valor_mensal: metade1,
        verba_anuncio: verba,
        total_previsto: metade1 + verba,
        data_vencimento: dataInicio,
        _tipo: "entrada",
        _descricao: "50% na contratação",
      },
      {
        ...base,
        registro_financeiro: `Saldo 50% — ${plano} — ${nomeCliente}`,
        valor_mensal: metade2,
        total_previsto: metade2,
        data_vencimento: contrato.data_fim || addDays(dataInicio, 15),
        _tipo: "saldo",
        _descricao: `50% em ${contrato.data_fim ? "na data final" : "15 dias"}`,
      },
    ];
  }

  // assinatura_mensal — uma cobrança por mês
  const parcelas = [];
  for (let m = 0; m < duracao; m++) {
    const venc = addMonths(dataInicio, m);
    parcelas.push({
      ...base,
      registro_financeiro: `Mensalidade ${String(m + 1).padStart(2, "0")}/${duracao} — ${plano} — ${nomeCliente}`,
      valor_mensal: valorBase,
      verba_anuncio: m === 0 ? verba : 0,
      total_previsto: valorBase + (m === 0 ? verba : 0),
      data_vencimento: venc,
      _tipo: "mensalidade",
      _descricao: `Mês ${m + 1} de ${duracao}`,
    });
  }
  return parcelas;
}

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

  const cobrancas = useMemo(() => buildCobrancas(contrato, produto, cliente), [contrato, produto, cliente]);
  const totalPrevisto = cobrancas.reduce((sum, c) => sum + (c.total_previsto || 0), 0);
  const regra = produto?.regra_financeira || "a_vista";

  const handleConfirm = async () => {
    setStep("saving");
    try {
      const existing = (await authorizedDataService.listResource("Financeiro", "-created_date")).filter((item) => item.contrato_id === contrato.id);
      const existingDescs = new Set(existing.map((r) => r.registro_financeiro));

      const toCreate = cobrancas.filter((c) => !existingDescs.has(c.registro_financeiro));
      const skippedCount = cobrancas.length - toCreate.length;

      for (const cobranca of toCreate) {
        const { _tipo, _descricao, ...payload } = cobranca;
        unwrapCommandResult(await criarRegistroFinanceiro({ ...payload, observacoes: _descricao }));
      }

      setCreated(toCreate.length);
      setSkipped(skippedCount);
      setStep("success");
      if (onSuccess) onSuccess();
    } catch (err) {
      window.alert(err.message || "Erro ao gerar cobranças.");
      setStep("preview");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={step === "saving" ? undefined : onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-6"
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
                Regra: {regra === "assinatura_mensal" ? "Assinatura mensal" : regra === "50_50" ? "50% + 50%" : "À vista"}
                {regra === "assinatura_mensal" && ` • ${Number(contrato.duracao_minima_meses || produto?.minimo_meses || 1)} meses`}
              </p>
            </div>

            {/* Warning: no product */}
            {!produto && (
              <div className="mb-4 flex items-center gap-3 rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-3 text-yellow-400">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <p className="text-xs">Contrato sem produto vinculado. A regra financeira será "à vista".</p>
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
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs capitalize ${TIPO_BADGE[c._tipo] || "border-border text-muted-foreground"}`}>
                      {c._tipo}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                    <span>Vence em: {c.data_vencimento || "—"}</span>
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
